import { useLayoutEffect, useRef, type MouseEvent, type ReactNode, type RefObject } from 'react';
import { useCofre } from '../lib/cofre';
import type { RailItem, SideView, ThemeMode } from '../types/note';
import {
  BookOpenIcon,
  CalendarIcon,
  CloudIcon,
  EventsIcon,
  MailIcon,
  FileDocIcon,
  FolderIcon,
  GraphNetworkIcon,
  ImageIcon,
  LockIcon,
  MoonIcon,
  SafeIcon,
  SearchIcon,
  SettingsIcon,
  SunIcon,
  TodayIcon,
  WalletIcon,
} from './Icons';

/**
 * Desktop navigation rail, laid out like an editor's activity bar. The top
 * group picks what the side panel shows (pages, search, books); clicking the
 * view that is already open hides the panel. The middle group opens full-page
 * destinations (Meu Dia, calendar, finances, events, gallery, files, Cofre, galaxy). Phones keep
 * MobileBottomNav instead.
 */
interface AppRailProps {
  panelOpen: boolean;
  sideView: SideView;
  onSelectSideView: (view: SideView) => void;
  readOnly: boolean;
  theme: ThemeMode;
  myDayOpen: boolean;
  myDayPendingCount: number;
  calendarActive: boolean;
  financesActive: boolean;
  financesPendingCount?: number;
  eventsActive?: boolean;
  mailActive?: boolean;
  eventsPendingCount?: number;
  galleryActive: boolean;
  filesActive: boolean;
  cofreActive: boolean;
  galaxyOpen: boolean;
  unlockedProtectedCount: number;
  cloudPhase?: 'off' | 'idle' | 'syncing' | 'error' | 'needs-auth';
  cloudTitle?: string;
  onOpenMyDay: () => void;
  onOpenCalendar: () => void;
  onOpenFinances: () => void;
  onOpenEvents?: () => void;
  /** Only where the app can read Gmail. */
  onOpenMail?: () => void;
  onOpenGallery: () => void;
  onOpenFiles: () => void;
  onOpenCofre: () => void;
  onOpenGraph: () => void;
  onToggleTheme: (origin?: { x: number; y: number }) => void;
  onOpenSettings: () => void;
  onOpenSync?: () => void;
  onLockAll: () => void;
  /** Show short names under the icons. */
  showLabels?: boolean;
  hiddenItems?: readonly RailItem[];
  showBadge?: boolean;
}

const SIDE_VIEWS: {
  id: SideView;
  name: string;
  label: string;
  shortcut?: string;
  icon: ReactNode;
  always?: boolean;
}[] = [
  { id: 'pages', name: 'Páginas', label: 'Páginas', shortcut: 'Ctrl+\\', icon: <FileDocIcon size={20} />, always: true },
  { id: 'search', name: 'Buscar', label: 'Buscar nas notas', shortcut: 'Ctrl+Shift+B', icon: <SearchIcon size={20} />, always: true },
  { id: 'books', name: 'Livros', label: 'Estante de livros', icon: <BookOpenIcon size={20} /> },
];

/**
 * Moves a group's indicator onto its active button. The edges travel on
 * different springs (CSS picks them from data-dir), so a long move stretches
 * the indicator and it gathers back up on arrival. It pops in where it is
 * needed rather than sliding from wherever it was last hidden.
 */
function useGlider(groupRef: RefObject<HTMLDivElement | null>, activeKey: string | null, layoutKey: string) {
  useLayoutEffect(() => {
    const group = groupRef.current;
    const glider = group?.querySelector<HTMLElement>(':scope > .app-rail-glider');
    if (!group || !glider) return;

    const place = (snap: boolean) => {
      const active = group.querySelector<HTMLElement>(':scope > .app-rail-btn.is-active');
      if (!active) {
        glider.dataset.visible = 'false';
        return;
      }
      const top = active.offsetTop;
      const previous = Number(glider.dataset.top);
      const jump = snap || glider.dataset.visible !== 'true' || Number.isNaN(previous);
      if (jump) glider.dataset.snap = '';
      else if (top !== previous) glider.dataset.dir = top > previous ? 'down' : 'up';
      glider.style.setProperty('--glide-top', `${top}px`);
      glider.style.setProperty('--glide-bottom', `${top + active.offsetHeight}px`);
      glider.style.left = `${active.offsetLeft}px`;
      glider.style.width = `${active.offsetWidth}px`;
      glider.dataset.top = String(top);
      if (jump) {
        void glider.offsetHeight; // apply the new place before transitions return
        delete glider.dataset.snap;
      }
      glider.dataset.visible = 'true';
    };

    place(false);
    if (typeof ResizeObserver === 'undefined') return;
    let size = `${group.offsetWidth}x${group.offsetHeight}`;
    const observer = new ResizeObserver(() => {
      const next = `${group.offsetWidth}x${group.offsetHeight}`;
      if (next === size) return;
      size = next;
      place(true);
    });
    observer.observe(group);
    return () => observer.disconnect();
  }, [groupRef, activeKey, layoutKey]);
}

