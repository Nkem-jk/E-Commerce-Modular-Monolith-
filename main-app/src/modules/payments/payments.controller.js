const paymentsService = require("./payments.service");

async function initialize(req, res) {
  const payment = await paymentsService.initializePayment(
    req.user.id,
    Number(req.params.orderId),
  );

  res.status(201).json({
    success: true,
    message: "Payment initialized",
    data: payment,
  });
}

// Called by Paystack, not a logged-in user. Authenticated by the HMAC signature
// in payments.service, so no `authenticate` middleware on this route.
async function webhook(req, res) {
  const signature = req.headers["x-paystack-signature"];
  const result = await paymentsService.handleWebhook(req.rawBody, signature);

  res.status(200).json(result);
}

async function getStatus(req, res) {
  const payment = await paymentsService.getPaymentForOrder(
    req.user.id,
    Number(req.params.orderId),
  );

  res.status(200).json({
    success: true,
    message: "Payment status retrieved",
    data: payment,
  });
}

// Re-checks the charge with Paystack and finalises it (same logic as the
// webhook). For the callback/redirect page, and for testing without a webhook.
async function verify(req, res) {
  const payment = await paymentsService.verifyPayment(
    req.user.id,
    Number(req.params.orderId),
  );

  res.status(200).json({
    success: true,
    message: "Payment verified",
    data: payment,
  });
}

module.exports = { initialize, webhook, getStatus, verify };
