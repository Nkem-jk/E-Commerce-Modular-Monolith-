const Joi = require("joi");

const EMAIL_TYPES = [
  "welcome",
  "password_reset",
  "order_confirmation",
  "payment_confirmation",
  "payment_refunded",
  "payment_mismatch",
  "order_expired",
  "admin_invite",
];

const lineItems = Joi.array()
  .items(
    Joi.object({
      name: Joi.string().required(),
      quantity: Joi.number().integer().positive().required(),
      price: Joi.number().integer().min(0).required(), // kobo
    }),
  )
  .min(1)
  .required();

const welcomeData = Joi.object({
  name: Joi.string().trim().required(),
});

const passwordResetData = Joi.object({
  name: Joi.string().trim().required(),
  resetUrl: Joi.string()
    .uri({ scheme: ["http", "https"] })
    .required(),
});

const orderConfirmationData = Joi.object({
  name: Joi.string().trim().required(),
  orderId: Joi.number().integer().positive().required(),
  total: Joi.number().integer().min(0).required(), // kobo
  items: lineItems,
});

const paymentConfirmationData = Joi.object({
  name: Joi.string().trim().required(),
  orderId: Joi.number().integer().positive().required(),
  total: Joi.number().integer().min(0).required(), // kobo
  reference: Joi.string().required(),
  items: lineItems,
});

const paymentRefundedData = Joi.object({
  name: Joi.string().trim().required(),
  orderId: Joi.number().integer().positive().required(),
  amount: Joi.number().integer().min(0).required(), // kobo
  reference: Joi.string().required(),
});

const orderExpiredData = Joi.object({
  name: Joi.string().trim().required(),
  orderId: Joi.number().integer().positive().required(),
});

// Internal ops alert; no customer name, addressed to an admin inbox
const paymentMismatchData = Joi.object({
  orderId: Joi.number().integer().positive().required(),
  reference: Joi.string().required(),
  expected: Joi.number().integer().min(0).required(), // kobo
  paid: Joi.number().integer().min(0).required(), // kobo
  customerEmail: Joi.string().email().allow(null, ""),
});

const adminInviteData = Joi.object({
  inviteUrl: Joi.string()
    .uri({ scheme: ["http", "https"] })
    .required(),
});

module.exports = {
  EMAIL_TYPES,
  send: {
    body: Joi.object({
      type: Joi.string()
        .valid(...EMAIL_TYPES)
        .required(),
      to: Joi.string().trim().lowercase().email().required(),
      jobId: Joi.string().max(100), // optional: sent by the worker for idempotency
      data: Joi.alternatives()
        .conditional("type", {
          switch: [
            { is: "welcome", then: welcomeData },
            { is: "password_reset", then: passwordResetData },
            { is: "order_confirmation", then: orderConfirmationData },
            { is: "payment_confirmation", then: paymentConfirmationData },
            { is: "payment_refunded", then: paymentRefundedData },
            { is: "payment_mismatch", then: paymentMismatchData },
            { is: "order_expired", then: orderExpiredData },
            { is: "admin_invite", then: adminInviteData },
          ],
        })
        .required(),
    }),
  },
};
