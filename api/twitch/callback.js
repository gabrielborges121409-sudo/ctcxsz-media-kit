const { saveTokenResponse } = require('../../lib/twitch-oauth');

const SETUP_COOKIE = 'ctcxsz_twitch_oauth_state';
const REQUIRED_ENV = [
  'TWITCH_CLIENT_ID',
  'TWITCH_CLIENT_SECRET',
  'TWITCH_REDIRECT_URI',
  'UPSTASH_REDIS_REST_URL',
  'UPSTASH_REDIS_REST_TOKEN',
];

const sendPage = (res, status, title, message) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
  );
  return res.status(status).send(`<!doctype html>
<html lang="pt-BR">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title></head>
<body style="font:16px system-ui,sans-serif;max-width:640px;margin:12vh auto;padding:24px;color:#e8eaf2;background:#090b12">
<h1>${title}</h1><p>${message}</p><a style="color:#00e5ff" href="/">Voltar ao site</a>
</body></html>`);
};

const getQueryValue = value => typeof value === 'string' ? value : '';

const readCookie = (req, name) => {
  const cookies = (req.headers.cookie || '').split(';');
  const entry = cookies.map(cookie => cookie.trim()).find(cookie => cookie.startsWith(`${name}=`));
  return entry ? entry.slice(name.length + 1) : '';
};

const requestJson = async (url, options) => {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error('Twitch authorization verification failed');
  return response.json();
};

module.exports = async (req, res) => {
  res.setHeader(
    'Set-Cookie',
    `${SETUP_COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/api/twitch/callback; Max-Age=0`,
  );

  const missing = REQUIRED_ENV.filter(name => !process.env[name]);
  if (missing.length) {
    return sendPage(res, 503, 'Configuração incompleta', 'Faltam configurações do OAuth ou do armazenamento seguro no Vercel.');
  }

  const queryError = getQueryValue(req.query.error);
  if (queryError) {
    return sendPage(res, 400, 'Autorização cancelada', 'A autorização da Twitch não foi concluída.');
  }

  const code = getQueryValue(req.query.code);
  const returnedState = getQueryValue(req.query.state);
  const cookieState = readCookie(req, SETUP_COOKIE);

  if (!code || !returnedState || returnedState !== cookieState) {
    return sendPage(res, 400, 'Não foi possível validar a autorização', 'Inicie novamente pelo endereço de configuração da Twitch.');
  }

  try {
    const tokenBody = new URLSearchParams({
      client_id: process.env.TWITCH_CLIENT_ID,
      client_secret: process.env.TWITCH_CLIENT_SECRET,
      code,
      grant_type: 'authorization_code',
      redirect_uri: process.env.TWITCH_REDIRECT_URI,
    });
    const tokenResponse = await requestJson('https://id.twitch.tv/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: tokenBody.toString(),
    });

    const validation = await requestJson('https://id.twitch.tv/oauth2/validate', {
      headers: { Authorization: `OAuth ${tokenResponse.access_token}` },
    });
    if (
      validation.client_id !== process.env.TWITCH_CLIENT_ID ||
      !Array.isArray(validation.scopes) ||
      !validation.scopes.includes('moderator:read:followers')
    ) {
      return sendPage(res, 403, 'Permissão necessária', 'Autorize o aplicativo com o escopo moderator:read:followers e tente novamente.');
    }

    const twitchHeaders = {
      'Client-Id': process.env.TWITCH_CLIENT_ID,
      Authorization: `Bearer ${tokenResponse.access_token}`,
    };
    const users = await requestJson(
      'https://api.twitch.tv/helix/users?login=ctcxsz',
      { headers: twitchHeaders },
    );
    const broadcasterId = users.data?.[0]?.id;
    if (!broadcasterId) throw new Error('Twitch channel not found');

    const followerUrl = new URL('https://api.twitch.tv/helix/channels/followers');
    followerUrl.searchParams.set('broadcaster_id', broadcasterId);
    const followers = await requestJson(followerUrl, { headers: twitchHeaders });
    if (!Number.isSafeInteger(followers.total) || followers.total < 0) {
      throw new Error('Twitch follower count was invalid');
    }

    await saveTokenResponse(tokenResponse);
    return sendPage(res, 200, 'Twitch conectada', 'A autorização foi concluída e os tokens estão armazenados com segurança. A contagem será atualizada pelo site.');
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unexpected error';
    console.error(`Twitch OAuth setup failed: ${message}`);
    return sendPage(res, 502, 'Não foi possível conectar a Twitch', 'Confira se sua conta é moderadora do canal e se as configurações do Vercel estão corretas. Depois, tente novamente.');
  }
};
