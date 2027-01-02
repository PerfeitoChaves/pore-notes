import { useModalStage } from '../ModalPresence';
import { createPortal } from 'react-dom';
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useBackLayer } from '../../hooks/useBackLayer';
import {
  CALENDAR_COLORS,
  describeRepeat,
  clockAt,
  isHHMM,
  isIsoDate,
  isValidCover,
  mapUrlOf,
  moveRepeatDay,
  minutesOf,
  timedLength,
  parseIso,
  toIso,
  weekday,
  WEEKDAY_SHORT,
  type CalContact,
  type CalItem,
  type CalItemKind,
  type NativeCalendar,
  type RepeatRule,
  ALL_DAY_REMINDER_PRESETS,
  reminderLabel,
  TIMED_REMINDER_PRESETS,
} from '../../lib/calendar';
import { getUrlHost, isPreviewableUrl, useLinkPreview } from '../../lib/linkPreview';
import { saveMediaFile } from '../../lib/mediaStore';
import { searchPlaces, type PlaceSuggestion } from '../../lib/placeSearch';
import { makePageItemId } from '../../lib/pageTypes';
import {
  AlignLeftIcon,
  BellIcon,
  CalendarGridIcon,
  CloseIcon,
  ClockIcon,
  CopyIcon,
  ExternalLinkIcon,
  ImageIcon,
  LinkIcon,
  MapPinIcon,
  PaletteIcon,
  RepeatIcon,
  TrashIcon,
  UserPlusIcon,
  UsersIcon,
} from '../Icons';
import { Avatar, COVER_PRESETS, CoverView } from './CalendarBits';

export type RepeatPreset =
  | 'none'
  | 'daily'
  | 'weekdays'
  | 'weekly'
  | 'monthly'
  | 'monthly-weekday'
  | 'quarterly'
  | 'semiannual'
  | 'yearly'
  | 'custom';

function presetOf(rule: RepeatRule | undefined): RepeatPreset {
  if (!rule) return 'none';
  const n = rule.interval || 1;
  if (rule.freq === 'daily' && n === 1) return 'daily';
  if (rule.freq === 'weekly' && n === 1) {
    const days = (rule.byWeekday ?? []).join(',');
    if (days === '1,2,3,4,5') return 'weekdays';
    if (!rule.byWeekday || rule.byWeekday.length <= 1) return 'weekly';
    return 'custom';
  }
  if (rule.freq === 'monthly' && rule.monthlyBy === 'weekday' && n === 1) return 'monthly-weekday';
  if (rule.freq === 'monthly' && rule.monthlyBy !== 'weekday') {
    if (n === 1) return 'monthly';
    if (n === 3) return 'quarterly';
    if (n === 6) return 'semiannual';
  }
  if (rule.freq === 'yearly' && n === 1) return 'yearly';
  return 'custom';
}

function ruleOfPreset(preset: RepeatPreset, date: string, current?: RepeatRule): RepeatRule | undefined {
  const keepEnd = { until: current?.until, count: current?.count };
  switch (preset) {
    case 'none':
      return undefined;
    case 'daily':
      return { freq: 'daily', interval: 1, ...keepEnd };
    case 'weekdays':
      return { freq: 'weekly', interval: 1, byWeekday: [1, 2, 3, 4, 5], ...keepEnd };
    case 'weekly':
      return { freq: 'weekly', interval: 1, byWeekday: [weekday(date)], ...keepEnd };
    case 'monthly':
      return { freq: 'monthly', interval: 1, monthlyBy: 'monthday', ...keepEnd };
    case 'monthly-weekday':
      return { freq: 'monthly', interval: 1, monthlyBy: 'weekday', ...keepEnd };
    case 'quarterly':
      return { freq: 'monthly', interval: 3, monthlyBy: 'monthday', ...keepEnd };
    case 'semiannual':
      return { freq: 'monthly', interval: 6, monthlyBy: 'monthday', ...keepEnd };
    case 'yearly':
      return { freq: 'yearly', interval: 1, ...keepEnd };
    case 'custom':
      return current ?? { freq: 'weekly', interval: 1, byWeekday: [weekday(date)] };
  }
}

export const AVATAR_COLORS = ['#3f51b5', '#0b8043', '#d93025', '#e8a800', '#8e24aa', '#039be5', '#f4511e', '#5f6368', '#e67c73', '#33b679'];

export function Prop({ icon, label, children, align = 'center' }: { icon: ReactNode; label: string; children: ReactNode; align?: 'center' | 'start' }) {
  return (
    <div className={`cal-prop cal-prop--${align}`}>
      <span className="cal-prop-icon" title={label} aria-hidden="true">
        {icon}
      </span>
      <span className="cal-prop-label">{label}</span>
      <div className="cal-prop-value">{children}</div>
    </div>
  );
}

/* ───────────────────────────── Reminders ───────────────────────────── */

function notificationState(): NotificationPermission | 'unsupported' {
  return typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
}

