import Joi from "joi";

const orderIdParams = {
  params: Joi.object({
    id: Joi.number().integer().positive().required(),
  }),
};

export { orderIdParams };