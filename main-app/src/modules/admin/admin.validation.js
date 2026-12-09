const Joi = require("joi");

const email = Joi.string().trim().lowercase().email().max(254).required();

module.exports = {
  invite: {
    body: Joi.object({ email }),
  },

  acceptInvite: {
    body: Joi.object({
      token: Joi.string().hex().length(64).required(),
      name: Joi.string().trim().min(2).max(100).required(),
      password: Joi.string().min(8).max(72).required(),
    }),
  },

  listOrders: {
    query: Joi.object({
      status: Joi.string().valid("pending", "paid", "delivered", "cancelled"),
    }),
  },
};