import { useEffect, useState } from 'react';
import {
  PlusIcon,
  SearchIcon,
  SidebarIcon,
} from './Icons';

interface MobileBottomNavProps {
  sidebarOpen: boolean;
  myDayPendingCount: number;
  readOnly?: boolean;
  onToggleSidebar: () => void;
  onOpenCreateModal: () => void;
  onOpenSearch: () => void;
}

export function MobileBottomNav({
  sidebarOpen,
  myDayPendingCount,
  readOnly = false,
  onToggleSidebar,
  onOpenCreateModal,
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
        aria-label="Abrir menu e páginas"
      >
        <span className="mobile-nav-icon-wrap">
          <SidebarIcon size={20} />
          {myDayPendingCount > 0 && (
            <span className="mobile-nav-badge">
              {myDayPendingCount > 99 ? '99+' : myDayPendingCount}
            </span>
          )}
        </span>
        <span>Menu</span>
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

      <button
        type="button"
        className="mobile-nav-item"
        onClick={onOpenSearch}
        aria-label="Pesquisar páginas e comandos"
      >
        <SearchIcon size={20} />
        <span>Pesquisar</span>
      </button>
    </nav>
  );
}
