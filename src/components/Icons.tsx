import { useId, type CSSProperties, type SVGProps } from 'react';

interface IconProps extends SVGProps<SVGSVGElement> {
  size?: number;
}

function SvgBase({ size = 16, className, style, children, ...rest }: IconProps) {
  const rawUid = useId();
  const uid = `pgi-${rawUid.replace(/[^a-zA-Z0-9]/g, '')}`;
  const opticalSize = size <= 10 ? size + 2 : Math.round(size * 1.42);
  const mergedStyle = {
    ...style,
    ['--icon-tint-paint' as string]: `url(#${uid})`,
  } as CSSProperties;

  return (
    <svg
      width={opticalSize}
      height={opticalSize}
      viewBox="2.2 2.2 27.6 27.6"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.15}
      strokeLinecap="round"
      strokeLinejoin="round"
      shapeRendering="geometricPrecision"
      aria-hidden="true"
      style={mergedStyle}
      className={className ? `pore-svg-icon ${className}` : 'pore-svg-icon'}
      {...rest}
    >
      <defs>
        <linearGradient
          id={uid}
          x1="4"
          y1="4"
          x2="28"
          y2="28"
          gradientUnits="userSpaceOnUse"
        >
          <stop
            offset="0%"
            style={{ stopColor: 'var(--icon-accent)', stopOpacity: 0.26 }}
          />
          <stop
            offset="100%"
            style={{ stopColor: 'var(--icon-accent)', stopOpacity: 0.06 }}
          />
        </linearGradient>
      </defs>
      {children}
    </svg>
  );
}

export function SidebarIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M12.5 5.5H9.5C6.09 5.5 4 7.59 4 11V21C4 24.41 6.09 26.5 9.5 26.5H12.5Z" className="pore-ico-tint" />
      <path d="M9.5 5.5H22.5C25.91 5.5 28 7.59 28 11V21C28 24.41 25.91 26.5 22.5 26.5H9.5C6.09 26.5 4 24.41 4 21V11C4 7.59 6.09 5.5 9.5 5.5Z" />
      <line x1="12.5" y1="5.5" x2="12.5" y2="26.5" />
      <line x1="7.4" y1="12" x2="9.2" y2="12" className="pore-ico-accent" />
      <line x1="7.4" y1="16.5" x2="9.2" y2="16.5" className="pore-ico-accent" />
      <line x1="7.4" y1="21" x2="8.6" y2="21" className="pore-ico-soft-stroke" />
    </SvgBase>
  );
}

export function PlusIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="16" cy="16" r="10.5" className="pore-ico-tint" />
      <line x1="16" y1="7.5" x2="16" y2="24.5" />
      <line x1="7.5" y1="16" x2="24.5" y2="16" />
      <circle cx="16" cy="16" r="2" className="pore-ico-accent-fill" />
    </SvgBase>
  );
}

export function SearchIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="14.5" cy="14.5" r="8.8" className="pore-ico-tint" />
      <circle cx="14.5" cy="14.5" r="9" />
      <path d="M10.8 11.2A5.2 5.2 0 0 1 14.5 9.6" className="pore-ico-soft-stroke" />
      <line x1="26.5" y1="26.5" x2="21.1" y2="21.1" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function PinIcon({ filled = false, ...props }: IconProps & { filled?: boolean }) {
  return (
    <SvgBase {...props}>
      <path
        d="M18.39 6.81A2 2 0 0 1 21.21 6.81L25.19 10.79A2 2 0 0 1 25.19 13.61L23.65 15.15A1.4 1.4 0 0 0 23.24 16.23L23.42 18.96A0.99 0.99 0 0 1 21.73 19.73L18.85 16.85A1.2 1.2 0 0 0 17.15 16.85L12.08 21.92A1.24 1.24 0 0 1 10.32 21.92L10.08 21.68A1.24 1.24 0 0 1 10.08 19.92L15.15 14.85A1.2 1.2 0 0 0 15.15 13.15L12.27 10.27A0.99 0.99 0 0 1 13.04 8.58L15.77 8.76A1.4 1.4 0 0 0 16.85 8.35L18.39 6.81Z"
        className={filled ? 'pore-ico-accent-fill' : 'pore-ico-tint'}
      />
      <path
        d="M18.39 6.81A2 2 0 0 1 21.21 6.81L25.19 10.79A2 2 0 0 1 25.19 13.61L23.65 15.15A1.4 1.4 0 0 0 23.24 16.23L23.42 18.96A0.99 0.99 0 0 1 21.73 19.73L18.85 16.85A1.2 1.2 0 0 0 17.15 16.85L12.08 21.92A1.24 1.24 0 0 1 10.32 21.92L10.08 21.68A1.24 1.24 0 0 1 10.08 19.92L15.15 14.85A1.2 1.2 0 0 0 15.15 13.15L12.27 10.27A0.99 0.99 0 0 1 13.04 8.58L15.77 8.76A1.4 1.4 0 0 0 16.85 8.35L18.39 6.81Z"
        className={filled ? 'pore-ico-accent' : undefined}
      />
      <line x1="5.8" y1="26.2" x2="10.2" y2="21.8" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function TrashIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M8.4 9.5H23.6L22.3 24.2C22.1 26.4 20.3 28 18.1 28H13.9C11.7 28 9.9 26.4 9.7 24.2Z" className="pore-ico-tint" />
      <line x1="5.5" y1="9.5" x2="26.5" y2="9.5" />
      <path d="M8.4 9.5L9.7 24.2C9.9 26.4 11.7 28 13.9 28H18.1C20.3 28 22.1 26.4 22.3 24.2L23.6 9.5" />
      <path d="M12 9.5V6.8C12 5.2 13.2 4 14.8 4H17.2C18.8 4 20 5.2 20 6.8V9.5" />
      <line x1="13.4" y1="14.8" x2="13.8" y2="22.5" className="pore-ico-accent" />
      <line x1="18.6" y1="14.8" x2="18.2" y2="22.5" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function SunIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="16" cy="16" r="5.6" className="pore-ico-tint" />
      <circle cx="16" cy="16" r="5.5" className="pore-ico-accent" />
      <line x1="16" y1="3.8" x2="16" y2="6.4" />
      <line x1="16" y1="25.6" x2="16" y2="28.2" />
      <line x1="7.4" y1="7.4" x2="9.2" y2="9.2" />
      <line x1="22.8" y1="22.8" x2="24.6" y2="24.6" />
      <line x1="3.8" y1="16" x2="6.4" y2="16" />
      <line x1="25.6" y1="16" x2="28.2" y2="16" />
      <line x1="7.4" y1="24.6" x2="9.2" y2="22.8" />
      <line x1="22.8" y1="9.2" x2="24.6" y2="7.4" />
    </SvgBase>
  );
}

export function MoonIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M26.8 19.2A10.8 10.8 0 0 1 12.8 5.2A10.8 10.8 0 1 0 26.8 19.2Z" className="pore-ico-tint" />
      <path d="M26.8 19.2A10.8 10.8 0 0 1 12.8 5.2A10.8 10.8 0 1 0 26.8 19.2Z" />
      <path d="M22.38 6.02Q22.8 5.43 23.22 6.02Q23.46 7.94 25.38 8.18Q25.97 8.6 25.38 9.02Q23.46 9.26 23.22 11.18Q22.8 11.77 22.38 11.18Q22.14 9.26 20.22 9.02Q19.63 8.6 20.22 8.18Q22.14 7.94 22.38 6.02Z" className="pore-ico-accent-fill" />
    </SvgBase>
  );
}

export function FocusIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M19.5 4.5L24.3 4.5A3.2 3.2 0 0 1 27.5 7.7L27.5 12.5" className="pore-ico-accent" />
      <path d="M12.5 27.5L7.7 27.5A3.2 3.2 0 0 1 4.5 24.3L4.5 19.5" className="pore-ico-accent" />
      <line x1="26.5" y1="5.5" x2="18.5" y2="13.5" />
      <line x1="5.5" y1="26.5" x2="13.5" y2="18.5" />
    </SvgBase>
  );
}

export function ExitFocusIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M5.5 18.5L10.3 18.5A3.2 3.2 0 0 1 13.5 21.7L13.5 26.5" className="pore-ico-accent" />
      <path d="M26.5 13.5L21.7 13.5A3.2 3.2 0 0 1 18.5 10.3L18.5 5.5" className="pore-ico-accent" />
      <line x1="19.5" y1="12.5" x2="27.5" y2="4.5" />
      <line x1="4.5" y1="27.5" x2="12.5" y2="19.5" />
    </SvgBase>
  );
}

export function CommandIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M14.5 12H17.5C19.05 12 20 12.95 20 14.5V17.5C20 19.05 19.05 20 17.5 20H14.5C12.95 20 12 19.05 12 17.5V14.5C12 12.95 12.95 12 14.5 12Z" className="pore-ico-tint" />
      <path d="M23.5 4.5A3.8 3.8 0 0 0 19.7 8.3V23.7A3.8 3.8 0 1 0 23.5 19.9H8.5A3.8 3.8 0 1 0 12.3 23.7V8.3A3.8 3.8 0 1 0 8.5 12.1H23.5A3.8 3.8 0 0 0 23.5 4.5Z" />
      <circle cx="16" cy="16" r="1.7" className="pore-ico-accent-fill" />
    </SvgBase>
  );
}

export function DownloadIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M5 20.5V22.8C5 25.4 7.1 27.5 9.7 27.5H22.3C24.9 27.5 27 25.4 27 22.8V20.5" />
      <path d="M10 14.5L14.16 18.66A2.6 2.6 0 0 0 17.84 18.66L22 14.5" className="pore-ico-accent" />
      <line x1="16" y1="20" x2="16" y2="4.8" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function UploadIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M5 20.5V22.8C5 25.4 7.1 27.5 9.7 27.5H22.3C24.9 27.5 27 25.4 27 22.8V20.5" />
      <path d="M22 11.2L17.84 7.04A2.6 2.6 0 0 0 14.16 7.04L10 11.2" className="pore-ico-accent" />
      <line x1="16" y1="5.8" x2="16" y2="20.5" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function CopyIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M16.5 11.5H22.5C25.6 11.5 27.5 13.4 27.5 16.5V22.5C27.5 25.6 25.6 27.5 22.5 27.5H16.5C13.4 27.5 11.5 25.6 11.5 22.5V16.5C11.5 13.4 13.4 11.5 16.5 11.5Z" className="pore-ico-tint" />
      <path d="M16.5 11.5H22.5C25.6 11.5 27.5 13.4 27.5 16.5V22.5C27.5 25.6 25.6 27.5 22.5 27.5H16.5C13.4 27.5 11.5 25.6 11.5 22.5V16.5C11.5 13.4 13.4 11.5 16.5 11.5Z" />
      <path d="M7.5 20.5H7.2C5.2 20.5 4 19.1 4 17V8.5C4 5.9 6.1 4 8.7 4H17.2C19.3 4 20.5 5.3 20.5 7.3V7.5" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function CheckIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M6 16.5L10.77 21.2A2.8 2.8 0 0 0 14.76 21.14L26.5 8.8" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function CloseIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <line x1="23.5" y1="8.5" x2="8.5" y2="23.5" />
      <line x1="8.5" y1="8.5" x2="23.5" y2="23.5" />
    </SvgBase>
  );
}

export function GripIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="11.5" cy="8.2" r="1.8" fill="currentColor" stroke="none" />
      <circle cx="20.5" cy="8.2" r="1.8" fill="currentColor" stroke="none" />
      <circle cx="11.5" cy="16" r="1.9" className="pore-ico-accent-fill" />
      <circle cx="20.5" cy="16" r="1.9" className="pore-ico-accent-fill" />
      <circle cx="11.5" cy="23.8" r="1.8" fill="currentColor" stroke="none" />
      <circle cx="20.5" cy="23.8" r="1.8" fill="currentColor" stroke="none" />
    </SvgBase>
  );
}

