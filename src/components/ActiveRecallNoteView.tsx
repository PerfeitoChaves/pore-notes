import '../styles/study-screens.css';
import { useMemo, useState } from 'react';
import { parseInline } from '../lib/markdown';
import {
  extractInlineFlashcardsFromNote,
  isCardDue,
  previewGradeIntervals,
  recordStudyReviewActivity,
  saveInlineCardGrade,
  type FlashcardGrade,
  type StudyReviewCard,
} from '../lib/studySystem';
import type { EditorFont, Note } from '../types/note';
import {
  CheckIcon,
  CloseIcon,
  EyeIcon,
  FlashcardsIcon,
  GraduationCapIcon,
  RepeatIcon,
} from './Icons';
import { MarkdownInline } from './MarkdownInline';
import { MarkdownPreview } from './MarkdownPreview';

interface ActiveRecallNoteViewProps {
  note: Note;
  allNotes: Note[];
  unlockedIds: Set<string>;
  font: EditorFont;
  fontSize: number;
  onSelectTag: (tag: string) => void;
  onSelectNote: (id: string) => void;
  onCreateLinkedNote: (title: string) => void;
  onOpenNewNote: (title: string, content: string) => void;
  onOpenOrCreateDeck: () => void;
  onExit: () => void;
}

export function ActiveRecallNoteView({
  note,
  allNotes,
  unlockedIds,
  font,
  fontSize,
  onSelectTag,
  onSelectNote,
  onCreateLinkedNote,
  onOpenNewNote,
  onOpenOrCreateDeck,
  onExit,
}: ActiveRecallNoteViewProps) {
  const [resetSeed, setResetSeed] = useState(0);
  const [revealAll, setRevealAll] = useState(false);
  const [revealedKeys, setRevealedKeys] = useState<Set<string>>(() => new Set());
  const [gradedMap, setGradedMap] = useState<Record<string, 'correct' | 'again'>>({});

  const inlineCards = useMemo<StudyReviewCard[]>(
    () => extractInlineFlashcardsFromNote(note),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [note, resetSeed],
  );

  // Force all :::toggle[open=true] blocks closed in the preview copy so every toggle tests recall
  const maskedNote = useMemo<Note>(() => {
    const forcedClosed = note.content.replace(
      /^(\s*:::toggle)\[open=true\]/gim,
      '$1[open=false]',
    );
    return { ...note, content: forcedClosed };
  }, [note]);

  const handleReset = () => {
    setRevealAll(false);
    setRevealedKeys(new Set());
    setGradedMap({});
    setResetSeed((s) => s + 1);
  };

  const toggleRevealCard = (key: string) => {
    setRevealedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const gradeCard = (card: StudyReviewCard, grade: FlashcardGrade) => {
    // One answer per card per round: a second click would count as another review
    // and push the interval further (1d → 3d…).
    if (gradedMap[card.key]) return;
    // Reading a whole note tests cards that may not be due yet. Only due cards (or a
    // miss, which should bring the card back soon) change the schedule; remembering a
    // card early is practice and must not inflate its interval.
    if (isCardDue(card.srs) || grade === 'again') {
      saveInlineCardGrade(card.key, grade);
    } else {
      recordStudyReviewActivity();
    }
    setGradedMap((prev) => ({
      ...prev,
      [card.key]: grade === 'again' ? 'again' : 'correct',
    }));
  };

  const gradedTotal = Object.keys(gradedMap).length;
  const correctTotal = Object.values(gradedMap).filter((v) => v === 'correct').length;

  return (
    <div className="editor-stage study-recall-stage">
      <div className="study-recall-banner" role="region" aria-label="Controles de Revisão Ativa">
        <div className="study-recall-banner-left">
          <span className="study-recall-pill">
            <GraduationCapIcon size={14} />
            <span>Modo Revisão Ativa</span>
          </span>
          <span className="study-recall-stats">
            {inlineCards.length > 0 ? (
              <>
                <strong>{gradedTotal}</strong>/{inlineCards.length} testados
                {gradedTotal > 0 && (
                  <>
                    {' '}
                    · <strong>{Math.round((correctTotal / gradedTotal) * 100)}%</strong> acerto
                  </>
                )}
              </>
            ) : (
              'Spoilers ||ocultos|| e blocos recolhíveis fechados para teste cego'
            )}
          </span>
        </div>

        <div className="study-recall-banner-actions">
          {inlineCards.length > 0 && (
            <button
              type="button"
              className="spec-ghost-btn"
              onClick={() => setRevealAll((r) => !r)}
            >
              <EyeIcon size={12} />
              <span>{revealAll ? 'Ocultar respostas' : 'Revelar tudo'}</span>
            </button>
          )}
          <button
            type="button"
            className="spec-ghost-btn"
            onClick={handleReset}
            title="Recomeçar teste cego nesta nota"
          >
            <RepeatIcon size={12} />
            <span>Recomeçar</span>
          </button>
          <button
            type="button"
            className="spec-ghost-btn"
            onClick={onOpenOrCreateDeck}
            title="Abrir Deck de Repetição Espaçada (SRS)"
          >
            <FlashcardsIcon size={12} />
            <span>Abrir Deck SRS</span>
          </button>
          <button
            type="button"
            className="spec-primary-btn"
            onClick={onExit}
          >
            <CloseIcon size={12} />
            <span>Voltar à edição</span>
          </button>
        </div>
      </div>

      {inlineCards.length > 0 && (
        <section className="study-recall-cards-panel" aria-label="Perguntas extraídas desta nota">
          <div className="study-recall-section-title">
            Perguntas &amp; Lacunas Extraídas desta Nota ({inlineCards.length})
          </div>
          <div className="study-recall-cards-grid">
            {inlineCards.map((card, idx) => {
              const isOpen = revealAll || revealedKeys.has(card.key);
              const status = gradedMap[card.key];
              const due = isCardDue(card.srs);
              const intervals = previewGradeIntervals(card.srs);
              return (
                <article
                  key={card.key}
                  className={`study-recall-qcard${status ? ` is-${status}` : ''}`}
                >
                  <div className="study-recall-qhead">
                    <span className="study-recall-qnum">
                      #{idx + 1} · {card.source === 'inline-cloze' ? 'Lacuna' : 'Pergunta'}
                    </span>
                    {status && (
                      <span className={`study-recall-qbadge is-${status}`}>
                        {status === 'correct' ? 'Lembrado ✓' : 'Revisar ↻'}
                      </span>
                    )}
                  </div>

                  <div className="study-recall-qfront">
                    <MarkdownInline
                      nodes={parseInline(card.front)}
                      allNotes={allNotes}
                      onSelectNote={onSelectNote}
                    />
                  </div>

                  {isOpen ? (
                    <div className="study-recall-qback">
                      <div className="study-recall-qans">
                        <MarkdownInline
                          nodes={parseInline(card.back.replace(/\n+/g, ' '))}
                          allNotes={allNotes}
                          onSelectNote={onSelectNote}
                        />
                      </div>
                      {!status && (
                        <div className="study-recall-qgrades">
                          <button
                            type="button"
                            className="fc-mini-grade fc-mini-grade--again"
                            onClick={() => gradeCard(card, 'again')}
                          >
                            Errei ({intervals.again})
                          </button>
                          <button
                            type="button"
                            className="fc-mini-grade fc-mini-grade--good"
                            onClick={() => gradeCard(card, 'good')}
                            title={due ? undefined : 'Ainda não venceu: conta como prática, sem mudar a próxima revisão'}
                          >
                            <CheckIcon size={12} />
                            <span>Lembrei{due ? ` (${intervals.good})` : ''}</span>
                          </button>
                          <button
                            type="button"
                            className="fc-mini-grade fc-mini-grade--easy"
                            onClick={() => gradeCard(card, 'easy')}
                            title={due ? undefined : 'Ainda não venceu: conta como prática, sem mudar a próxima revisão'}
                          >
                            Fácil{due ? ` (${intervals.easy})` : ''}
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="study-recall-reveal-btn"
                      onClick={() => toggleRevealCard(card.key)}
                    >
                      Testar memória · Revelar resposta
                    </button>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}

      <div key={resetSeed} className="study-recall-doc">
        <MarkdownPreview
          note={maskedNote}
          allNotes={allNotes}
          unlockedIds={unlockedIds}
          font={font}
          fontSize={fontSize}
          onToggleTask={() => {}}
          onSelectTag={onSelectTag}
          onSelectNote={onSelectNote}
          onCreateLinkedNote={onCreateLinkedNote}
          onOpenNewNote={onOpenNewNote}
        />
      </div>
    </div>
  );
}
