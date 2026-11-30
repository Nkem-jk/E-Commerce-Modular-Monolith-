const Joi = require("joi");

const orderIdParams = {
  params: Joi.object({
    orderId: Joi.number().integer().positive().required(),
  }),
};

module.exports = { orderIdParams };
