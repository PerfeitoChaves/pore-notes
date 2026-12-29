import { randomToken } from '../../lib/randomId';
import '../../styles/study-screens.css';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from 'react';
import type { AnkiExportImage, AnkiImportResult } from '../../lib/ankiCodec';
import { sha256 } from '../../lib/archiveIntegrity';
import { parseInline, parseMarkdown, replaceImages } from '../../lib/markdown';
import {
  downloadBlob,
  extractAllMediaIdsFromText,
  getMediaRecord,
  inferMimeFromFilename,
  isSvgMedia,
  sanitizeSvgBlob,
  saveMediaFile,
} from '../../lib/mediaStore';
import {
  STUDY_UPDATED_EVENT,
  averageRetention,
  collectWorkspaceStudyCards,
  buildReviewQueue,
  computeNextSrsSchedule,
  forecastReviews,
  getCardMaturity,
  getStudyReminderPrefs,
  getSubtreeFolderIds,
  isCardDue,
  parseFlashcardsData,
  previewGradeIntervals,
  recordStudyReviewActivity,
  saveInlineCardGrade,
  setStudyReminderPrefs,
  startOfStudyDay,
  type FlashcardGrade,
  type StudyReminderPrefs,
  type StudyReviewCard,
} from '../../lib/studySystem';
import { ensureNativeNotificationPermission, isNativeAndroid } from '../../lib/poreNative';
import type { Note, WorkspaceFolder } from '../../types/note';
import { CodeBlockView } from '../CodeBlockView';
import { EmptyStateArt } from '../EmptyStateArt';
import {
  CheckIcon,
  CloseIcon,
  DownloadIcon,
  FileDocIcon,
  FilePlusIcon,
  FlashcardsIcon,
  PlusIcon,
  RepeatIcon,
  SearchIcon,
  TrashIcon,
  UploadIcon,
} from '../Icons';
import { MarkdownInline } from '../MarkdownInline';
import { ImageBlockView } from '../MediaBlockViews';
import { SegmentedControl } from '../SegmentedControl';
import { SubpageFooterStrip, useNoteJsonState } from './useNoteJsonState';

interface FlashcardsPageProps {
  note: Note;
  allNotes: Note[];
  allFolders: WorkspaceFolder[];
  unlockedIds: Set<string>;
  childSubpages: Note[];
  readOnly?: boolean;
  onUpdateTitle: (title: string) => void;
  onUpdateContent: (content: string) => void;
  onUpdateOtherNoteContent: (noteId: string, content: string) => void;
  onCreateSubpage: () => void;
  onSelectNote: (id: string) => void;
  onNotify?: (msg: string) => void;
}

type FlashTab = 'review' | 'cards' | 'bulk';

const FORECAST_DAYS = 14;
const REMINDER_HOURS = Array.from({ length: 18 }, (_, i) => i + 6);
const weekdayNarrow = new Intl.DateTimeFormat('pt-BR', { weekday: 'narrow' });
const dayLong = new Intl.DateTimeFormat('pt-BR', { weekday: 'short', day: 'numeric', month: 'short' });

/** Bars for the reviews due on each of the next study days. */
function ReviewForecast({ counts, nowMs }: { counts: number[]; nowMs: number }) {
  const max = Math.max(...counts);
  if (max === 0) return null;
  const day0 = new Date(startOfStudyDay(nowMs));
  const total = counts.reduce((a, b) => a + b, 0);
  return (
    <figure className="fc-forecast" aria-label={`Revisões previstas: ${total} nos próximos ${counts.length} dias`}>
      <figcaption className="fc-forecast-caption">
        <span>Próximas revisões</span>
        <span className="fc-forecast-total">
          {total} em {counts.length} dias
        </span>
      </figcaption>
      <div className="fc-forecast-bars">
        {counts.map((n, i) => {
          const day = new Date(day0);
          day.setDate(day.getDate() + i);
          const label = i === 0 ? 'hoje' : i === 1 ? 'amanhã' : dayLong.format(day);
          return (
            <div
              key={i}
              className={`fc-forecast-col${i === 0 ? ' is-today' : ''}${n === 0 ? ' is-empty' : ''}`}
              title={`${label}: ${n} ${n === 1 ? 'revisão' : 'revisões'}`}
            >
              <span className="fc-forecast-count">{n > 0 ? n : ''}</span>
              <span className="fc-forecast-track">
                <span
                  className="fc-forecast-bar"
                  style={{ height: n > 0 ? `${Math.max(10, (n / max) * 100)}%` : 0 }}
                />
              </span>
              <span className="fc-forecast-day">{i === 0 ? 'H' : weekdayNarrow.format(day)}</span>
            </div>
          );
        })}
      </div>
    </figure>
  );
}
type ScopeMode = 'deck-and-folder' | 'deck-only' | 'workspace';

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The list shows a card as it was written, but the address of a picture says nothing to anyone. */
const nameImages = (text: string) => replaceImages(text, ({ alt }) => (alt ? `[imagem: ${alt}]` : '[imagem]'));

