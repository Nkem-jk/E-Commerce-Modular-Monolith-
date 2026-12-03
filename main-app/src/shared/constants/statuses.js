const ORDER_STATUS = {
  PENDING: "pending",
  PAID: "paid",
  DELIVERED: "delivered",
  CANCELLED: "cancelled",
};

const PAYMENT_STATUS = {
  PENDING: "pending",
  PROCESSING: "processing",
  SUCCESS: "success",
  REFUNDED: "refunded",
  REFUND_FAILED: "refund_failed",
};

module.exports = { ORDER_STATUS, PAYMENT_STATUS };