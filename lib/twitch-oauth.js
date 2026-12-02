const crypto = require('node:crypto');

const TOKEN_KEY = 'ctcxsz:twitch:oauth';
const REFRESH_LOCK_KEY = 'ctcxsz:twitch:oauth:refresh-lock';

const getRequiredEnv = name => {
  const value = process.env[name];
  if (!value) throw new Error(`Missing ${name}`);
  return value;
};

const redisCommand = async command => {
  let response;

  try {
    response = await fetch(getRequiredEnv('UPSTASH_REDIS_REST_URL'), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${getRequiredEnv('UPSTASH_REDIS_REST_TOKEN')}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(command),
    });
  } catch {
    throw new Error('Could not reach the Twitch token store');
  }

  if (!response.ok) throw new Error('Twitch token store request failed');

  const payload = await response.json();
  if (payload.error) throw new Error('Twitch token store command failed');
  return payload.result;
};

const readTokenState = async () => {
  const value = await redisCommand(['GET', TOKEN_KEY]);
  if (!value) return null;

  let state;
  try {
    state = JSON.parse(value);
  } catch {
    throw new Error('Stored Twitch token data is invalid');
  }

  if (
    typeof state.accessToken !== 'string' ||
    typeof state.refreshToken !== 'string' ||
    !Number.isSafeInteger(state.expiresAt)
  ) {
    throw new Error('Stored Twitch token data is incomplete');
  }

  return state;
};

const saveTokenResponse = async (tokenResponse, previousRefreshToken) => {
  const expiresIn = Number(tokenResponse.expires_in);
  const refreshToken = tokenResponse.refresh_token || previousRefreshToken;

  if (
    typeof tokenResponse.access_token !== 'string' ||
    typeof refreshToken !== 'string' ||
    !Number.isSafeInteger(expiresIn) ||
    expiresIn <= 0
  ) {
    throw new Error('Twitch returned incomplete token data');
  }

  const state = {
    accessToken: tokenResponse.access_token,
    refreshToken,
    expiresAt: Date.now() + expiresIn * 1000,
  };

  await redisCommand(['SET', TOKEN_KEY, JSON.stringify(state)]);
  return state;
};

const refreshToken = async previousState => {
  const body = new URLSearchParams({
    client_id: getRequiredEnv('TWITCH_CLIENT_ID'),
    client_secret: getRequiredEnv('TWITCH_CLIENT_SECRET'),
    grant_type: 'refresh_token',
    refresh_token: previousState.refreshToken,
  });

  let response;
  try {
    response = await fetch('https://id.twitch.tv/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
  } catch {
    throw new Error('Could not reach the Twitch token service');
  }

  if (!response.ok) throw new Error('Twitch token refresh failed');
  return saveTokenResponse(await response.json(), previousState.refreshToken);
};

const isUsable = state => state && state.expiresAt > Date.now() + 60000;
const wait = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

const getTwitchAccessToken = async () => {
  let state = await readTokenState();
  if (!state) throw new Error('Twitch has not been connected yet');
  if (isUsable(state)) return state.accessToken;

  const lockId = crypto.randomBytes(16).toString('hex');
  const lock = await redisCommand([
    'SET',
    REFRESH_LOCK_KEY,
    lockId,
    'NX',
    'EX',
    30,
  ]);

  if (lock !== 'OK') {
    for (let attempt = 0; attempt < 20; attempt++) {
      await wait(250);
      state = await readTokenState();
      if (isUsable(state)) return state.accessToken;
    }
    throw new Error('Twitch token refresh is still in progress');
  }

  state = await readTokenState();
  if (isUsable(state)) return state.accessToken;

  return (await refreshToken(state)).accessToken;
};

module.exports = {
  getTwitchAccessToken,
  saveTokenResponse,
};