export function TableIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M4 13V11C4 7.59 6.09 5.5 9.5 5.5H22.5C25.91 5.5 28 7.59 28 11V13Z" className="pore-ico-tint" />
      <path d="M9.5 5.5H22.5C25.91 5.5 28 7.59 28 11V21C28 24.41 25.91 26.5 22.5 26.5H9.5C6.09 26.5 4 24.41 4 21V11C4 7.59 6.09 5.5 9.5 5.5Z" />
      <line x1="4" y1="13" x2="28" y2="13" className="pore-ico-accent" />
      <line x1="4" y1="20" x2="28" y2="20" />
      <line x1="13" y1="5.5" x2="13" y2="26.5" />
    </SvgBase>
  );
}

export function CodeIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M21.5 23.5L26.41 17.83A2.8 2.8 0 0 0 26.41 14.17L21.5 8.5" />
      <path d="M10.5 8.5L5.59 14.17A2.8 2.8 0 0 0 5.59 17.83L10.5 23.5" />
      <line x1="18.6" y1="6.8" x2="13.4" y2="25.2" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function StickyNoteIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M18.5 7.88A1.4 1.4 0 0 1 20.89 6.89L25.11 11.11A1.4 1.4 0 0 1 24.12 13.5L21.3 13.5A2.8 2.8 0 0 1 18.5 10.7L18.5 7.88Z" className="pore-ico-tint" />
      <path d="M4.5 10A5.5 5.5 0 0 1 10 4.5L17.59 4.5A2.2 2.2 0 0 1 19.14 5.14L26.86 12.86A2.2 2.2 0 0 1 27.5 14.41L27.5 22A5.5 5.5 0 0 1 22 27.5L10 27.5A5.5 5.5 0 0 1 4.5 22L4.5 10Z" />
      <path d="M18.5 4.9L18.5 10.7A2.8 2.8 0 0 0 21.3 13.5L27.1 13.5" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function SmileIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="16" cy="16" r="11.4" className="pore-ico-tint" />
      <circle cx="16" cy="16" r="11.6" />
      <path d="M11.2 19.2C12.5 21.6 14.1 22.4 16 22.4C17.9 22.4 19.5 21.6 20.8 19.2" className="pore-ico-accent" />
      <circle cx="12.2" cy="13" r="1.45" fill="currentColor" stroke="none" />
      <circle cx="19.8" cy="13" r="1.45" fill="currentColor" stroke="none" />
    </SvgBase>
  );
}

export function SparklesIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M13.21 5.29Q14.5 3.48 15.79 5.29Q16.71 10.99 22.41 11.91Q24.22 13.2 22.41 14.49Q16.71 15.41 15.79 21.11Q14.5 22.92 13.21 21.11Q12.29 15.41 6.59 14.49Q4.78 13.2 6.59 11.91Q12.29 10.99 13.21 5.29Z" className="pore-ico-tint" />
      <path d="M13.21 5.29Q14.5 3.48 15.79 5.29Q16.71 10.99 22.41 11.91Q24.22 13.2 22.41 14.49Q16.71 15.41 15.79 21.11Q14.5 22.92 13.21 21.11Q12.29 15.41 6.59 14.49Q4.78 13.2 6.59 11.91Q12.29 10.99 13.21 5.29Z" />
      <path d="M23.61 19.89Q24.2 19.06 24.79 19.89Q25.29 22.41 27.81 22.91Q28.64 23.5 27.81 24.09Q25.29 24.59 24.79 27.11Q24.2 27.94 23.61 27.11Q23.11 24.59 20.59 24.09Q19.76 23.5 20.59 22.91Q23.11 22.41 23.61 19.89Z" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function GifIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M9.5 6.5H22.5C25.91 6.5 28 8.59 28 12V20C28 23.41 25.91 25.5 22.5 25.5H9.5C6.09 25.5 4 23.41 4 20V12C4 8.59 6.09 6.5 9.5 6.5Z" className="pore-ico-tint" />
      <path d="M9.5 6.5H22.5C25.91 6.5 28 8.59 28 12V20C28 23.41 25.91 25.5 22.5 25.5H9.5C6.09 25.5 4 23.41 4 20V12C4 8.59 6.09 6.5 9.5 6.5Z" />
      <circle cx="11.2" cy="13" r="2.1" className="pore-ico-accent-fill" />
      <path d="M5 22.8C8.5 18.8 11.2 17.5 13.4 19.6C15.4 21.4 17.2 15.5 20.2 15.5C22.6 15.5 25.2 19 27.6 21.8" />
    </SvgBase>
  );
}

export function FilePlusIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M5.5 8.8A5 5 0 0 1 10.5 3.8L18.39 3.8A2.2 2.2 0 0 1 19.94 4.44L25.86 10.36A2.2 2.2 0 0 1 26.5 11.91L26.5 23.2A5 5 0 0 1 21.5 28.2L10.5 28.2A5 5 0 0 1 5.5 23.2L5.5 8.8Z" className="pore-ico-tint" />
      <path d="M5.5 8.8A5 5 0 0 1 10.5 3.8L18.39 3.8A2.2 2.2 0 0 1 19.94 4.44L25.86 10.36A2.2 2.2 0 0 1 26.5 11.91L26.5 23.2A5 5 0 0 1 21.5 28.2L10.5 28.2A5 5 0 0 1 5.5 23.2L5.5 8.8Z" />
      <path d="M19.3 4.2L19.3 8.2A2.8 2.8 0 0 0 22.1 11L26.1 11" />
      <line x1="16" y1="15.5" x2="16" y2="23.5" className="pore-ico-accent" />
      <line x1="12" y1="19.5" x2="20" y2="19.5" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function ChevronLeftIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M19.8 8L13.92 13.88A3 3 0 0 0 13.92 18.12L19.8 24" />
    </SvgBase>
  );
}

export function ChevronRightIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M12.2 8L18.08 13.88A3 3 0 0 1 18.08 18.12L12.2 24" />
    </SvgBase>
  );
}

export function ChevronDownIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M8 12.2L13.88 18.08A3 3 0 0 0 18.12 18.08L24 12.2" />
    </SvgBase>
  );
}

export function HighlightIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M16.77 25.77A1.8 1.8 0 0 1 16.77 23.23L22.93 17.07A1.8 1.8 0 0 1 25.47 17.07L26.53 18.13A1.8 1.8 0 0 1 26.53 20.67L20.37 26.83A1.8 1.8 0 0 1 17.83 26.83L16.77 25.77Z" className="pore-ico-tint" />
      <path d="M16.77 25.77A1.8 1.8 0 0 1 16.77 23.23L22.93 17.07A1.8 1.8 0 0 1 25.47 17.07L26.53 18.13A1.8 1.8 0 0 1 26.53 20.67L20.37 26.83A1.8 1.8 0 0 1 17.83 26.83L16.77 25.77Z" />
      <path d="M22.36 17.64A2.2 2.2 0 0 0 22.95 15.63L21.53 8.96A2.4 2.4 0 0 0 19.63 7.11L8.36 4.99A2.2 2.2 0 0 0 5.79 7.56L7.92 18.91A2.4 2.4 0 0 0 9.66 20.79L15.97 22.47A2.2 2.2 0 0 0 18.1 21.9L22.36 17.64Z" />
      <line x1="4.8" y1="27.6" x2="16.5" y2="27.6" className="pore-ico-accent" strokeWidth={2.7} />
    </SvgBase>
  );
}

export function UnderlineIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M8.5 5.5V15C8.5 19.2 11.9 22.5 16 22.5C20.1 22.5 23.5 19.2 23.5 15V5.5" />
      <line x1="6" y1="27" x2="26" y2="27" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function TagMarkIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M11.5 9H20.5C24.84 9 27.5 11.66 27.5 16V16C27.5 20.34 24.84 23 20.5 23H11.5C7.16 23 4.5 20.34 4.5 16V16C4.5 11.66 7.16 9 11.5 9Z" className="pore-ico-tint" />
      <path d="M11.5 9H20.5C24.84 9 27.5 11.66 27.5 16V16C27.5 20.34 24.84 23 20.5 23H11.5C7.16 23 4.5 20.34 4.5 16V16C4.5 11.66 7.16 9 11.5 9Z" />
      <line x1="10.5" y1="16" x2="21.5" y2="16" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function ZapIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M17.16 8.38A1.45 1.45 0 0 0 14.61 7.29L8.41 14.53A1.98 1.98 0 0 0 9.91 17.8L13.16 17.8A2 2 0 0 1 15.14 20.03L14.73 23.62A1.43 1.43 0 0 0 17.23 24.73L23.57 17.45A1.96 1.96 0 0 0 22.09 14.2L18.8 14.2A2 2 0 0 1 16.81 12.01L17.16 8.38Z" className="pore-ico-tint" />
      <path d="M17.16 8.38A1.45 1.45 0 0 0 14.61 7.29L8.41 14.53A1.98 1.98 0 0 0 9.91 17.8L13.16 17.8A2 2 0 0 1 15.14 20.03L14.73 23.62A1.43 1.43 0 0 0 17.23 24.73L23.57 17.45A1.96 1.96 0 0 0 22.09 14.2L18.8 14.2A2 2 0 0 1 16.81 12.01L17.16 8.38Z" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function TypeIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M6 10.5L6 7.87A2.07 2.07 0 0 1 8.07 5.8L23.93 5.8A2.07 2.07 0 0 1 26 7.87L26 10.5" />
      <line x1="16" y1="5.8" x2="16" y2="26.2" />
      <line x1="11.2" y1="26.2" x2="20.8" y2="26.2" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function CheckSquareIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M10.7 5H21.3C25.14 5 27.5 7.36 27.5 11.2V20.8C27.5 24.64 25.14 27 21.3 27H10.7C6.86 27 4.5 24.64 4.5 20.8V11.2C4.5 7.36 6.86 5 10.7 5Z" className="pore-ico-tint" />
      <path d="M10.7 5H21.3C25.14 5 27.5 7.36 27.5 11.2V20.8C27.5 24.64 25.14 27 21.3 27H10.7C6.86 27 4.5 24.64 4.5 20.8V11.2C4.5 7.36 6.86 5 10.7 5Z" />
      <path d="M10.5 16.2L12.8 18.56A2.2 2.2 0 0 0 15.97 18.54L22 12.2" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function LayersIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M14.79 4.83A2.6 2.6 0 0 1 17.21 4.83L23.62 8.2A2.6 2.6 0 0 1 23.62 12.8L17.21 16.17A2.6 2.6 0 0 1 14.79 16.17L8.38 12.8A2.6 2.6 0 0 1 8.38 8.2L14.79 4.83Z" className="pore-ico-tint" />
      <path d="M14.79 4.83A2.6 2.6 0 0 1 17.21 4.83L23.62 8.2A2.6 2.6 0 0 1 23.62 12.8L17.21 16.17A2.6 2.6 0 0 1 14.79 16.17L8.38 12.8A2.6 2.6 0 0 1 8.38 8.2L14.79 4.83Z" />
      <path d="M4.5 16.8L14.61 22.08A3 3 0 0 0 17.39 22.08L27.5 16.8" className="pore-ico-accent" />
      <path d="M4.5 22.4L14.69 27.36A3 3 0 0 0 17.31 27.36L27.5 22.4" />
    </SvgBase>
  );
}

export function ArrowUpIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <line x1="16" y1="25.5" x2="16" y2="7" />
      <path d="M7.5 15.2L14.03 8.74A2.8 2.8 0 0 1 17.97 8.74L24.5 15.2" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function ArrowDownIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <line x1="16" y1="6.5" x2="16" y2="25" />
      <path d="M24.5 16.8L17.97 23.26A2.8 2.8 0 0 1 14.03 23.26L7.5 16.8" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function BoldIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M8.5 5.5H17.5C20.8 5.5 23.2 7.8 23.2 10.8C23.2 13.8 20.8 16 17.5 16H8.5Z" />
      <path d="M8.5 16H18.8C22.2 16 24.6 18.3 24.6 21.3C24.6 24.3 22.2 26.5 18.8 26.5H8.5Z" />
    </SvgBase>
  );
}

