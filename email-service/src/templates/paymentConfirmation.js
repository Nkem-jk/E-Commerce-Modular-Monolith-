const esc = require("./escape");

const naira = (kobo) =>
  `₦${(kobo / 100).toLocaleString("en-NG", { minimumFractionDigits: 2 })}`;

module.exports = ({ name, orderId, items, total, reference }) => ({
  subject: `Payment received for order #${orderId}`,
  html: `
    <h2>Thank you, ${esc(name)} — your payment went through!</h2>
    <p>We've received payment for order <strong>#${orderId}</strong>, and it is now being processed.</p>
    <table cellpadding="6" style="border-collapse:collapse">
      ${items
        .map(
          (i) => `<tr>
            <td>${esc(i.name)}</td>
            <td>× ${i.quantity}</td>
            <td>${naira(i.price * i.quantity)}</td>
          </tr>`,
        )
        .join("")}
      <tr>
        <td colspan="2"><strong>Total paid</strong></td>
        <td><strong>${naira(total)}</strong></td>
      </tr>
    </table>
    <p style="color:#666;font-size:12px">Payment reference: ${esc(reference)}</p>
  `,
});
