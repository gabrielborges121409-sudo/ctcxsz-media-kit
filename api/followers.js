const { getTwitchAccessToken } = require('../lib/twitch-oauth');

const REQUIRED_ENV = [
  'YOUTUBE_API_KEY',
  'TWITCH_CLIENT_ID',
  'TWITCH_CLIENT_SECRET',
  'TWITCH_REDIRECT_URI',
  'X_API_BEARER_TOKEN',
  'UPSTASH_REDIS_REST_URL',
  'UPSTASH_REDIS_REST_TOKEN',
];

const requestJson = async (url, platform, options = {}) => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);

  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`${platform} API returned HTTP ${response.status}`);
    }

    return await response.json();
  } catch (error) {
    if (error instanceof Error && error.message.startsWith(`${platform} API`)) {
      throw error;
    }
    if (error && error.name === 'AbortError') {
      throw new Error(`${platform} API timed out`);
    }
    throw new Error(`Failed to query ${platform} API`);
  } finally {
    clearTimeout(timeout);
  }
};

const requireCount = (value, platform) => {
  const count = typeof value === 'number'
    ? value
    : typeof value === 'string' && value.trim()
      ? Number(value)
      : NaN;
  if (!Number.isSafeInteger(count) || count < 0) {
    throw new Error(`Invalid count returned by ${platform}`);
  }
  return count;
};

const getYouTubeFollowers = async () => {
  const params = new URLSearchParams({
    part: 'statistics',
    forHandle: '@ctcxsz',
    key: process.env.YOUTUBE_API_KEY,
  });
  const data = await requestJson(
    `https://www.googleapis.com/youtube/v3/channels?${params}`,
    'YouTube',
  );
  return requireCount(data.items?.[0]?.statistics?.subscriberCount, 'YouTube');
};

const getTwitchFollowers = async () => {
  const accessToken = await getTwitchAccessToken();
  const headers = {
    'Client-Id': process.env.TWITCH_CLIENT_ID,
    Authorization: `Bearer ${accessToken}`,
  };
  const users = await requestJson(
    'https://api.twitch.tv/helix/users?login=ctcxsz',
    'Twitch',
    { headers },
  );
  const broadcasterId = users.data?.[0]?.id;

  if (!broadcasterId) {
    throw new Error('Twitch channel ctcxsz was not found');
  }

  const params = new URLSearchParams({ broadcaster_id: broadcasterId });
  const followers = await requestJson(
    `https://api.twitch.tv/helix/channels/followers?${params}`,
    'Twitch',
    { headers },
  );
  return requireCount(followers.total, 'Twitch');
};

const getXFollowers = async () => {
  const url = new URL('https://api.x.com/2/users/by/username/Ctcxszzz');
  url.searchParams.set('user.fields', 'public_metrics');

  const data = await requestJson(url, 'X', {
    headers: {
      Authorization: `Bearer ${process.env.X_API_BEARER_TOKEN}`,
    },
  });
  return requireCount(data.data?.public_metrics?.followers_count, 'X');
};

module.exports = async (req, res) => {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'method_not_allowed' });
  }

  const missing = REQUIRED_ENV.filter(name => !process.env[name]);
  if (missing.length > 0) {
    return res.status(503).json({
      error: 'missing_configuration',
      missing,
    });
  }

  try {
    const [youtube, twitch, x] = await Promise.all([
      getYouTubeFollowers(),
      getTwitchFollowers(),
      getXFollowers(),
    ]);

    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
    return res.status(200).json({
      total: youtube + twitch + x,
      platforms: { youtube, twitch, x },
      updatedAt: new Date().toISOString(),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unexpected error';
    console.error(`Follower update failed: ${message}`);
    return res.status(502).json({ error: 'upstream_unavailable' });
  }
};