export function ItalicIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <line x1="24.5" y1="6" x2="13.5" y2="6" />
      <line x1="18.5" y1="26" x2="7.5" y2="26" />
      <line x1="19.5" y1="6" x2="12.5" y2="26" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function StrikethroughIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M21.5 6.2H12.5C9.5 6.2 7.8 8.3 8.5 11" />
      <path d="M18.8 16.2C22.2 16.2 24.2 18.4 24.2 21.2C24.2 24.1 21.8 26.2 18.5 26.2H8.5" />
      <line x1="5" y1="16" x2="27" y2="16" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function ImageIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M9.5 5.5H22.5C25.91 5.5 28 7.59 28 11V21C28 24.41 25.91 26.5 22.5 26.5H9.5C6.09 26.5 4 24.41 4 21V11C4 7.59 6.09 5.5 9.5 5.5Z" className="pore-ico-tint" />
      <path d="M9.5 5.5H22.5C25.91 5.5 28 7.59 28 11V21C28 24.41 25.91 26.5 22.5 26.5H9.5C6.09 26.5 4 24.41 4 21V11C4 7.59 6.09 5.5 9.5 5.5Z" />
      <circle cx="11.5" cy="12.6" r="2.2" className="pore-ico-accent-fill" />
      <path d="M5.2 23.2C8.8 18.8 11.4 17.5 13.8 19.8C15.8 21.6 18 15.2 21 15.2C23.4 15.2 25.5 18.8 27.6 21.8" />
    </SvgBase>
  );
}

export function AudioIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="9.2" cy="23.2" r="3.8" className="pore-ico-tint" />
      <circle cx="23.5" cy="20.5" r="3.8" className="pore-ico-tint" />
      <path d="M13 23.2V8.4C13 7.2 13.9 6.1 15.1 5.9L25.1 4.2C26.4 4 27.3 5 27.3 6.2V20.5" />
      <circle cx="9.2" cy="23.2" r="3.8" className="pore-ico-accent" />
      <circle cx="23.5" cy="20.5" r="3.8" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function VideoIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M9 7H16.4C19.62 7 21.6 8.98 21.6 12.2V19.8C21.6 23.02 19.62 25 16.4 25H9C5.78 25 3.8 23.02 3.8 19.8V12.2C3.8 8.98 5.78 7 9 7Z" className="pore-ico-tint" />
      <path d="M9 7H16.4C19.62 7 21.6 8.98 21.6 12.2V19.8C21.6 23.02 19.62 25 16.4 25H9C5.78 25 3.8 23.02 3.8 19.8V12.2C3.8 8.98 5.78 7 9 7Z" />
      <path d="M28.4 13.85A1.79 1.79 0 0 0 25.41 12.53L23.38 14.37A2.2 2.2 0 0 0 23.38 17.63L25.41 19.47A1.79 1.79 0 0 0 28.4 18.15L28.4 13.85Z" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function LinkIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M13.5 17.5C15.9 19.9 19.8 19.9 22.3 17.5L26 13.8C28.4 11.4 28.4 7.5 26 5.1C23.6 2.7 19.7 2.7 17.3 5.1L15 7.4" className="pore-ico-accent" />
      <path d="M18.5 14.5C16.1 12.1 12.2 12.1 9.7 14.5L6 18.2C3.6 20.6 3.6 24.5 6 26.9C8.4 29.3 12.3 29.3 14.7 26.9L17 24.6" />
    </SvgBase>
  );
}

export function FileDocIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M5.5 8.8A5 5 0 0 1 10.5 3.8L18.39 3.8A2.2 2.2 0 0 1 19.94 4.44L25.86 10.36A2.2 2.2 0 0 1 26.5 11.91L26.5 23.2A5 5 0 0 1 21.5 28.2L10.5 28.2A5 5 0 0 1 5.5 23.2L5.5 8.8Z" className="pore-ico-tint" />
      <path d="M5.5 8.8A5 5 0 0 1 10.5 3.8L18.39 3.8A2.2 2.2 0 0 1 19.94 4.44L25.86 10.36A2.2 2.2 0 0 1 26.5 11.91L26.5 23.2A5 5 0 0 1 21.5 28.2L10.5 28.2A5 5 0 0 1 5.5 23.2L5.5 8.8Z" />
      <path d="M19.3 4.2L19.3 8.2A2.8 2.8 0 0 0 22.1 11L26.1 11" />
      <line x1="10.8" y1="17.2" x2="21.2" y2="17.2" className="pore-ico-accent" />
      <line x1="10.8" y1="22.4" x2="17.5" y2="22.4" />
    </SvgBase>
  );
}

export function SheetIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M4 13V11C4 7.59 6.09 5.5 9.5 5.5H22.5C25.91 5.5 28 7.59 28 11V13Z" className="pore-ico-tint" />
      <path d="M9.5 5.5H22.5C25.91 5.5 28 7.59 28 11V21C28 24.41 25.91 26.5 22.5 26.5H9.5C6.09 26.5 4 24.41 4 21V11C4 7.59 6.09 5.5 9.5 5.5Z" />
      <line x1="4" y1="13" x2="28" y2="13" className="pore-ico-accent" />
      <line x1="4" y1="19.8" x2="28" y2="19.8" />
      <line x1="12" y1="5.5" x2="12" y2="26.5" />
      <line x1="20" y1="5.5" x2="20" y2="26.5" />
    </SvgBase>
  );
}

export function PdfIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M5.5 8.8A5 5 0 0 1 10.5 3.8L18.39 3.8A2.2 2.2 0 0 1 19.94 4.44L25.86 10.36A2.2 2.2 0 0 1 26.5 11.91L26.5 23.2A5 5 0 0 1 21.5 28.2L10.5 28.2A5 5 0 0 1 5.5 23.2L5.5 8.8Z" className="pore-ico-tint" />
      <path d="M5.5 8.8A5 5 0 0 1 10.5 3.8L18.39 3.8A2.2 2.2 0 0 1 19.94 4.44L25.86 10.36A2.2 2.2 0 0 1 26.5 11.91L26.5 23.2A5 5 0 0 1 21.5 28.2L10.5 28.2A5 5 0 0 1 5.5 23.2L5.5 8.8Z" />
      <path d="M19.3 4.2L19.3 8.2A2.8 2.8 0 0 0 22.1 11L26.1 11" />
      <path d="M11 22.4V15.4H13.8C15.6 15.4 16.8 16.5 16.8 18C16.8 19.5 15.6 20.6 13.8 20.6H11" className="pore-ico-accent" />
      <line x1="19.5" y1="18" x2="21.5" y2="18" className="pore-ico-soft-stroke" />
    </SvgBase>
  );
}

export function MicIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M16 3.8H16C18.73 3.8 20.4 5.47 20.4 8.2V13.6C20.4 16.33 18.73 18 16 18H16C13.27 18 11.6 16.33 11.6 13.6V8.2C11.6 5.47 13.27 3.8 16 3.8Z" className="pore-ico-tint" />
      <path d="M16 3.8H16C18.73 3.8 20.4 5.47 20.4 8.2V13.6C20.4 16.33 18.73 18 16 18H16C13.27 18 11.6 16.33 11.6 13.6V8.2C11.6 5.47 13.27 3.8 16 3.8Z" className="pore-ico-accent" />
      <path d="M7.2 14.5C7.2 19.4 11.1 23.2 16 23.2C20.9 23.2 24.8 19.4 24.8 14.5" />
      <line x1="16" y1="23.2" x2="16" y2="28.2" />
      <line x1="11.2" y1="28.2" x2="20.8" y2="28.2" />
    </SvgBase>
  );
}

export function ExternalLinkIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M24 17.5V22.5C24 25.5 21.6 27.8 18.6 27.8H9.5C6.5 27.8 4.2 25.5 4.2 22.5V13.4C4.2 10.4 6.5 8 9.5 8H14.5" />
      <path d="M19.8 4.5L24.5 4.5A3 3 0 0 1 27.5 7.5L27.5 12.2" className="pore-ico-accent" />
      <line x1="13.8" y1="18.2" x2="26.8" y2="5.2" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function PaperclipIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M27.4 14.8L15.6 26.6C12.7 29.5 7.9 29.5 5 26.6C2.1 23.7 2.1 18.9 5 16L16.8 4.2C18.9 2.1 22.3 2.1 24.4 4.2C26.5 6.3 26.5 9.7 24.4 11.8L12.9 23.3C11.7 24.5 9.7 24.5 8.5 23.3C7.3 22.1 7.3 20.1 8.5 18.9L19.2 8.2" />
      <circle cx="20.6" cy="11.4" r="1.7" className="pore-ico-accent-fill" />
    </SvgBase>
  );
}

export function LockIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M10.7 14.5H21.3C24.52 14.5 26.5 16.48 26.5 19.7V22.8C26.5 26.02 24.52 28 21.3 28H10.7C7.48 28 5.5 26.02 5.5 22.8V19.7C5.5 16.48 7.48 14.5 10.7 14.5Z" className="pore-ico-tint" />
      <path d="M10.7 14.5H21.3C24.52 14.5 26.5 16.48 26.5 19.7V22.8C26.5 26.02 24.52 28 21.3 28H10.7C7.48 28 5.5 26.02 5.5 22.8V19.7C5.5 16.48 7.48 14.5 10.7 14.5Z" />
      <path d="M10.5 14.5V10.2C10.5 7.1 13 4.6 16 4.6C19 4.6 21.5 7.1 21.5 10.2V14.5" />
      <circle cx="16" cy="21.2" r="2" className="pore-ico-accent-fill" />
    </SvgBase>
  );
}

export function UnlockIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M10.7 14.5H21.3C24.52 14.5 26.5 16.48 26.5 19.7V22.8C26.5 26.02 24.52 28 21.3 28H10.7C7.48 28 5.5 26.02 5.5 22.8V19.7C5.5 16.48 7.48 14.5 10.7 14.5Z" className="pore-ico-tint" />
      <path d="M10.7 14.5H21.3C24.52 14.5 26.5 16.48 26.5 19.7V22.8C26.5 26.02 24.52 28 21.3 28H10.7C7.48 28 5.5 26.02 5.5 22.8V19.7C5.5 16.48 7.48 14.5 10.7 14.5Z" />
      <path d="M10.5 14.5V10.2C10.5 7.1 13 4.6 16 4.6C18.3 4.6 20.2 5.9 21 7.8" className="pore-ico-accent" />
      <circle cx="16" cy="21.2" r="1.9" className="pore-ico-accent-fill" />
    </SvgBase>
  );
}

export function PromptIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M6 22.5L11.89 16.83A2.8 2.8 0 0 0 11.88 12.78L6 7.2" />
      <line x1="16.2" y1="24.8" x2="26.5" y2="24.8" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function CalendarIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M4 13.2V11.5C4 8.09 6.09 6 9.5 6H22.5C25.91 6 28 8.09 28 11.5V13.2Z" className="pore-ico-tint" />
      <path d="M9.5 6H22.5C25.91 6 28 8.09 28 11.5V22.5C28 25.91 25.91 28 22.5 28H9.5C6.09 28 4 25.91 4 22.5V11.5C4 8.09 6.09 6 9.5 6Z" />
      <line x1="10.8" y1="3.6" x2="10.8" y2="8.6" className="pore-ico-accent" />
      <line x1="21.2" y1="3.6" x2="21.2" y2="8.6" className="pore-ico-accent" />
      <line x1="4" y1="13.2" x2="28" y2="13.2" />
    </SvgBase>
  );
}

export function CalendarGridIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M4 13.2V11.5C4 8.09 6.09 6 9.5 6H22.5C25.91 6 28 8.09 28 11.5V13.2Z" className="pore-ico-tint" />
      <path d="M9.5 6H22.5C25.91 6 28 8.09 28 11.5V22.5C28 25.91 25.91 28 22.5 28H9.5C6.09 28 4 25.91 4 22.5V11.5C4 8.09 6.09 6 9.5 6Z" />
      <line x1="10.8" y1="3.6" x2="10.8" y2="8.6" />
      <line x1="21.2" y1="3.6" x2="21.2" y2="8.6" />
      <line x1="4" y1="13.2" x2="28" y2="13.2" />
      <path d="M10.2 16.4H11.8C12.79 16.4 13.4 17.01 13.4 18V19.6C13.4 20.59 12.79 21.2 11.8 21.2H10.2C9.21 21.2 8.6 20.59 8.6 19.6V18C8.6 17.01 9.21 16.4 10.2 16.4Z" className="pore-ico-accent-fill" />
      <line x1="17.2" y1="18.8" x2="22.8" y2="18.8" />
      <line x1="9.5" y1="23.8" x2="22.5" y2="23.8" />
    </SvgBase>
  );
}

