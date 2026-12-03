const crypto = require("crypto");
const AppError = require("../utils/AppError");

const BASE_URL = "https://api.paystack.co";

async function paystackRequest(method, path, body) {
  const secret = process.env.PAYSTACK_SECRET_KEY;

  if (!secret) throw new AppError("Paystack provider is not configured", 500);

  let res;

  try {
    res = await fetch(`${BASE_URL}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    throw new AppError(`Could not reach Paystack: ${err.message}`, 502);
  }

  const json = await res.json().catch(() => ({}));

  // Paystack wraps every response as { status: true|false, message, data }
  if (!res.ok || json.status === false) {
    throw new AppError(json.message || `Paystack error (${res.status})`, 502);
  }

  return json.data;
}

function initializeTransaction({
  email,
  amount,
  reference,
  callbackUrl,
  metadata,
}) {
  return paystackRequest("POST", "/transaction/initialize", {
    email,
    amount, // kobo
    currency: "NGN",
    reference,
    callback_url: callbackUrl,
    metadata,
  });
}

function verifyTransaction(reference) {
  return paystackRequest(
    "GET",
    `/transaction/verify/${encodeURIComponent(reference)}`,
  );
}

function refundTransaction(reference) {
  return paystackRequest("POST", "/refund", { transaction: reference });
}

function isValidSignature(rawBody, signature) {
  // Guard rawBody too: a missing body would make crypto .update(undefined) throw,
  // turning a bad request into a 500 instead of a clean 401.
  if (!rawBody || !signature || !process.env.PAYSTACK_SECRET_KEY) return false;

  const expected = crypto
    .createHmac("sha512", process.env.PAYSTACK_SECRET_KEY)
    .update(rawBody)
    .digest("hex");

  const a = Buffer.from(expected);
  const b = Buffer.from(String(signature));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = {
  initializeTransaction,
  verifyTransaction,
  refundTransaction,
  isValidSignature,
};
