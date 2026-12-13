const fs = require('node:fs/promises');
const path = require('node:path');
const { dialog } = require('electron');
const { ImageDecoder } = require('./image-decoder.cjs');
const { iconType } = require('./favicon-data.cjs');
const { webURL } = require('./urls.cjs');

const limit = 32 * 1024 * 1024;
const formats = { png: 'image/png', jpg: 'image/jpeg' };

function imageActions({ mediaType, srcURL, hasImageContents }) {
  if (mediaType === 'canvas') return { canvas: true, convert: true };
  if (mediaType !== 'image' || !srcURL || hasImageContents === false) return;
  const url = URL.parse(srcURL);
  if (!webURL(srcURL) && url?.protocol !== 'blob:' && !/^data:image\//i.test(srcURL)) return;
  const standard = /^data:image\/(?:png|jpe?g)[;,]/i.test(srcURL) || /\.jpe?g$|\.png$/i.test(url?.pathname);
  return { url: srcURL, convert: !standard };
}

function exportName(url, format) {
  const pathname = webURL(url)?.pathname;
  const base = pathname && path.posix.parse(pathname).name.replace(/[^a-z0-9 _-]/gi, '_').trim().slice(0, 90);
  return (base && !/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(base) ? base : 'image') + '.' + format;
}

async function imageData(page, url, dangerous) {
  // Blob URLs belong to the document. A main-process request can't see its blob registry.
  if (url.startsWith('blob:')) {
    const data = await page.executeJavaScriptInIsolatedWorld(1001, [{ code: `(async () => {
      const response = await fetch(${JSON.stringify(url)}, { signal: AbortSignal.timeout(15000) });
      if (!response.ok || Number(response.headers.get('content-length')) > ${limit}) return;
      const blob = await response.blob();
      if (blob.size <= ${limit}) return { bytes: await blob.arrayBuffer(), type: blob.type };
    })()` }]);
    if (!data) throw new Error('Unavailable image');
    const bytes = Buffer.from(data.bytes);
    return { bytes, type: iconType(bytes, data.type) };
  }
  if (webURL(url) && dangerous(url)) throw new Error('Blocked image');
  const embedded = /^data:image\//i.test(url);
  if (embedded && url.length > 3 * limit) throw new Error('Image too large');
  const response = embedded ? await fetch(url) : await page.session.fetch(url, {
    credentials: URL.parse(url).origin === URL.parse(page.getURL())?.origin ? 'include' : 'omit',
    redirect: 'error', signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok || !response.body || Number(response.headers.get('content-length')) > limit) {
    await response.body?.cancel();
    throw new Error('Unavailable image');
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > limit) throw new Error('Image too large');
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks);
  const type = iconType(bytes, response.headers.get('content-type')) ||
    (bytes.toString('ascii', 0, 2) === 'BM' ? 'image/bmp' : null);
  return { bytes, type };
}

async function renderImage({ page, source, format = 'png', x, y, decoderPreferences, dangerous }) {
  const mime = formats[format];
  let result;
  if (source.canvas) {
    // Use an isolated world so a page cannot supply code to the export routine.
    const zoom = page.getZoomFactor();
    result = await page.executeJavaScriptInIsolatedWorld(1001, [{ code: `(() => {
      const image = document.elementFromPoint(${Math.round(x / zoom)}, ${Math.round(y / zoom)});
      if (!(image instanceof HTMLCanvasElement) || image.width * image.height > 32000000) return;
      if ('${format}' === 'png') return image.toDataURL();
      const copy = document.createElement('canvas');
      copy.width = image.width; copy.height = image.height;
      const ctx = copy.getContext('2d');
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, copy.width, copy.height);
      ctx.drawImage(image, 0, 0);
      return copy.toDataURL('image/jpeg', .94);
    })()` }]);
  } else {
    const data = await imageData(page, source.url, dangerous);
    const decoder = new ImageDecoder(decoderPreferences);
    try { result = await decoder.normalize(data, 'exportImage', format === 'jpg' ? 1 : 0, 15000); }
    finally { decoder.dispose(); }
  }
  const prefix = 'data:' + mime + ';base64,';
  if (!result?.startsWith(prefix)) throw new Error('Invalid export');
  return Buffer.from(result.slice(prefix.length), 'base64');
}

async function saveImage(options) {
  const { window, page, source, format = 'png' } = options;
  if (!options.format && !source.canvas) {
    page.downloadURL(source.url);
    return;
  }
  const bytes = await renderImage(options);
  if (window.isDestroyed() || page.isDestroyed()) return;
  const saveOptions = { defaultPath: exportName(source.url, format), filters: [{ name: format.toUpperCase(), extensions: [format] }] };
  const { filePath, canceled } = await dialog.showSaveDialog(window, saveOptions);
  if (canceled || !filePath) return;
  await fs.writeFile(filePath, bytes);
  return true;
}

module.exports = { imageActions, renderImage, saveImage };
