'use strict';
/**
 * Vercel serverless entry point.
 *
 * vercel.json rewrites every request to this function, and the Express
 * app exported by server.js is used directly as the request handler.
 * server.js only starts a listener when it is run directly
 * (`npm start`), so local development is unchanged.
 */
module.exports = require('../server');
