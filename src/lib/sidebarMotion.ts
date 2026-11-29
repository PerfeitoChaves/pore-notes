/**
 * Mostrar/esconder a barra lateral sem engasgar.
 *
 * Antes, a barra animava a LARGURA: a cada quadro o app inteiro (editor, abas,
 * navegador) refazia o layout e o site do navegador (uma janela nativa por
 * cima do app) era redimensionado ~50 vezes em 260 ms. Isso é o "engasgo".
 *
 * Agora o layout muda UMA vez, já no tamanho final, e o movimento é feito só
 * com transform (técnica FLIP), que o navegador anima fora da thread principal:
 *  - a área principal começa onde estava e desliza até a posição nova;
 *  - a barra entra/sai deslizando junto.
 * O navegador do app escuta o evento `pore:sidebar-motion` e, enquanto dura,
 * troca o site por uma foto borrada que acompanha o movimento.
 */

export const SIDEBAR_MOTION_EVENT = 'pore:sidebar-motion';

export interface SidebarMotionDetail {
  open: boolean;
  durationMs: number;
}

const FALLBACK_EASING = 'cubic-bezier(0.25, 1, 0.3, 1)';

/** Mola macia do tema (estilo HyperOS), definida no CSS como --hyper-surface. */
function surfaceEasing(): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue('--hyper-surface').trim();
  if (!v) return FALLBACK_EASING;
  try {
    // Confere se o navegador aceita a curva (linear() é recente).
    document.createElement('div').animate([{ opacity: 1 }, { opacity: 1 }], { duration: 1, easing: v }).cancel();
    return v;
  } catch {
    return FALLBACK_EASING;
  }
}
const ANIM_ID = 'pore-sidebar-motion';

// Estilo inline (o React não mexe nele, ao contrário do className).
function setClosingStyles(aside: HTMLElement): void {
  aside.style.overflow = 'visible';
  aside.style.opacity = '1';
  aside.style.position = 'relative';
  aside.style.zIndex = '6';
  aside.style.transition = 'none';
}

function clearClosingStyles(aside: HTMLElement): void {
  aside.style.overflow = '';
  aside.style.opacity = '';
  aside.style.position = '';
  aside.style.zIndex = '';
  aside.style.transition = '';
}

function motionMs(): number {
  if (typeof window === 'undefined') return 0;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return 0;
  const raw = getComputedStyle(document.documentElement).getPropertyValue('--dur-panel').trim();
  const value = Number.parseFloat(raw);
  if (!Number.isFinite(value)) return 260;
  return raw.endsWith('s') && !raw.endsWith('ms') ? value * 1000 : value;
}

/**
 * Chame ANTES de mudar o estado da barra no React. Aplica a classe na hora e
 * anima. Devolve o estado novo (aberta ou não).
 */
export function animateSidebarToggle(): boolean | null {
  if (typeof document === 'undefined') return null;
  const aside = document.querySelector<HTMLElement>('aside.sidebar');
  const main = document.querySelector<HTMLElement>('main.workspace');
  if (!aside) return null;

  const open = aside.classList.contains('sidebar--closed');
  const isOverlay = window.matchMedia?.('(max-width: 767px)').matches ?? false;
  const duration = motionMs();

  // Cancela uma animação anterior pela metade (cliques rápidos).
  for (const el of [aside, main]) {
    el?.getAnimations().forEach((a) => {
      if (a.id === ANIM_ID) a.cancel();
    });
  }
  clearClosingStyles(aside);

  const before = main?.getBoundingClientRect().left ?? 0;
  aside.classList.toggle('sidebar--closed', !open);
  aside.setAttribute('aria-hidden', open ? 'false' : 'true');

  if (!main || isOverlay || duration <= 1) return open;

  const after = main.getBoundingClientRect().left; // um único layout, no tamanho final
  const dx = before - after;
  if (Math.abs(dx) < 1) return open;
  const width = Math.abs(dx);

  window.dispatchEvent(
    new CustomEvent<SidebarMotionDetail>(SIDEBAR_MOTION_EVENT, {
      detail: { open, durationMs: duration },
    }),
  );

  const timing: KeyframeAnimationOptions = { duration, easing: surfaceEasing(), id: ANIM_ID };
  main.animate([{ transform: `translateX(${dx}px)` }, { transform: 'translateX(0)' }], timing);

  if (open) {
    aside.animate(
      [{ transform: `translateX(${-width}px)` }, { transform: 'translateX(0)' }],
      timing,
    );
  } else {
    // Fechando: a barra já tem largura 0; deixa o conteúdo visível por cima da
    // área principal enquanto ele sai deslizando.
    setClosingStyles(aside);
    const anim = aside.animate(
      [{ transform: 'translateX(0)' }, { transform: `translateX(${-width}px)` }],
      timing,
    );
    const done = () => clearClosingStyles(aside);
    anim.onfinish = done;
    anim.oncancel = done;
  }
  return open;
}
