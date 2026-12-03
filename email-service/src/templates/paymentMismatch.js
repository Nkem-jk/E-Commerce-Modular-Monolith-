const esc = require("./escape");

const naira = (kobo) =>
  `₦${(kobo / 100).toLocaleString("en-NG", { minimumFractionDigits: 2 })}`;

// Internal ops alert — a charge came in for an amount that doesn't match the
// order total, so it's held for a human to decide (refund vs. follow up).
module.exports = ({ orderId, reference, expected, paid, customerEmail }) => ({
  subject: `[action needed] Payment amount mismatch on order #${orderId}`,
  html: `
    <h2>Payment amount mismatch — order #${orderId} is on hold</h2>
    <p>A Paystack charge was verified but its amount does not match the order total, so the order was <strong>not</strong> marked paid and <strong>no</strong> automatic refund was issued. Please review and decide how to proceed.</p>
    <table cellpadding="6" style="border-collapse:collapse">
      <tr><td>Order</td><td>#${orderId}</td></tr>
      <tr><td>Reference</td><td>${esc(reference)}</td></tr>
      <tr><td>Expected</td><td>${naira(expected)}</td></tr>
      <tr><td>Paid</td><td>${naira(paid)}</td></tr>
      <tr><td>Customer</td><td>${esc(customerEmail || "unknown")}</td></tr>
    </table>
    <p style="color:#666;font-size:12px">The payment is in the <code>processing</code> state until someone resolves it.</p>
  `,
});