interface RailButtonProps {
  /** Short name shown under the icon when the rail shows labels. */
  name?: string;
  label: string;
  shortcut?: string;
  active?: boolean;
  /** Marks the button as the current page or view for assistive tech. */
  current?: boolean;
  pressed?: boolean;
  badge?: number;
  className?: string;
  /** The page it opens, which grows out of this button (see lib/motion/pages). */
  opens?: string;
  onClick: (e: MouseEvent<HTMLButtonElement>) => void;
  children: ReactNode;
}

function RailButton({
  name,
  label,
  shortcut,
  active,
  current,
  pressed,
  badge,
  className,
  opens,
  onClick,
  children,
}: RailButtonProps) {
  return (
    <button
      type="button"
      className={`app-rail-btn${active ? ' is-active' : ''}${className ? ` ${className}` : ''}`}
      data-opens={opens}
      onClick={onClick}
      aria-label={shortcut ? `${label} (${shortcut})` : label}
      aria-pressed={pressed}
      aria-current={current ?? (active && pressed === undefined) ? 'page' : undefined}
      data-tip={shortcut ? `${label} · ${shortcut}` : label}
    >
      {children}
      {name && <span className="app-rail-label">{name}</span>}
      {badge !== undefined && badge > 0 && (
        <span className="app-rail-badge" aria-hidden="true">
          {badge > 9 ? '9+' : badge}
        </span>
      )}
    </button>
  );
}

