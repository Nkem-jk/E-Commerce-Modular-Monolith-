import v1Module from "./routes/v1.js";
import swaggerUi from "swagger-ui-express";
import swaggerSpec from "./shared/config/swagger.js";

import express from "express";
import helmet from "helmet";
import basicAuth from "./shared/middlewares/basicAuth.js";
import { createBullBoardRouter, BULL_BOARD_PATH } from "./shared/queue/bullBoard.js";
import cors from "cors";
import morgan from "morgan";
import notFound from "./shared/middlewares/notFound.js";
import errorHandler from "./shared/middlewares/errorHandler.js";

const app = express();

const defaultHelmet = helmet();
// Disable Helmet for the Bull-Board route, since its inline UI assets clash with Helmet's default CSP
app.use((req, res, next) =>
  req.path.startsWith(BULL_BOARD_PATH) ? next() : defaultHelmet(req, res, next),
);
app.use(cors());
// Keep the raw body so the Paystack webhook can verify its HMAC signature
app.use(
  express.json({
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    },
  }),
);

if (process.env.NODE_ENV !== 'test') app.use(morgan('dev'));

app.get('/health', (_req, res) => res.json({ status: 'ok' }));

app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));
app.get('/api-docs.json', (req, res) => res.json(swaggerSpec)); // raw spec, importable into Postman

const bullBoardUser = process.env.BULL_BOARD_USER;
const bullBoardPassword = process.env.BULL_BOARD_PASSWORD;

if (bullBoardUser && bullBoardPassword) {
  app.use(
    BULL_BOARD_PATH,
    // Bull-Board's inline UI assets clash with Helmet's default CSP, so we disable it for this route
    helmet({ contentSecurityPolicy: false }),
    basicAuth({ user: bullBoardUser, password: bullBoardPassword }),
    createBullBoardRouter(),
  );
} else if (process.env.NODE_ENV !== 'test') {
  console.warn(
    '[bull-board] BULL_BOARD_USER / BULL_BOARD_PASSWORD not set - queue dashboard disabled. Set these environment variables to enable the dashboard.'
  );
}

app.use('/api/v1', v1Module);

app.use(notFound);

app.use(errorHandler);

export default app;