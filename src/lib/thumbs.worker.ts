/**
 * Shrinks photos away from the screen's own thread. createImageBitmap decodes
 * elsewhere, but it scales the result where it was called, which is some
 * 100 ms per photo on a phone: enough to stop a scroll.
 */
const scope = self as unknown as {
  onmessage: ((e: MessageEvent<{ id: string; blob: Blob; width: number; height: number }>) => void) | null;
  postMessage(message: { id: string; thumb: Blob | null }): void;
};

scope.onmessage = async (event) => {
  if (event.origin && event.origin !== self.location.origin) return;
  const { id, blob, width, height } = event.data;
  let thumb: Blob | null = null;
  try {
    const bitmap = await createImageBitmap(blob, { resizeWidth: width, resizeHeight: height, resizeQuality: 'medium' });
    const canvas = new OffscreenCanvas(width, height);
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
    bitmap.close();
    // WebP keeps transparency, which a PNG may have.
    thumb = await canvas.convertToBlob({ type: 'image/webp', quality: 0.82 });
  } catch {
    // Not a picture this device can read: the list shows the file itself.
  }
  scope.postMessage({ id, thumb });
};

export {};
