import type { CSSProperties } from 'react';
import { readerOf } from '../lib/fileKinds';
import type { IconSize } from '../lib/iconScale';
import { fileGroupOf, type FileGroupId } from '../lib/sidePanel';
import {
  ArchiveIcon,
  AudioIcon,
  BookOpenIcon,
  CodeIcon,
  FileDocIcon,
  GlobeBrowserIcon,
  ImageIcon,
  MonitorIcon,
  PdfIcon,
  SheetIcon,
  VideoIcon,
} from './Icons';

/** The drawing that stands for a kind of file, in lists and previews alike. */
export function FileGlyph({ item, size = 20 }: { item: { name: string; mime: string }; size?: IconSize }) {
  switch (readerOf(item)) {
    case 'book':
      return <BookOpenIcon size={size} />;
    case 'pdf':
      return <PdfIcon size={size} />;
    case 'audio':
      return <AudioIcon size={size} />;
    case 'video':
      return <VideoIcon size={size} />;
    case 'image':
      return <ImageIcon size={size} />;
    case 'sheet':
      return <SheetIcon size={size} />;
    case 'slides':
      return <MonitorIcon size={size} />;
    case 'web':
      return <GlobeBrowserIcon size={size} />;
    case 'json':
      return <CodeIcon size={size} />;
    case 'text':
      return /\.(txt|log)$/i.test(item.name) ? <FileDocIcon size={size} /> : <CodeIcon size={size} />;
    case 'docx':
    case 'markdown':
      return <FileDocIcon size={size} />;
    default:
      return fileGroupOf(item) === 'docs' ? <FileDocIcon size={size} /> : <ArchiveIcon size={size} />;
  }
}

/** The colour of each kind of file; checked for the three kinds of colour blindness. */
export const fileTint = (group: FileGroupId) => ({ '--file': `var(--file-${group})` }) as CSSProperties;
