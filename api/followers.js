const { getTwitchAccessToken } = require('../lib/twitch-oauth');
const { requestJson, requireCount } = require('../lib/api-utils');

const REQUIRED_ENV = [
  'YOUTUBE_API_KEY',
  'TWITCH_CLIENT_ID',
  'TWITCH_CLIENT_SECRET',
  'TWITCH_REDIRECT_URI',
  'UPSTASH_REDIS_REST_URL',
  'UPSTASH_REDIS_REST_TOKEN',
];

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
    const [youtube, twitch] = await Promise.all([
      getYouTubeFollowers(),
      getTwitchFollowers(),
    ]);

    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
    return res.status(200).json({
      total: youtube + twitch,
      platforms: { youtube, twitch },
      updatedAt: new Date().toISOString(),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unexpected error';
    console.error(`Follower update failed: ${message}`);
    return res.status(502).json({ error: 'upstream_unavailable' });
  }
};
