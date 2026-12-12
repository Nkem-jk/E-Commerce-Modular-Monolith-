import v1Module from "./routes/v1.js";
import express from "express";
import helmet from "helmet";
import morgan from "morgan";
import swaggerUi from "swagger-ui-express";
import swaggerSpec from "./shared/config/swagger.js";
import notFound from "./shared/middlewares/notFound.js";
import errorHandler from "./shared/middlewares/errorHandler.js";

const app = express();

app.use(helmet());
app.use(express.json({ limit: '100kb' }));

if (process.env.NODE_ENV !== 'test') app.use(morgan('dev'));

app.get('/health', (_req, res) => res.json({ status: 'ok' }));

app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));
app.get('/api-docs.json', (_req, res) => res.json(swaggerSpec));

app.use('/api/v1', v1Module);

app.use(notFound);
app.use(errorHandler);

export default app;
