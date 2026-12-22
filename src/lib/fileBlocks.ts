import {
  createAttachmentBlock,
  createAudioBlock,
  createGifBlock,
  createImageBlock,
  createVideoBlock,
  type EditorBlock,
} from './blocks';
import { detectDroppedFileKind, formatFileSize, saveMediaFile } from './mediaStore';

/**
 * Persists a dropped or pasted File into IndexedDB and builds the corresponding EditorBlock.
 * Any format has one; only books do not, because they go to the shelf.
 */
export async function fileToEditorBlock(
  file: File,
  ownerNoteId?: string,
): Promise<EditorBlock | null> {
  const kind = detectDroppedFileKind(file);
  if (kind === 'other') return null;

  const meta = await saveMediaFile(file, undefined, ownerNoteId);
  const src = `media:${meta.id}`;
  const sizeLabel = formatFileSize(meta.size);
  const cleanTitle = file.name.replace(/\.[^.]+$/, '') || file.name;

  switch (kind) {
    case 'gif':
      return createGifBlock(src, cleanTitle, 'md', 'left');
    case 'image':
      return createImageBlock(src, cleanTitle, 'md', 'left');
    case 'audio':
      return createAudioBlock(src, file.name, sizeLabel);
    case 'video':
      return createVideoBlock(src, cleanTitle, 'md');
    case 'pdf':
    case 'docx':
    case 'excel':
    case 'md':
    case 'file':
      return createAttachmentBlock(kind, src, file.name, sizeLabel);
  }
}