export function KanbanIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M14.2 5.5H17.8C19.04 5.5 19.8 6.26 19.8 7.5V24.5C19.8 25.74 19.04 26.5 17.8 26.5H14.2C12.96 26.5 12.2 25.74 12.2 24.5V7.5C12.2 6.26 12.96 5.5 14.2 5.5Z" className="pore-ico-tint" />
      <path d="M9.5 5.5H22.5C25.91 5.5 28 7.59 28 11V21C28 24.41 25.91 26.5 22.5 26.5H9.5C6.09 26.5 4 24.41 4 21V11C4 7.59 6.09 5.5 9.5 5.5Z" />
      <line x1="12.2" y1="5.5" x2="12.2" y2="26.5" />
      <line x1="19.8" y1="5.5" x2="19.8" y2="26.5" />
      <line x1="7.2" y1="12" x2="9.2" y2="12" />
      <line x1="14.8" y1="15.5" x2="17.2" y2="15.5" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function QuadrantIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M8.3 4.5H10.9C13.26 4.5 14.7 5.94 14.7 8.3V10.9C14.7 13.26 13.26 14.7 10.9 14.7H8.3C5.94 14.7 4.5 13.26 4.5 10.9V8.3C4.5 5.94 5.94 4.5 8.3 4.5Z" className="pore-ico-tint" />
      <path d="M8.3 4.5H10.9C13.26 4.5 14.7 5.94 14.7 8.3V10.9C14.7 13.26 13.26 14.7 10.9 14.7H8.3C5.94 14.7 4.5 13.26 4.5 10.9V8.3C4.5 5.94 5.94 4.5 8.3 4.5Z" className="pore-ico-accent" />
      <path d="M21.1 4.5H23.7C26.06 4.5 27.5 5.94 27.5 8.3V10.9C27.5 13.26 26.06 14.7 23.7 14.7H21.1C18.74 14.7 17.3 13.26 17.3 10.9V8.3C17.3 5.94 18.74 4.5 21.1 4.5Z" />
      <path d="M8.3 17.3H10.9C13.26 17.3 14.7 18.74 14.7 21.1V23.7C14.7 26.06 13.26 27.5 10.9 27.5H8.3C5.94 27.5 4.5 26.06 4.5 23.7V21.1C4.5 18.74 5.94 17.3 8.3 17.3Z" />
      <path d="M21.1 17.3H23.7C26.06 17.3 27.5 18.74 27.5 21.1V23.7C27.5 26.06 26.06 27.5 23.7 27.5H21.1C18.74 27.5 17.3 26.06 17.3 23.7V21.1C17.3 18.74 18.74 17.3 21.1 17.3Z" />
    </SvgBase>
  );
}

export function ListChecksIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M5.2 9.8L6.67 11.27A1.6 1.6 0 0 0 8.93 11.27L12.6 7.6" className="pore-ico-accent" />
      <path d="M5.2 20.6L6.67 22.07A1.6 1.6 0 0 0 8.93 22.07L12.6 18.4" className="pore-ico-accent" />
      <line x1="16.8" y1="9.8" x2="26.8" y2="9.8" />
      <line x1="16.8" y1="16" x2="26.8" y2="16" />
      <line x1="16.8" y1="22.2" x2="26.8" y2="22.2" />
    </SvgBase>
  );
}

export function HashFeedIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <line x1="5.5" y1="12" x2="26.5" y2="12" />
      <line x1="5.5" y1="20" x2="26.5" y2="20" />
      <line x1="13.5" y1="4.8" x2="10.8" y2="27.2" className="pore-ico-accent" />
      <line x1="21.2" y1="4.8" x2="18.5" y2="27.2" />
    </SvgBase>
  );
}

export function CanvasBoardIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M8.1 4.5H10.4C12.63 4.5 14 5.87 14 8.1V10.4C14 12.63 12.63 14 10.4 14H8.1C5.87 14 4.5 12.63 4.5 10.4V8.1C4.5 5.87 5.87 4.5 8.1 4.5Z" className="pore-ico-tint" />
      <path d="M8.1 4.5H10.4C12.63 4.5 14 5.87 14 8.1V10.4C14 12.63 12.63 14 10.4 14H8.1C5.87 14 4.5 12.63 4.5 10.4V8.1C4.5 5.87 5.87 4.5 8.1 4.5Z" />
      <path d="M21.6 18H23.9C26.13 18 27.5 19.37 27.5 21.6V23.9C27.5 26.13 26.13 27.5 23.9 27.5H21.6C19.37 27.5 18 26.13 18 23.9V21.6C18 19.37 19.37 18 21.6 18Z" />
      <path d="M14 9.2H18.2C20.8 9.2 22.8 11.2 22.8 13.8V18" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function CursorIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M8.23 9.14A2 2 0 0 1 10.96 6.64L22.01 11.93A1.6 1.6 0 0 1 21.85 14.88L18.3 16.12A2.4 2.4 0 0 0 16.82 17.6L15.52 21.37A1.45 1.45 0 0 1 12.79 21.4L8.23 9.14Z" className="pore-ico-tint" />
      <path d="M8.23 9.14A2 2 0 0 1 10.96 6.64L22.01 11.93A1.6 1.6 0 0 1 21.85 14.88L18.3 16.12A2.4 2.4 0 0 0 16.82 17.6L15.52 21.37A1.45 1.45 0 0 1 12.79 21.4L8.23 9.14Z" />
    </SvgBase>
  );
}

export function HandIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M23.5 14.8V8.5C23.5 7 22.3 5.8 20.8 5.8C19.3 5.8 18.2 7 18.2 8.5V13.2" />
      <path d="M18.2 13.2V6.2C18.2 4.7 17 3.5 15.5 3.5C14 3.5 12.8 4.7 12.8 6.2V13.8" />
      <path d="M12.8 13.8V8.5C12.8 7 11.6 5.8 10.1 5.8C8.6 5.8 7.5 7 7.5 8.5V18.5" />
      <path d="M23.5 11.2C23.5 9.7 24.7 8.5 26.2 8.5C27.6 8.5 28.5 9.7 28.5 11.2V18.8C28.5 24.2 24.1 28.5 18.6 28.5H15.8C12.4 28.5 10.2 27.3 8.2 25.3L4.2 21.3C3.1 20.2 3.1 18.5 4.2 17.4C5.3 16.3 7 16.3 8.1 17.4L9.2 18.5" />
    </SvgBase>
  );
}

export function ConnectIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="7.2" cy="23.5" r="3.5" className="pore-ico-tint" />
      <circle cx="24.8" cy="8.5" r="3.5" className="pore-ico-tint" />
      <circle cx="7.2" cy="23.5" r="3.5" />
      <circle cx="24.8" cy="8.5" r="3.5" className="pore-ico-accent" />
      <path d="M10.7 23.5C16.8 23.5 15.2 8.5 21.3 8.5" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function PenIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M21.8 5.2C23.2 3.8 25.4 3.8 26.8 5.2C28.2 6.6 28.2 8.8 26.8 10.2L11.4 25.6L5.5 27.2L7.1 21.3Z" className="pore-ico-tint" />
      <line x1="16.5" y1="26.8" x2="27.2" y2="26.8" className="pore-ico-accent" />
      <path d="M21.8 5.2C23.2 3.8 25.4 3.8 26.8 5.2C28.2 6.6 28.2 8.8 26.8 10.2L11.4 25.6L5.5 27.2L7.1 21.3Z" />
    </SvgBase>
  );
}

export function FrameIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M11.1 7.5H20.9C23.13 7.5 24.5 8.87 24.5 11.1V20.9C24.5 23.13 23.13 24.5 20.9 24.5H11.1C8.87 24.5 7.5 23.13 7.5 20.9V11.1C7.5 8.87 8.87 7.5 11.1 7.5Z" className="pore-ico-tint" />
      <line x1="7.5" y1="4.2" x2="7.5" y2="27.8" />
      <line x1="24.5" y1="4.2" x2="24.5" y2="27.8" />
      <line x1="4.2" y1="7.5" x2="27.8" y2="7.5" className="pore-ico-accent" />
      <line x1="4.2" y1="24.5" x2="27.8" y2="24.5" />
    </SvgBase>
  );
}

export function SendIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M23.68 5.69A2.2 2.2 0 0 1 26.47 8.51L21.29 23.05A2.17 2.17 0 0 1 17.31 23.31L14.75 18.29A2.4 2.4 0 0 0 13.71 17.25L8.69 14.69A2.14 2.14 0 0 1 8.96 10.76L23.68 5.69Z" className="pore-ico-tint" />
      <line x1="26.8" y1="5.4" x2="14.8" y2="17.2" className="pore-ico-accent" />
      <path d="M23.68 5.69A2.2 2.2 0 0 1 26.47 8.51L21.29 23.05A2.17 2.17 0 0 1 17.31 23.31L14.75 18.29A2.4 2.4 0 0 0 13.71 17.25L8.69 14.69A2.14 2.14 0 0 1 8.96 10.76L23.68 5.69Z" />
    </SvgBase>
  );
}

export function ReplyIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M12.5 18.8L7.68 14.05A2.6 2.6 0 0 1 7.68 10.35L12.5 5.6" className="pore-ico-accent" />
      <path d="M26.5 26.5V19.2C26.5 15.3 23.4 12.2 19.5 12.2H6.5" />
    </SvgBase>
  );
}

export function TimerIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="16" cy="17.6" r="10" className="pore-ico-tint" />
      <circle cx="16" cy="17.6" r="10.2" />
      <line x1="16" y1="12.2" x2="16" y2="17.6" className="pore-ico-accent" />
      <line x1="13.2" y1="3.8" x2="18.8" y2="3.8" className="pore-ico-accent" />
      <circle cx="16" cy="17.6" r="1.5" className="pore-ico-accent-fill" />
    </SvgBase>
  );
}

export function ZoomInIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="14.5" cy="14.5" r="8.8" className="pore-ico-tint" />
      <circle cx="14.5" cy="14.5" r="9" />
      <line x1="26.8" y1="26.8" x2="21.1" y2="21.1" />
      <line x1="14.5" y1="10.6" x2="14.5" y2="18.4" className="pore-ico-accent" />
      <line x1="10.6" y1="14.5" x2="18.4" y2="14.5" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function ZoomOutIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="14.5" cy="14.5" r="8.8" className="pore-ico-tint" />
      <circle cx="14.5" cy="14.5" r="9" />
      <line x1="26.8" y1="26.8" x2="21.1" y2="21.1" />
      <line x1="10.6" y1="14.5" x2="18.4" y2="14.5" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function MaximizeIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M19.5 4.5L24.3 4.5A3.2 3.2 0 0 1 27.5 7.7L27.5 12.5" className="pore-ico-accent" />
      <path d="M12.5 27.5L7.7 27.5A3.2 3.2 0 0 1 4.5 24.3L4.5 19.5" className="pore-ico-accent" />
      <line x1="26.5" y1="5.5" x2="18.5" y2="13.5" />
      <line x1="5.5" y1="26.5" x2="13.5" y2="18.5" />
    </SvgBase>
  );
}

export function UndoIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M12.2 18.6L7.44 13.84A2.6 2.6 0 0 1 7.44 10.16L12.2 5.4" className="pore-ico-accent" />
      <path d="M6.5 12H19.6C23.5 12 26.6 15.1 26.6 19C26.6 22.9 23.5 26 19.6 26H14.5" />
    </SvgBase>
  );
}