function FlashcardRichText({
  markdown,
  allNotes,
  onSelectNote,
}: {
  markdown: string;
  allNotes: Note[];
  onSelectNote: (id: string) => void;
}) {
  const blocks = useMemo(() => parseMarkdown(markdown), [markdown]);
  if (blocks.length === 0) {
    return <p className="fc-rich-p">{markdown}</p>;
  }
  return (
    <div className="fc-rich-body">
      {blocks.map((b, idx) => {
        if (b.type === 'codeBlock') {
          return (
            <div key={idx} className="fc-rich-code">
              <CodeBlockView code={b.code} language={b.language} />
            </div>
          );
        }
        if (b.type === 'heading') {
          return (
            <h3 key={idx} className="fc-rich-h">
              <MarkdownInline nodes={b.inlines} allNotes={allNotes} onSelectNote={onSelectNote} />
            </h3>
          );
        }
        if (b.type === 'blockquote') {
          return (
            <blockquote key={idx} className="fc-rich-quote">
              {b.lines.map((ln, lIdx) => (
                <p key={lIdx}>
                  <MarkdownInline nodes={ln} allNotes={allNotes} onSelectNote={onSelectNote} />
                </p>
              ))}
            </blockquote>
          );
        }
        if (b.type === 'ul' || b.type === 'ol') {
          const Tag = b.type === 'ol' ? 'ol' : 'ul';
          return (
            <Tag key={idx} className="fc-rich-list">
              {b.items.map((it, iIdx) => (
                <li key={iIdx}>
                  <MarkdownInline nodes={it} allNotes={allNotes} onSelectNote={onSelectNote} />
                </li>
              ))}
            </Tag>
          );
        }
        if (b.type === 'gif') {
          return <ImageBlockView key={idx} url={b.url} alt={b.alt} size={b.size} align={b.align} width={b.width} />;
        }
        if (b.type === 'paragraph') {
          return (
            <p key={idx} className="fc-rich-p">
              <MarkdownInline
                nodes={b.inlines}
                allNotes={allNotes}
                onSelectNote={onSelectNote}
              />
            </p>
          );
        }
        return (
          <p key={idx} className="fc-rich-p">
            <MarkdownInline
              nodes={parseInline(markdown)}
              allNotes={allNotes}
              onSelectNote={onSelectNote}
            />
          </p>
        );
      })}
    </div>
  );
}

