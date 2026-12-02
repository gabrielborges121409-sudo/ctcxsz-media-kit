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

module.exports = { requestJson, requireCount };
