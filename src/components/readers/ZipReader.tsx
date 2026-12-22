import { useMemo, useState, type ReactNode } from 'react';
import type { ReadableFile } from '../../lib/fileKinds';
import { formatFileSize } from '../../lib/mediaStore';
import { fileGroupOf } from '../../lib/sidePanel';
import { listZip, readZipEntry, zipTree, type ZipEntry, type ZipFolder } from '../../lib/zipFile';
import { FileGlyph, fileTint } from '../FileGlyph';
import { ArrowLeftIcon, ChevronRightIcon, FolderIcon, LockIcon } from '../Icons';
import { useFile } from './useFile';

/** Rows of one folder drawn before asking for the rest. */
const STEP = 200;

/** The files of a ZIP, as folders. One opens right here, without unpacking the others. */
export function ZipReader({ file, children }: { file: ReadableFile; children: (inside: ReadableFile) => ReactNode }) {
  const read = useFile(file, async (blob) => {
    const entries = await listZip(blob);
    return { blob, entries, tree: zipTree(entries) };
  });
  const [open, setOpen] = useState<ZipEntry | null>(null);
  const zip = read.status === 'ready' ? read.value : null;
  const inside = useMemo<ReadableFile | null>(
    () =>
      zip && open
        ? {
            key: `${file.key}!${open.path}`,
            name: open.path.split('/').pop() ?? open.path,
            mime: '',
            size: open.size,
            load: () => readZipEntry(zip.blob, open),
          }
        : null,
    [file.key, open, zip],
  );

  if (!zip) {
    return (
      <div className="reader reader--message" role="status">
        {read.status === 'broken' ? <p>{read.why}</p> : 'Abrindo…'}
      </div>
    );
  }
  if (inside && open) {
    return (
      <div className="reader zip-open">
        <button type="button" className="zip-back" data-no-press="" onClick={() => setOpen(null)}>
          <ArrowLeftIcon size={14} />
          <span>{file.name}</span>
          <ChevronRightIcon size={12} />
          <strong>{inside.name}</strong>
        </button>
        <div className="zip-inside">{children(inside)}</div>
      </div>
    );
  }
  const total = zip.entries.reduce((sum, entry) => sum + entry.size, 0);
  // A ZIP is often one folder with everything in it.
  const only = zip.tree.files.length === 0 && zip.tree.folders.length === 1;
  return (
    <div className="reader">
      <div className="reader-bar">
        <span className="reader-count">
          {zip.entries.length === 1 ? '1 arquivo' : `${zip.entries.length.toLocaleString('pt-BR')} arquivos`} ·{' '}
          {formatFileSize(total)} fora do ZIP
        </span>
      </div>
      <div className="reader-body zip-list">
        {zip.entries.length === 0 ? <p className="reader-note">Este ZIP está vazio.</p> : <Folder folder={zip.tree} open={only} onOpen={setOpen} />}
      </div>
    </div>
  );
}

function Folder({ folder, open, onOpen }: { folder: ZipFolder; open: boolean; onOpen: (entry: ZipEntry) => void }) {
  const [shown, setShown] = useState(STEP);
  return (
    <ul>
      {folder.folders.map((sub) => (
        <SubFolder key={sub.path} folder={sub} startOpen={open} onOpen={onOpen} />
      ))}
      {folder.files.slice(0, shown).map((entry) => {
        const name = entry.path.slice(entry.path.lastIndexOf('/') + 1);
        const like = { name, mime: '' };
        return (
          <li key={entry.path}>
            <button type="button" className="zip-row" data-no-press="" disabled={entry.locked} onClick={() => onOpen(entry)}>
              <span className="zip-glyph" style={fileTint(fileGroupOf(like))}>
                <FileGlyph item={like} size={16} />
              </span>
              <span className="zip-name">{name}</span>
              {entry.locked && <LockIcon size={12} />}
              <span className="zip-size">{formatFileSize(entry.size)}</span>
            </button>
          </li>
        );
      })}
      {folder.files.length > shown && (
        <li>
          <button type="button" className="json-more" onClick={() => setShown((n) => n + STEP)}>
            Mostrar mais {Math.min(STEP, folder.files.length - shown)}
          </button>
        </li>
      )}
    </ul>
  );
}

function SubFolder({ folder, startOpen, onOpen }: { folder: ZipFolder; startOpen: boolean; onOpen: (entry: ZipEntry) => void }) {
  const [open, setOpen] = useState(startOpen);
  return (
    <li>
      <button type="button" className="zip-row" data-no-press="" aria-expanded={open} onClick={() => setOpen((was) => !was)}>
        <span className="zip-glyph zip-glyph--folder">
          <FolderIcon size={16} />
        </span>
        <span className="zip-name">{folder.name}</span>
        <ChevronRightIcon size={12} className="zip-turn" />
      </button>
      {open && <Folder folder={folder} open={folder.files.length === 0 && folder.folders.length === 1} onOpen={onOpen} />}
    </li>
  );
}
