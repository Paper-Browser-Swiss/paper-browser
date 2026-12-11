const fs = require('node:fs/promises');
const { randomUUID } = require('node:crypto');
const { iconType } = require('./favicon-data.cjs');
const { ImageDecoder } = require('./image-decoder.cjs');

const maxBytes = 20 * 1024 * 1024;
const types = new Set(['image/png', 'image/jpeg', 'image/webp']);
const dataPrefix = 'data:image/webp;base64,';

async function readImage(file) {
  const handle = await fs.open(file, 'r');
  try {
    const info = await handle.stat();
    if (!info.isFile() || !info.size || info.size > maxBytes) throw new Error('Choose an image up to 20 MB.');
    const buffer = Buffer.alloc(info.size);
    const { bytesRead } = await handle.read(buffer);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

function validWallpaper(bytes) {
  return bytes.length >= 16 && iconType(bytes) === 'image/webp' && bytes.readUInt32LE(4) + 8 === bytes.length;
}

class Wallpaper {
  constructor(file, decoderPreferences) {
    this.file = file;
    this.decoderPreferences = decoderPreferences;
  }

  async load() {
    const bytes = await readImage(this.file).catch(() => null);
    if (bytes && validWallpaper(bytes)) this.#use(bytes);
  }

  async import(source) {
    const bytes = await readImage(source).catch((error) => {
      if (error.code) throw new Error('Paper couldn’t read this image.');
      throw error;
    });
    const type = iconType(bytes);
    if (!types.has(type)) throw new Error('Choose a PNG, JPEG, or WebP image.');
    const decoder = new ImageDecoder(this.decoderPreferences);
    const data = await decoder.normalize({ bytes, type }, 'normalizeWallpaper', 3840, 10_000)
      .catch(() => null).finally(() => decoder.dispose());
    const image = data?.startsWith(dataPrefix) && Buffer.from(data.slice(dataPrefix.length), 'base64');
    if (!image || image.length > maxBytes || !validWallpaper(image)) throw new Error('Paper couldn’t open this image.');
    const temporary = this.file + '.' + randomUUID() + '.tmp';
    try {
      await fs.writeFile(temporary, image, { flag: 'wx', mode: 0o600 });
      await fs.rename(temporary, this.file);
    } catch {
      throw new Error('Paper couldn’t save the wallpaper.');
    } finally {
      await fs.rm(temporary, { force: true }).catch(() => {});
    }
    this.#use(image);
  }

  async reset() {
    try { await fs.rm(this.file, { force: true }); }
    catch { throw new Error('Paper couldn’t remove the wallpaper.'); }
    this.bytes = undefined;
    this.url = undefined;
  }

  allows(url, resourceType) {
    return resourceType === 'image' && Boolean(this.url && this.url === url);
  }

  response({ url, method }) {
    if (method !== 'GET' || url !== this.url || !this.bytes) return new Response(null, { status: 404 });
    return new Response(this.bytes, { headers: { 'Content-Type': 'image/webp', 'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff' } });
  }

  #use(bytes) {
    this.bytes = bytes;
    this.url = 'paper://settings/assets/wallpaper-' + randomUUID() + '.webp';
  }
}

module.exports = { Wallpaper };
