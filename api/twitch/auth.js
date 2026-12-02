const crypto = require('node:crypto');

const SETUP_COOKIE = 'ctcxsz_twitch_oauth_state';

const sameSecret = (provided, expected) => {
  if (typeof provided !== 'string' || typeof expected !== 'string') return false;
  const providedBuffer = Buffer.from(provided);
  const expectedBuffer = Buffer.from(expected);
  return providedBuffer.length === expectedBuffer.length &&
    crypto.timingSafeEqual(providedBuffer, expectedBuffer);
};

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'method_not_allowed' });
  }

  const required = ['TWITCH_CLIENT_ID', 'TWITCH_REDIRECT_URI', 'TWITCH_SETUP_SECRET'];
  const missing = required.filter(name => !process.env[name]);
  if (missing.length) {
    return res.status(503).json({ error: 'missing_configuration', missing });
  }

  const authorization = req.headers.authorization || '';
  const providedSecret = authorization.startsWith('Bearer ')
    ? authorization.slice('Bearer '.length)
    : '';

  if (!sameSecret(providedSecret, process.env.TWITCH_SETUP_SECRET)) {
    return res.status(401).json({ error: 'unauthorized' });
  }

  const state = crypto.randomBytes(32).toString('hex');
  const authorizeUrl = new URL('https://id.twitch.tv/oauth2/authorize');
  authorizeUrl.search = new URLSearchParams({
    client_id: process.env.TWITCH_CLIENT_ID,
    force_verify: 'true',
    redirect_uri: process.env.TWITCH_REDIRECT_URI,
    response_type: 'code',
    scope: 'moderator:read:followers',
    state,
  }).toString();

  res.setHeader(
    'Set-Cookie',
    `${SETUP_COOKIE}=${state}; HttpOnly; Secure; SameSite=Lax; Path=/api/twitch/callback; Max-Age=600`,
  );
  return res.status(200).json({ authorizeUrl: authorizeUrl.toString() });
};
