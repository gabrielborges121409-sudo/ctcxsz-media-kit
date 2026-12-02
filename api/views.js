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
const PERIOD_DAYS = 30;
const MAX_YOUTUBE_PLAYLIST_PAGES = 20;
const MAX_TWITCH_CLIP_PAGES = 10;

const summarizeViews = (views, platform) => {
  const totalViews = views.reduce((total, viewCount) => {
    const nextTotal = total + viewCount;
    if (!Number.isSafeInteger(nextTotal)) {
      throw new Error(`Invalid total returned by ${platform}`);
    }
    return nextTotal;
  }, 0);

  return { count: views.length, totalViews };
};

const getYouTubeViews = async since => {
  const channelParams = new URLSearchParams({
    part: 'contentDetails',
    forHandle: '@ctcxsz',
    key: process.env.YOUTUBE_API_KEY,
  });
  const channelData = await requestJson(
    `https://www.googleapis.com/youtube/v3/channels?${channelParams}`,
    'YouTube',
  );
  const uploadsPlaylistId = channelData.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;

  if (!uploadsPlaylistId) {
    throw new Error('YouTube uploads playlist was not found');
  }

  const videoIds = [];
  let pageToken;
  let foundOlderUpload = false;

  for (let page = 0; page < MAX_YOUTUBE_PLAYLIST_PAGES; page++) {
    const params = new URLSearchParams({
      part: 'contentDetails,status',
      playlistId: uploadsPlaylistId,
      maxResults: '50',
      key: process.env.YOUTUBE_API_KEY,
    });
    if (pageToken) params.set('pageToken', pageToken);

    const data = await requestJson(
      `https://www.googleapis.com/youtube/v3/playlistItems?${params}`,
      'YouTube',
    );
    if (!Array.isArray(data.items)) {
      throw new Error('Invalid uploads playlist returned by YouTube');
    }

    for (const item of data.items) {
      if (item.status?.privacyStatus !== 'public') continue;

      const videoId = item.contentDetails?.videoId;
      const publishedAt = item.contentDetails?.videoPublishedAt;
      if (!videoId || !publishedAt) continue;

      const publishedAtMs = Date.parse(publishedAt);
      if (Number.isNaN(publishedAtMs)) {
        throw new Error('Invalid upload date returned by YouTube');
      }
      if (publishedAtMs < since.getTime()) {
        foundOlderUpload = true;
        break;
      }

      videoIds.push(videoId);
    }

    pageToken = data.nextPageToken;
    if (foundOlderUpload || !pageToken) break;
  }

  if (pageToken && !foundOlderUpload) {
    throw new Error('YouTube upload scan limit reached');
  }

  const views = [];
  for (let index = 0; index < videoIds.length; index += 50) {
    const ids = videoIds.slice(index, index + 50);
    const params = new URLSearchParams({
      part: 'statistics',
      id: ids.join(','),
      key: process.env.YOUTUBE_API_KEY,
    });
    const data = await requestJson(
      `https://www.googleapis.com/youtube/v3/videos?${params}`,
      'YouTube',
    );
    if (!Array.isArray(data.items) || data.items.length !== ids.length) {
      throw new Error('YouTube returned incomplete view data');
    }

    for (const video of data.items) {
      views.push(requireCount(video.statistics?.viewCount, 'YouTube'));
    }
  }

  return summarizeViews(views, 'YouTube');
};

const getTwitchViews = async (since, now) => {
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

  const endedAt = new Date(Math.ceil(now.getTime() / 60000) * 60000);
  const params = new URLSearchParams({
    broadcaster_id: broadcasterId,
    started_at: since.toISOString(),
    ended_at: endedAt.toISOString(),
    first: '100',
  });
  const views = [];
  let cursor;

  for (let page = 0; page < MAX_TWITCH_CLIP_PAGES; page++) {
    if (cursor) params.set('after', cursor);

    const data = await requestJson(
      `https://api.twitch.tv/helix/clips?${params}`,
      'Twitch',
      { headers },
    );
    if (!Array.isArray(data.data)) {
      throw new Error('Invalid clips response returned by Twitch');
    }

    for (const clip of data.data) {
      const createdAt = Date.parse(clip.created_at);
      if (Number.isNaN(createdAt)) {
        throw new Error('Invalid clip date returned by Twitch');
      }
      if (createdAt < since.getTime() || createdAt > now.getTime()) continue;
      views.push(requireCount(clip.view_count, 'Twitch'));
    }

    cursor = data.pagination?.cursor;
    if (!cursor) break;
  }

  if (cursor) {
    throw new Error('Twitch clip scan limit reached');
  }

  return summarizeViews(views, 'Twitch');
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
    const now = new Date();
    const since = new Date(now.getTime() - PERIOD_DAYS * 24 * 60 * 60 * 1000);
    const [youtube, twitch] = await Promise.all([
      getYouTubeViews(since),
      getTwitchViews(since, now),
    ]);
    const contentCount = youtube.count + twitch.count;
    const totalViews = youtube.totalViews + twitch.totalViews;

    if (!Number.isSafeInteger(contentCount) || !Number.isSafeInteger(totalViews)) {
      throw new Error('Invalid combined views total');
    }

    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
    return res.status(200).json({
      averageViews: contentCount > 0 ? Math.round(totalViews / contentCount) : null,
      contentCount,
      platforms: {
        youtube: { videos: youtube.count, totalViews: youtube.totalViews },
        twitch: { clips: twitch.count, totalViews: twitch.totalViews },
      },
      periodDays: PERIOD_DAYS,
      updatedAt: new Date().toISOString(),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unexpected error';
    console.error(`View average update failed: ${message}`);
    return res.status(502).json({ error: 'upstream_unavailable' });
  }
};
