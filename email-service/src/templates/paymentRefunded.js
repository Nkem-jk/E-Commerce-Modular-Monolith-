const esc = require("./escape");

const naira = (kobo) =>
  `₦${(kobo / 100).toLocaleString("en-NG", { minimumFractionDigits: 2 })}`;

module.exports = ({ name, orderId, amount, reference }) => ({
  subject: `Refund for order #${orderId}`,
  html: `
    <h2>Hi ${esc(name)}, we've refunded your payment.</h2>
    <p>
      Your payment for order <strong>#${orderId}</strong> arrived after the order's
      15-minute hold had expired and it was cancelled, so the items are no longer reserved.
    </p>
    <p>We've refunded <strong>${naira(amount)}</strong> to your original payment method. It may take a few days to appear, depending on your bank.</p>
    <p>You're welcome to place the order again, subject to availability.</p>
    <p style="color:#666;font-size:12px">Payment reference: ${esc(reference)}</p>
  `,
});
