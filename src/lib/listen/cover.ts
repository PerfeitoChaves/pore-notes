import { extractMediaId, getMediaRecord } from '../mediaStore';

/** The book's cover, small enough for a lock screen, as a data: URL; '' when there is none at hand. */
export async function smallCover(src: string, size = 400): Promise<string> {
  try {
    const id = extractMediaId(src);
    const record = id ? await getMediaRecord(id) : null;
    if (!record?.blob) return '';
    const image = await createImageBitmap(record.blob);
    const scale = Math.min(1, size / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
    image.close();
    return canvas.toDataURL('image/jpeg', 0.82);
  } catch {
    return '';
  }
}
