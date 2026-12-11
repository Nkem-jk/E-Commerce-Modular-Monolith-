import Joi from "joi";

const orderIdParams = {
  params: Joi.object({
    orderId: Joi.number().integer().positive().required(),
  }),
};

export { orderIdParams };
