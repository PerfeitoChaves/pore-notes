import { useRef, type ReactNode } from 'react';
import { readerOf } from '../lib/fileKinds';
import { peekOf, type FilePeek } from '../lib/filePeek';
import { readMailFile } from '../lib/googleMail';
import { mailWhen, type Mail, type MailFile } from '../lib/mailList';
import { formatFileSize } from '../lib/mediaStore';
import { OnDemand, useOnDemand } from '../lib/onDemand';
import { fileGroupOf } from '../lib/sidePanel';
import { FileGlyph, fileTint } from './FileGlyph';
import { FilePeekView } from './FilePeekView';
import type { ViewedFile } from './MediaViewer';

/** How a file is known by the rest of the app. A type that says nothing is left for the name to tell. */
const kindOf = ({ name, type }: MailFile) => ({ name, mime: type === 'application/octet-stream' ? '' : type });
const tintOf = (file: MailFile) => fileTint(fileGroupOf(kindOf(file)));
const isPicture = (file: MailFile) => readerOf(kindOf(file)) === 'image';

/** As the viewer takes it. It is only fetched when its turn comes. */
export function viewedFile(file: MailFile, at: number): ViewedFile {
  const { key, size } = file;
  const kind = kindOf(file);
  return {
    ...kind,
    id: key,
    src: '',
    kind: isPicture(file) ? 'image' : 'document',
    size,
    createdAt: at,
    encrypted: false,
    referencedByNotes: [],
    referencedInSnapshots: false,
    isOrphan: false,
    file: { ...kind, key, size, load: () => readMailFile(file), offline: true },
  };
}

/* ───────────────────────── in a line of the list ───────────────────────── */

/** The others are behind a number. */
const CHIPS = 2;

export function MailChips({ mail: { subject, files }, onLook }: { mail: Mail; onLook: (index: number) => void }) {
  const more = files.length - CHIPS;
  return (
    <ul className="mail-chips" aria-label={`Anexos de ${subject}`}>
      {files.slice(0, CHIPS).map((file, i) => (
        <li key={file.key} style={tintOf(file)}>
          <button type="button" className="mail-chip" aria-label={`Ver ${file.name}`} title={`${file.name}, ${formatFileSize(file.size)}`} onClick={() => onLook(i)}>
            <span><FileGlyph item={kindOf(file)} size={14} /><span>{file.name}</span></span>
          </button>
        </li>
      ))}
      {more > 0 && (
        <li>
          <button type="button" className="mail-chip" aria-label={`Ver mais ${more}`} onClick={() => onLook(CHIPS)}><span>+{more}</span></button>
        </li>
      )}
    </ul>
  );
}

export const MailFileName = ({ file, children }: { file: MailFile; children?: ReactNode }) => (
  <>
    <span className="letter-file-glyph" style={tintOf(file)}><FileGlyph item={kindOf(file)} size={16} /></span>
    <span className="letter-file-name">{file.name}</span>
    {children}
  </>
);

/* ───────────────────────── one beside the other ───────────────────────── */

/** Each one has to come whole to be drawn small: a larger one shows only what kind it is. */
const DRAWN = 3 * 1024 * 1024;

const looks = new OnDemand<{ id: string; file: MailFile }, FilePeek | { kind: 'picture'; url: string }>(
  async ({ file }, isCancelled) => {
    const blob = await readMailFile(file);
    if (isCancelled()) return null;
    return isPicture(file) ? { kind: 'picture', url: URL.createObjectURL(blob) } : peekOf(blob, kindOf(file), isCancelled);
  },
  2,
  { maxReady: 60, onEvict: (_id, look) => 'url' in look && URL.revokeObjectURL(look.url) },
);
const CANNOT = ['audio', 'video', 'book'];

function Look({ file }: { file: MailFile }) {
  const ref = useRef<HTMLDivElement>(null);
  const can = file.size <= DRAWN && !CANNOT.includes(readerOf(kindOf(file)) ?? '');
  const look = useOnDemand(ref, looks, can ? { id: file.key, file } : null, 140);
  return (
    <div ref={ref} className="file-tile-look" data-look={look?.kind ?? 'glyph'} data-media-thumb={isPicture(file) ? file.key : undefined} aria-hidden="true">
      {!look ? (
        <span className="file-glyph file-glyph--lg"><FileGlyph item={kindOf(file)} size={36} /></span>
      ) : look.kind === 'picture' ? (
        <img src={look.url} alt="" draggable={false} decoding="async" />
      ) : (
        <FilePeekView peek={look} />
      )}
    </div>
  );
}

/** What came with the e-mails of the list, to find a file without remembering which e-mail it was in. */
export function MailFileTile({ mail, file, active, onLook, onOpen }: {
  mail: Mail;
  file: MailFile;
  /** The e-mail it came in is the one that is open. */
  active: boolean;
  onLook: () => void;
  onOpen: () => void;
}) {
  return (
    <li className="file-tile mail-tile" style={tintOf(file)}>
      <button type="button" className="mail-tile-file" aria-label={`Ver ${file.name}, ${formatFileSize(file.size)}`} title={file.name} onClick={onLook}>
        <Look file={file} />
        <span className="mail-tile-name">{file.name}</span>
      </button>
      <button type="button" className="mail-tile-mail" aria-label={`Abrir o e-mail ${mail.subject}, de ${mail.from}`} title={mail.subject} aria-current={active} onClick={onOpen}>
        <span>{mail.from}</span>
        <time dateTime={new Date(mail.at).toISOString()}>{mailWhen(mail.at)}</time>
      </button>
    </li>
  );
}
