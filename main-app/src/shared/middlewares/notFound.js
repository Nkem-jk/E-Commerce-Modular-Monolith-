import AppError from "../utils/AppError.js";

function notFoundHandler(req, _res, next) {
  next(new AppError(`Route ${req.method} ${req.originalUrl} not found`, 404))
}

export default notFoundHandler;

