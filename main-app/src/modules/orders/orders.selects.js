const orderItem = {
  id: true,
  productId: true,
  quantity: true,
  price: true,
  product: {
    select: { id: true, name: true, imageUrl: true },
  },
};

module.exports = {
  order: {
    id: true,
    userId: true,
    status: true,
    total: true,
    createdAt: true,
    items: {
      select: orderItem,
    },
  },
  cancelInfo: {
    id: true,
    status: true,
    items: {
      select: { productId: true, quantity: true },
    },
  },
  // Enough to restore stock and notify the customer when an order is expired/cancelled.
  // Payment status is included so expiry can skip an order whose payment is in
  // flight or held for review (e.g. an amount mismatch), where money may already
  // have been taken.
  expiryInfo: {
    id: true,
    userId: true,
    status: true,
    total: true,
    items: {
      select: { productId: true, quantity: true },
    },
    payment: {
      select: { status: true },
    },
  },
};