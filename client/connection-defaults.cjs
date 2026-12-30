const { serverOrigin } = require('./invites.cjs');
const DEFAULT_SERVER = 'https://jump-scare-together.onrender.com';
function defaultServer() { return serverOrigin(process.env.NIGHTSHIFT_SERVER_URL || DEFAULT_SERVER); }
module.exports = { DEFAULT_SERVER, defaultServer };
