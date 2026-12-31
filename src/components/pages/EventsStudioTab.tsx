import { useState, type FormEvent, type ReactNode } from 'react';
import {
  makeEventItemId,
  sanitizeEventUrl,
  type EventData,
  type EventModulesConfig,
  type EventMusicCue,
  type EventMusicSection,
  type EventPackingCategory,
  type EventPackingItem,
} from '../../lib/events';
import {
  MUSIC_SECTION_META,
  PACKING_CATEGORY_META,
  exportEventCateringBrief,
  exportEventDossierMarkdown,
  exportEventPlaylistMarkdown,
} from '../../lib/eventsAnalytics';
import { formatMoney } from '../../lib/finances';
import { CopyIcon, DownloadIcon, ExternalLinkIcon, ImageIcon, PlusIcon } from '../Icons';
import { PoreMeter } from '../PoreMeter';
import { EventCheck, EventEmpty, EventRow, EventSection, EventSelect } from './EventsParts';

export function EventsStudioTab({
  title,
  data,
  modules,
  readOnly,
  onOpenInviteCard,
  onAddMusicCue,
  onToggleMusicConfirmed,
  onDeleteMusicCue,
  onAddPackingItem,
  onTogglePackingDone,
  onDeletePackingItem,
  onExportDossier,
  onExportBudgetCsv,
  onExportGuestsCsv,
  onNotify,
}: {
  title: string;
  data: EventData;
  modules: EventModulesConfig;
  readOnly: boolean;
  onOpenInviteCard: () => void;
  onAddMusicCue: (cue: EventMusicCue) => void;
  onToggleMusicConfirmed: (id: string) => void;
  onDeleteMusicCue: (id: string) => void;
  onAddPackingItem: (item: EventPackingItem) => void;
  onTogglePackingDone: (id: string) => void;
  onDeletePackingItem: (id: string) => void;
  onExportDossier: () => void;
  onExportBudgetCsv: () => void;
  onExportGuestsCsv: () => void;
  onNotify?: (msg: string) => void;
}) {
  const [addingMusic, setAddingMusic] = useState(false);
  const [musicSection, setMusicSection] = useState<EventMusicSection>('cerimonia');
  const [musicMoment, setMusicMoment] = useState('');
  const [musicSong, setMusicSong] = useState('');
  const [musicArtist, setMusicArtist] = useState('');
  const [musicLink, setMusicLink] = useState('');

  const [addingPack, setAddingPack] = useState(false);
  const [packCat, setPackCat] = useState<EventPackingCategory>('kit_dia');
  const [packTitle, setPackTitle] = useState('');
  const [packQty, setPackQty] = useState('1');
  const [packOwner, setPackOwner] = useState('');

  const musicCues = data.musicCues ?? [];
  const packingItems = data.packingItems ?? [];
  const musicDone = musicCues.filter((m) => m.confirmed).length;
  const packingDone = packingItems.filter((p) => p.done).length;
  const packingCents = packingItems.reduce((sum, p) => sum + (p.estimatedCents ?? 0), 0);

  const handleCopyText = async (content: string, message: string) => {
    try {
      await navigator.clipboard.writeText(content);
      onNotify?.(message);
    } catch {
      onNotify?.('Não foi possível copiar automaticamente.');
    }
  };

  const handleAddMusic = (e: FormEvent) => {
    e.preventDefault();
    if (!musicMoment.trim() && !musicSong.trim()) return;
    onAddMusicCue({
      id: makeEventItemId('mus'),
      section: musicSection,
      moment: musicMoment.trim() || 'Momento',
      song: musicSong.trim(),
      artist: musicArtist.trim() || undefined,
      link: sanitizeEventUrl(musicLink),
      confirmed: false,
    });
    setMusicMoment('');
    setMusicSong('');
    setMusicArtist('');
    setMusicLink('');
  };

  const handleAddPacking = (e: FormEvent) => {
    e.preventDefault();
    if (!packTitle.trim()) return;
    onAddPackingItem({
      id: makeEventItemId('pak'),
      category: packCat,
      title: packTitle.trim(),
      quantity: Math.max(1, Math.round(Number(packQty) || 1)),
      owner: packOwner.trim() || undefined,
      done: false,
    });
    setPackTitle('');
    setPackQty('1');
  };

  const outputs: { name: string; about: string; icon: ReactNode; run: () => void }[] = [
    { name: 'Dossiê completo', about: 'Resumo, contratos, roteiro, convidados, músicas e checklist num arquivo de texto', icon: <DownloadIcon size={16} />, run: onExportDossier },
    { name: 'Copiar dossiê', about: 'O mesmo texto, para colar numa mensagem ou numa nota', icon: <CopyIcon size={16} />, run: () => void handleCopyText(exportEventDossierMarkdown(data, title), 'Dossiê completo copiado!') },
    { name: 'Convite em imagem', about: 'Save the date em story, quadrado ou 4:3', icon: <ImageIcon size={16} />, run: onOpenInviteCard },
    { name: 'Resumo para o buffet', about: 'Adultos, crianças, bebês e restrições, copiado', icon: <CopyIcon size={16} />, run: () => void handleCopyText(exportEventCateringBrief(data, title), 'Resumo do buffet copiado!') },
    { name: 'Planilha do orçamento', about: 'Fornecedores e parcelas em CSV', icon: <DownloadIcon size={16} />, run: onExportBudgetCsv },
    { name: 'Planilha de convidados', about: 'Respostas, mesas, presentes e restrições em CSV', icon: <DownloadIcon size={16} />, run: onExportGuestsCsv },
  ];

  return (
    <div className="ev-sections">
      <EventSection title="Levar para fora do app">
        <ul className="ev-outputs">
          {outputs.map((o) => (
            <li key={o.name}>
              <button type="button" onClick={o.run}>
                {o.icon}
                <span className="ev-item-text">
                  <span className="ev-item-title">{o.name}</span>
                  <span className="ev-item-meta"><span>{o.about}</span></span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </EventSection>

      {modules.music && (
        <EventSection
          title="Músicas"
          count={musicCues.length > 0 ? `${musicDone} de ${musicCues.length} confirmadas` : undefined}
          action={
            <span className="ev-phase-side">
              {musicCues.length > 0 && (
                <button type="button" className="ev-link-action" onClick={() => void handleCopyText(exportEventPlaylistMarkdown(data, title), 'Playlist copiada!')}>
                  <CopyIcon size={12} /> Copiar playlist
                </button>
              )}
              {!readOnly && !addingMusic && (
                <button type="button" className="ev-link-action" onClick={() => setAddingMusic(true)}>
                  <PlusIcon size={12} /> Nova música
                </button>
              )}
            </span>
          }
        >
          {addingMusic && !readOnly && (
            <form className="ev-add-form" onSubmit={handleAddMusic}>
              <EventSelect label="Seção musical" value={musicSection} onChange={setMusicSection} options={MUSIC_SECTION_META.map((sec) => [sec.id, sec.label] as const)} />
              <input className="ev-input" placeholder="Momento, como “Entrada”" aria-label="Momento" value={musicMoment} onChange={(e) => setMusicMoment(e.target.value)} autoFocus />
              <input className="ev-input" placeholder="Música" aria-label="Música" value={musicSong} onChange={(e) => setMusicSong(e.target.value)} />
              <input className="ev-input" placeholder="Artista" aria-label="Artista" value={musicArtist} onChange={(e) => setMusicArtist(e.target.value)} />
              <input className="ev-input" placeholder="Link do Spotify ou YouTube" aria-label="Link" value={musicLink} onChange={(e) => setMusicLink(e.target.value)} />
              <span>
                <button type="button" className="ev-btn ev-btn--sm ev-btn--ghost" onClick={() => setAddingMusic(false)}>Fechar</button>
                <button type="submit" className="ev-btn ev-btn--sm ev-btn--primary">Adicionar música</button>
              </span>
            </form>
          )}
          {musicCues.length === 0 && !addingMusic && (
            <EventEmpty title="Nenhuma música ainda.">Entrada, votos, primeira dança, e o que não pode tocar de jeito nenhum.</EventEmpty>
          )}
          {MUSIC_SECTION_META.map((sec) => {
            const items = musicCues.filter((c) => c.section === sec.id);
            if (items.length === 0) return null;
            return (
              <section key={sec.id} className="ev-month">
                <h3>{sec.label}</h3>
                <ul className="ev-list">
                  {items.map((c) => (
                    <EventRow
                      key={c.id}
                      name={c.moment}
                      check={<EventCheck done={Boolean(c.confirmed)} disabled={readOnly} label={c.confirmed ? `Desconfirmar ${c.moment}` : `Confirmar ${c.moment}`} onToggle={() => onToggleMusicConfirmed(c.id)} />}
                      title={c.moment}
                      meta={<span>{c.song ? `${c.song}${c.artist ? `, ${c.artist}` : ''}` : 'Música a definir'}</span>}
                      links={c.link && (
                        <a className="ev-icon-btn ev-icon-btn--bare" href={c.link} target="_blank" rel="noopener noreferrer" aria-label={`Ouvir ${c.song || c.moment}`} title="Ouvir">
                          <ExternalLinkIcon size={14} />
                        </a>
                      )}
                      onDelete={readOnly ? undefined : () => onDeleteMusicCue(c.id)}
                    />
                  ))}
                </ul>
              </section>
            );
          })}
        </EventSection>
      )}

      {modules.packing && (
        <EventSection
          title="Documentos e kit do dia"
          count={packingItems.length > 0 ? `${packingDone} de ${packingItems.length}` : undefined}
          action={
            <span className="ev-phase-side">
              <PoreMeter done={packingDone} total={packingItems.length} label={`${packingDone} de ${packingItems.length} itens prontos`} />
              {!readOnly && !addingPack && (
                <button type="button" className="ev-link-action" onClick={() => setAddingPack(true)}>
                  <PlusIcon size={12} /> Novo item
                </button>
              )}
            </span>
          }
        >
          {packingCents > 0 && <p className="ev-more-line">Deve custar {formatMoney(packingCents, data.currency)} ao todo.</p>}
          {addingPack && !readOnly && (
            <form className="ev-add-form" onSubmit={handleAddPacking}>
              <EventSelect label="Categoria do item" value={packCat} onChange={setPackCat} options={PACKING_CATEGORY_META.map((cat) => [cat.id, cat.label] as const)} />
              <input className="ev-input" placeholder="Item, como “Porta-alianças”" aria-label="Item" value={packTitle} onChange={(e) => setPackTitle(e.target.value)} autoFocus />
              <input type="number" min="1" className="ev-input" value={packQty} onChange={(e) => setPackQty(e.target.value)} aria-label="Quantidade" />
              <input className="ev-input" placeholder="Responsável" aria-label="Responsável" value={packOwner} onChange={(e) => setPackOwner(e.target.value)} />
              <span>
                <button type="button" className="ev-btn ev-btn--sm ev-btn--ghost" onClick={() => setAddingPack(false)}>Fechar</button>
                <button type="submit" className="ev-btn ev-btn--sm ev-btn--primary">Adicionar item</button>
              </span>
            </form>
          )}
          {packingItems.length === 0 && !addingPack && (
            <EventEmpty title="Nada na lista ainda.">Certidões, alianças, kit de costura, envelopes de pagamento, compras.</EventEmpty>
          )}
          {PACKING_CATEGORY_META.map((cat) => {
            const items = packingItems.filter((p) => p.category === cat.id);
            if (items.length === 0) return null;
            return (
              <section key={cat.id} className="ev-month">
                <h3>{cat.label}</h3>
                <ul className="ev-list">
                  {items.map((p) => (
                    <EventRow
                      key={p.id}
                      name={p.title}
                      done={p.done}
                      check={<EventCheck done={p.done} disabled={readOnly} label={p.done ? `Reabrir ${p.title}` : `Concluir ${p.title}`} onToggle={() => onTogglePackingDone(p.id)} />}
                      title={`${p.quantity > 1 ? `${p.quantity}× ` : ''}${p.title}`}
                      meta={p.owner && <span>{p.owner}</span>}
                      side={p.estimatedCents ? <span>{formatMoney(p.estimatedCents, data.currency)}</span> : undefined}
                      onDelete={readOnly ? undefined : () => onDeletePackingItem(p.id)}
                    />
                  ))}
                </ul>
              </section>
            );
          })}
        </EventSection>
      )}
    </div>
  );
}