export function AppRail({
  panelOpen,
  sideView,
  onSelectSideView,
  theme,
  myDayOpen,
  myDayPendingCount,
  calendarActive,
  financesActive,
  financesPendingCount,
  eventsActive = false,
  mailActive = false,
  eventsPendingCount,
  galleryActive,
  filesActive,
  cofreActive,
  galaxyOpen,
  unlockedProtectedCount,
  cloudPhase,
  cloudTitle,
  onOpenMyDay,
  onOpenCalendar,
  onOpenFinances,
  onOpenEvents,
  onOpenMail,
  onOpenGallery,
  onOpenFiles,
  onOpenCofre,
  onOpenGraph,
  onToggleTheme,
  onOpenSettings,
  onOpenSync,
  onLockAll,
  showLabels = false,
  hiddenItems = [],
  showBadge = true,
}: AppRailProps) {
  const shows = (item: RailItem) => !hiddenItems.includes(item);
  const nameOf = (text: string) => (showLabels ? text : undefined);
  const viewsRef = useRef<HTMLDivElement>(null);
  const placesRef = useRef<HTMLDivElement>(null);
  // Only on the PC, and known a moment after the rail is there.
  const cofre = useCofre((c) => c.phase);
  const layoutKey = `${showLabels}:${cofre === 'absent'}:${hiddenItems.join(',')}`;
  useGlider(viewsRef, panelOpen ? sideView : null, layoutKey);
  useGlider(
    placesRef,
    myDayOpen
      ? 'myday'
      : calendarActive
        ? 'calendar'
        : financesActive
          ? 'finances'
          : eventsActive
            ? 'events'
            : mailActive
              ? 'mail'
              : galleryActive
                ? 'gallery'
                : filesActive
                  ? 'files'
                  : cofreActive
                    ? 'cofre'
                    : galaxyOpen
                      ? 'graph'
                      : null,
    layoutKey,
  );
  return (
    <nav
      className={`app-rail${showLabels ? ' app-rail--labels' : ''}`}
      aria-label="Navegação principal"
    >
      <div className="app-rail-logo" aria-hidden="true">
        p<span className="app-rail-logo-dot">.</span>
      </div>

      {/* Side panel views */}
      <div
        ref={viewsRef}
        className="app-rail-group app-rail-group--glide"
        role="group"
        aria-label="Painel lateral"
      >
        <span className="app-rail-glider" aria-hidden="true" />
        {SIDE_VIEWS.filter((v) => v.always || shows(v.id as RailItem)).map((v) => {
          const open = panelOpen && sideView === v.id;
          return (
            <RailButton
              key={v.id}
              name={nameOf(v.name)}
              label={open ? `${v.label} · esconder painel` : v.label}
              shortcut={v.shortcut}
              active={open}
              current={open}
              onClick={() => onSelectSideView(v.id)}
            >
              {v.icon}
            </RailButton>
          );
        })}
      </div>

      <span className="app-rail-sep" aria-hidden="true" />

      {/* Places */}
      <div ref={placesRef} className="app-rail-group app-rail-group--glide">
        <span className="app-rail-glider" aria-hidden="true" />
        {shows('myday') && (
          <RailButton
            name={nameOf('Hoje')}
            label="Meu Dia"
            shortcut="Alt+H"
            active={myDayOpen}
            badge={showBadge ? myDayPendingCount : undefined}
            opens="screen:myday"
            onClick={onOpenMyDay}
          >
            <TodayIcon size={20} />
          </RailButton>
        )}
        {shows('calendar') && (
          <RailButton
            name={nameOf('Agenda')}
            label="Calendário"
            shortcut="Alt+C"
            active={calendarActive}
            opens="*calendar"
            onClick={onOpenCalendar}
          >
            <CalendarIcon size={20} />
          </RailButton>
        )}
        {shows('finances') && (
          <RailButton
            name={nameOf('Finanças')}
            label="Finanças & Assinaturas"
            shortcut="Alt+F"
            active={financesActive}
            badge={showBadge ? financesPendingCount : undefined}
            opens="screen:finances"
            onClick={onOpenFinances}
          >
            <WalletIcon size={20} />
          </RailButton>
        )}
        {shows('events') && onOpenEvents && (
          <RailButton
            name={nameOf('Eventos')}
            label="Eventos & Casamento"
            shortcut="Alt+E"
            active={eventsActive}
            badge={showBadge ? eventsPendingCount : undefined}
            opens="screen:events"
            onClick={onOpenEvents}
          >
            <EventsIcon size={20} />
          </RailButton>
        )}
        {shows('mail') && onOpenMail && (
          <RailButton
            name={nameOf('E-mails')}
            label="E-mails do Gmail"
            active={mailActive}
            opens="screen:mail"
            onClick={onOpenMail}
          >
            <MailIcon size={20} />
          </RailButton>
        )}
        {shows('gallery') && (
          <RailButton
            name={nameOf('Galeria')}
            label="Galeria de imagens"
            active={galleryActive}
            opens="screen:gallery"
            onClick={onOpenGallery}
          >
            <ImageIcon size={20} />
          </RailButton>
        )}
        {shows('files') && (
          <RailButton
            name={nameOf('Arquivos')}
            label="Arquivos anexados"
            active={filesActive}
            opens="screen:files"
            onClick={onOpenFiles}
          >
            <FolderIcon size={20} />
          </RailButton>
        )}
        {cofre !== 'absent' && shows('cofre') && (
          <RailButton
            name={nameOf('Cofre')}
            label={cofre === 'open' ? 'Cofre aberto' : cofre === 'locked' ? 'Cofre trancado' : 'Cofre'}
            active={cofreActive}
            className={`app-rail-cofre${cofre === 'open' ? ' app-rail-cofre--open' : ''}`}
            opens="screen:cofre"
            onClick={onOpenCofre}
          >
            <SafeIcon size={20} />
          </RailButton>
        )}
        {shows('graph') && (
          <RailButton
            name={nameOf('Galáxia')}
            label="Galáxia de notas"
            shortcut="Ctrl+Shift+G"
            active={galaxyOpen}
            onClick={onOpenGraph}
          >
            <GraphNetworkIcon size={20} />
          </RailButton>
        )}
      </div>

      <span className="app-rail-spacer" />

      {/* Layout, status and app controls */}
      <div className="app-rail-group">
        {unlockedProtectedCount > 0 && (
          <RailButton
            name={nameOf('Trancar')}
            label={
              unlockedProtectedCount === 1
                ? 'Trancar 1 página protegida'
                : `Trancar ${unlockedProtectedCount} páginas protegidas`
            }
            onClick={onLockAll}
          >
            <LockIcon size={20} />
          </RailButton>
        )}
        {onOpenSync && cloudPhase && cloudPhase !== 'off' && (
          <RailButton
            name={nameOf('Nuvem')}
            label={cloudTitle ?? 'Sincronização'}
            className={`app-rail-cloud app-rail-cloud--${cloudPhase}`}
            onClick={onOpenSync}
          >
            <CloudIcon size={20} />
          </RailButton>
        )}
        {shows('theme') && (
          <RailButton
            name={nameOf('Tema')}
            label={theme === 'light' ? 'Modo escuro' : 'Modo claro'}
            shortcut="Ctrl+Shift+D"
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              onToggleTheme({
                x: Math.round(rect.left + rect.width / 2),
                y: Math.round(rect.top + rect.height / 2),
              });
            }}
          >
            {theme === 'light' ? <MoonIcon size={20} /> : <SunIcon size={20} />}
          </RailButton>
        )}
        <RailButton name={nameOf('Ajustes')} label="Configurações" shortcut="Ctrl+," onClick={onOpenSettings}>
          <SettingsIcon size={20} />
        </RailButton>
      </div>
    </nav>
  );
}
