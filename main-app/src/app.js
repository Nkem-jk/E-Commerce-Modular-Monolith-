const swaggerUi = require('swagger-ui-express');
const swaggerSpec = require('./shared/config/swagger');

const express = require('express');
const helmet = require('helmet');
const basicAuth = require('./shared/middlewares/basicAuth');
const { createBullBoardRouter, BULL_BOARD_PATH } = require('./shared/queue/bullBoard');
const cors = require('cors');
const morgan = require('morgan');
const notFound = require('./shared/middlewares/notFound');
const errorHandler = require('./shared/middlewares/errorHandler');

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

app.use('/api/v1', require('./routes/v1'));

app.use(notFound);

app.use(errorHandler);

module.exports = app;