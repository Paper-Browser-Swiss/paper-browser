async function loadIcon(source) {
  const [header, encoded] = source.split(',');
  try {
    const bytes = Uint8Array.fromBase64(encoded);
    return await createImageBitmap(new Blob([bytes], { type: header.slice(5, -7) }));
  } catch {
    const image = new Image();
    const loaded = new Promise((resolve, reject) => {
      image.onload = () => resolve(image);
      image.onerror = reject;
    });
    image.src = source;
    return loaded;
  }
}

window.normalizeFavicon = async (source, size) => {
  let image;
  try {
    image = await loadIcon(source);
    const width = image.naturalWidth || image.width;
    const height = image.naturalHeight || image.height;
    if (!width || !height || width > 1024 || height > 1024) return null;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const context = canvas.getContext('2d');
    const scale = size / Math.max(width, height);
    const x = (size - width * scale) / 2;
    const y = (size - height * scale) / 2;
    context.drawImage(image, x, y, width * scale, height * scale);
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  } finally {
    image?.close?.();
  }
};

window.exportImage = async (source, jpeg) => {
  const image = await loadIcon(source);
  try {
    const width = image.naturalWidth || image.width;
    const height = image.naturalHeight || image.height;
    if (!width || !height || width * height > 32_000_000) return null;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (jpeg) {
      context.fillStyle = '#fff';
      context.fillRect(0, 0, width, height);
    }
    context.drawImage(image, 0, 0, width, height);
    return canvas.toDataURL(jpeg ? 'image/jpeg' : 'image/png', .94);
  } finally { image.close?.(); }
};

window.normalizeWallpaper = async (source, maxSide) => {
  let image;
  try {
    const [header, encoded] = source.split(',');
    const blob = new Blob([Uint8Array.fromBase64(encoded)], { type: header.slice(5, -7) });
    image = await createImageBitmap(blob);
    const { width, height } = image;
    if (width * height > 50_000_000) return null;
    const scale = Math.min(1, maxSide / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext('2d');
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/webp', 0.9);
  } catch {
    return null;
  } finally {
    image?.close();
  }
};
