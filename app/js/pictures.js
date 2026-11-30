import {picture} from './storage.js';

// Adapted from Quiet Lines' photo import. Decode on the device, including HEIC where supported.
export function squareCrop(width, height) {
  const side = Math.min(width, height);
  return [(width - side) / 2, (height - side) / 2, side, side];
}

export async function readPicture(file) {
  const url = URL.createObjectURL(file);
  const img = new Image();
  const canvas = document.createElement('canvas');
  try {
    img.src = url;
    await img.decode();
    const crop = squareCrop(img.naturalWidth, img.naturalHeight);
    async function encode(size) {
      canvas.width = canvas.height = size;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fbf8f2';
      ctx.fillRect(0, 0, size, size);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, ...crop, 0, 0, size, size);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85));
      return blob.arrayBuffer();
    }
    return {small: await encode(256), large: await encode(1024), type: 'image/jpeg'};
  } catch {
    throw new Error('This picture could not be read.');
  } finally {
    canvas.width = canvas.height = 0;
    img.removeAttribute('src');
    URL.revokeObjectURL(url);
  }
}

// Store object URLs only for mounted images. A superseded screen may finish reading later.
export async function showPicture(box, id, size, signal) {
  const data = await picture(id);
  if (signal.aborted || !box.isConnected || !data) return;
  const img = new Image();
  img.alt = '';
  img.draggable = false;
  const url = URL.createObjectURL(new Blob([data[size]], {type: data.type}));
  const release = () => URL.revokeObjectURL(url);
  img.onload = img.onerror = () => {
    release();
    signal.removeEventListener('abort', release);
  };
  signal.addEventListener('abort', release, {once: true});
  img.src = url;
  box.replaceChildren(img);
}
