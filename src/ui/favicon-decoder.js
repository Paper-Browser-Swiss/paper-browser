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
