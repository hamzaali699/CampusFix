const localMax = 5 * 1024 * 1024;
const hostedTarget = 4000000;

export async function compressPhoto(file, maximumBytes) {
  if (file.size <= maximumBytes) return file;
  if (typeof createImageBitmap !== 'function') {
    throw new Error('This browser cannot prepare large photographs. Choose a smaller photograph.');
  }
  const image = await createImageBitmap(file).catch(() => {
    throw new Error('This photograph could not be opened. Choose another file.');
  });
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context || typeof canvas.toBlob !== 'function') {
      throw new Error('This browser cannot prepare large photographs. Choose a smaller photograph.');
    }
    let scale = Math.min(1, 2400 / Math.max(image.width, image.height));
    for (const quality of [0.88, 0.8, 0.72, 0.64]) {
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', quality));
      if (blob?.type === 'image/webp' && blob.size > 0 && blob.size <= maximumBytes) {
        return new File([blob], 'prepared-photo.webp', { type: blob.type });
      }
      scale *= 0.8;
    }
    throw new Error('This photograph could not be prepared within the upload limit. Choose a smaller file.');
  } finally {
    image.close();
  }
}

export async function preparePhoto(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
      !/\.(jpe?g|png|webp)$/i.test(file.name) || !file.size || file.size > localMax) {
    throw new Error('Choose a JPEG, PNG or WebP photograph no larger than 5 MB.');
  }
  if (file.size <= hostedTarget) return file;
  let maximumBytes;
  try {
    const response = await fetch('/api/upload-policy', { signal: AbortSignal.timeout(10000) });
    if (response.ok) maximumBytes = (await response.json()).data.maxImageBytes;
    if (!Number.isInteger(maximumBytes) || maximumBytes <= 0 || maximumBytes > localMax) throw new Error();
  } catch {
    throw new Error('Could not check the upload limit. Retry or choose a smaller photograph.');
  }
  return compressPhoto(file, maximumBytes);
}
