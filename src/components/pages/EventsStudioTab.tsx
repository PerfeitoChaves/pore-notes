import { useState, type FormEvent } from 'react';
import {
  buildGoogleMapsUrl,
  makeEventItemId,
  sanitizeEventUrl,
  type EventColorSwatch,
  type EventCoverTheme,
  type EventData,
  type EventModulesConfig,
  type EventMusicCue,
  type EventMusicSection,
  type EventPackingCategory,
  type EventPackingItem,
} from '../../lib/events';
import {
  EVENT_COVER_THEMES,
  MUSIC_SECTION_META,
  PACKING_CATEGORY_META,
  exportEventCateringBrief,
  exportEventDossierMarkdown,
  exportEventPlaylistMarkdown,
} from '../../lib/eventsAnalytics';
import { formatMoney } from '../../lib/finances';
import {
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  EditIcon,
  ExternalLinkIcon,
  ListChecksIcon,
  MapPinIcon,
  PaletteIcon,
  PlusIcon,
  SparklesIcon,
  TrashIcon,
  WalletIcon,
} from '../Icons';
import { PoreMeter } from '../PoreMeter';
import { EventSubIcon } from './EventIcons';

export function EventsStudioTab({
  title,
  data,
  modules,
  readOnly,
  onChangeCoverStyle,
  onAddSwatch,
  onRemoveSwatch,
  onOpenSettings,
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
  onChangeCoverStyle: (theme: EventCoverTheme) => void;
  onAddSwatch: (swatch: EventColorSwatch) => void;
  onRemoveSwatch: (id: string) => void;
  onOpenSettings: () => void;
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
  const [swatchName, setSwatchName] = useState('');
  const [swatchHex, setSwatchHex] = useState('#8b5e3c');

  const [musicSection, setMusicSection] = useState<EventMusicSection>('cerimonia');
  const [musicMoment, setMusicMoment] = useState('');
  const [musicSong, setMusicSong] = useState('');
  const [musicArtist, setMusicArtist] = useState('');
  const [musicLink, setMusicLink] = useState('');

  const [packFilter, setPackFilter] = useState<EventPackingCategory | 'all'>('all');
  const [packCat, setPackCat] = useState<EventPackingCategory>('kit_dia');
  const [packTitle, setPackTitle] = useState('');
  const [packQty, setPackQty] = useState('1');
  const [packOwner, setPackOwner] = useState('');

  const palette = data.palette ?? [];
  const musicCues = data.musicCues ?? [];
  const packingItems = data.packingItems ?? [];
  const visiblePacking = packingItems.filter((p) => packFilter === 'all' || p.category === packFilter);
  const packingDone = packingItems.filter((p) => p.done).length;
  const packingEstimatedCents = packingItems.reduce((sum, p) => sum + (p.estimatedCents ?? 0), 0);

  const ceremonyMaps = buildGoogleMapsUrl(
    [data.ceremonyVenueName, data.ceremonyVenueAddress].filter(Boolean).join(', '),
  );
  const receptionMaps = buildGoogleMapsUrl(
    [data.venueName, data.venueAddress].filter(Boolean).join(', '),
  );

  const handleCopyText = async (content: string, message: string) => {
    try {
      await navigator.clipboard.writeText(content);
      onNotify?.(message);
    } catch {
      onNotify?.('Não foi possível copiar automaticamente.');
    }
  };

  const handleAddSwatch = (e: FormEvent) => {
    e.preventDefault();
    const clean = swatchName.trim();
    if (!clean) return;
    onAddSwatch({ id: makeEventItemId('clr'), name: clean, hex: swatchHex });
    setSwatchName('');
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

  return (
    <div className="ev-stack">
      {/* Identidade Visual & Locais */}
      <section className="ev-card">
        <div className="ev-card-head">
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <PaletteIcon size={16} />
            <h2 className="ev-card-title">Identidade Visual & Locais</h2>
          </div>
          {!readOnly && (
            <button type="button" className="ev-btn ev-btn--sm" onClick={onOpenSettings}>
              <EditIcon size={12} />
              <span>Editar locais & traje</span>
            </button>
          )}
        </div>

        <div className="ev-theme-grid" role="radiogroup" aria-label="Tema editorial do evento">
          {EVENT_COVER_THEMES.map((t) => {
            const active = (data.coverStyle ?? 'champagne') === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={readOnly}
                className={`ev-theme-card${active ? ' is-selected' : ''}`}
                onClick={() => onChangeCoverStyle(t.id)}
              >
                <span className="ev-theme-swatch" style={{ background: t.swatch }} />
                <strong>{t.label}</strong>
                <small>{t.description}</small>
              </button>
            );
          })}
        </div>

        <div className={modules.ceremony ? 'ev-two-col ev-two-col--even' : 'ev-one-col'}>
          {modules.ceremony && (
            <div className="ev-venue-box">
              <span className="ev-kpi-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <EventSubIcon kind="ceremony_venue" size={14} />
                <span>Cerimônia</span>
              </span>
              <strong>{data.ceremonyVenueName || 'Ainda não definida'}</strong>
              <span className="ev-kpi-sub">
                {[data.ceremonyTime ? `Às ${data.ceremonyTime}` : '', data.ceremonyVenueAddress]
                  .filter(Boolean)
                  .join(' · ') || 'Clique em “Editar locais & traje” para cadastrar.'}
              </span>
              {ceremonyMaps && (
                <a className="ev-link-pill" href={ceremonyMaps} target="_blank" rel="noopener noreferrer">
                  <MapPinIcon size={12} />
                  <span>Abrir no Maps</span>
                </a>
              )}
            </div>
          )}

          <div className="ev-venue-box">
            <span className="ev-kpi-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <EventSubIcon kind="reception_venue" size={14} />
              <span>Recepção / Festa</span>
            </span>
            <strong>{data.venueName || 'Ainda não definida'}</strong>
            <span className="ev-kpi-sub">
              {[data.eventTime ? `Às ${data.eventTime}` : '', data.venueAddress]
                .filter(Boolean)
                .join(' · ') || 'Clique em “Editar locais & traje” para cadastrar.'}
            </span>
            {receptionMaps && (
              <a className="ev-link-pill" href={receptionMaps} target="_blank" rel="noopener noreferrer">
                <MapPinIcon size={12} />
                <span>Abrir no Maps</span>
              </a>
            )}
          </div>
        </div>

        <div className="ev-palette-section">
          <div className="ev-cat-top">
            <strong style={{ fontSize: '0.84rem' }}>Paleta de cores ({palette.length})</strong>
            <span className="ev-kpi-sub">
              {[data.eventStyle, data.dressCode ? `Traje: ${data.dressCode}` : ''].filter(Boolean).join(' · ')}
            </span>
          </div>
          {palette.length > 0 && (
            <div className="ev-palette-row">
              {palette.map((sw) => (
                <div key={sw.id} className="ev-swatch-card">
                  <span className="ev-swatch-color" style={{ background: sw.hex }} />
                  <div className="ev-swatch-meta">
                    <strong>{sw.name}</strong>
                    <small>{sw.hex.toUpperCase()}</small>
                  </div>
                  {!readOnly && (
                    <button
                      type="button"
                      className="ev-icon-btn ev-icon-btn--bare ev-icon-btn--danger"
                      aria-label={`Remover cor ${sw.name}`}
                      onClick={() => onRemoveSwatch(sw.id)}
                    >
                      <TrashIcon size={12} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
          {!readOnly && (
            <form className="ev-inline-add" onSubmit={handleAddSwatch}>
              <input
                type="color"
                className="ev-color-input"
                value={swatchHex}
                onChange={(e) => setSwatchHex(e.target.value)}
                aria-label="Escolher cor da paleta"
              />
              <input
                className="ev-input"
                placeholder="Nome da cor (ex.: Verde Sálvia)"
                value={swatchName}
                onChange={(e) => setSwatchName(e.target.value)}
              />
              <button type="submit" className="ev-btn ev-btn--sm">
                <PlusIcon size={12} />
                <span>Adicionar cor</span>
              </button>
            </form>
          )}
        </div>
      </section>

      {/* Músicas & Momentos */}
      {modules.music && <section className="ev-card">
        <div className="ev-card-head">
          <div>
            <h2 className="ev-card-title">Trilha Sonora & Músicas ({musicCues.length})</h2>
            <span className="ev-kpi-sub">
              {musicCues.filter((m) => m.confirmed).length} confirmada(s) · envie para o DJ ou banda em 1 clique
            </span>
          </div>
          <button
            type="button"
            className="ev-btn ev-btn--sm"
            onClick={() => void handleCopyText(exportEventPlaylistMarkdown(data, title), 'Playlist copiada!')}
          >
            <CopyIcon size={12} />
            <span>Copiar playlist</span>
          </button>
        </div>

        <div className="ev-music-grid">
          {MUSIC_SECTION_META.map((sec) => {
            const items = musicCues.filter((c) => c.section === sec.id);
            return (
              <div key={sec.id} className="ev-music-col">
                <div className="ev-cat-top">
                  <strong style={{ fontSize: '0.86rem', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <EventSubIcon kind={sec.id} size={14} />
                    <span>{sec.label}</span>
                  </strong>
                  <span className="ev-badge">{items.length}</span>
                </div>
                <span className="ev-kpi-sub">{sec.hint}</span>
                {items.length === 0 ? (
                  <span className="ev-kpi-sub" style={{ fontStyle: 'italic' }}>Nenhuma música ainda.</span>
                ) : (
                  <ul className="ev-row-list">
                    {items.map((c) => (
                      <li key={c.id} className={`ev-row${c.confirmed ? ' is-done' : ''}`} style={{ padding: '8px 10px' }}>
                        <button
                          type="button"
                          className={`ev-check${c.confirmed ? ' is-checked' : ''}`}
                          disabled={readOnly}
                          aria-label={c.confirmed ? `Desconfirmar ${c.moment}` : `Confirmar ${c.moment}`}
                          onClick={() => onToggleMusicConfirmed(c.id)}
                        >
                          {c.confirmed && <CheckIcon size={12} />}
                        </button>
                        <div className="ev-row-body">
                          <span className="ev-row-title" style={{ fontSize: '0.82rem' }}>{c.moment}</span>
                          <span className="ev-kpi-sub">
                            {c.song ? `${c.song}${c.artist ? ` — ${c.artist}` : ''}` : 'Música a definir'}
                          </span>
                          {c.link && (
                            <a className="ev-link-pill" style={{ alignSelf: 'flex-start', marginTop: 2 }} href={c.link} target="_blank" rel="noopener noreferrer">
                              <ExternalLinkIcon size={12} />
                              <span>Ouvir</span>
                            </a>
                          )}
                        </div>
                        {!readOnly && (
                          <button
                            type="button"
                            className="ev-icon-btn ev-icon-btn--bare ev-icon-btn--danger"
                            aria-label={`Excluir ${c.moment}`}
                            onClick={() => onDeleteMusicCue(c.id)}
                          >
                            <TrashIcon size={12} />
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>

        {!readOnly && (
          <form className="ev-inline-add" onSubmit={handleAddMusic}>
            <select
              className="ev-select"
              style={{ flex: '0 0 140px' }}
              value={musicSection}
              onChange={(e) => setMusicSection(e.target.value as EventMusicSection)}
              aria-label="Seção musical"
            >
              {MUSIC_SECTION_META.map((sec) => (
                <option key={sec.id} value={sec.id}>{sec.label}</option>
              ))}
            </select>
            <input
              className="ev-input"
              placeholder="Momento (ex.: Entrada)"
              value={musicMoment}
              onChange={(e) => setMusicMoment(e.target.value)}
            />
            <input
              className="ev-input"
              placeholder="Música"
              value={musicSong}
              onChange={(e) => setMusicSong(e.target.value)}
            />
            <input
              className="ev-input"
              placeholder="Artista"
              value={musicArtist}
              onChange={(e) => setMusicArtist(e.target.value)}
            />
            <input
              className="ev-input"
              placeholder="Link (Spotify/YouTube)"
              value={musicLink}
              onChange={(e) => setMusicLink(e.target.value)}
            />
            <button type="submit" className="ev-btn ev-btn--sm ev-btn--primary">
              Adicionar música
            </button>
          </form>
        )}
      </section>}

      {/* Documentos, Compras & Kit do Dia */}
      {modules.packing && <section className="ev-card">
        <div className="ev-card-head">
          <div>
            <h2 className="ev-card-title">Documentos, Compras & Kit do Dia ({packingDone}/{packingItems.length})</h2>
            <div className="ev-card-meter-row">
              {packingEstimatedCents > 0 && (
                <span className="ev-kpi-sub">
                  Estimativa total: {formatMoney(packingEstimatedCents, data.currency)}
                </span>
              )}
              <PoreMeter
                done={packingDone}
                total={packingItems.length}
                label={`${packingDone} de ${packingItems.length} itens prontos`}
              />
            </div>
          </div>
          <span className="ev-badge ev-badge--ok">
            {packingItems.length > 0 ? Math.round((packingDone / packingItems.length) * 100) : 0}%
          </span>
        </div>

        <div className="ev-chip-row" role="group" aria-label="Filtrar checklist do dia">
          <button
            type="button"
            className={`ev-chip${packFilter === 'all' ? ' is-active' : ''}`}
            onClick={() => setPackFilter('all')}
          >
            Todos
          </button>
          {PACKING_CATEGORY_META.map((cat) => (
            <button
              key={cat.id}
              type="button"
              className={`ev-chip${packFilter === cat.id ? ' is-active' : ''}`}
              onClick={() => setPackFilter(cat.id)}
            >
              <EventSubIcon kind={cat.id} size={12} />
              <span>{cat.label}</span>
            </button>
          ))}
        </div>

        {visiblePacking.length === 0 ? (
          <div className="ev-empty">
            <strong>Nenhum item neste filtro.</strong>
            <span>Liste certidões, kit costura, envelopes de pagamento, alianças e compras DIY.</span>
          </div>
        ) : (
          <ul className="ev-row-list">
            {visiblePacking.map((p) => {
              const catLabel = PACKING_CATEGORY_META.find((c) => c.id === p.category)?.label ?? p.category;
              return (
                <li key={p.id} className={`ev-row${p.done ? ' is-done' : ''}`}>
                  <button
                    type="button"
                    className={`ev-check${p.done ? ' is-checked' : ''}`}
                    disabled={readOnly}
                    aria-label={p.done ? `Reabrir ${p.title}` : `Concluir ${p.title}`}
                    onClick={() => onTogglePackingDone(p.id)}
                  >
                    {p.done && <CheckIcon size={12} />}
                  </button>
                  <div className="ev-row-body">
                    <span className="ev-row-title">{p.quantity > 1 ? `${p.quantity}× ` : ''}{p.title}</span>
                    <div className="ev-row-meta">
                      <span className="ev-badge">{catLabel}</span>
                      {p.owner && <span>Resp.: {p.owner}</span>}
                      {p.estimatedCents ? <span>{formatMoney(p.estimatedCents, data.currency)}</span> : null}
                    </div>
                  </div>
                  {!readOnly && (
                    <button
                      type="button"
                      className="ev-icon-btn ev-icon-btn--bare ev-icon-btn--danger"
                      aria-label={`Excluir ${p.title}`}
                      onClick={() => onDeletePackingItem(p.id)}
                    >
                      <TrashIcon size={14} />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {!readOnly && (
          <form className="ev-inline-add" onSubmit={handleAddPacking}>
            <select
              className="ev-select"
              style={{ flex: '0 0 180px' }}
              value={packCat}
              onChange={(e) => setPackCat(e.target.value as EventPackingCategory)}
              aria-label="Categoria do item"
            >
              {PACKING_CATEGORY_META.map((cat) => (
                <option key={cat.id} value={cat.id}>{cat.label}</option>
              ))}
            </select>
            <input
              className="ev-input"
              placeholder="Item (ex.: Porta-alianças)"
              value={packTitle}
              onChange={(e) => setPackTitle(e.target.value)}
            />
            <input
              type="number"
              min="1"
              className="ev-input"
              style={{ flex: '0 0 74px' }}
              value={packQty}
              onChange={(e) => setPackQty(e.target.value)}
              aria-label="Quantidade"
            />
            <input
              className="ev-input"
              style={{ flex: '0 0 140px' }}
              placeholder="Responsável"
              value={packOwner}
              onChange={(e) => setPackOwner(e.target.value)}
            />
            <button type="submit" className="ev-btn ev-btn--sm ev-btn--primary">
              Adicionar item
            </button>
          </form>
        )}
      </section>}

      {/* Central de Dossiê & Exportação */}
      <section className="ev-card">
        <div className="ev-card-head">
          <h2 className="ev-card-title">Central de Dossiê & Exportação</h2>
        </div>
        <div className="ev-dossier-grid">
          <button type="button" className="ev-dossier-card ev-dossier-card--featured" onClick={onOpenInviteCard}>
            <SparklesIcon size={16} />
            <strong>Cartão Save the Date (.png)</strong>
            <span>Gerar convite visual em Story, Quadrado ou 4:3</span>
          </button>
          <button type="button" className="ev-dossier-card" onClick={onExportDossier}>
            <DownloadIcon size={16} />
            <strong>Dossiê Completo (.md)</strong>
            <span>Resumo, contratos, Pix, roteiro, convidados, trilha e checklist</span>
          </button>
          <button
            type="button"
            className="ev-dossier-card"
            onClick={() => void handleCopyText(exportEventDossierMarkdown(data, title), 'Dossiê completo copiado!')}
          >
            <CopyIcon size={16} />
            <strong>Copiar Dossiê</strong>
            <span>Pronto para enviar ao cerimonial ou colar numa nota</span>
          </button>
          <button
            type="button"
            className="ev-dossier-card"
            onClick={() => void handleCopyText(exportEventCateringBrief(data, title), 'Resumo do buffet copiado!')}
          >
            <ListChecksIcon size={16} />
            <strong>Briefing do Buffet</strong>
            <span>Adultos, crianças (meia), bebês e restrições alimentares</span>
          </button>
          <button type="button" className="ev-dossier-card" onClick={onExportBudgetCsv}>
            <WalletIcon size={16} />
            <strong>Orçamento (.csv)</strong>
            <span>Planilha completa de fornecedores e parcelas</span>
          </button>
          <button type="button" className="ev-dossier-card" onClick={onExportGuestsCsv}>
            <DownloadIcon size={16} />
            <strong>Convidados (.csv)</strong>
            <span>Lista com RSVP, prioridade, mesas, presentes e restrições</span>
          </button>
        </div>
      </section>
    </div>
  );
}