export function ArrowLeftIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <line x1="25.5" y1="16" x2="7" y2="16" />
      <path d="M15.2 24.5L8.74 17.97A2.8 2.8 0 0 1 8.74 14.03L15.2 7.5" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function ArrowRightIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <line x1="6.5" y1="16" x2="25" y2="16" />
      <path d="M16.8 7.5L23.26 14.03A2.8 2.8 0 0 1 23.26 17.97L16.8 24.5" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function FlagIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M6.5 19.5C8.4 18.3 10.6 18 13.4 19.2C16.4 20.5 19.5 21 22.8 20.4C24.5 20.1 25.8 19 25.8 17.3V8.2C25.8 6.8 24.4 5.9 23.1 6.4C19.8 7.5 16.6 7 13.4 5.6C10.6 4.4 8.4 4.8 6.5 6Z" className="pore-ico-tint" />
      <path d="M6.5 19.5C8.4 18.3 10.6 18 13.4 19.2C16.4 20.5 19.5 21 22.8 20.4C24.5 20.1 25.8 19 25.8 17.3V8.2C25.8 6.8 24.4 5.9 23.1 6.4C19.8 7.5 16.6 7 13.4 5.6C10.6 4.4 8.4 4.8 6.5 6Z" className="pore-ico-accent" />
      <line x1="6.5" y1="28" x2="6.5" y2="5.5" />
    </SvgBase>
  );
}

export function FolderIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M4 11.2C4 7.8 6.4 5.5 9.6 5.5H12.4C13.9 5.5 15.1 6.3 15.9 7.5C16.6 8.5 17.5 9.2 18.8 9.2H22.8C25.8 9.2 28 11.4 28 14.4V21.3C28 24.4 25.6 26.5 22.4 26.5H9.6C6.4 26.5 4 24.4 4 21.3Z" className="pore-ico-tint" />
      <path d="M4 11.2C4 7.8 6.4 5.5 9.6 5.5H12.4C13.9 5.5 15.1 6.3 15.9 7.5C16.6 8.5 17.5 9.2 18.8 9.2H22.8C25.8 9.2 28 11.4 28 14.4V21.3C28 24.4 25.6 26.5 22.4 26.5H9.6C6.4 26.5 4 24.4 4 21.3Z" />
      <line x1="9.5" y1="14.5" x2="16.2" y2="14.5" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function FolderOpenIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M5.6 13.5H25.2C27.2 13.5 28.6 15.4 28 17.3L26.2 23.2C25.5 25.2 23.7 26.5 21.6 26.5H8.8C6 26.5 4 24.4 4 21.6V15.2C4 14.2 4.7 13.5 5.6 13.5Z" className="pore-ico-tint" />
      <path d="M4.2 14.2V9.8C4.2 7 6.4 5 9.2 5H12.4C13.8 5 14.9 5.7 15.7 6.8C16.3 7.8 17.2 8.4 18.4 8.4H22.2C24.8 8.4 26.8 10.2 26.8 12.8V13.5" />
      <path d="M5.6 13.5H25.2C27.2 13.5 28.6 15.4 28 17.3L26.2 23.2C25.5 25.2 23.7 26.5 21.6 26.5H8.8C6 26.5 4 24.4 4 21.6V15.2C4 14.2 4.7 13.5 5.6 13.5Z" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function FolderPlusIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M4 11.2C4 7.8 6.4 5.5 9.6 5.5H12.4C13.9 5.5 15.1 6.3 15.9 7.5C16.6 8.5 17.5 9.2 18.8 9.2H22.8C25.8 9.2 28 11.4 28 14.4V21.3C28 24.4 25.6 26.5 22.4 26.5H9.6C6.4 26.5 4 24.4 4 21.3Z" className="pore-ico-tint" />
      <path d="M4 11.2C4 7.8 6.4 5.5 9.6 5.5H12.4C13.9 5.5 15.1 6.3 15.9 7.5C16.6 8.5 17.5 9.2 18.8 9.2H22.8C25.8 9.2 28 11.4 28 14.4V21.3C28 24.4 25.6 26.5 22.4 26.5H9.6C6.4 26.5 4 24.4 4 21.3Z" />
      <line x1="16" y1="14.2" x2="16" y2="21.8" className="pore-ico-accent" />
      <line x1="12.2" y1="18" x2="19.8" y2="18" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function EditIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M15 6H9.6C6.4 6 4 8.4 4 11.6V22.4C4 25.6 6.4 28 9.6 28H20.4C23.6 28 26 25.6 26 22.4V17" />
      <path d="M22.8 4.8C24.2 3.4 26.4 3.4 27.8 4.8C29.1 6.1 29.1 8.3 27.8 9.7L16.2 21.2L11 22.5L12.3 17.3Z" className="pore-ico-tint" />
      <path d="M22.8 4.8C24.2 3.4 26.4 3.4 27.8 4.8C29.1 6.1 29.1 8.3 27.8 9.7L16.2 21.2L11 22.5L12.3 17.3Z" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function MoreHorizontalIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="7.2" cy="16" r="2.2" fill="currentColor" stroke="none" />
      <circle cx="16" cy="16" r="2.3" className="pore-ico-accent-fill" />
      <circle cx="24.8" cy="16" r="2.2" fill="currentColor" stroke="none" />
    </SvgBase>
  );
}

export function ArchiveIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M6.5 5.2H25.5C27.36 5.2 28.5 6.34 28.5 8.2V8.4C28.5 10.26 27.36 11.4 25.5 11.4H6.5C4.64 11.4 3.5 10.26 3.5 8.4V8.2C3.5 6.34 4.64 5.2 6.5 5.2Z" className="pore-ico-tint" />
      <path d="M6.5 5.2H25.5C27.36 5.2 28.5 6.34 28.5 8.2V8.4C28.5 10.26 27.36 11.4 25.5 11.4H6.5C4.64 11.4 3.5 10.26 3.5 8.4V8.2C3.5 6.34 4.64 5.2 6.5 5.2Z" />
      <path d="M6 11.4V22.2C6 25.1 8.3 27.4 11.2 27.4H20.8C23.7 27.4 26 25.1 26 22.2V11.4" />
      <line x1="13.2" y1="17.5" x2="18.8" y2="17.5" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function ArchiveRestoreIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M6.5 5.2H25.5C27.36 5.2 28.5 6.34 28.5 8.2V8.4C28.5 10.26 27.36 11.4 25.5 11.4H6.5C4.64 11.4 3.5 10.26 3.5 8.4V8.2C3.5 6.34 4.64 5.2 6.5 5.2Z" className="pore-ico-tint" />
      <path d="M6.5 5.2H25.5C27.36 5.2 28.5 6.34 28.5 8.2V8.4C28.5 10.26 27.36 11.4 25.5 11.4H6.5C4.64 11.4 3.5 10.26 3.5 8.4V8.2C3.5 6.34 4.64 5.2 6.5 5.2Z" />
      <path d="M6 11.4V22.2C6 25.1 8.3 27.4 11.2 27.4H20.8C23.7 27.4 26 25.1 26 22.2V11.4" />
      <path d="M12.5 19.2L14.85 16.78A1.6 1.6 0 0 1 17.15 16.78L19.5 19.2" className="pore-ico-accent" />
      <line x1="16" y1="16" x2="16" y2="23.2" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function DumbbellIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M8.4 8.8H8.4C9.76 8.8 10.6 9.64 10.6 11V21C10.6 22.36 9.76 23.2 8.4 23.2H8.4C7.04 23.2 6.2 22.36 6.2 21V11C6.2 9.64 7.04 8.8 8.4 8.8Z" className="pore-ico-tint" />
      <path d="M23.6 8.8H23.6C24.96 8.8 25.8 9.64 25.8 11V21C25.8 22.36 24.96 23.2 23.6 23.2H23.6C22.24 23.2 21.4 22.36 21.4 21V11C21.4 9.64 22.24 8.8 23.6 8.8Z" className="pore-ico-tint" />
      <line x1="10.6" y1="16" x2="21.4" y2="16" className="pore-ico-accent" />
      <path d="M8.4 8.8H8.4C9.76 8.8 10.6 9.64 10.6 11V21C10.6 22.36 9.76 23.2 8.4 23.2H8.4C7.04 23.2 6.2 22.36 6.2 21V11C6.2 9.64 7.04 8.8 8.4 8.8Z" />
      <path d="M23.6 8.8H23.6C24.96 8.8 25.8 9.64 25.8 11V21C25.8 22.36 24.96 23.2 23.6 23.2H23.6C22.24 23.2 21.4 22.36 21.4 21V11C21.4 9.64 22.24 8.8 23.6 8.8Z" />
      <line x1="3.6" y1="12.2" x2="3.6" y2="19.8" />
      <line x1="28.4" y1="12.2" x2="28.4" y2="19.8" />
    </SvgBase>
  );
}

export function SettingsIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="16" cy="16" r="4.2" className="pore-ico-tint" />
      <path d="M13.25 8.47A1.55 1.55 0 0 0 14.02 7.24L14.1 6.08A1.55 1.55 0 0 1 15.65 4.64L16.35 4.64A1.55 1.55 0 0 1 17.9 6.08L17.98 7.24A1.55 1.55 0 0 0 18.75 8.47L21.15 9.85A1.55 1.55 0 0 0 22.6 9.9L23.64 9.4A1.55 1.55 0 0 1 25.66 10.01L26.01 10.63A1.55 1.55 0 0 1 25.54 12.69L24.58 13.33A1.55 1.55 0 0 0 23.9 14.62L23.9 17.38A1.55 1.55 0 0 0 24.58 18.67L25.54 19.31A1.55 1.55 0 0 1 26.01 21.37L25.66 21.99A1.55 1.55 0 0 1 23.64 22.6L22.6 22.1A1.55 1.55 0 0 0 21.15 22.15L18.75 23.53A1.55 1.55 0 0 0 17.98 24.76L17.9 25.92A1.55 1.55 0 0 1 16.35 27.36L15.65 27.36A1.55 1.55 0 0 1 14.1 25.92L14.02 24.76A1.55 1.55 0 0 0 13.25 23.53L10.85 22.15A1.55 1.55 0 0 0 9.4 22.1L8.36 22.6A1.55 1.55 0 0 1 6.34 21.99L5.99 21.37A1.55 1.55 0 0 1 6.46 19.31L7.42 18.67A1.55 1.55 0 0 0 8.1 17.38L8.1 14.62A1.55 1.55 0 0 0 7.42 13.33L6.46 12.69A1.55 1.55 0 0 1 5.99 10.63L6.34 10.01A1.55 1.55 0 0 1 8.36 9.4L9.4 9.9A1.55 1.55 0 0 0 10.85 9.85L13.25 8.47Z" className="pore-ico-tint" />
      <path d="M13.25 8.47A1.55 1.55 0 0 0 14.02 7.24L14.1 6.08A1.55 1.55 0 0 1 15.65 4.64L16.35 4.64A1.55 1.55 0 0 1 17.9 6.08L17.98 7.24A1.55 1.55 0 0 0 18.75 8.47L21.15 9.85A1.55 1.55 0 0 0 22.6 9.9L23.64 9.4A1.55 1.55 0 0 1 25.66 10.01L26.01 10.63A1.55 1.55 0 0 1 25.54 12.69L24.58 13.33A1.55 1.55 0 0 0 23.9 14.62L23.9 17.38A1.55 1.55 0 0 0 24.58 18.67L25.54 19.31A1.55 1.55 0 0 1 26.01 21.37L25.66 21.99A1.55 1.55 0 0 1 23.64 22.6L22.6 22.1A1.55 1.55 0 0 0 21.15 22.15L18.75 23.53A1.55 1.55 0 0 0 17.98 24.76L17.9 25.92A1.55 1.55 0 0 1 16.35 27.36L15.65 27.36A1.55 1.55 0 0 1 14.1 25.92L14.02 24.76A1.55 1.55 0 0 0 13.25 23.53L10.85 22.15A1.55 1.55 0 0 0 9.4 22.1L8.36 22.6A1.55 1.55 0 0 1 6.34 21.99L5.99 21.37A1.55 1.55 0 0 1 6.46 19.31L7.42 18.67A1.55 1.55 0 0 0 8.1 17.38L8.1 14.62A1.55 1.55 0 0 0 7.42 13.33L6.46 12.69A1.55 1.55 0 0 1 5.99 10.63L6.34 10.01A1.55 1.55 0 0 1 8.36 9.4L9.4 9.9A1.55 1.55 0 0 0 10.85 9.85L13.25 8.47Z" />
      <circle cx="16" cy="16" r="4" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function VolumeIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M15.2 10.24A1.61 1.61 0 0 0 12.56 9L9.59 11.48A1.4 1.4 0 0 1 8.69 11.8L6.29 11.8A2.29 2.29 0 0 0 4 14.09L4 17.91A2.29 2.29 0 0 0 6.29 20.2L8.69 20.2A1.4 1.4 0 0 1 9.59 20.52L12.56 23A1.61 1.61 0 0 0 15.2 21.76L15.2 10.24Z" className="pore-ico-tint" />
      <path d="M15.2 10.24A1.61 1.61 0 0 0 12.56 9L9.59 11.48A1.4 1.4 0 0 1 8.69 11.8L6.29 11.8A2.29 2.29 0 0 0 4 14.09L4 17.91A2.29 2.29 0 0 0 6.29 20.2L8.69 20.2A1.4 1.4 0 0 1 9.59 20.52L12.56 23A1.61 1.61 0 0 0 15.2 21.76L15.2 10.24Z" />
      <path d="M20.4 11.6C22.8 14 22.8 18 20.4 20.4" className="pore-ico-accent" />
      <path d="M24.6 7.4C29.2 12 29.2 20 24.6 24.6" />
    </SvgBase>
  );
}

