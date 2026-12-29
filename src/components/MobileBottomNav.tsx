import { useEffect, useState } from 'react';
import {
  GraduationCapIcon,
  PlusIcon,
  SearchIcon,
  SidebarIcon,
  TodayIcon,
  WalletIcon,
} from './Icons';

interface MobileBottomNavProps {
  sidebarOpen: boolean;
  myDayOpen: boolean;
  myDayPendingCount: number;
  financesActive?: boolean;
  financesPendingCount?: number;
  studyActive: boolean;
  readOnly?: boolean;
  onToggleSidebar: () => void;
  onOpenMyDay: () => void;
  onOpenCreateModal: () => void;
  onOpenFinances?: () => void;
  onOpenStudyDeck: () => void;
  onOpenSearch: () => void;
}

export function MobileBottomNav({
  sidebarOpen,
  myDayOpen,
  myDayPendingCount,
  financesActive = false,
  financesPendingCount = 0,
  studyActive,
  readOnly = false,
  onToggleSidebar,
  onOpenMyDay,
  onOpenCreateModal,
  onOpenFinances,
  onOpenStudyDeck,
  onOpenSearch,
}: MobileBottomNavProps) {
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  useEffect(() => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    if (!vv) return;
    let baselineHeight = window.innerHeight;
    let lastWidth = window.innerWidth;
    const handleViewport = () => {
      if (window.innerWidth !== lastWidth) {
        lastWidth = window.innerWidth;
        baselineHeight = Math.max(window.innerHeight, vv.height);
      } else if (vv.height > baselineHeight) {
        baselineHeight = vv.height;
      }
      const fullH = Math.max(window.innerHeight, baselineHeight);
      setKeyboardOpen(fullH - vv.height > 140);
    };
    vv.addEventListener('resize', handleViewport);
    window.addEventListener('resize', handleViewport);
    return () => {
      vv.removeEventListener('resize', handleViewport);
      window.removeEventListener('resize', handleViewport);
    };
  }, []);

  if (keyboardOpen) return null;

  return (
    <nav
      className={`mobile-bottom-nav${readOnly ? ' is-readonly' : ''}`}
      aria-label="Navegação principal mobile"
    >
      <button
        type="button"
        className={`mobile-nav-item${sidebarOpen ? ' is-active' : ''}`}
        onClick={onToggleSidebar}
        aria-label="Abrir páginas e pastas"
      >
        <SidebarIcon size={20} />
        <span>Páginas</span>
      </button>

      <button
        type="button"
        className={`mobile-nav-item${!sidebarOpen && myDayOpen ? ' is-active' : ''}`}
        data-opens="screen:myday"
        onClick={onOpenMyDay}
        aria-label="Abrir Meu Dia"
      >
        <span className="mobile-nav-icon-wrap">
          <TodayIcon size={20} />
          {myDayPendingCount > 0 && (
            <span className="mobile-nav-badge">
              {myDayPendingCount > 99 ? '99+' : myDayPendingCount}
            </span>
          )}
        </span>
        <span>Meu Dia</span>
      </button>

      {!readOnly && (
        <button
          type="button"
          className="mobile-nav-create"
          onClick={onOpenCreateModal}
          aria-label="Criar nova página ou usar modelo"
        >
          <span className="mobile-nav-create-pill">
            <PlusIcon size={20} />
          </span>
          <span>Criar</span>
        </button>
      )}

      {onOpenFinances && (
        <button
          type="button"
          className={`mobile-nav-item${!sidebarOpen && !myDayOpen && financesActive ? ' is-active' : ''}`}
          data-opens="screen:finances"
          onClick={onOpenFinances}
          aria-label="Abrir Finanças"
        >
          <span className="mobile-nav-icon-wrap">
            <WalletIcon size={20} />
            {financesPendingCount > 0 && (
              <span className="mobile-nav-badge">
                {financesPendingCount > 99 ? '99+' : financesPendingCount}
              </span>
            )}
          </span>
          <span>Finanças</span>
        </button>
      )}

      <button
        type="button"
        className={`mobile-nav-item${!sidebarOpen && !myDayOpen && studyActive ? ' is-active' : ''}`}
        data-opens="*study"
        onClick={onOpenStudyDeck}
        aria-label="Abrir Flashcards e Estudos"
      >
        <GraduationCapIcon size={20} />
        <span>Estudos</span>
      </button>

      <button
        type="button"
        className="mobile-nav-item"
        onClick={onOpenSearch}
        aria-label="Buscar páginas e comandos"
      >
        <SearchIcon size={20} />
        <span>Buscar</span>
      </button>
    </nav>
  );
}
