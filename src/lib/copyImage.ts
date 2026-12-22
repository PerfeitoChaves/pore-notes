import { getMediaBlobUrl, extractMediaId } from './mediaStore';

/** Whether this device can put a picture on the clipboard. */
export const canCopyImage = () =>
  typeof ClipboardItem !== 'undefined' && Boolean(navigator.clipboard?.write);

/** Copies a stored picture. The clipboard only takes PNG, whatever the file is. */
export async function copyImage(src: string): Promise<void> {
  const id = extractMediaId(src);
  const url = id ? await getMediaBlobUrl(id) : src;
  if (!url) throw new Error('Imagem indisponível.');
  const img = new Image();
  img.src = url;
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  canvas.getContext('2d')?.drawImage(img, 0, 0);
  const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!png) throw new Error('Imagem indisponível.');
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
}