export function FlashcardsPage({
  note,
  allNotes,
  allFolders,
  unlockedIds,
  childSubpages,
  readOnly = false,
  onUpdateTitle,
  onUpdateContent,
  onUpdateOtherNoteContent,
  onCreateSubpage,
  onSelectNote,
  onNotify,
}: FlashcardsPageProps) {
  const [data, commit] = useNoteJsonState(
    note.id,
    note.content,
    parseFlashcardsData,
    onUpdateContent,
  );

  const [tab, setTab] = useState<FlashTab>('review');
  const [scope, setScope] = useState<ScopeMode>(
    note.folderId ? 'deck-and-folder' : 'workspace',
  );
  const [studyAllMode, setStudyAllMode] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [sessionReviewed, setSessionReviewed] = useState(0);
  const [sessionCorrect, setSessionCorrect] = useState(0);
  const [refreshTick, setRefreshTick] = useState(0);
  const [reminder, setReminder] = useState<StudyReminderPrefs>(getStudyReminderPrefs);

  // Card editor state
  const [frontDraft, setFrontDraft] = useState('');
  const [backDraft, setBackDraft] = useState('');
  const [tagDraft, setTagDraft] = useState('');
  const [query, setQuery] = useState('');
  const [bulkDraft, setBulkDraft] = useState('');

  useEffect(() => {
    setScope(note.folderId ? 'deck-and-folder' : 'workspace');
    setTab('review');
    setRevealed(false);
    setStudyAllMode(false);
  }, [note.id, note.folderId]);

  useEffect(() => {
    const bump = () => setRefreshTick((t) => t + 1);
    window.addEventListener(STUDY_UPDATED_EVENT, bump);
    return () => window.removeEventListener(STUDY_UPDATED_EVENT, bump);
  }, []);

  const folderName = useMemo(() => {
    if (!note.folderId) return null;
    return allFolders.find((f) => f.id === note.folderId)?.name ?? null;
  }, [allFolders, note.folderId]);

  const allScopedCards = useMemo<StudyReviewCard[]>(() => {
    void refreshTick;
    if (scope === 'deck-only') {
      return data.cards
        .filter((c) => c.front.trim() || c.back.trim())
        .map((c) => ({
          key: `deck:${note.id}:${c.id}`,
          source: 'deck',
          noteId: note.id,
          noteTitle: note.title.trim() || 'Deck',
          folderId: note.folderId ?? null,
          cardId: c.id,
          front: c.front,
          back: c.back,
          tag: c.tag,
          srs: c.srs,
        }));
    }

    if (scope === 'deck-and-folder' && note.folderId) {
      const folderIds = getSubtreeFolderIds(note.folderId, allFolders);
      return collectWorkspaceStudyCards(allNotes, unlockedIds, {
        folderScopeIds: folderIds,
        deckNoteId: note.id,
      });
    }

    return collectWorkspaceStudyCards(allNotes, unlockedIds);
  }, [allFolders, allNotes, data.cards, note.folderId, note.id, note.title, refreshTick, scope, unlockedIds]);

  // Clock for the queue: "again" cards come back after their 10-minute step even if
  // nothing else changes on the page.
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    if (tab !== 'review') return;
    const id = window.setInterval(() => setNowTick(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, [tab]);

  // Free practice ("Treino livre"): every card once, misses repeated at the end, and
  // the spaced-repetition schedule is left untouched (reviewing early would inflate it).
  const [practiceDone, setPracticeDone] = useState<Set<string>>(() => new Set());
  const [practiceRetry, setPracticeRetry] = useState<Map<string, number>>(() => new Map());

  const dueQueue = useMemo(() => {
    if (studyAllMode) {
      return allScopedCards
        .filter((c) => !practiceDone.has(c.key))
        .map((c, idx) => ({ c, idx, retry: practiceRetry.get(c.key) ?? 0 }))
        .sort((a, b) => a.retry - b.retry || a.idx - b.idx)
        .map((x) => x.c);
    }
    return buildReviewQueue(allScopedCards, nowTick);
  }, [allScopedCards, nowTick, practiceDone, practiceRetry, studyAllMode]);

  const startPractice = () => {
    setPracticeDone(new Set());
    setPracticeRetry(new Map());
    setStudyAllMode(true);
  };

  const currentCard = dueQueue[0] ?? null;
  const intervals = useMemo(
    () => previewGradeIntervals(currentCard?.srs),
    [currentCard?.srs],
  );

  useEffect(() => {
    setRevealed(false);
  }, [currentCard?.key]);

  const handleGrade = useCallback(
    (grade: FlashcardGrade) => {
      if (!currentCard || readOnly) return;

      if (studyAllMode) {
        const key = currentCard.key;
        if (grade === 'again') {
          setPracticeRetry((prev) => new Map(prev).set(key, (prev.get(key) ?? 0) + 1));
        } else {
          setPracticeDone((prev) => new Set(prev).add(key));
          if (dueQueue.length <= 1) setStudyAllMode(false);
        }
        recordStudyReviewActivity();
        setSessionReviewed((n) => n + 1);
        if (grade !== 'again') setSessionCorrect((n) => n + 1);
        setRevealed(false);
        return;
      }

      if (currentCard.source === 'deck') {
        const nextSrs = computeNextSrsSchedule(currentCard.srs, grade);
        if (currentCard.noteId === note.id) {
          commit((prev) => ({
            ...prev,
            cards: prev.cards.map((c) =>
              c.id === currentCard.cardId ? { ...c, srs: nextSrs } : c,
            ),
          }));
        } else {
          const other = allNotes.find((n) => n.id === currentCard.noteId);
          if (other) {
            const parsed = parseFlashcardsData(other.content);
            const updated = {
              ...parsed,
              cards: parsed.cards.map((c) =>
                c.id === currentCard.cardId ? { ...c, srs: nextSrs } : c,
              ),
            };
            onUpdateOtherNoteContent(other.id, JSON.stringify(updated));
          }
        }
        recordStudyReviewActivity();
      } else {
        saveInlineCardGrade(currentCard.key, grade);
      }

      setSessionReviewed((n) => n + 1);
      if (grade !== 'again') {
        setSessionCorrect((n) => n + 1);
      }
      setNowTick(Date.now());
      setRevealed(false);
    },
    [allNotes, commit, currentCard, dueQueue.length, note.id, onUpdateOtherNoteContent, readOnly, studyAllMode],
  );

  // Keyboard shortcuts during active flashcard review: Space/Enter to flip, 1-4 to grade
  useEffect(() => {
    if (tab !== 'review' || !currentCard || readOnly) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable
      ) {
        return;
      }
      // Ctrl+1 and the like belong to the app, and keys typed over a dialog or menu to it.
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
      if (target?.closest?.('[role="dialog"], [role="menu"]') || document.querySelector('[aria-modal="true"]')) return;
      // Holding Space would reveal and then grade "Bom" through key auto-repeat.
      if (e.repeat) return;
      if (!revealed && (e.key === ' ' || e.key === 'Enter')) {
        e.preventDefault();
        setRevealed(true);
        return;
      }
      if (revealed) {
        if (e.key === '1') {
          e.preventDefault();
          handleGrade('again');
        } else if (e.key === '2') {
          e.preventDefault();
          handleGrade('hard');
        } else if (e.key === '3' || e.key === ' ') {
          e.preventDefault();
          handleGrade('good');
        } else if (e.key === '4') {
          e.preventDefault();
          handleGrade('easy');
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [currentCard, handleGrade, readOnly, revealed, tab]);

  const handleAddCard = (e: FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    const f = frontDraft.trim();
    const b = backDraft.trim();
    if (!f || !b) return;
    commit((prev) => ({
      ...prev,
      cards: [
        ...prev.cards,
        {
          id: `fc_${Date.now()}_${randomToken(4)}`,
          front: f,
          back: b,
          ...(tagDraft.trim() ? { tag: tagDraft.trim() } : {}),
          createdAt: Date.now(),
        },
      ],
    }));
    setFrontDraft('');
    setBackDraft('');
    onNotify?.('Flashcard adicionado ao deck');
  };

  const handleDeleteManualCard = (cardId: string) => {
    if (readOnly) return;
    commit((prev) => ({
      ...prev,
      cards: prev.cards.filter((c) => c.id !== cardId),
    }));
  };

  const [ankiPreview, setAnkiPreview] = useState<{
    file: File;
    result: AnkiImportResult;
  } | null>(null);
  const [ankiIncludeProgress, setAnkiIncludeProgress] = useState(true);
  const [ankiDeduplicate, setAnkiDeduplicate] = useState(true);
  const [ankiExportScope, setAnkiExportScope] = useState<'deck' | 'scoped'>('deck');
  const [ankiBusy, setAnkiBusy] = useState(false);
  const [ankiError, setAnkiError] = useState<string | null>(null);
  const [ankiDragOver, setAnkiDragOver] = useState(false);
  const ankiInputRef = useRef<HTMLInputElement>(null);

  const inspectAnkiFile = async (file: File, includeProgress: boolean) => {
    setAnkiError(null);
    setAnkiBusy(true);
    try {
      const codec = await import('../../lib/ankiCodec');
      const isApkg = /\.apkg$/i.test(file.name) || file.type === 'application/zip';
      let result: AnkiImportResult;
      if (isApkg) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        result = codec.parseAnkiApkgBytes(bytes, {
          fileName: file.name,
          includeProgress,
        });
      } else {
        const text = await file.text();
        result = codec.parseAnkiTsv(text, file.name);
      }
      if (result.cards.length === 0) {
        setAnkiError('Nenhum cartão válido encontrado neste arquivo.');
        setAnkiPreview(null);
        return;
      }
      setAnkiPreview({ file, result });
    } catch (err) {
      setAnkiError(err instanceof Error ? err.message : 'Não foi possível ler o arquivo Anki.');
      setAnkiPreview(null);
    } finally {
      setAnkiBusy(false);
    }
  };

  const handleAnkiFilePicked = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) void inspectAnkiFile(file, ankiIncludeProgress);
  };

  const handleAnkiDrop = (e: DragEvent) => {
    e.preventDefault();
    setAnkiDragOver(false);
    if (readOnly) return;
    const file = e.dataTransfer.files?.[0];
    if (file) void inspectAnkiFile(file, ankiIncludeProgress);
  };

  const handleConfirmAnkiImport = async () => {
    if (readOnly || !ankiPreview) return;
    setAnkiBusy(true);
    setAnkiError(null);
    try {
      const codec = await import('../../lib/ankiCodec');
      let result = ankiPreview.result;

      // Re-parse .apkg if progress toggle changed or if embedded images need persisting into mediaStore.
      if (result.format === 'apkg') {
        // A picture this deck already has stays the one it has: that is how its card, sent again,
        // is known for the same.
        const known = new Map<string, string>();
        if (result.images.size > 0) {
          for (const id of extractAllMediaIdsFromText(JSON.stringify(data.cards))) {
            const blob = (await getMediaRecord(id))?.blob;
            if (blob) known.set(await sha256(await blob.arrayBuffer()), id);
          }
        }
        const addresses = new Map<string, string>();
        for (const [name, bytes] of result.images) {
          const type = inferMimeFromFilename(name);
          if (!type.startsWith('image/')) continue;
          const file = new Blob([bytes.slice().buffer], { type });
          const safe = isSvgMedia(type) ? await sanitizeSvgBlob(file) : file;
          const hash = await sha256(await safe.arrayBuffer());
          const id = known.get(hash) ?? (await saveMediaFile(safe, name, note.id)).id;
          known.set(hash, id);
          addresses.set(name, `media:${id}`);
        }
        const bytes = new Uint8Array(await ankiPreview.file.arrayBuffer());
        result = codec.parseAnkiApkgBytes(bytes, {
          fileName: ankiPreview.file.name,
          includeProgress: ankiIncludeProgress,
          resolveImage: (name) => addresses.get(name) ?? null,
        });
      }

      const { added, duplicates } = codec.materializeImportedAnkiCards(
        result.cards,
        data.cards,
        { deduplicate: ankiDeduplicate },
      );

      if (added.length === 0) {
        onNotify?.(
          duplicates > 0
            ? duplicates === 1
              ? 'Este cartão já existe neste deck'
              : `Todos os ${duplicates} cartões já existem neste deck`
            : 'Nenhum cartão novo para importar',
        );
        setAnkiPreview(null);
        return;
      }

      commit((prev) => ({
        ...prev,
        cards: [...prev.cards, ...added],
      }));
      setAnkiPreview(null);
      setTab('cards');
      const dupMsg = duplicates > 0 ? ` (${duplicates} duplicados ignorados)` : '';
      onNotify?.(`${count(added.length, 'cartão Anki importado', 'cartões Anki importados')}${dupMsg}`);
    } catch (err) {
      setAnkiError(err instanceof Error ? err.message : 'Falha ao importar cartões Anki.');
    } finally {
      setAnkiBusy(false);
    }
  };

  const handleExportAnki = async (format: 'apkg' | 'tsv') => {
    const sourceCards =
      ankiExportScope === 'scoped'
        ? allScopedCards.map((c) => ({
            front: c.front,
            back: c.back,
            tag: c.tag,
            srs: c.srs,
          }))
        : data.cards.map((c) => ({
            front: c.front,
            back: c.back,
            tag: c.tag,
            srs: c.srs,
          }));
    if (sourceCards.length === 0) {
      onNotify?.('Não há cartões neste escopo para exportar');
      return;
    }
    setAnkiBusy(true);
    try {
      const codec = await import('../../lib/ankiCodec');
      const deckTitle = note.title.trim() || 'Pore Flashcards';
      const slug =
        deckTitle
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '') || 'flashcards';

      const imageIds = extractAllMediaIdsFromText(sourceCards.map((c) => `${c.front}\n${c.back}`).join('\n'));
      const cardCount = count(sourceCards.length, 'cartão', 'cartões');

      if (format === 'apkg') {
        const images = new Map<string, AnkiExportImage>();
        let missing = 0;
        for (const id of imageIds) {
          const record = await getMediaRecord(id);
          if (!record?.blob) missing += 1;
          else if (record.mime.startsWith('image/')) {
            const bytes = new Uint8Array(await record.blob.arrayBuffer());
            images.set(`media:${id}`, { name: record.name, mime: record.mime, bytes });
          }
        }
        const bytes = codec.buildAnkiApkgBytes(deckTitle, sourceCards, { images });
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        const ok = await downloadBlob(
          new Blob([copy.buffer], { type: 'application/octet-stream' }),
          `${slug}.apkg`,
        );
        if (ok) {
          const imageCount = images.size > 0 ? ` e ${count(images.size, 'imagem', 'imagens')}` : '';
          const without =
            missing === 0
              ? ''
              : missing === 1
                ? '. Ficou de fora 1 imagem que não está neste aparelho'
                : `. Ficaram de fora ${missing} imagens que não estão neste aparelho`;
          onNotify?.(`Deck exportado em .apkg: ${cardCount}${imageCount}${without}`);
        }
      } else {
        const tsv = codec.serializeAnkiTsv(sourceCards);
        const ok = await downloadBlob(
          new Blob([tsv], { type: 'text/tab-separated-values;charset=utf-8' }),
          `${slug}.tsv`,
        );
        const without = imageIds.length > 0 ? ', sem as imagens: elas só vão no .apkg' : '';
        if (ok) onNotify?.(`Deck exportado em .tsv: ${cardCount}${without}`);
      }
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Falha ao exportar baralho Anki');
    } finally {
      setAnkiBusy(false);
    }
  };

  const handleBulkImport = (e: FormEvent) => {
    e.preventDefault();
    if (readOnly || !bulkDraft.trim()) return;
    const lines = bulkDraft.split(/\r?\n/);
    const imported: { front: string; back: string }[] = [];
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      if (line.includes(' >> ')) {
        const idx = line.indexOf(' >> ');
        const f = line.slice(0, idx).trim();
        const b = line.slice(idx + 4).trim();
        if (f && b) imported.push({ front: f, back: b });
      } else if (line.includes('\t')) {
        const [f, b] = line.split('\t');
        if (f?.trim() && b?.trim()) imported.push({ front: f.trim(), back: b.trim() });
      }
    }
    if (imported.length === 0) {
      onNotify?.('Use o formato "Pergunta >> Resposta" ou colunas separadas por Tab (Anki)');
      return;
    }
    const now = Date.now();
    commit((prev) => ({
      ...prev,
      cards: [
        ...prev.cards,
        ...imported.map((item, idx) => ({
          id: `fc_${now}_${idx}`,
          front: item.front,
          back: item.back,
          createdAt: now + idx,
        })),
      ],
    }));
    setBulkDraft('');
    setTab('cards');
    onNotify?.(`${imported.length} flashcards importados!`);
  };

  const maturityCounts = useMemo(() => {
    let newCount = 0;
    let learningCount = 0;
    let matureCount = 0;
    for (const c of allScopedCards) {
      const m = getCardMaturity(c.srs);
      if (m === 'new') newCount += 1;
      else if (m === 'learning') learningCount += 1;
      else matureCount += 1;
    }
    return { newCount, learningCount, matureCount };
  }, [allScopedCards]);

  const dueCount = useMemo(
    () => allScopedCards.filter((c) => isCardDue(c.srs, nowTick)).length,
    [allScopedCards, nowTick],
  );

  const forecast = useMemo(
    () => forecastReviews(allScopedCards, nowTick, FORECAST_DAYS),
    [allScopedCards, nowTick],
  );
  const retention = useMemo(() => averageRetention(allScopedCards, nowTick), [allScopedCards, nowTick]);

  const handleReminderChange = (value: string) => {
    const next: StudyReminderPrefs =
      value === 'off' ? { ...reminder, enabled: false } : { enabled: true, hour: Number(value) };
    setReminder(next);
    setStudyReminderPrefs(next);
    if (!next.enabled) return;
    // Asked here, on a click, instead of out of the blue at startup.
    if (isNativeAndroid()) {
      void ensureNativeNotificationPermission();
    } else if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      void Notification.requestPermission().catch(() => undefined);
    }
  };

  const normalizedQuery = query.trim().toLowerCase();
  const filteredCardList = useMemo(
    () =>
      allScopedCards.filter(
        (c) =>
          !normalizedQuery ||
          c.front.toLowerCase().includes(normalizedQuery) ||
          c.back.toLowerCase().includes(normalizedQuery) ||
          (c.tag ?? '').toLowerCase().includes(normalizedQuery) ||
          c.noteTitle.toLowerCase().includes(normalizedQuery),
      ),
    [allScopedCards, normalizedQuery],
  );

  return (
    <div className="spec-page-scroll">
      <div className="spec-page-container spec-page-container--wide fc-page">
        <header className="spec-page-header">
          <div className="spec-page-title-row">
            <input
              type="text"
              className="spec-title-input"
              value={note.title}
              readOnly={readOnly}
              placeholder="Deck de Flashcards"
              onChange={(e) => onUpdateTitle(e.target.value)}
              aria-label="Título do Deck de Flashcards"
            />

            <div className="spec-header-actions">
              <SegmentedControl
                options={[
                  { value: 'review' as const, label: `Revisar (${dueCount})` },
                  { value: 'cards' as const, label: `Cartões (${allScopedCards.length})` },
                  { value: 'bulk' as const, label: 'Anki / Lote' },
                ]}
                value={tab}
                onChange={setTab}
                ariaLabel="Modo do Deck de Flashcards"
                role="group"
              />

              {!readOnly && (
                <button
                  type="button"
                  className="spec-ghost-btn spec-subpage-btn"
                  onClick={onCreateSubpage}
                  title="Criar subpágina"
                >
                  <FilePlusIcon size={12} />
                  <span>Subpágina</span>
                </button>
              )}
            </div>
          </div>

          <div className="fc-toolbar-row">
            <div className="fc-kpis">
              <span className="fc-kpi fc-kpi--due">
                <strong>{dueCount}</strong> para revisar
              </span>
              <span className="fc-kpi">
                <strong>{maturityCounts.newCount}</strong> novos
              </span>
              <span className="fc-kpi">
                <strong>{maturityCounts.learningCount}</strong> aprendendo
              </span>
              <span className="fc-kpi fc-kpi--mature">
                <strong>{maturityCounts.matureCount}</strong> dominados
              </span>
              {retention !== null && (
                <span
                  className="fc-kpi"
                  title="Chance média de você lembrar agora dos cartões em revisão (estimada pelo FSRS)"
                >
                  Retenção <strong>{Math.round(retention * 100)}%</strong>
                </span>
              )}
              {sessionReviewed > 0 && (
                <span className="fc-kpi">
                  Sessão: <strong>{sessionReviewed}</strong> ({Math.round((sessionCorrect / sessionReviewed) * 100)}% acerto)
                </span>
              )}
              {studyAllMode && (
                <span className="fc-kpi fc-kpi--practice" title="No treino livre as respostas não mudam o agendamento das revisões">
                  Treino livre · {dueQueue.length} restantes
                  <button
                    type="button"
                    className="fc-kpi-exit"
                    onClick={() => setStudyAllMode(false)}
                  >
                    Sair
                  </button>
                </span>
              )}
            </div>

            <label className="db-inline-select">
              <span>Fonte:</span>
              <select
                value={scope}
                onChange={(e) => setScope(e.target.value as ScopeMode)}
              >
                {folderName && (
                  <option value="deck-and-folder">
                    Este deck + notas em "{folderName}"
                  </option>
                )}
                <option value="deck-only">Somente cartões deste deck</option>
                <option value="workspace">Todo o espaço de estudos</option>
              </select>
            </label>

            <label
              className="db-inline-select"
              title="Aviso diário quando houver cartões para revisar (vale só para este aparelho)"
            >
              <span>Lembrete:</span>
              <select
                value={reminder.enabled ? String(reminder.hour) : 'off'}
                onChange={(e) => handleReminderChange(e.target.value)}
                disabled={readOnly}
              >
                <option value="off">Desligado</option>
                {REMINDER_HOURS.map((h) => (
                  <option key={h} value={h}>
                    {String(h).padStart(2, '0')}:00
                  </option>
                ))}
              </select>
            </label>
          </div>

          <ReviewForecast counts={forecast} nowMs={nowTick} />
        </header>

        {tab === 'review' ? (
          currentCard ? (
            <section className="fc-review-stage" aria-label="Cartão de revisão ativa">
              <div className="fc-card-shell">
                <div className="fc-card-meta">
                  <span className="fc-source-badge">
                    <FlashcardsIcon size={12} />
                    <span>
                      {currentCard.source === 'deck'
                        ? currentCard.tag || currentCard.noteTitle
                        : currentCard.source === 'inline-cloze'
                          ? `Lacuna · ${currentCard.noteTitle}`
                          : `Nota · ${currentCard.noteTitle}`}
                    </span>
                  </span>

                  <div className="fc-card-meta-right">
                    {currentCard.noteId !== note.id && (
                      <button
                        type="button"
                        className="fc-jump-note-btn"
                        data-opens={`note:${currentCard.noteId}`}
                        onClick={() => onSelectNote(currentCard.noteId)}
                      >
                        <FileDocIcon size={12} />
                        <span>Ver nota</span>
                      </button>
                    )}
                    <span className="fc-queue-counter">
                      Restam {dueQueue.length}
                    </span>
                  </div>
                </div>

                <div className="fc-card-face fc-card-face--front">
                  <span className="fc-face-eyebrow">Pergunta</span>
                  <FlashcardRichText
                    markdown={currentCard.front}
                    allNotes={allNotes}
                    onSelectNote={onSelectNote}
                  />
                </div>

                {revealed ? (
                  <>
                    <div className="fc-card-divider" />
                    <div className="fc-card-face fc-card-face--back">
                      <span className="fc-face-eyebrow fc-face-eyebrow--accent">Resposta</span>
                      <FlashcardRichText
                        markdown={currentCard.back}
                        allNotes={allNotes}
                        onSelectNote={onSelectNote}
                      />
                    </div>

                    <div className="fc-grade-bar" role="group" aria-label="Avaliar memória">
                      <button
                        type="button"
                        className="fc-grade-btn fc-grade-btn--again"
                        onClick={() => handleGrade('again')}
                      >
                        <strong>Errei</strong>
                        <span>{studyAllMode ? 'repetir' : intervals.again} · tecla 1</span>
                      </button>
                      <button
                        type="button"
                        className="fc-grade-btn fc-grade-btn--hard"
                        onClick={() => handleGrade('hard')}
                      >
                        <strong>Difícil</strong>
                        <span>{studyAllMode ? 'treino' : intervals.hard} · tecla 2</span>
                      </button>
                      <button
                        type="button"
                        className="fc-grade-btn fc-grade-btn--good"
                        onClick={() => handleGrade('good')}
                      >
                        <strong>Bom</strong>
                        <span>{studyAllMode ? 'treino' : intervals.good} · tecla 3</span>
                      </button>
                      <button
                        type="button"
                        className="fc-grade-btn fc-grade-btn--easy"
                        onClick={() => handleGrade('easy')}
                      >
                        <strong>Fácil</strong>
                        <span>{studyAllMode ? 'treino' : intervals.easy} · tecla 4</span>
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="fc-reveal-bar">
                    <button
                      type="button"
                      className="primary-mono-btn fc-reveal-btn"
                      onClick={() => setRevealed(true)}
                    >
                      <span>Mostrar resposta</span>
                      <kbd className="fc-kbd">Espaço</kbd>
                    </button>
                  </div>
                )}
              </div>
            </section>
          ) : (
            <div className="folder-empty-box fc-done-box">
              <EmptyStateArt kind="calm-horizon" size={102} />
              <p className="folder-empty-title">
                {allScopedCards.length === 0
                  ? 'Nenhum cartão encontrado neste escopo'
                  : 'Revisão espaçada em dia!'}
              </p>
              <p className="folder-empty-sub">
                {allScopedCards.length === 0
                  ? 'Crie cartões na aba "Cartões" ou escreva "Pergunta >> Resposta" ou "||lacuna||" diretamente em qualquer nota de resumo.'
                  : `Você concluiu todos os cartões agendados para agora (${allScopedCards.length} no acervo).`}
              </p>
              <div className="fc-done-actions">
                {allScopedCards.length > 0 && (
                  <button
                    type="button"
                    className="spec-ghost-btn"
                    onClick={startPractice}
                  >
                    <RepeatIcon size={14} />
                    <span>Treino livre ({allScopedCards.length} cartões)</span>
                  </button>
                )}
                <button
                  type="button"
                  className="spec-primary-btn"
                  onClick={() => setTab('cards')}
                >
                  <PlusIcon size={14} />
                  <span>Adicionar cartões</span>
                </button>
              </div>
            </div>
          )
        ) : tab === 'cards' ? (
          <div className="fc-manage-section">
            {!readOnly && (
              <form className="fc-add-form" onSubmit={handleAddCard}>
                <div className="fc-add-grid">
                  <label className="fc-field">
                    <span>Frente / Pergunta (aceita Markdown, `código` e `$LaTeX$`)</span>
                    <textarea
                      rows={2}
                      placeholder="Ex.: Qual o teorema mestre para $T(n) = aT(n/b) + f(n)$?"
                      value={frontDraft}
                      onChange={(e) => setFrontDraft(e.target.value)}
                    />
                  </label>
                  <label className="fc-field">
                    <span>Verso / Resposta</span>
                    <textarea
                      rows={2}
                      placeholder="Ex.: Compara $f(n)$ com $n^{\log_b a}$ nos 3 casos assintóticos."
                      value={backDraft}
                      onChange={(e) => setBackDraft(e.target.value)}
                    />
                  </label>
                </div>
                <div className="fc-add-foot">
                  <input
                    type="text"
                    className="fc-tag-input"
                    placeholder="Tópico / Tag opcional (ex.: Algoritmos, Inglês)"
                    value={tagDraft}
                    onChange={(e) => setTagDraft(e.target.value)}
                  />
                  <button
                    type="submit"
                    className="spec-primary-btn"
                    disabled={!frontDraft.trim() || !backDraft.trim()}
                  >
                    <PlusIcon size={14} />
                    <span>Salvar cartão</span>
                  </button>
                </div>
              </form>
            )}

            <div className="fc-tip-banner">
              <strong>Dica de estudo integrado:</strong> em qualquer nota comum, escreva{' '}
              <code>Pergunta &gt;&gt; Resposta</code> ou use <code>||lacunas||</code> e os cartões
              aparecem automaticamente aqui para revisão espaçada!
            </div>

            <div className="fc-list-head">
              <div className="kanban-search-box">
                <SearchIcon size={14} />
                <input
                  type="text"
                  placeholder="Buscar nos cartões…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
              <span className="fc-list-count">{filteredCardList.length} cartões</span>
            </div>

            <div className="fc-cards-list">
              {filteredCardList.map((c) => {
                const mat = getCardMaturity(c.srs);
                const due = isCardDue(c.srs);
                return (
                  <article key={c.key} className="fc-list-card">
                    <div className="fc-list-card-top">
                      <span className={`fc-mat-pill fc-mat-pill--${mat}`}>
                        {mat === 'new'
                          ? 'Novo'
                          : mat === 'learning'
                            ? 'Aprendendo'
                            : `Dominado · ${c.srs?.intervalDays ?? 0}d`}
                      </span>
                      {due && <span className="fc-due-dot">Para hoje</span>}
                      {c.tag && <span className="fc-tag-chip">{c.tag}</span>}
                      <span className="fc-origin-label">
                        {c.source === 'deck' ? 'Deck' : `Extraído de: ${c.noteTitle}`}
                      </span>
                      <div className="fc-list-card-actions">
                        {c.noteId !== note.id && (
                          <button
                            type="button"
                            className="icon-btn"
                            data-opens={`note:${c.noteId}`}
                            onClick={() => onSelectNote(c.noteId)}
                            title="Abrir nota de origem"
                          >
                            <FileDocIcon size={12} />
                          </button>
                        )}
                        {!readOnly && c.source === 'deck' && c.noteId === note.id && (
                          <button
                            type="button"
                            className="icon-btn"
                            onClick={() => handleDeleteManualCard(c.cardId)}
                            title="Excluir cartão"
                          >
                            <TrashIcon size={12} />
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="fc-list-card-qa">
                      <div className="fc-list-q">{nameImages(c.front)}</div>
                      <div className="fc-list-a">{nameImages(c.back)}</div>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="fc-bulk-wrap">
            <div className="fc-anki-grid">
              {!readOnly && (
                <section className="fc-anki-card" aria-label="Importar baralho Anki">
                  <h3>Importar baralho do Anki</h3>
                  <p>
                    Suporta pacotes <strong>.apkg</strong> (com imagens e histórico FSRS/Anki) ou texto{' '}
                    <strong>.tsv / .txt</strong> com lacunas <code>{'{{c1::...}}'}</code> e LaTeX.
                  </p>
                  <div
                    className={`fc-anki-dropzone${ankiDragOver ? ' is-drag' : ''}`}
                    role="button"
                    tabIndex={0}
                    onClick={() => ankiInputRef.current?.click()}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        ankiInputRef.current?.click();
                      }
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setAnkiDragOver(true);
                    }}
                    onDragLeave={() => setAnkiDragOver(false)}
                    onDrop={handleAnkiDrop}
                  >
                    <UploadIcon size={20} />
                    <span>
                      {ankiBusy
                        ? 'Lendo arquivo Anki…'
                        : 'Clique ou arraste um arquivo .apkg, .tsv ou .txt'}
                    </span>
                  </div>
                  <input
                    ref={ankiInputRef}
                    type="file"
                    accept=".apkg,.tsv,.txt,.csv,text/tab-separated-values,text/plain,application/octet-stream,application/zip"
                    hidden
                    onChange={handleAnkiFilePicked}
                  />

                  <div className="fc-anki-options">
                    <label>
                      <input
                        type="checkbox"
                        checked={ankiIncludeProgress}
                        disabled={ankiBusy}
                        onChange={(e) => setAnkiIncludeProgress(e.target.checked)}
                      />
                      <span>Importar progresso de revisão (FSRS / Anki)</span>
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={ankiDeduplicate}
                        disabled={ankiBusy}
                        onChange={(e) => setAnkiDeduplicate(e.target.checked)}
                      />
                      <span>Ignorar cartões duplicados</span>
                    </label>
                  </div>

                  {ankiError && (
                    <p className="fc-anki-error" role="alert">
                      {ankiError}
                    </p>
                  )}

                  {ankiPreview && (
                    <div className="fc-anki-preview">
                      <strong>{ankiPreview.result.deckName}</strong>
                      <span>
                        {count(ankiPreview.result.cards.length, 'cartão pronto', 'cartões prontos')}
                        {ankiPreview.result.images.size > 0
                          ? ` · ${count(ankiPreview.result.images.size, 'imagem', 'imagens')}`
                          : ''}
                      </span>
                      <div className="fc-anki-actions">
                        <button
                          type="button"
                          className="spec-ghost-btn"
                          disabled={ankiBusy}
                          onClick={() => setAnkiPreview(null)}
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          className="spec-primary-btn"
                          disabled={ankiBusy}
                          onClick={() => void handleConfirmAnkiImport()}
                        >
                          <CheckIcon size={14} />
                          <span>{ankiBusy ? 'Importando…' : 'Confirmar importação'}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </section>
              )}

              <section className="fc-anki-card" aria-label="Exportar baralho para o Anki">
                <h3>Exportar para o Anki</h3>
                <p>
                  Exporte seus cartões em <strong>.apkg</strong> (abre direto no Anki Desktop e AnkiDroid, com as
                  imagens e o agendamento FSRS) ou em <strong>.tsv</strong>, só o texto, para Anki e Quizlet.
                </p>
                <div className="fc-anki-options">
                  <label>
                    <input
                      type="radio"
                      name="ankiExportScope"
                      checked={ankiExportScope === 'deck'}
                      onChange={() => setAnkiExportScope('deck')}
                    />
                    <span>Somente este deck ({data.cards.length})</span>
                  </label>
                  <label>
                    <input
                      type="radio"
                      name="ankiExportScope"
                      checked={ankiExportScope === 'scoped'}
                      onChange={() => setAnkiExportScope('scoped')}
                    />
                    <span>Todo o escopo atual ({allScopedCards.length}, incluindo inline)</span>
                  </label>
                </div>
                <div className="fc-anki-actions">
                  <button
                    type="button"
                    className="spec-primary-btn"
                    disabled={ankiBusy || (ankiExportScope === 'deck' ? data.cards.length === 0 : allScopedCards.length === 0)}
                    onClick={() => void handleExportAnki('apkg')}
                  >
                    <DownloadIcon size={14} />
                    <span>Exportar .apkg</span>
                  </button>
                  <button
                    type="button"
                    className="spec-ghost-btn"
                    disabled={ankiBusy || (ankiExportScope === 'deck' ? data.cards.length === 0 : allScopedCards.length === 0)}
                    onClick={() => void handleExportAnki('tsv')}
                  >
                    <DownloadIcon size={14} />
                    <span>Exportar .tsv</span>
                  </button>
                </div>
              </section>
            </div>

            {!readOnly && (
              <form className="fc-bulk-form" onSubmit={handleBulkImport}>
                <p className="fc-bulk-help">
                  Ou cole múltiplos cartões (um por linha) usando <code>Pergunta &gt;&gt; Resposta</code> ou
                  colunas separadas por Tab:
                </p>
                <textarea
                  rows={7}
                  placeholder={
                    'O que significa idempotência em HTTP? >> Múltiplas requisições idênticas produzem o mesmo efeito no estado do servidor.\nTo come across >> Encontrar por acaso / parecer de certa forma\nDerivada de $\\ln(x)$ >> $\\frac{1}{x}$'
                  }
                  value={bulkDraft}
                  onChange={(e) => setBulkDraft(e.target.value)}
                />
                <div className="fc-bulk-actions">
                  <button
                    type="button"
                    className="spec-ghost-btn"
                    onClick={() => {
                      setBulkDraft('');
                      setTab('cards');
                    }}
                  >
                    <CloseIcon size={12} />
                    <span>Cancelar</span>
                  </button>
                  <button type="submit" className="spec-primary-btn" disabled={!bulkDraft.trim()}>
                    <CheckIcon size={14} />
                    <span>Importar cartões</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        <SubpageFooterStrip
          subpages={childSubpages}
          onSelectNote={onSelectNote}
          onCreateSubpage={onCreateSubpage}
        />
      </div>
    </div>
  );
}