export function VolumeOffIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M15.2 10.24A1.61 1.61 0 0 0 12.56 9L9.59 11.48A1.4 1.4 0 0 1 8.69 11.8L6.29 11.8A2.29 2.29 0 0 0 4 14.09L4 17.91A2.29 2.29 0 0 0 6.29 20.2L8.69 20.2A1.4 1.4 0 0 1 9.59 20.52L12.56 23A1.61 1.61 0 0 0 15.2 21.76L15.2 10.24Z" className="pore-ico-tint" />
      <path d="M15.2 10.24A1.61 1.61 0 0 0 12.56 9L9.59 11.48A1.4 1.4 0 0 1 8.69 11.8L6.29 11.8A2.29 2.29 0 0 0 4 14.09L4 17.91A2.29 2.29 0 0 0 6.29 20.2L8.69 20.2A1.4 1.4 0 0 1 9.59 20.52L12.56 23A1.61 1.61 0 0 0 15.2 21.76L15.2 10.24Z" />
      <line x1="27.5" y1="12.2" x2="20.5" y2="19.8" className="pore-ico-accent" />
      <line x1="20.5" y1="12.2" x2="27.5" y2="19.8" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function ShieldIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M16 4.2C18.6 5.8 22.2 6.8 25.2 7.2C26.5 7.4 27.4 8.4 27.4 9.7V15.4C27.4 21.6 22.6 25.8 17.3 27.7C16.5 28 15.5 28 14.7 27.7C9.4 25.8 4.6 21.6 4.6 15.4V9.7C4.6 8.4 5.5 7.4 6.8 7.2C9.8 6.8 13.4 5.8 16 4.2Z" className="pore-ico-tint" />
      <path d="M16 4.2C18.6 5.8 22.2 6.8 25.2 7.2C26.5 7.4 27.4 8.4 27.4 9.7V15.4C27.4 21.6 22.6 25.8 17.3 27.7C16.5 28 15.5 28 14.7 27.7C9.4 25.8 4.6 21.6 4.6 15.4V9.7C4.6 8.4 5.5 7.4 6.8 7.2C9.8 6.8 13.4 5.8 16 4.2Z" />
      <path d="M11.8 16L13.53 17.73A1.8 1.8 0 0 0 16.07 17.73L20.6 13.2" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function SunHorizonIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M21.5 23.5A5.5 5.5 0 0 0 10.5 23.5Z" className="pore-ico-tint" />
      <line x1="16" y1="13.2" x2="16" y2="6.2" className="pore-ico-accent" />
      <line x1="7.2" y1="14.5" x2="9.4" y2="16.7" />
      <line x1="4" y1="23.5" x2="28" y2="23.5" />
      <line x1="24.8" y1="14.5" x2="22.6" y2="16.7" />
      <path d="M21.5 23.5A5.5 5.5 0 0 0 10.5 23.5" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function TrophyIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M9.2 4.5H22.8C23.8 4.5 24.5 5.3 24.5 6.3V12.2C24.5 16.9 20.7 20.6 16 20.6C11.3 20.6 7.5 16.9 7.5 12.2V6.3C7.5 5.3 8.2 4.5 9.2 4.5Z" className="pore-ico-tint" />
      <path d="M9.2 4.5H22.8C23.8 4.5 24.5 5.3 24.5 6.3V12.2C24.5 16.9 20.7 20.6 16 20.6C11.3 20.6 7.5 16.9 7.5 12.2V6.3C7.5 5.3 8.2 4.5 9.2 4.5Z" />
      <path d="M7.5 12.8H6.4C4.7 12.8 3.5 11.4 3.5 9.8C3.5 8.1 4.7 6.8 6.4 6.8H7.5" />
      <path d="M24.5 12.8H25.6C27.3 12.8 28.5 11.4 28.5 9.8C28.5 8.1 27.3 6.8 25.6 6.8H24.5" />
      <line x1="16" y1="20.6" x2="16" y2="27.4" />
      <line x1="10" y1="27.6" x2="22" y2="27.6" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function SmartphoneIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M13 3.8H19C22.1 3.8 24 5.7 24 8.8V23.2C24 26.3 22.1 28.2 19 28.2H13C9.9 28.2 8 26.3 8 23.2V8.8C8 5.7 9.9 3.8 13 3.8Z" className="pore-ico-tint" />
      <path d="M13 3.8H19C22.1 3.8 24 5.7 24 8.8V23.2C24 26.3 22.1 28.2 19 28.2H13C9.9 28.2 8 26.3 8 23.2V8.8C8 5.7 9.9 3.8 13 3.8Z" />
      <line x1="14" y1="7.5" x2="18" y2="7.5" className="pore-ico-soft-stroke" />
      <circle cx="16" cy="23.6" r="1.6" className="pore-ico-accent-fill" />
    </SvgBase>
  );
}

export function EyeIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M3.8 16C5.8 11.2 10.2 7.5 16 7.5C21.8 7.5 26.2 11.2 28.2 16C26.2 20.8 21.8 24.5 16 24.5C10.2 24.5 5.8 20.8 3.8 16Z" className="pore-ico-tint" />
      <path d="M3.8 16C5.8 11.2 10.2 7.5 16 7.5C21.8 7.5 26.2 11.2 28.2 16C26.2 20.8 21.8 24.5 16 24.5C10.2 24.5 5.8 20.8 3.8 16Z" />
      <circle cx="16" cy="16" r="4" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function EyeOffIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M13.2 13.2A4 4 0 1 0 18.8 18.8" />
      <path d="M14.2 7.7C14.8 7.6 15.4 7.5 16 7.5C21.8 7.5 26.2 11.2 28.2 16C27.4 17.8 26.3 19.5 24.9 20.9" />
      <path d="M9.2 9.4C6.6 11.1 4.8 13.4 3.8 16C5.8 20.8 10.2 24.5 16 24.5C18.5 24.5 20.8 23.7 22.8 22.4" />
      <line x1="4.5" y1="4.5" x2="27.5" y2="27.5" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function HistoryIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="16" cy="16" r="10.8" className="pore-ico-tint" />
      <path d="M5.2 16A10.8 10.8 0 1 0 9.1 7.7L5.2 11" />
      <path d="M5.2 5.2L5.2 9A2.2 2.2 0 0 0 7.4 11.2L11.2 11.2" />
      <path d="M16 10L16 15.06A2 2 0 0 0 16.98 16.78L20.4 18.8" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function ListTreeIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <line x1="27.2" y1="16" x2="11.2" y2="16" />
      <line x1="27.2" y1="8.2" x2="11.2" y2="8.2" className="pore-ico-accent" />
      <line x1="27.2" y1="23.8" x2="11.2" y2="23.8" />
      <path d="M5 8.2V12.8C5 14.6 6.4 16 8.2 16H11" />
      <path d="M5 13.5V20.6C5 22.4 6.4 23.8 8.2 23.8H11" />
    </SvgBase>
  );
}

export function MonitorIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M9 4.5H23C26.22 4.5 28.2 6.48 28.2 9.7V16.8C28.2 20.02 26.22 22 23 22H9C5.78 22 3.8 20.02 3.8 16.8V9.7C3.8 6.48 5.78 4.5 9 4.5Z" className="pore-ico-tint" />
      <path d="M9 4.5H23C26.22 4.5 28.2 6.48 28.2 9.7V16.8C28.2 20.02 26.22 22 23 22H9C5.78 22 3.8 20.02 3.8 16.8V9.7C3.8 6.48 5.78 4.5 9 4.5Z" />
      <line x1="11" y1="27.5" x2="21" y2="27.5" className="pore-ico-accent" />
      <line x1="16" y1="22" x2="16" y2="27.5" />
    </SvgBase>
  );
}

export function ReplaceIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M7.6 17.8H10.6C12.83 17.8 14.2 19.17 14.2 21.4V24.4C14.2 26.63 12.83 28 10.6 28H7.6C5.37 28 4 26.63 4 24.4V21.4C4 19.17 5.37 17.8 7.6 17.8Z" className="pore-ico-tint" />
      <path d="M7.6 17.8H10.6C12.83 17.8 14.2 19.17 14.2 21.4V24.4C14.2 26.63 12.83 28 10.6 28H7.6C5.37 28 4 26.63 4 24.4V21.4C4 19.17 5.37 17.8 7.6 17.8Z" />
      <path d="M18.2 6.8C18.2 5.3 19.4 4.2 20.9 4.2" />
      <path d="M25.5 4.2C27 4.2 28.2 5.3 28.2 6.8" />
      <path d="M28.2 11.5C28.2 13 27 14.2 25.5 14.2" />
      <path d="M20.9 14.2C19.4 14.2 18.2 13 18.2 11.5" />
      <path d="M5.4 10.5L7.88 12.92A1.6 1.6 0 0 0 10.12 12.92L12.6 10.5" className="pore-ico-accent" />
      <path d="M9 13.8V8.4C9 6.1 10.9 4.2 13.2 4.2H14.2" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function ShareIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="23.5" cy="7.5" r="3.8" className="pore-ico-tint" />
      <circle cx="8.5" cy="16" r="3.8" className="pore-ico-tint" />
      <circle cx="23.5" cy="24.5" r="3.8" className="pore-ico-tint" />
      <circle cx="23.5" cy="7.5" r="3.8" className="pore-ico-accent" />
      <circle cx="8.5" cy="16" r="3.8" />
      <circle cx="23.5" cy="24.5" r="3.8" className="pore-ico-accent" />
      <line x1="11.8" y1="17.9" x2="20.2" y2="22.6" />
      <line x1="20.2" y1="9.4" x2="11.8" y2="14.1" />
    </SvgBase>
  );
}

export function ColumnsWidthIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M9.5 5.5H22.5C25.91 5.5 28 7.59 28 11V21C28 24.41 25.91 26.5 22.5 26.5H9.5C6.09 26.5 4 24.41 4 21V11C4 7.59 6.09 5.5 9.5 5.5Z" className="pore-ico-tint" />
      <path d="M9.5 5.5H22.5C25.91 5.5 28 7.59 28 11V21C28 24.41 25.91 26.5 22.5 26.5H9.5C6.09 26.5 4 24.41 4 21V11C4 7.59 6.09 5.5 9.5 5.5Z" />
      <path d="M11.2 12.2L8.77 14.76A1.8 1.8 0 0 0 8.77 17.24L11.2 19.8" className="pore-ico-accent" />
      <path d="M20.8 12.2L23.23 14.76A1.8 1.8 0 0 1 23.23 17.24L20.8 19.8" className="pore-ico-accent" />
      <line x1="8.4" y1="16" x2="23.6" y2="16" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function TextColorIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M8 21.5L14.04 9.65A2.2 2.2 0 0 1 17.96 9.65L24 21.5" />
      <line x1="11.2" y1="16.5" x2="20.8" y2="16.5" />
      <line x1="5.8" y1="26.8" x2="26.2" y2="26.8" className="pore-ico-accent" strokeWidth={3.0} />
    </SvgBase>
  );
}

