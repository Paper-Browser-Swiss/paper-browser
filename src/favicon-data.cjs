const PNG_HEADER = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const PNG_PREFIX = 'data:image/png;base64,';
const MAX_ICON_BYTES = 256 * 1024;
const ICON_SIZE = 32;

function isFavicon(value) {
  if (typeof value !== 'string' || value.length > 8192 || !value.startsWith(PNG_PREFIX) ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(value.slice(PNG_PREFIX.length))) return false;
  const header = Buffer.from(value.slice(PNG_PREFIX.length, PNG_PREFIX.length + 32), 'base64');
  return header.length === 24 && header.subarray(0, 8).equals(PNG_HEADER) &&
    header.toString('ascii', 12, 16) === 'IHDR' &&
    header.readUInt32BE(16) === ICON_SIZE && header.readUInt32BE(20) === ICON_SIZE;
}

function iconType(bytes, declared) {
  const mime = declared?.split(';')[0].trim().toLowerCase();
  if (['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif', 'image/svg+xml',
    'image/x-icon', 'image/vnd.microsoft.icon', 'image/ico'].includes(mime)) return mime;
  if (bytes.subarray(0, 8).equals(PNG_HEADER)) return 'image/png';
  if (bytes.length >= 4 && bytes.readUInt32LE(0) === 0x00010000) return 'image/x-icon';
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg';
  if (/^GIF8[79]a/.test(bytes.toString('ascii', 0, 6))) return 'image/gif';
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (/^\s*(?:(?:<\?xml[\s\S]*?\?>|<!--[\s\S]*?-->)\s*)*<svg[\s>]/i.test(bytes.toString('utf8', 0, 256))) {
    return 'image/svg+xml';
  }
  return null;
}

module.exports = { isFavicon, iconType, MAX_ICON_BYTES, ICON_SIZE };
