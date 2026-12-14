import type { MouseEvent, ReactNode } from 'react';
import type { ThemeMode } from '../types/note';
import {
  CalendarGridIcon,
  CloudIcon,
  FilePlusIcon,
  GraphNetworkIcon,
  LockIcon,
  MoonIcon,
  SearchIcon,
  SettingsIcon,
  SidebarIcon,
  SunHorizonIcon,
  SunIcon,
} from './Icons';

/**
 * Desktop navigation rail: a slim dark strip that holds the app's main
 * destinations as icons, so the notes tree can stay tucked away until it
 * is wanted. Phones keep MobileBottomNav instead; the rail is hidden there.
 */
interface AppRailProps {
  panelOpen: boolean;
  readOnly: boolean;
  theme: ThemeMode;
  myDayOpen: boolean;
  myDayPendingCount: number;
  calendarActive: boolean;
  galaxyOpen: boolean;
  unlockedProtectedCount: number;
  cloudPhase?: 'off' | 'idle' | 'syncing' | 'error' | 'needs-auth';
  cloudTitle?: string;
  onTogglePanel: () => void;
  onOpenSearch: () => void;
  onCreateNote: () => void;
  onOpenMyDay: () => void;
  onOpenCalendar: () => void;
  onOpenGraph: () => void;
  onToggleTheme: (origin?: { x: number; y: number }) => void;
  onOpenSettings: () => void;
  onOpenSync?: () => void;
  onLockAll: () => void;
}

interface RailButtonProps {
  label: string;
  shortcut?: string;
  active?: boolean;
  pressed?: boolean;
  badge?: number;
  className?: string;
  onClick: (e: MouseEvent<HTMLButtonElement>) => void;
  children: ReactNode;
}

function RailButton({
  label,
  shortcut,
  active,
  pressed,
  badge,
  className,
  onClick,
  children,
}: RailButtonProps) {
  return (
    <button
      type="button"
      className={`app-rail-btn${active ? ' is-active' : ''}${className ? ` ${className}` : ''}`}
      onClick={onClick}
      aria-label={shortcut ? `${label} (${shortcut})` : label}
      aria-pressed={pressed}
      aria-current={active && pressed === undefined ? 'page' : undefined}
      data-tip={shortcut ? `${label} · ${shortcut}` : label}
    >
      {children}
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
  readOnly,
  theme,
  myDayOpen,
  myDayPendingCount,
  calendarActive,
  galaxyOpen,
  unlockedProtectedCount,
  cloudPhase,
  cloudTitle,
  onTogglePanel,
  onOpenSearch,
  onCreateNote,
  onOpenMyDay,
  onOpenCalendar,
  onOpenGraph,
  onToggleTheme,
  onOpenSettings,
  onOpenSync,
  onLockAll,
}: AppRailProps) {
  return (
    <nav className="app-rail" aria-label="Navegação principal">
      <div className="app-rail-logo" aria-hidden="true">
        p<span className="app-rail-logo-dot">.</span>
      </div>

      <div className="app-rail-group">
        <RailButton
          label={panelOpen ? 'Esconder páginas' : 'Mostrar páginas'}
          shortcut="Ctrl+\"
          active={panelOpen}
          pressed={panelOpen}
          onClick={onTogglePanel}
        >
          <SidebarIcon size={20} />
        </RailButton>
        <RailButton label="Buscar e comandos" shortcut="Ctrl+K" onClick={onOpenSearch}>
          <SearchIcon size={20} />
        </RailButton>
        {!readOnly && (
          <RailButton label="Nova nota" shortcut="Alt+N" onClick={onCreateNote}>
            <FilePlusIcon size={20} />
          </RailButton>
        )}
      </div>

      <span className="app-rail-sep" aria-hidden="true" />

      <div className="app-rail-group">
        <RailButton
          label="Meu Dia"
          shortcut="Alt+H"
          active={myDayOpen}
          badge={myDayPendingCount}
          onClick={onOpenMyDay}
        >
          <SunHorizonIcon size={20} />
        </RailButton>
        <RailButton
          label="Calendário"
          shortcut="Alt+C"
          active={calendarActive}
          onClick={onOpenCalendar}
        >
          <CalendarGridIcon size={20} />
        </RailButton>
        <RailButton
          label="Galáxia de notas"
          shortcut="Ctrl+Shift+G"
          active={galaxyOpen}
          onClick={onOpenGraph}
        >
          <GraphNetworkIcon size={20} />
        </RailButton>
      </div>

      <span className="app-rail-spacer" />

      <div className="app-rail-group">
        {unlockedProtectedCount > 0 && (
          <RailButton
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
            label={cloudTitle ?? 'Sincronização'}
            className={`app-rail-cloud app-rail-cloud--${cloudPhase}`}
            onClick={onOpenSync}
          >
            <CloudIcon size={20} />
          </RailButton>
        )}
        <RailButton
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
        <RailButton label="Configurações" shortcut="Ctrl+," onClick={onOpenSettings}>
          <SettingsIcon size={20} />
        </RailButton>
      </div>
    </nav>
  );
}