function ReminderField({
  value,
  allDay,
  onChange,
}: {
  value: number[];
  allDay: boolean;
  onChange: (next: number[]) => void;
}) {
  const [permission, setPermission] = useState(notificationState);
  const presets = (allDay ? ALL_DAY_REMINDER_PRESETS : TIMED_REMINDER_PRESETS).filter((m) => !value.includes(m));
  const add = (minutes: number) => {
    onChange([...new Set([...value, minutes])].sort((a, b) => a - b));
    // Ask once, from the click itself (browsers only allow it from a user gesture).
    if (notificationState() === 'default') {
      void Notification.requestPermission().then(() => setPermission(notificationState()));
    }
  };
  return (
    <div className="cal-reminders">
      {value.map((m) => (
        <span key={m} className="cal-reminder-chip">
          {reminderLabel(m, allDay)}
          <button type="button" onClick={() => onChange(value.filter((x) => x !== m))} aria-label={`Remover lembrete ${reminderLabel(m, allDay)}`}>
            <CloseIcon size={12} />
          </button>
        </span>
      ))}
      {presets.length > 0 && value.length < 8 && (
        <select
          className="cal-input cal-input--select cal-reminder-add"
          value=""
          onChange={(e) => e.target.value !== '' && add(Number(e.target.value))}
          aria-label="Adicionar lembrete"
        >
          <option value="">{value.length ? 'Outro lembrete…' : 'Adicionar lembrete…'}</option>
          {presets.map((m) => (
            <option key={m} value={m}>
              {reminderLabel(m, allDay)}
            </option>
          ))}
        </select>
      )}
      {value.length > 0 && permission === 'denied' && (
        <span className="cal-hint">As notificações estão bloqueadas no navegador: o aviso aparece dentro do pore.</span>
      )}
      {value.length > 0 && permission !== 'denied' && (
        <span className="cal-hint">Avisa enquanto o pore. estiver aberto (mesmo em outra aba).</span>
      )}
    </div>
  );
}

/* ───────────────────────────── People ───────────────────────────── */

