// Returned to the client after a payment is initialized
const initialized = {
  id: true,
  orderId: true,
  reference: true,
  amount: true,
  status: true,
  authorizationUrl: true,
  accessCode: true,
};

// Client-facing status view for a single order's payment
const status = {
  id: true,
  orderId: true,
  reference: true,
  amount: true,
  status: true,
  paidAt: true,
  authorizationUrl: true,
};

// Everything the webhook needs to finalise a charge: the payment plus the order
// it belongs to, its items (for the receipt email) and the customer's address.
const withOrder = {
  id: true,
  orderId: true,
  reference: true,
  amount: true,
  status: true,
  order: {
    select: {
      id: true,
      userId: true,
      status: true,
      total: true,
      items: {
        select: {
          quantity: true,
          price: true,
          product: { select: { name: true } },
        },
      },
      user: { select: { name: true, email: true } },
    },
  },
};

module.exports = { initialized, status, withOrder };