export function EraserIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M10.2 27.2L4.8 21.8C3.5 20.5 3.5 18.4 4.8 17.1L16.4 5.5C17.7 4.2 19.8 4.2 21.1 5.5L27.5 11.9C28.8 13.2 28.8 15.3 27.5 16.6L16.9 27.2Z" className="pore-ico-tint" />
      <path d="M10.2 27.2L4.8 21.8C3.5 20.5 3.5 18.4 4.8 17.1L16.4 5.5C17.7 4.2 19.8 4.2 21.1 5.5L27.5 11.9C28.8 13.2 28.8 15.3 27.5 16.6L16.9 27.2" />
      <line x1="27.5" y1="27.2" x2="10.2" y2="27.2" className="pore-ico-accent" />
      <line x1="8.2" y1="14.5" x2="19.2" y2="25.5" />
    </SvgBase>
  );
}

export function SplitPaneIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M16 5.5H22.5C25.91 5.5 28 7.59 28 11V21C28 24.41 25.91 26.5 22.5 26.5H16Z" className="pore-ico-tint" />
      <path d="M9.5 5.5H22.5C25.91 5.5 28 7.59 28 11V21C28 24.41 25.91 26.5 22.5 26.5H9.5C6.09 26.5 4 24.41 4 21V11C4 7.59 6.09 5.5 9.5 5.5Z" />
      <line x1="16" y1="5.5" x2="16" y2="26.5" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function GraphNetworkIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="8.2" cy="8.2" r="3.4" className="pore-ico-tint" />
      <circle cx="23.8" cy="9.6" r="3.4" className="pore-ico-tint" />
      <circle cx="16" cy="23.8" r="3.4" className="pore-ico-tint" />
      <circle cx="8.2" cy="8.2" r="3.4" />
      <circle cx="23.8" cy="9.6" r="3.4" className="pore-ico-accent" />
      <circle cx="16" cy="23.8" r="3.4" />
      <line x1="11.6" y1="8.5" x2="20.4" y2="9.3" />
      <line x1="9.8" y1="11.2" x2="14.4" y2="20.8" />
      <line x1="22.2" y1="12.6" x2="17.6" y2="20.8" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function PomodoroTimerIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="16" cy="18.2" r="9.8" className="pore-ico-tint" />
      <line x1="13.2" y1="4" x2="18.8" y2="4" className="pore-ico-accent" />
      <line x1="16" y1="18.2" x2="20.2" y2="14" className="pore-ico-accent" />
      <circle cx="16" cy="18.2" r="10" />
      <circle cx="16" cy="18.2" r="1.5" className="pore-ico-accent-fill" />
    </SvgBase>
  );
}

export function CoverBannerIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M4 13.5V11C4 7.59 6.09 5.5 9.5 5.5H22.5C25.91 5.5 28 7.59 28 11V13.5Z" className="pore-ico-tint" />
      <path d="M9.5 5.5H22.5C25.91 5.5 28 7.59 28 11V21C28 24.41 25.91 26.5 22.5 26.5H9.5C6.09 26.5 4 24.41 4 21V11C4 7.59 6.09 5.5 9.5 5.5Z" />
      <line x1="4" y1="13.5" x2="28" y2="13.5" className="pore-ico-accent" />
      <line x1="9.5" y1="19.5" x2="19.5" y2="19.5" />
    </SvgBase>
  );
}

export function RedoIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M19.8 18.6L24.56 13.84A2.6 2.6 0 0 0 24.56 10.16L19.8 5.4" className="pore-ico-accent" />
      <path d="M25.5 12H12.4C8.5 12 5.4 15.1 5.4 19C5.4 22.9 8.5 26 12.4 26H17.5" />
    </SvgBase>
  );
}

export function CropIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M11.7 8.5H20.3C22.28 8.5 23.5 9.72 23.5 11.7V20.3C23.5 22.28 22.28 23.5 20.3 23.5H11.7C9.72 23.5 8.5 22.28 8.5 20.3V11.7C8.5 9.72 9.72 8.5 11.7 8.5Z" className="pore-ico-tint" />
      <path d="M8.5 4V20.5C8.5 22.2 9.8 23.5 11.5 23.5H28" />
      <path d="M23.5 28V11.5C23.5 9.8 22.2 8.5 20.5 8.5H4" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function RotateCwIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M28 6L28 10.8A2.4 2.4 0 0 1 25.6 13.2L20.8 13.2" className="pore-ico-accent" />
      <path d="M26.2 19.8A11 11 0 1 1 23.4 8.5L28 13.2" />
    </SvgBase>
  );
}

export function RotateCcwIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M4 6L4 10.8A2.4 2.4 0 0 0 6.4 13.2L11.2 13.2" className="pore-ico-accent" />
      <path d="M5.8 19.8A11 11 0 1 0 8.6 8.5L4 13.2" />
    </SvgBase>
  );
}

export function FlipHorizontalIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M4.5 13.49A1.82 1.82 0 0 1 7.58 12.19L10.02 14.57A2 2 0 0 1 10.02 17.43L7.58 19.81A1.82 1.82 0 0 1 4.5 18.51L4.5 13.49Z" className="pore-ico-tint" />
      <path d="M4.5 13.49A1.82 1.82 0 0 1 7.58 12.19L10.02 14.57A2 2 0 0 1 10.02 17.43L7.58 19.81A1.82 1.82 0 0 1 4.5 18.51L4.5 13.49Z" />
      <path d="M27.5 13.49A1.82 1.82 0 0 0 24.42 12.19L21.98 14.57A2 2 0 0 0 21.98 17.43L24.42 19.81A1.82 1.82 0 0 0 27.5 18.51L27.5 13.49Z" />
      <line x1="16" y1="5.2" x2="16" y2="26.8" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function FlipVerticalIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M13.49 4.5A1.82 1.82 0 0 0 12.19 7.58L14.57 10.02A2 2 0 0 0 17.43 10.02L19.81 7.58A1.82 1.82 0 0 0 18.51 4.5L13.49 4.5Z" className="pore-ico-tint" />
      <path d="M13.49 4.5A1.82 1.82 0 0 0 12.19 7.58L14.57 10.02A2 2 0 0 0 17.43 10.02L19.81 7.58A1.82 1.82 0 0 0 18.51 4.5L13.49 4.5Z" />
      <path d="M13.49 27.5A1.82 1.82 0 0 1 12.19 24.42L14.57 21.98A2 2 0 0 1 17.43 21.98L19.81 24.42A1.82 1.82 0 0 1 18.51 27.5L13.49 27.5Z" />
      <line x1="5.2" y1="16" x2="26.8" y2="16" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function WarpPerspectiveIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M6.68 8.69A3.8 3.8 0 0 1 10.43 5.5L21.57 5.5A3.8 3.8 0 0 1 25.32 8.69L27.49 22.09A3.8 3.8 0 0 1 23.74 26.5L8.26 26.5A3.8 3.8 0 0 1 4.51 22.09L6.68 8.69Z" className="pore-ico-tint" />
      <path d="M6.68 8.69A3.8 3.8 0 0 1 10.43 5.5L21.57 5.5A3.8 3.8 0 0 1 25.32 8.69L27.49 22.09A3.8 3.8 0 0 1 23.74 26.5L8.26 26.5A3.8 3.8 0 0 1 4.51 22.09L6.68 8.69Z" />
      <line x1="16" y1="5.5" x2="16" y2="26.5" className="pore-ico-accent" />
      <line x1="5.5" y1="16" x2="26.5" y2="16" />
    </SvgBase>
  );
}

export function SlidersAdjustIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <line x1="6.5" y1="27.5" x2="6.5" y2="18.8" />
      <line x1="6.5" y1="12.8" x2="6.5" y2="4.5" />
      <line x1="16" y1="27.5" x2="16" y2="15.2" />
      <line x1="16" y1="9.2" x2="16" y2="4.5" />
      <line x1="25.5" y1="27.5" x2="25.5" y2="21.8" />
      <line x1="25.5" y1="15.8" x2="25.5" y2="4.5" />
      <circle cx="6.5" cy="15.8" r="2.8" className="pore-ico-accent" />
      <circle cx="16" cy="12.2" r="2.8" className="pore-ico-accent" />
      <circle cx="25.5" cy="18.8" r="2.8" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function ScissorsCutIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="8.5" cy="8.8" r="3.8" className="pore-ico-tint" />
      <circle cx="8.5" cy="23.2" r="3.8" className="pore-ico-tint" />
      <circle cx="8.5" cy="8.8" r="3.8" className="pore-ico-accent" />
      <circle cx="8.5" cy="23.2" r="3.8" className="pore-ico-accent" />
      <line x1="26.5" y1="6" x2="11.4" y2="20.6" />
      <line x1="19.2" y1="19.2" x2="26.5" y2="26.2" />
      <line x1="11.4" y1="11.4" x2="16.2" y2="16.2" />
    </SvgBase>
  );
}

export function ActivityLogIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M28 16L24.77 16A2.2 2.2 0 0 0 22.69 17.49L21.18 21.88A1.67 1.67 0 0 1 18.02 21.88L13.98 10.12A1.67 1.67 0 0 0 10.82 10.12L9.31 14.51A2.2 2.2 0 0 1 7.23 16L4 16" />
      <circle cx="19.6" cy="26.2" r="1.8" className="pore-ico-accent-fill" />
      <circle cx="12.4" cy="5.8" r="1.8" className="pore-ico-accent-fill" />
    </SvgBase>
  );
}

export function ColumnsLayoutIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M14.2 5.5H17.8C19.04 5.5 19.8 6.26 19.8 7.5V24.5C19.8 25.74 19.04 26.5 17.8 26.5H14.2C12.96 26.5 12.2 25.74 12.2 24.5V7.5C12.2 6.26 12.96 5.5 14.2 5.5Z" className="pore-ico-tint" />
      <path d="M9.5 5.5H22.5C25.91 5.5 28 7.59 28 11V21C28 24.41 25.91 26.5 22.5 26.5H9.5C6.09 26.5 4 24.41 4 21V11C4 7.59 6.09 5.5 9.5 5.5Z" />
      <line x1="12.2" y1="5.5" x2="12.2" y2="26.5" className="pore-ico-accent" />
      <line x1="19.8" y1="5.5" x2="19.8" y2="26.5" />
    </SvgBase>
  );
}

export function PixelateBlurIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M14.2 12.2H17.8C19.04 12.2 19.8 12.96 19.8 14.2V17.8C19.8 19.04 19.04 19.8 17.8 19.8H14.2C12.96 19.8 12.2 19.04 12.2 17.8V14.2C12.2 12.96 12.96 12.2 14.2 12.2Z" className="pore-ico-tint" />
      <path d="M10.3 4.5H21.7C25.3 4.5 27.5 6.7 27.5 10.3V21.7C27.5 25.3 25.3 27.5 21.7 27.5H10.3C6.7 27.5 4.5 25.3 4.5 21.7V10.3C4.5 6.7 6.7 4.5 10.3 4.5Z" />
      <line x1="12.2" y1="4.5" x2="12.2" y2="27.5" />
      <line x1="19.8" y1="4.5" x2="19.8" y2="27.5" />
      <line x1="4.5" y1="12.2" x2="27.5" y2="12.2" />
      <line x1="4.5" y1="19.8" x2="27.5" y2="19.8" />
      <path d="M15.2 14H16.8C17.54 14 18 14.46 18 15.2V16.8C18 17.54 17.54 18 16.8 18H15.2C14.46 18 14 17.54 14 16.8V15.2C14 14.46 14.46 14 15.2 14Z" className="pore-ico-accent-fill" />
    </SvgBase>
  );
}

