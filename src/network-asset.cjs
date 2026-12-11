const https = require('node:https');

function fetchAsset(url, { allowed, limit, redirects = 4, signal, idleTimeout = 35_000, onProgress, onChunk }) {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || !allowed.has(parsed.hostname)) {
    return Promise.reject(new Error('The download host is outside the trusted source.'));
  }
  return new Promise((resolve, reject) => {
    const request = https.get(parsed, { timeout: idleTimeout, signal, headers: { 'User-Agent': 'Paper Browser' } }, async (response) => {
      try {
        if ([301, 302, 303, 307, 308].includes(response.statusCode) && response.headers.location && redirects > 0) {
          response.resume();
          return resolve(fetchAsset(new URL(response.headers.location, parsed), {
            allowed, limit, redirects: redirects - 1, signal, idleTimeout, onProgress, onChunk,
          }));
        }
        if (response.statusCode !== 200) {
          response.resume();
          throw Object.assign(new Error('Download returned HTTP ' + response.statusCode), { status: response.statusCode });
        }
        const chunks = [];
        let length = 0;
        for await (const chunk of response) {
          length += chunk.length;
          if (length > limit) throw new Error('Download exceeded its size limit.');
          if (onChunk) await onChunk(chunk);
          else chunks.push(chunk);
          onProgress?.(length);
        }
        resolve(onChunk ? length : Buffer.concat(chunks, length));
      } catch (error) { reject(error); }
    });
    request.on('timeout', () => request.destroy(new Error('Download timed out.')));
    request.on('error', reject);
  });
}

module.exports = { fetchAsset };