function PeopleField({
  selected,
  contacts,
  onChange,
  onCreateContact,
}: {
  selected: string[];
  contacts: CalContact[];
  onChange: (ids: string[]) => void;
  onCreateContact: (name: string, email?: string) => CalContact;
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const byId = useMemo(() => new Map(contacts.map((c) => [c.id, c])), [contacts]);
  const q = query.trim().toLowerCase();
  const matches = useMemo(
    () =>
      contacts
        .filter((c) => !selected.includes(c.id))
        .filter((c) => !q || c.name.toLowerCase().includes(q) || c.email?.toLowerCase().includes(q))
        .slice(0, 6),
    [contacts, selected, q],
  );
  const exact = contacts.some((c) => c.name.toLowerCase() === q || c.email?.toLowerCase() === q);
  const canCreate = q.length > 0 && !exact;
  const options = matches.length + (canCreate ? 1 : 0);

  const pick = (index: number) => {
    if (index < matches.length) {
      onChange([...selected, matches[index].id]);
    } else if (canCreate) {
      const raw = query.trim();
      const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw);
      const name = isEmail ? raw.split('@')[0].replace(/[._-]+/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase()) : raw;
      const contact = onCreateContact(name, isEmail ? raw : undefined);
      onChange([...selected, contact.id]);
    }
    setQuery('');
    setActive(0);
  };

  return (
    <div className="cal-people">
      {selected.map((id) => {
        const c = byId.get(id);
        if (!c) return null;
        return (
          <span key={id} className="cal-person-chip">
            <Avatar contact={c} size={20} />
            <span className="cal-person-name">{c.name}</span>
            <button type="button" aria-label={`Remover ${c.name}`} onClick={() => onChange(selected.filter((x) => x !== id))}>
              <CloseIcon size={12} />
            </button>
          </span>
        );
      })}
      <div className="cal-combo">
        <input
          className="cal-ghost-input"
          placeholder={selected.length ? 'Adicionar pessoa' : 'Adicionar pessoas ou e-mails'}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            setActive(0);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => window.setTimeout(() => setOpen(false), 120)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((a) => Math.min(options - 1, a + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((a) => Math.max(0, a - 1));
            } else if ((e.key === 'Enter' || e.key === ',') && options > 0 && q) {
              e.preventDefault();
              pick(active);
            } else if (e.key === 'Backspace' && !query && selected.length) {
              onChange(selected.slice(0, -1));
            }
          }}
          aria-label="Pessoas"
          role="combobox"
          aria-expanded={open && options > 0}
          autoComplete="off"
        />
        {open && options > 0 && (
          <div className="cal-combo-list" role="listbox">
            {matches.map((c, i) => (
              <button
                key={c.id}
                type="button"
                role="option"
                aria-selected={i === active}
                className={`cal-combo-item${i === active ? ' is-active' : ''}`}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(i)}
              >
                <Avatar contact={c} size={24} />
                <span className="cal-combo-main">
                  <span className="cal-combo-title">{c.name}</span>
                  {c.email && <span className="cal-combo-sub">{c.email}</span>}
                </span>
              </button>
            ))}
            {canCreate && (
              <button
                type="button"
                role="option"
                aria-selected={active === matches.length}
                className={`cal-combo-item${active === matches.length ? ' is-active' : ''}`}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActive(matches.length)}
                onClick={() => pick(matches.length)}
              >
                <span className="cal-combo-icon">
                  <UserPlusIcon size={14} />
                </span>
                <span className="cal-combo-main">
                  <span className="cal-combo-title">Adicionar “{query.trim()}”</span>
                  <span className="cal-combo-sub">Novo contato</span>
                </span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/* ───────────────────────────── Place ───────────────────────────── */

function PlaceField({
  value,
  address,
  geo,
  onChange,
}: {
  value: string;
  address?: string;
  geo?: { lat: number; lon: number };
  onChange: (next: { location?: string; locationAddress?: string; geo?: { lat: number; lon: number } }) => void;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [results, setResults] = useState<PlaceSuggestion[]>([]);
  const [status, setStatus] = useState<'idle' | 'loading' | 'error'>('idle');
  const [typed, setTyped] = useState(false);

  useEffect(() => {
    if (!typed || value.trim().length < 3) {
      setResults([]);
      setStatus('idle');
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setStatus('loading');
      searchPlaces(value, controller.signal)
        .then((places) => {
          setResults(places);
          setStatus('idle');
          setActive(0);
        })
        .catch((err: unknown) => {
          if ((err as Error)?.name !== 'AbortError') setStatus('error');
        });
    }, 320);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [value, typed]);

  const pick = (p: PlaceSuggestion) => {
    onChange({
      location: p.name,
      locationAddress: p.address || undefined,
      geo: p.lat !== undefined && p.lon !== undefined ? { lat: p.lat, lon: p.lon } : undefined,
    });
    setTyped(false);
    setOpen(false);
    setResults([]);
  };

  const mapUrl = value.trim() ? mapUrlOf({ location: value, locationAddress: address, geo }) : null;

  return (
    <div className="cal-place">
      <div className="cal-combo">
        <input
          className="cal-ghost-input"
          placeholder="Adicionar local ou endereço"
          value={value}
          onChange={(e) => {
            onChange({ location: e.target.value, locationAddress: undefined, geo: undefined });
            setTyped(true);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => window.setTimeout(() => setOpen(false), 120)}
          onKeyDown={(e) => {
            if (!open || results.length === 0) return;
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((a) => Math.min(results.length - 1, a + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((a) => Math.max(0, a - 1));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              pick(results[active]);
            }
          }}
          aria-label="Local"
          role="combobox"
          aria-expanded={open && results.length > 0}
          autoComplete="off"
        />
        {status === 'loading' && <span className="cal-combo-spinner" aria-label="Buscando lugares" />}
        {open && results.length > 0 && (
          <div className="cal-combo-list" role="listbox">
            {results.map((p, i) => (
              <button
                key={`${p.name}|${p.address}`}
                type="button"
                role="option"
                aria-selected={i === active}
                className={`cal-combo-item${i === active ? ' is-active' : ''}`}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(p)}
              >
                <span className="cal-combo-icon">
                  <MapPinIcon size={14} />
                </span>
                <span className="cal-combo-main">
                  <span className="cal-combo-title">{p.name}</span>
                  {p.address && <span className="cal-combo-sub">{p.address}</span>}
                </span>
              </button>
            ))}
            <span className="cal-combo-foot">Sugestões do OpenStreetMap</span>
          </div>
        )}
      </div>
      {(address || mapUrl) && (
        <div className="cal-place-meta">
          {address && <span className="cal-place-address">{address}</span>}
          {mapUrl && (
            <a href={mapUrl} target="_blank" rel="noopener noreferrer" className="cal-inline-link">
              Abrir no mapa <ExternalLinkIcon size={12} />
            </a>
          )}
        </div>
      )}
      {status === 'error' && <span className="cal-hint">Sugestões indisponíveis agora; o texto digitado é salvo mesmo assim.</span>}
    </div>
  );
}

/* ───────────────────────────── Link ───────────────────────────── */

function LinkField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const trimmed = value.trim();
  const valid = /^https?:\/\/\S+\.\S+/i.test(trimmed);
  const state = useLinkPreview(trimmed, valid && isPreviewableUrl(trimmed));
  const preview = state.status === 'ready' ? state.preview : null;
  const [imgFailed, setImgFailed] = useState(false);
  useEffect(() => setImgFailed(false), [preview?.image]);
  return (
    <div className="cal-linkfield">
      <input
        className="cal-ghost-input"
        placeholder="Colar um link (reunião, documento, site…)"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label="Link"
        inputMode="url"
        autoComplete="off"
      />
      {valid && (
        <a className="cal-link-card" href={trimmed} target="_blank" rel="noopener noreferrer">
          {preview?.image && !imgFailed ? (
            <img
              className="cal-link-card-img"
              src={preview.image}
              alt=""
              referrerPolicy="no-referrer"
              loading="lazy"
              onError={() => setImgFailed(true)}
            />
          ) : (
            <span className="cal-link-card-img cal-link-card-img--empty">
              <LinkIcon size={16} />
            </span>
          )}
          <span className="cal-link-card-body">
            <span className="cal-link-card-title">
              {state.status === 'loading' ? 'Carregando prévia…' : preview?.title || getUrlHost(trimmed)}
            </span>
            {preview?.description && <span className="cal-link-card-desc">{preview.description}</span>}
            <span className="cal-link-card-host">
              {preview?.favicon && <img src={preview.favicon} alt="" width={12} height={12} referrerPolicy="no-referrer" />}
              {getUrlHost(preview?.url || trimmed)}
            </span>
          </span>
        </a>
      )}
    </div>
  );
}

/* ───────────────────────────── Cover picker ───────────────────────────── */

function CoverPicker({
  ownerNoteId,
  onPick,
  onClose,
}: {
  ownerNoteId: string;
  onPick: (cover: string) => void;
  onClose: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const applyUrl = () => (isValidCover(url.trim()) && url.trim().startsWith('https://') ? onPick(url.trim()) : setError('Use um link https de imagem.'));
  return (
    <div className="cal-cover-picker" role="dialog" aria-label="Escolher capa">
      <div className="cal-cover-picker-head">
        <span>Escolher capa</span>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar">
          <CloseIcon size={12} />
        </button>
      </div>
      <div className="cal-cover-grid">
        {COVER_PRESETS.map((p) => (
          <button key={p.value} type="button" className="cal-cover-swatch" style={{ backgroundImage: p.css }} title={p.label} aria-label={p.label} onClick={() => onPick(p.value)} />
        ))}
      </div>
      <div className="cal-cover-picker-row">
        <button type="button" className="cal-btn cal-btn--soft" disabled={busy} onClick={() => fileRef.current?.click()}>
          <ImageIcon size={14} />
          {busy ? 'Enviando…' : 'Enviar imagem do computador'}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            if (!file.type.startsWith('image/')) {
              setError('Escolha um arquivo de imagem.');
              return;
            }
            setBusy(true);
            try {
              const meta = await saveMediaFile(file, file.name, ownerNoteId);
              onPick(`media:${meta.id}`);
            } catch {
              setError('Não foi possível salvar a imagem.');
            } finally {
              setBusy(false);
            }
          }}
        />
      </div>
      <div className="cal-cover-picker-row">
        <input
          className="cal-input"
          placeholder="ou cole o link de uma imagem (https://…)"
          value={url}
          onChange={(e) => {
            setUrl(e.target.value);
            setError('');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              applyUrl();
            }
          }}
          aria-label="Link da imagem"
        />
        <button type="button" className="cal-btn cal-btn--soft" onClick={applyUrl}>
          Usar
        </button>
      </div>
      {error && <span className="cal-hint cal-hint--error">{error}</span>}
    </div>
  );
}

/* ───────────────────────────── Editor ───────────────────────────── */

export interface EventEditorProps {
  item: CalItem;
  isNew: boolean;
  calendars: NativeCalendar[];
  contacts: CalContact[];
  ownerNoteId: string;
  /** Agenda-page items: only title, time and notes apply. */
  limited?: 'agenda' | null;
  /** Shown instead of the save button: the item can be read (and copied) but not changed. */
  readOnlyNote?: string;
  onSave: (item: CalItem, newContacts: CalContact[]) => void;
  onDelete?: () => void;
  onDuplicate?: (draft: CalItem, newContacts: CalContact[]) => void;
  onClose: () => void;
}

export function EventEditor({
  item,
  isNew,
  calendars,
  contacts,
  ownerNoteId,
  limited,
  readOnlyNote,
  onSave,
  onDelete,
  onDuplicate,
  onClose,
}: EventEditorProps) {
  const stage = useModalStage();

  const [draft, setDraft] = useState<CalItem>(item);
  const [preset, setPreset] = useState<RepeatPreset>(() => presetOf(item.repeat));
  const [endMode, setEndMode] = useState<'never' | 'until' | 'count'>(
    item.repeat?.until ? 'until' : item.repeat?.count ? 'count' : 'never',
  );
  const [newContacts, setNewContacts] = useState<CalContact[]>([]);
  const [coverPicker, setCoverPicker] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const notesRef = useRef<HTMLTextAreaElement>(null);
  const allContacts = useMemo(() => [...contacts, ...newContacts], [contacts, newContacts]);
  /** What can only be read has no use for the fields that are empty. */
  const shows = (has: unknown) => !readOnlyNote || Boolean(has);

  useEffect(() => {
    if (isNew) titleRef.current?.focus();
    const el = notesRef.current;
    if (el && el.value) {
      el.style.height = 'auto';
      el.style.height = `${Math.min(360, el.scrollHeight + 2)}px`;
    }
  }, [isNew]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // The "which occurrences?" dialog sits on top and handles its own keys.
      if (document.querySelector('.cal-scope-dialog')) return;
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (coverPicker) setCoverPicker(false);
        else onClose();
      }
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !readOnlyNote) {
        e.preventDefault();
        formRef.current?.requestSubmit();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose, coverPicker, readOnlyNote]);
  // Android's back, like Escape: the cover picker first, then the sheet. The
  // "which occurrences?" dialog registers after this one, so it closes first.
  useBackLayer(true, () => {
    if (coverPicker) setCoverPicker(false);
    else onClose();
  });

  const set = (patch: Partial<CalItem>) => setDraft((d) => ({ ...d, ...patch }));
  const setRepeat = (rule: RepeatRule | undefined) => set({ repeat: rule });

  const multiDay = Boolean(draft.endDate && draft.endDate > draft.date);
  const repeatLabel = useMemo(() => describeRepeat(draft.repeat, draft.date), [draft.repeat, draft.date]);
  const d = parseIso(draft.date);
  const nth = Math.ceil(d.getDate() / 7);
  const calendarColor = calendars.find((c) => c.id === draft.calendarId)?.color ?? '#3f51b5';
  const effectiveColor = draft.color ?? calendarColor;
  const customColor = Boolean(draft.color && !CALENDAR_COLORS.some((c) => c.value === draft.color));

  const finalize = (): CalItem | null => {
    const next: CalItem = { ...draft, title: draft.title.trim(), updatedAt: Date.now() };
    if (!isIsoDate(next.date)) return null;
    if (next.allDay) {
      delete next.start;
      delete next.end;
    } else {
      if (!isHHMM(next.start)) next.start = '09:00';
      if (!isHHMM(next.end) || next.end === next.start) {
        next.end = clockAt(minutesOf(next.start as string) + 60);
      }
    }
    if (!next.endDate || next.endDate <= next.date) delete next.endDate;
    if (next.repeat) {
      const rule = { ...next.repeat };
      if (endMode !== 'until') delete rule.until;
      if (endMode !== 'count') delete rule.count;
      next.repeat = rule;
    }
    for (const key of ['location', 'notes', 'link'] as const) {
      const v = next[key]?.trim();
      if (v) next[key] = v;
      else delete next[key];
    }
    if (next.link && !/^https?:\/\//i.test(next.link)) next.link = `https://${next.link}`;
    if (!next.location) {
      delete next.locationAddress;
      delete next.geo;
    }
    if (!next.people?.length) delete next.people;
    return next;
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const next = finalize();
    if (!next) return;
    const used = new Set(next.people ?? []);
    onSave(next, newContacts.filter((c) => used.has(c.id)));
  };

  const createContact = (name: string, email?: string): CalContact => {
    const contact: CalContact = {
      id: makePageItemId('pessoa'),
      name: name.slice(0, 120),
      color: AVATAR_COLORS[(contacts.length + newContacts.length) % AVATAR_COLORS.length],
      ...(email ? { email } : {}),
    };
    setNewContacts((list) => [...list, contact]);
    return contact;
  };

  const kindLabel = draft.kind === 'task' ? 'tarefa' : 'evento';
  const hasCover = Boolean(draft.cover);
  const emails = (draft.people ?? [])
    .map((id) => allContacts.find((c) => c.id === id)?.email)
    .filter((x): x is string => Boolean(x));

  return createPortal(
    <div data-motion={stage}
      className="cal-editor-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        ref={formRef}
        data-motion={stage}
        className={`cal-sheet${hasCover ? ' has-cover' : ''}`}
        style={{ '--cal-color': effectiveColor } as React.CSSProperties}
        role="dialog"
        aria-label={isNew ? `Novo ${kindLabel}` : readOnlyNote ? `Ver ${kindLabel}` : `Editar ${kindLabel}`}
        onSubmit={handleSubmit}
      >
        {hasCover && (
          <CoverView cover={draft.cover as string} className="cal-sheet-cover">
            <div className="cal-sheet-cover-actions">
              <button type="button" onClick={() => setCoverPicker(true)}>
                Trocar capa
              </button>
              <button type="button" onClick={() => set({ cover: undefined })}>
                Remover
              </button>
            </div>
          </CoverView>
        )}

        <div className="cal-sheet-top">
          {readOnlyNote && !limited ? (
            <span className="cal-editor-source">{item.origin ? 'Google Agenda' : 'Só para ler'}</span>
          ) : !limited ? (
            <div className="cal-seg" role="radiogroup" aria-label="Tipo">
              {(['event', 'task'] as CalItemKind[]).map((k) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={draft.kind === k}
                  className={`cal-seg-btn${draft.kind === k ? ' is-active' : ''}`}
                  onClick={() => set({ kind: k })}
                >
                  {k === 'event' ? 'Evento' : 'Tarefa'}
                </button>
              ))}
            </div>
          ) : (
            <span className="cal-editor-source">Evento de uma página Agenda</span>
          )}
          <span className="cal-editor-spacer" />
          {!limited && !hasCover && !readOnlyNote && (
            <button type="button" className="cal-tool" onClick={() => setCoverPicker(true)} title="Adicionar capa">
              <ImageIcon size={14} />
              <span>Capa</span>
            </button>
          )}
          {onDuplicate && !limited && !isNew && (
            <button
              type="button"
              className="cal-tool"
              onClick={() => {
                const next = finalize();
                if (next) onDuplicate(next, newContacts);
              }}
              title="Duplicar"
            >
              <CopyIcon size={14} />
              <span>Duplicar</span>
            </button>
          )}
          {onDelete && !isNew && !readOnlyNote && (
            <button type="button" className="cal-tool cal-tool--danger" onClick={onDelete} title="Excluir" aria-label="Excluir">
              <TrashIcon size={14} />
            </button>
          )}
          <button type="button" className="cal-tool" onClick={onClose} aria-label="Fechar" title="Fechar (Esc)">
            <CloseIcon size={14} />
          </button>
        </div>

        {coverPicker && (
          <CoverPicker
            ownerNoteId={ownerNoteId}
            onPick={(cover) => {
              set({ cover });
              setCoverPicker(false);
            }}
            onClose={() => setCoverPicker(false)}
          />
        )}

        <fieldset className="cal-sheet-fieldset" disabled={Boolean(readOnlyNote)}>
        <div className="cal-sheet-body">
          <div className="cal-sheet-titlerow">
            <span className="cal-sheet-colorbar" aria-hidden="true" />
            <input
              ref={titleRef}
              className="cal-sheet-title"
              placeholder={draft.kind === 'task' ? 'Nome da tarefa' : 'Título do evento'}
              value={draft.title}
              onChange={(e) => set({ title: e.target.value })}
              maxLength={300}
              aria-label="Título"
            />
          </div>

          <div className="cal-props">
            <Prop icon={<ClockIcon size={16} />} label="Quando">
              <div className="cal-when">
                <input
                  type="date"
                  className="cal-input"
                  value={draft.date}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (!isIsoDate(v)) return;
                    const span = draft.endDate
                      ? Math.round((parseIso(draft.endDate).getTime() - parseIso(draft.date).getTime()) / 86_400_000)
                      : 0;
                    const end = span > 0 ? new Date(parseIso(v).getTime() + span * 86_400_000) : null;
                    // A rule chosen in this form follows the date. A saved series keeps its own
                    // here, so "only this one" stays on offer; saving "all" moves its weekday.
                    const own = JSON.stringify(draft.repeat ?? null) !== JSON.stringify(item.repeat ?? null);
                    const repeat =
                      own && draft.repeat?.byWeekday?.length === 1 ? moveRepeatDay(draft.repeat, draft.date, v) : draft.repeat;
                    set({ date: v, endDate: end ? toIso(end) : undefined, repeat });
                  }}
                  aria-label="Data"
                  required
                />
                {!draft.allDay && (
                  <>
                    <input
                      type="time"
                      className="cal-input cal-input--time"
                      value={draft.start ?? '09:00'}
                      step={300}
                      onChange={(e) => {
                        const start = e.target.value;
                        if (!isHHMM(start)) return;
                        const length =
                          isHHMM(draft.start) && isHHMM(draft.end) ? timedLength(draft.start, draft.end) : 60;
                        set({ start, end: clockAt(minutesOf(start) + length) });
                      }}
                      aria-label="Início"
                    />
                    <span className="cal-field-sep">até</span>
                    <input
                      type="time"
                      className="cal-input cal-input--time"
                      value={draft.end ?? '10:00'}
                      step={300}
                      onChange={(e) => isHHMM(e.target.value) && set({ end: e.target.value })}
                      aria-label="Fim"
                    />
                    {!multiDay && isHHMM(draft.start) && isHHMM(draft.end) && draft.end < draft.start && (
                      <span className="cal-field-sep">do dia seguinte</span>
                    )}
                  </>
                )}
                {(draft.allDay || multiDay) && !limited && (
                  <>
                    <span className="cal-field-sep">até</span>
                    <input
                      type="date"
                      className="cal-input"
                      value={draft.endDate ?? draft.date}
                      min={draft.date}
                      onChange={(e) => set({ endDate: isIsoDate(e.target.value) ? e.target.value : undefined })}
                      aria-label="Último dia"
                    />
                  </>
                )}
                {!limited && shows(draft.allDay) && (
                  <label className="cal-switch">
                    <input
                      type="checkbox"
                      checked={draft.allDay}
                      onChange={(e) =>
                        set(
                          e.target.checked
                            ? { allDay: true }
                            : { allDay: false, start: draft.start ?? '09:00', end: draft.end ?? '10:00' },
                        )
                      }
                    />
                    <span className="cal-switch-track" aria-hidden="true" />
                    Dia inteiro
                  </label>
                )}
              </div>
            </Prop>

            {!limited && shows(draft.repeat) && (
              <Prop icon={<RepeatIcon size={16} />} label="Repetir" align="start">
                <div className="cal-field-col">
                  <select
                    className="cal-input cal-input--select"
                    value={preset}
                    onChange={(e) => {
                      const p = e.target.value as RepeatPreset;
                      setPreset(p);
                      setRepeat(ruleOfPreset(p, draft.date, draft.repeat));
                    }}
                    aria-label="Repetir"
                    id="cal-repeat"
                  >
                    <option value="none">Não se repete</option>
                    <option value="daily">Todos os dias</option>
                    <option value="weekdays">Dias úteis (seg a sex)</option>
                    <option value="weekly">Toda semana ({WEEKDAY_SHORT[weekday(draft.date)]})</option>
                    <option value="monthly">Todo mês (dia {d.getDate()})</option>
                    <option value="monthly-weekday">
                      Todo mês ({nth}ª {WEEKDAY_SHORT[weekday(draft.date)]})
                    </option>
                    <option value="quarterly">A cada trimestre</option>
                    <option value="semiannual">A cada semestre</option>
                    <option value="yearly">Todo ano</option>
                    <option value="custom">Personalizar…</option>
                  </select>

                  {preset === 'custom' && draft.repeat && (
                    <div className="cal-repeat-custom">
                      <div className="cal-field-row">
                        <span>A cada</span>
                        <input
                          type="number"
                          min={1}
                          max={999}
                          className="cal-input cal-input--num"
                          value={draft.repeat.interval}
                          onChange={(e) => setRepeat({ ...draft.repeat!, interval: Math.max(1, Number(e.target.value) || 1) })}
                          aria-label="Intervalo"
                        />
                        <select
                          className="cal-input"
                          value={draft.repeat.freq}
                          onChange={(e) =>
                            setRepeat({
                              ...draft.repeat!,
                              freq: e.target.value as RepeatRule['freq'],
                              byWeekday: e.target.value === 'weekly' ? [weekday(draft.date)] : undefined,
                            })
                          }
                          aria-label="Unidade"
                        >
                          <option value="daily">dia(s)</option>
                          <option value="weekly">semana(s)</option>
                          <option value="monthly">mês(es)</option>
                          <option value="yearly">ano(s)</option>
                        </select>
                      </div>
                      {draft.repeat.freq === 'weekly' && (
                        <div className="cal-weekday-pick" role="group" aria-label="Dias da semana">
                          {WEEKDAY_SHORT.map((label, idx) => {
                            const on = (draft.repeat?.byWeekday ?? [weekday(draft.date)]).includes(idx);
                            return (
                              <button
                                key={label}
                                type="button"
                                aria-pressed={on}
                                aria-label={label}
                                className={`cal-weekday-btn${on ? ' is-on' : ''}`}
                                onClick={() => {
                                  const cur = new Set(draft.repeat?.byWeekday ?? [weekday(draft.date)]);
                                  if (cur.has(idx) && cur.size > 1) cur.delete(idx);
                                  else cur.add(idx);
                                  setRepeat({ ...draft.repeat!, byWeekday: [...cur].sort() });
                                }}
                              >
                                {label.charAt(0).toUpperCase()}
                              </button>
                            );
                          })}
                        </div>
                      )}
                      {draft.repeat.freq === 'monthly' && (
                        <select
                          className="cal-input"
                          value={draft.repeat.monthlyBy ?? 'monthday'}
                          onChange={(e) => setRepeat({ ...draft.repeat!, monthlyBy: e.target.value as 'monthday' | 'weekday' })}
                          aria-label="Regra do mês"
                        >
                          <option value="monthday">No dia {d.getDate()}</option>
                          <option value="weekday">
                            Na {nth}ª {WEEKDAY_SHORT[weekday(draft.date)]}
                          </option>
                        </select>
                      )}
                    </div>
                  )}

                  {draft.repeat && (
                    <div className="cal-field-row cal-repeat-end">
                      <span>Termina</span>
                      <select
                        className="cal-input"
                        value={endMode}
                        onChange={(e) => {
                          const m = e.target.value as typeof endMode;
                          setEndMode(m);
                          if (m === 'count' && !draft.repeat?.count) setRepeat({ ...draft.repeat!, count: 10 });
                          if (m === 'until' && !draft.repeat?.until) setRepeat({ ...draft.repeat!, until: draft.date });
                        }}
                        aria-label="Fim da repetição"
                      >
                        <option value="never">nunca</option>
                        <option value="until">em</option>
                        <option value="count">após</option>
                      </select>
                      {endMode === 'until' && (
                        <input
                          type="date"
                          className="cal-input"
                          min={draft.date}
                          value={draft.repeat.until ?? draft.date}
                          onChange={(e) => setRepeat({ ...draft.repeat!, until: e.target.value })}
                          aria-label="Data final"
                        />
                      )}
                      {endMode === 'count' && (
                        <>
                          <input
                            type="number"
                            min={1}
                            className="cal-input cal-input--num"
                            value={draft.repeat.count ?? 10}
                            onChange={(e) => setRepeat({ ...draft.repeat!, count: Math.max(1, Number(e.target.value) || 1) })}
                            aria-label="Número de vezes"
                          />
                          <span>vezes</span>
                        </>
                      )}
                    </div>
                  )}
                  {draft.repeat && <span className="cal-hint">{repeatLabel}</span>}
                </div>
              </Prop>
            )}

            {!limited && shows(draft.reminders?.length) && (
              <Prop icon={<BellIcon size={16} />} label="Lembretes" align="start">
                <ReminderField
                  value={draft.reminders ?? []}
                  allDay={draft.allDay}
                  onChange={(next) => set({ reminders: next.length ? next : undefined })}
                />
              </Prop>
            )}

            {!limited && (
              <Prop icon={<CalendarGridIcon size={16} />} label="Agenda">
                <select
                  className="cal-input cal-input--select"
                  value={draft.calendarId}
                  onChange={(e) => set({ calendarId: e.target.value })}
                  aria-label="Agenda"
                >
                  {calendars.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </Prop>
            )}

            {!limited && shows(false) && (
              <Prop icon={<PaletteIcon size={16} />} label="Cor">
                <div className="cal-color-pick" role="radiogroup" aria-label="Cor">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={!draft.color}
                    className={`cal-color-dot cal-color-dot--auto${!draft.color ? ' is-on' : ''}`}
                    title="Usar a cor da agenda"
                    aria-label="Cor da agenda"
                    onClick={() => set({ color: undefined })}
                    style={{ '--fill': calendarColor } as React.CSSProperties}
                  />
                  <span className="cal-color-sep" aria-hidden="true" />
                  {CALENDAR_COLORS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      role="radio"
                      aria-checked={draft.color === c.value}
                      className={`cal-color-dot${draft.color === c.value ? ' is-on' : ''}`}
                      title={c.label}
                      aria-label={c.label}
                      style={{ background: c.value }}
                      onClick={() => set({ color: c.value })}
                    />
                  ))}
                  <label
                    className={`cal-color-dot cal-color-dot--custom${customColor ? ' is-on' : ''}`}
                    title="Escolher qualquer cor"
                    style={customColor ? { background: draft.color } : undefined}
                  >
                    <input
                      type="color"
                      value={draft.color ?? calendarColor}
                      onChange={(e) => set({ color: e.target.value })}
                      aria-label="Cor personalizada"
                    />
                  </label>
                </div>
              </Prop>
            )}

            {!limited && shows(draft.people?.length) && (
              <Prop icon={<UsersIcon size={16} />} label="Pessoas" align="start">
                <div className="cal-field-col">
                  <PeopleField
                    selected={draft.people ?? []}
                    contacts={allContacts}
                    onChange={(people) => set({ people })}
                    onCreateContact={createContact}
                  />
                  {emails.length > 0 && (
                    <a
                      className="cal-inline-link"
                      href={`mailto:${emails.join(',')}?subject=${encodeURIComponent(draft.title || 'Evento')}`}
                    >
                      Escrever e-mail para {emails.length === 1 ? 'esta pessoa' : `as ${emails.length} pessoas`}{' '}
                      <ExternalLinkIcon size={12} />
                    </a>
                  )}
                </div>
              </Prop>
            )}

            {!limited && shows(draft.location) && (
              <Prop icon={<MapPinIcon size={16} />} label="Local" align="start">
                <PlaceField
                  value={draft.location ?? ''}
                  address={draft.locationAddress}
                  geo={draft.geo}
                  onChange={(next) => set(next)}
                />
              </Prop>
            )}

            {!limited && shows(draft.link) && (
              <Prop icon={<LinkIcon size={16} />} label="Link" align="start">
                <LinkField value={draft.link ?? ''} onChange={(link) => set({ link })} />
              </Prop>
            )}

            {shows(draft.notes) && (
              <Prop icon={<AlignLeftIcon size={16} />} label="Descrição" align="start">
                <textarea
                  ref={notesRef}
                  className="cal-body-input"
                  placeholder="Detalhes, pauta, o que levar…"
                  rows={3}
                  value={draft.notes ?? ''}
                  onChange={(e) => {
                    set({ notes: e.target.value });
                    const el = e.currentTarget;
                    el.style.height = 'auto';
                    el.style.height = `${Math.min(360, el.scrollHeight + 2)}px`;
                  }}
                  aria-label="Descrição"
                />
              </Prop>
            )}
          </div>
        </div>
        </fieldset>

        <div className="cal-sheet-foot">
          {readOnlyNote ? (
            <>
              {item.origin ? (
                <a className="cal-inline-link" href={item.origin} target="_blank" rel="noopener noreferrer">
                  Mudar no Google Agenda <ExternalLinkIcon size={12} />
                </a>
              ) : (
                <span className="cal-hint">{readOnlyNote}</span>
              )}
              <span className="cal-editor-spacer" />
              <button type="button" className="cal-btn cal-btn--primary" onClick={onClose}>
                Fechar
              </button>
            </>
          ) : (
            <>
              <span className="cal-hint cal-sheet-keys">
                <kbd>Ctrl</kbd>+<kbd>Enter</kbd> salva · <kbd>Esc</kbd> fecha
              </span>
              <span className="cal-editor-spacer" />
              <button type="button" className="cal-btn" onClick={onClose}>
                Cancelar
              </button>
              <button type="submit" className="cal-btn cal-btn--primary">
                {isNew ? 'Criar' : 'Salvar'}
              </button>
            </>
          )}
        </div>
      </form>
    </div>,
    document.body,
  );
}