export function ArrowUpRightIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <line x1="8.2" y1="23.8" x2="23.8" y2="8.2" />
      <path d="M12.2 8.2L20.8 8.2A3 3 0 0 1 23.8 11.2L23.8 19.8" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function ReplaceAllIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="11.2" cy="11.2" r="5.4" className="pore-ico-tint" />
      <circle cx="11.2" cy="11.2" r="5.4" />
      <line x1="15.2" y1="15.2" x2="19.2" y2="19.2" />
      <path d="M22.5 18.8L25.48 21.71A1.8 1.8 0 0 1 25.48 24.29L22.5 27.2" className="pore-ico-accent" />
      <line x1="16.2" y1="23" x2="26.2" y2="23" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function GlobeBrowserIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="16" cy="16" r="11.4" className="pore-ico-tint" />
      <circle cx="16" cy="16" r="11.5" />
      <path d="M5.2 12.2H26.8" />
      <path d="M5.2 19.8H26.8" />
      <path d="M16 4.5C19.5 8 21 11.8 21 16C21 20.2 19.5 24 16 27.5" className="pore-ico-accent" />
      <path d="M16 4.5C12.5 8 11 11.8 11 16C11 20.2 12.5 24 16 27.5" />
    </SvgBase>
  );
}

export function SpellCheckIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M7.5 20.2L11.12 11.58A1.8 1.8 0 0 1 14.45 11.59L18 20.2" />
      <line x1="9.6" y1="16.2" x2="15.8" y2="16.2" />
      <path d="M18.5 24.4L20.2 26.1A1.8 1.8 0 0 0 22.77 26.07L27.8 20.8" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function BookOpenIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M3.8 9.2C3.8 6.8 5.8 4.8 8.2 4.8H14.2C15.2 4.8 16 5.6 16 6.6V25.5C14.8 24.5 13.2 24 11.2 24H6.4C4.9 24 3.8 25.1 3.8 26.5Z" className="pore-ico-tint" />
      <path d="M3.8 9.2C3.8 6.8 5.8 4.8 8.2 4.8H14.2C15.2 4.8 16 5.6 16 6.6V25.5C14.8 24.5 13.2 24 11.2 24H6.4C4.9 24 3.8 25.1 3.8 26.5Z" />
      <path d="M28.2 9.2C28.2 6.8 26.2 4.8 23.8 4.8H17.8C16.8 4.8 16 5.6 16 6.6V25.5C17.2 24.5 18.8 24 20.8 24H25.6C27.1 24 28.2 25.1 28.2 26.5Z" />
      <line x1="16" y1="6.2" x2="16" y2="25.2" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function CloudIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M23 25H10.5C6.8 25 4 22.2 4 18.6C4 15.4 6.3 12.7 9.4 12.2C10.5 8.5 13.9 5.8 18 5.8C22.8 5.8 26.8 9.6 27 14.4C28.4 15.4 29 17.1 29 19C29 22.3 26.3 25 23 25Z" className="pore-ico-tint" />
      <path d="M23 25H10.5C6.8 25 4 22.2 4 18.6C4 15.4 6.3 12.7 9.4 12.2C10.5 8.5 13.9 5.8 18 5.8C22.8 5.8 26.8 9.6 27 14.4C28.4 15.4 29 17.1 29 19C29 22.3 26.3 25 23 25Z" />
      <circle cx="20.5" cy="19.2" r="1.8" className="pore-ico-accent-fill" />
    </SvgBase>
  );
}

export function RefreshCwIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M27.2 6L27.2 10.2A2.4 2.4 0 0 1 24.8 12.6L20.6 12.6" className="pore-ico-accent" />
      <path d="M26.5 18.8A10.8 10.8 0 1 1 23.6 8.8L27.2 12.6" />
    </SvgBase>
  );
}

export function ClockIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="16" cy="16" r="11" className="pore-ico-tint" />
      <circle cx="16" cy="16" r="11.2" />
      <path d="M16 10L16 15.05A2 2 0 0 0 17 16.78L20.5 18.8" className="pore-ico-accent" />
      <circle cx="16" cy="16" r="1.4" className="pore-ico-accent-fill" />
    </SvgBase>
  );
}

export function MapPinIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M16 27.6C16 27.6 7.4 20.6 7.4 13.4C7.4 8.6 11.2 4.8 16 4.8C20.8 4.8 24.6 8.6 24.6 13.4C24.6 20.6 16 27.6 16 27.6Z" className="pore-ico-tint" />
      <path d="M16 27.6C16 27.6 7.4 20.6 7.4 13.4C7.4 8.6 11.2 4.8 16 4.8C20.8 4.8 24.6 8.6 24.6 13.4C24.6 20.6 16 27.6 16 27.6Z" />
      <circle cx="16" cy="13.4" r="3.2" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function UsersIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="12.2" cy="11.2" r="4.4" className="pore-ico-tint" />
      <circle cx="12.2" cy="11.2" r="4.4" />
      <path d="M4.2 26.2C4.2 21.8 7.8 18.8 12.2 18.8C16.6 18.8 20.2 21.8 20.2 26.2" />
      <path d="M20.8 7.4C23.1 8 24.6 9.8 24.6 11.9C24.6 14 23.1 15.8 20.8 16.4" className="pore-ico-accent" />
      <path d="M23.2 19.2C26.1 20 28 22.7 28 26.2" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function UserPlusIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="12.2" cy="11.2" r="4.4" className="pore-ico-tint" />
      <circle cx="12.2" cy="11.2" r="4.4" />
      <path d="M4.2 26.2C4.2 21.8 7.8 18.8 12.2 18.8C16.6 18.8 20.2 21.8 20.2 26.2" />
      <line x1="24.5" y1="11" x2="24.5" y2="18.6" className="pore-ico-accent" />
      <line x1="20.7" y1="14.8" x2="28.3" y2="14.8" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function RepeatIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M22.5 4.2L25.59 7.23A2.2 2.2 0 0 1 25.59 10.37L22.5 13.4" className="pore-ico-accent" />
      <path d="M5 14.8V13.4C5 10.9 7.1 8.8 9.6 8.8H26.5" />
      <path d="M9.5 27.8L6.41 24.77A2.2 2.2 0 0 1 6.41 21.63L9.5 18.6" className="pore-ico-accent" />
      <path d="M27 17.2V18.6C27 21.1 24.9 23.2 22.4 23.2H5.5" />
    </SvgBase>
  );
}

export function PaletteIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M16 4.8C9.8 4.8 4.8 9.8 4.8 16C4.8 22.2 9.8 27.2 16 27.2C17.8 27.2 19 26 19 24.5C19 23.8 18.7 23.2 18.2 22.7C17.8 22.2 17.5 21.6 17.5 21C17.5 19.6 18.6 18.5 20 18.5H22.6C25.9 18.5 27.8 16 27.8 13C27.8 8.3 22.5 4.8 16 4.8Z" className="pore-ico-tint" />
      <path d="M16 4.8C9.8 4.8 4.8 9.8 4.8 16C4.8 22.2 9.8 27.2 16 27.2C17.8 27.2 19 26 19 24.5C19 23.8 18.7 23.2 18.2 22.7C17.8 22.2 17.5 21.6 17.5 21C17.5 19.6 18.6 18.5 20 18.5H22.6C25.9 18.5 27.8 16 27.8 13C27.8 8.3 22.5 4.8 16 4.8Z" />
      <circle cx="10.2" cy="15.4" r="1.8" className="pore-ico-accent-fill" />
      <circle cx="13.6" cy="10.2" r="1.8" fill="currentColor" stroke="none" />
      <circle cx="19.6" cy="10.2" r="1.8" className="pore-ico-accent-fill" />
    </SvgBase>
  );
}

export function AlignLeftIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <line x1="5.5" y1="8.2" x2="26.5" y2="8.2" className="pore-ico-accent" />
      <line x1="5.5" y1="13.4" x2="21.2" y2="13.4" />
      <line x1="5.5" y1="18.6" x2="26.5" y2="18.6" />
      <line x1="5.5" y1="23.8" x2="17.5" y2="23.8" />
    </SvgBase>
  );
}

export function BellIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M8.4 11.4C8.4 7.2 11.8 4 16 4C20.2 4 23.6 7.2 23.6 11.4C23.6 17.2 25.4 20 26.8 21.4C27.4 22 27 23.2 26 23.2H6C5 23.2 4.6 22 5.2 21.4C6.6 20 8.4 17.2 8.4 11.4Z" className="pore-ico-tint" />
      <path d="M8.4 11.4C8.4 7.2 11.8 4 16 4C20.2 4 23.6 7.2 23.6 11.4C23.6 17.2 25.4 20 26.8 21.4C27.4 22 27 23.2 26 23.2H6C5 23.2 4.6 22 5.2 21.4C6.6 20 8.4 17.2 8.4 11.4Z" />
      <path d="M13.4 26.5C14.1 27.6 15 28.2 16 28.2C17 28.2 17.9 27.6 18.6 26.5" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function DatabaseIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <ellipse cx="16" cy="8.2" rx="10.2" ry="4" className="pore-ico-tint" />
      <ellipse cx="16" cy="8.2" rx="10.2" ry="4" className="pore-ico-accent" />
      <path d="M5.8 8.2V16C5.8 18.2 10.4 20 16 20C21.6 20 26.2 18.2 26.2 16V8.2" />
      <path d="M5.8 16V23.8C5.8 26 10.4 27.8 16 27.8C21.6 27.8 26.2 26 26.2 23.8V16" />
      <circle cx="10.4" cy="15.2" r="1.15" className="pore-ico-accent-fill" />
      <circle cx="10.4" cy="22.8" r="1.15" className="pore-ico-accent-fill" />
    </SvgBase>
  );
}

export function FingerprintIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="16" cy="16" r="11" className="pore-ico-tint" />
      <path d="M9.6 10.4C11.3 8.4 13.5 7.2 16 7.2C18.5 7.2 20.7 8.4 22.4 10.4" />
      <path d="M7.8 16.4C7.8 11.8 11.5 8.2 16 8.2" opacity="0.01" />
      <path d="M11.2 15.8C11.2 13.1 13.3 11 16 11C18.7 11 20.8 13.1 20.8 15.8C20.8 19.6 19.6 23.2 17.8 26.2" className="pore-ico-accent" />
      <path d="M15.8 15.2C15.8 18.6 14.9 22.2 13.2 25.4" className="pore-ico-accent" />
      <path d="M8.2 14.4C7.8 17.8 8.4 21.4 9.8 24.4" />
      <path d="M23.8 14.4C24.2 17.6 23.6 21 22.2 24" />
    </SvgBase>
  );
}

export function PauseIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="8.4" y="6.8" width="5.2" height="18.4" rx="2.6" className="pore-ico-tint" />
      <rect x="8.4" y="6.8" width="5.2" height="18.4" rx="2.6" className="pore-ico-accent" />
      <rect x="18.4" y="6.8" width="5.2" height="18.4" rx="2.6" className="pore-ico-tint" />
      <rect x="18.4" y="6.8" width="5.2" height="18.4" rx="2.6" />
    </SvgBase>
  );
}

export function FlashcardsIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="8.8" y="4.8" width="17.6" height="19.4" rx="4.4" className="pore-ico-tint" />
      <path d="M9.6 7.4V6.8C9.6 5.4 10.7 4.4 12.1 4.4H23.8C25.2 4.4 26.4 5.5 26.4 6.9V19.6C26.4 21 25.3 22.1 23.9 22.1H22.8" />
      <rect x="5.6" y="8.4" width="17.2" height="19.2" rx="4.4" className="pore-ico-tint" />
      <rect x="5.6" y="8.4" width="17.2" height="19.2" rx="4.4" />
      <path d="M14.8 13.2L11.8 18.2H14.6L13.6 22.8L17.2 17.4H14.3L14.8 13.2Z" className="pore-ico-accent" />
    </SvgBase>
  );
}

export function GraduationCapIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M16 6.2L27.4 11.6L16 17L4.6 11.6L16 6.2Z" className="pore-ico-tint" />
      <path d="M16 6.2L27.4 11.6L16 17L4.6 11.6L16 6.2Z" className="pore-ico-accent" />
      <path d="M8.8 14.2V20.6C8.8 23.1 12 25.2 16 25.2C20 25.2 23.2 23.1 23.2 20.6V14.2" />
      <path d="M26.2 12.2V19.8" className="pore-ico-accent" />
      <circle cx="26.2" cy="21" r="1.3" className="pore-ico-accent-fill" />
    </SvgBase>
  );
}
