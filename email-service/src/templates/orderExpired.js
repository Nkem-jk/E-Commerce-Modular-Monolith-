const esc = require("./escape");

module.exports = ({ name, orderId }) => ({
  subject: `Order #${orderId} cancelled — payment not received`,
  html: `
    <h2>Hi ${esc(name)}, your order has been cancelled.</h2>
    <p>
      We held the items for order <strong>#${orderId}</strong> for 15 minutes, but no
      payment was received in that time, so the order has been cancelled and the stock released.
    </p>
    <p>No charge was made. You're welcome to place the order again, subject to availability.</p>
  `,
});
