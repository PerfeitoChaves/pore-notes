import type { SVGProps } from 'react';
import { iconStroke, type IconSize } from '../lib/iconScale';

interface IconProps extends SVGProps<SVGSVGElement> {
  size?: IconSize;
}

function SvgBase({ size = 16, className, children, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={iconStroke(size)}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className ? `pore-icon ${className}` : 'pore-icon'}
      {...rest}
    >
      {children}
    </svg>
  );
}

export function SidebarIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <line x1="9" y1="4" x2="9" y2="20" />
    </SvgBase>
  );
}

export function PlusIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <line x1="12" y1="5" x2="12" y2="19" />
      <line x1="5" y1="12" x2="19" y2="12" />
    </SvgBase>
  );
}

export function SearchIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="11" cy="11" r="7" />
      <line x1="20" y1="20" x2="16.2" y2="16.2" />
    </SvgBase>
  );
}

export function PinIcon({ filled = false, ...props }: IconProps & { filled?: boolean }) {
  return (
    <SvgBase {...props}>
      <path
        d="M15.3 3.3L20.7 8.7L17.7 11.7L18.3 17.1L13.5 12.3L6.9 18.9L5.1 17.1L11.7 10.5L6.9 5.7L12.3 6.3Z"
        fill={filled ? 'currentColor' : 'none'}
      />
      <line x1="3.3" y1="20.7" x2="6.9" y2="17.1" />
    </SvgBase>
  );
}

export function TrashIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M4 7h16" />
      <path d="M10 11v6" />
      <path d="M14 11v6" />
      <path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12" />
      <path d="M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3" />
    </SvgBase>
  );
}

export function SunIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2" />
      <path d="M12 20v2" />
      <path d="M4.93 4.93l1.41 1.41" />
      <path d="M17.66 17.66l1.41 1.41" />
      <path d="M2 12h2" />
      <path d="M20 12h2" />
      <path d="M4.93 19.07l1.41-1.41" />
      <path d="M17.66 6.34l1.41-1.41" />
    </SvgBase>
  );
}

export function MoonIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z" />
    </SvgBase>
  );
}

export function FocusIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <polyline points="15 3 21 3 21 9" />
      <polyline points="9 21 3 21 3 15" />
      <line x1="21" y1="3" x2="14" y2="10" />
      <line x1="3" y1="21" x2="10" y2="14" />
    </SvgBase>
  );
}

export function ExitFocusIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <polyline points="4 14 10 14 10 20" />
      <polyline points="20 10 14 10 14 4" />
      <line x1="14" y1="10" x2="21" y2="3" />
      <line x1="3" y1="21" x2="10" y2="14" />
    </SvgBase>
  );
}

export function CommandIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M18 3a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3 3 3 0 0 0 3-3 3 3 0 0 0-3-3H6a3 3 0 0 0-3 3 3 3 0 0 0 3 3 3 3 0 0 0 3-3V6a3 3 0 0 0-3-3 3 3 0 0 0-3 3 3 3 0 0 0 3 3h12a3 3 0 0 0 3-3 3 3 0 0 0-3-3z" />
    </SvgBase>
  );
}

export function DownloadIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="7 10 12 15 17 10" />
      <line x1="12" y1="15" x2="12" y2="3" />
    </SvgBase>
  );
}

export function UploadIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="17 8 12 3 7 8" />
      <line x1="12" y1="3" x2="12" y2="15" />
    </SvgBase>
  );
}

export function CopyIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="9" y="9" width="12" height="12" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </SvgBase>
  );
}

export function CheckIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <polyline points="20 6 9 17 4 12" />
    </SvgBase>
  );
}

export function CloseIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </SvgBase>
  );
}

export function GripIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="9" cy="6" r="1" fill="currentColor" stroke="none" />
      <circle cx="15" cy="6" r="1" fill="currentColor" stroke="none" />
      <circle cx="9" cy="12" r="1" fill="currentColor" stroke="none" />
      <circle cx="15" cy="12" r="1" fill="currentColor" stroke="none" />
      <circle cx="9" cy="18" r="1" fill="currentColor" stroke="none" />
      <circle cx="15" cy="18" r="1" fill="currentColor" stroke="none" />
    </SvgBase>
  );
}

export function TableIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <line x1="3" y1="10" x2="21" y2="10" />
      <line x1="3" y1="15" x2="21" y2="15" />
      <line x1="10" y1="4" x2="10" y2="20" />
    </SvgBase>
  );
}

export function CodeIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <polyline points="16 18 22 12 16 6" />
      <polyline points="8 6 2 12 8 18" />
    </SvgBase>
  );
}

export function StickyNoteIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M15 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V9l-6-6z" />
      <polyline points="14 3 14 9 20 9" />
    </SvgBase>
  );
}

export function SmileIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M8.5 14.5s1.5 2 3.5 2 3.5-2 3.5-2" />
      <circle cx="9" cy="9.5" r="0.8" fill="currentColor" stroke="none" />
      <circle cx="15" cy="9.5" r="0.8" fill="currentColor" stroke="none" />
    </SvgBase>
  );
}

export function SparklesIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M10 3l1.6 4.4L16 9l-4.4 1.6L10 15l-1.6-4.4L4 9l4.4-1.6L10 3z" />
      <path d="M17 15l.8 2.2L20 18l-2.2.8L17 21l-.8-2.2L14 18l2.2-.8L17 15z" />
    </SvgBase>
  );
}

export function GifIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M10 8.5v7l6-3.5z" />
    </SvgBase>
  );
}

export function FilePlusIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="12" y1="12" x2="12" y2="18" />
      <line x1="9" y1="15" x2="15" y2="15" />
    </SvgBase>
  );
}

export function ChevronLeftIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <polyline points="15 6 9 12 15 18" />
    </SvgBase>
  );
}

export function ChevronRightIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <polyline points="9 6 15 12 9 18" />
    </SvgBase>
  );
}

export function ChevronDownIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <polyline points="6 9 12 15 18 9" />
    </SvgBase>
  );
}

export function HighlightIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M12 19l7-7 3 3-7 7-3-3z" />
      <path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z" />
      <path d="M3 21h9" />
    </SvgBase>
  );
}

export function UnderlineIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M6 4v7a6 6 0 0 0 12 0V4" />
      <line x1="4" y1="20" x2="20" y2="20" />
    </SvgBase>
  );
}

export function TagMarkIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="4" y="7" width="16" height="10" rx="5" />
      <line x1="8" y1="12" x2="16" y2="12" />
    </SvgBase>
  );
}

export function ZapIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
    </SvgBase>
  );
}

export function TypeIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <polyline points="4 7 4 4 20 4 20 7" />
      <line x1="12" y1="4" x2="12" y2="20" />
      <line x1="9" y1="20" x2="15" y2="20" />
    </SvgBase>
  );
}

export function CheckSquareIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <polyline points="8 12 11 15 16 9" />
    </SvgBase>
  );
}

export function LayersIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <polygon points="12 2 2 7 12 12 22 7 12 2" />
      <polyline points="2 12 12 17 22 12" />
      <polyline points="2 17 12 22 22 17" />
    </SvgBase>
  );
}

export function ArrowUpIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <line x1="12" y1="19" x2="12" y2="5" />
      <polyline points="5 12 12 5 19 12" />
    </SvgBase>
  );
}

export function ArrowDownIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <line x1="12" y1="5" x2="12" y2="19" />
      <polyline points="19 12 12 19 5 12" />
    </SvgBase>
  );
}

export function BoldIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M6 4h8a4 4 0 0 1 4 4 4 4 0 0 1-4 4H6z" />
      <path d="M6 12h9a4 4 0 0 1 4 4 4 4 0 0 1-4 4H6z" />
    </SvgBase>
  );
}

export function ItalicIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <line x1="19" y1="4" x2="10" y2="4" />
      <line x1="14" y1="20" x2="5" y2="20" />
      <line x1="15" y1="4" x2="9" y2="20" />
    </SvgBase>
  );
}

export function StrikethroughIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M16 4H9a3 3 0 0 0-2.83 4" />
      <path d="M14 12a4 4 0 0 1 0 8H6" />
      <line x1="4" y1="12" x2="20" y2="12" />
    </SvgBase>
  );
}

export function ImageIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="8.5" cy="9.5" r="1.5" />
      <path d="M21 16l-5-5-5 5-2-2-5.3 4.9" />
    </SvgBase>
  );
}

export function AudioIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M9 18V5l12-2v13" />
      <circle cx="6" cy="18" r="3" />
      <circle cx="18" cy="16" r="3" />
    </SvgBase>
  );
}

export function VideoIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="2" y="5" width="14" height="14" rx="2" />
      <polygon points="22 7 16 12 22 17 22 7" />
    </SvgBase>
  );
}

export function LinkIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </SvgBase>
  );
}

export function FileDocIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="8" y1="13" x2="16" y2="13" />
      <line x1="8" y1="17" x2="13" y2="17" />
    </SvgBase>
  );
}

export function SheetIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <line x1="3" y1="10" x2="21" y2="10" />
      <line x1="3" y1="15" x2="21" y2="15" />
      <line x1="9" y1="4" x2="9" y2="20" />
      <line x1="15" y1="4" x2="15" y2="20" />
    </SvgBase>
  );
}

export function PdfIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <path d="M8 16v-4h1.5a1.5 1.5 0 0 1 0 3H8" />
    </SvgBase>
  );
}

export function MicIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="9" y="2" width="6" height="11" rx="3" />
      <path d="M5 10a7 7 0 0 0 14 0" />
      <line x1="12" y1="17" x2="12" y2="22" />
      <line x1="8" y1="22" x2="16" y2="22" />
    </SvgBase>
  );
}

export function ExternalLinkIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
      <polyline points="15 3 21 3 21 9" />
      <line x1="10" y1="14" x2="21" y2="3" />
    </SvgBase>
  );
}

export function PaperclipIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
    </SvgBase>
  );
}

export function LockIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </SvgBase>
  );
}

export function UnlockIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 7.6-1.7" />
    </SvgBase>
  );
}

/** A safe. Its handle is on its own, to turn when it opens. */
export function SafeIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="3" y="3" width="18" height="16" rx="2.5" />
      <path d="M7 19v2M17 19v2" />
      <g className="safe-handle">
        <circle cx="12" cy="11" r="3.5" />
        <path d="M12 7.5V11" />
      </g>
    </SvgBase>
  );
}

export function PromptIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <polyline points="4 17 10 11 4 5" />
      <line x1="12" y1="19" x2="20" y2="19" />
    </SvgBase>
  );
}

export function CalendarIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="3" y="4" width="18" height="17" rx="2" />
      <line x1="8" y1="2" x2="8" y2="6" />
      <line x1="16" y1="2" x2="16" y2="6" />
      <line x1="3" y1="9.5" x2="21" y2="9.5" />
    </SvgBase>
  );
}

export function CalendarGridIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="3" y="4" width="18" height="17" rx="2" />
      <line x1="8" y1="2" x2="8" y2="6" />
      <line x1="16" y1="2" x2="16" y2="6" />
      <line x1="3" y1="9.5" x2="21" y2="9.5" />
      <rect x="7" y="12.5" width="3" height="3" rx="0.6" fill="currentColor" stroke="none" />
      <line x1="13" y1="14" x2="17" y2="14" />
      <line x1="7.5" y1="18" x2="16.5" y2="18" />
    </SvgBase>
  );
}

export function KanbanIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <line x1="9" y1="4" x2="9" y2="20" />
      <line x1="15" y1="4" x2="15" y2="20" />
      <line x1="5.5" y1="9" x2="6.5" y2="9" />
      <line x1="11.5" y1="12" x2="12.5" y2="12" />
    </SvgBase>
  );
}

export function QuadrantIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="3" y="3" width="8" height="8" rx="1.5" />
      <rect x="13" y="3" width="8" height="8" rx="1.5" />
      <rect x="3" y="13" width="8" height="8" rx="1.5" />
      <rect x="13" y="13" width="8" height="8" rx="1.5" />
    </SvgBase>
  );
}

export function ListChecksIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <polyline points="3.5 6.8 5.3 8.6 9 4.6" />
      <polyline points="3.5 17.8 5.3 19.6 9 15.6" />
      <path d="M12.5 6.5h8M12.5 12h8M12.5 17.5h8" />
    </SvgBase>
  );
}

export function HashFeedIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <line x1="4" y1="9" x2="20" y2="9" />
      <line x1="4" y1="15" x2="20" y2="15" />
      <line x1="10" y1="3" x2="8" y2="21" />
      <line x1="16" y1="3" x2="14" y2="21" />
    </SvgBase>
  );
}

export function CanvasBoardIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
      <path d="M10 6.5h4a3.5 3.5 0 0 1 3.5 3.5V14" />
    </SvgBase>
  );
}

export function CursorIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M5 4.5l14 7-6 2-2 6-6-15z" />
    </SvgBase>
  );
}

export function HandIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M18 11V6a2 2 0 0 0-4 0v4" />
      <path d="M14 10V4a2 2 0 0 0-4 0v6" />
      <path d="M10 10.5V6a2 2 0 0 0-4 0v8" />
      <path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15" />
    </SvgBase>
  );
}

export function ConnectIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="5" cy="18" r="2.5" />
      <circle cx="19" cy="6" r="2.5" />
      <path d="M7.5 18C12 18 12 6 16.5 6" />
    </SvgBase>
  );
}

export function PenIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </SvgBase>
  );
}

export function FrameIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <line x1="5" y1="3" x2="5" y2="21" />
      <line x1="19" y1="3" x2="19" y2="21" />
      <line x1="3" y1="5" x2="21" y2="5" />
      <line x1="3" y1="19" x2="21" y2="19" />
    </SvgBase>
  );
}

export function SendIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <line x1="22" y1="2" x2="11" y2="13" />
      <polygon points="22 2 15 22 11 13 2 9 22 2" />
    </SvgBase>
  );
}

export function ReplyIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <polyline points="9 14 4 9 9 4" />
      <path d="M20 20v-7a4 4 0 0 0-4-4H4" />
    </SvgBase>
  );
}

export function TimerIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="12" cy="13" r="8" />
      <line x1="12" y1="9" x2="12" y2="13" />
      <line x1="10" y1="2" x2="14" y2="2" />
    </SvgBase>
  );
}

export function ZoomInIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="11" cy="11" r="7" />
      <line x1="21" y1="21" x2="16.65" y2="16.65" />
      <line x1="11" y1="8" x2="11" y2="14" />
      <line x1="8" y1="11" x2="14" y2="11" />
    </SvgBase>
  );
}

export function ZoomOutIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="11" cy="11" r="7" />
      <line x1="21" y1="21" x2="16.65" y2="16.65" />
      <line x1="8" y1="11" x2="14" y2="11" />
    </SvgBase>
  );
}

export function MaximizeIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M9 4H6a2 2 0 0 0-2 2v3M15 4h3a2 2 0 0 1 2 2v3M9 20H6a2 2 0 0 1-2-2v-3M15 20h3a2 2 0 0 0 2-2v-3" />
    </SvgBase>
  );
}

export function UndoIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <polyline points="9 14 4 9 9 4" />
      <path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5v0a5.5 5.5 0 0 1-5.5 5.5H11" />
    </SvgBase>
  );
}

export function ArrowLeftIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <line x1="19" y1="12" x2="5" y2="12" />
      <polyline points="12 19 5 12 12 5" />
    </SvgBase>
  );
}

export function ArrowRightIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <line x1="5" y1="12" x2="19" y2="12" />
      <polyline points="12 5 19 12 12 19" />
    </SvgBase>
  );
}

export function FlagIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" />
      <line x1="4" y1="22" x2="4" y2="15" />
    </SvgBase>
  );
}

export function FolderIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6z" />
    </SvgBase>
  );
}

export function FolderOpenIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v1" />
      <path d="M3 10h16.5a1.5 1.5 0 0 1 1.45 1.88l-1.5 6A2 2 0 0 1 17.51 19.5H5a2 2 0 0 1-2-2V10z" />
    </SvgBase>
  );
}

export function FolderPlusIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6z" />
      <line x1="12" y1="10.5" x2="12" y2="16.5" />
      <line x1="9" y1="13.5" x2="15" y2="13.5" />
    </SvgBase>
  );
}

export function EditIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
      <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
    </SvgBase>
  );
}

export function MoreHorizontalIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="5" cy="12" r="1.35" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.35" fill="currentColor" stroke="none" />
      <circle cx="19" cy="12" r="1.35" fill="currentColor" stroke="none" />
    </SvgBase>
  );
}

export function ArchiveIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="2" y="4" width="20" height="4" rx="1" />
      <path d="M4 8v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8" />
      <line x1="10" y1="12" x2="14" y2="12" />
    </SvgBase>
  );
}

export function ArchiveRestoreIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="2" y="4" width="20" height="4" rx="1" />
      <path d="M4 8v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8" />
      <polyline points="9.5 14 12 11.5 14.5 14" />
      <line x1="12" y1="11.5" x2="12" y2="17" />
    </SvgBase>
  );
}

export function DumbbellIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <line x1="6" y1="12" x2="18" y2="12" />
      <rect x="4" y="7" width="2.5" height="10" rx="1" />
      <rect x="17.5" y="7" width="2.5" height="10" rx="1" />
      <line x1="2" y1="9.5" x2="2" y2="14.5" />
      <line x1="22" y1="9.5" x2="22" y2="14.5" />
    </SvgBase>
  );
}

export function SettingsIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="12" cy="12" r="2.8" />
      <path d="M18.66 14.7a1.485 1.485 0 0 0 0.297 1.638l0.054 0.054a1.8 1.8 0 1 1 -2.547 2.547l-0.054 -0.054a1.485 1.485 0 0 0 -1.638 -0.297 1.485 1.485 0 0 0 -0.9 1.359V20.1a1.8 1.8 0 1 1 -3.6 0v-0.081a1.485 1.485 0 0 0 -0.9 -1.359 1.485 1.485 0 0 0 -1.638 0.297l-0.054 0.054a1.8 1.8 0 1 1 -2.547 -2.547l0.054 -0.054a1.485 1.485 0 0 0 0.297 -1.638 1.485 1.485 0 0 0 -1.359 -0.9H3.9a1.8 1.8 0 1 1 0 -3.6h0.081a1.485 1.485 0 0 0 1.359 -0.9 1.485 1.485 0 0 0 -0.297 -1.638l-0.054 -0.054a1.8 1.8 0 1 1 2.547 -2.547l0.054 0.054a1.485 1.485 0 0 0 1.638 0.297H9.3a1.485 1.485 0 0 0 0.9 -1.359V3.9a1.8 1.8 0 1 1 3.6 0v0.081a1.485 1.485 0 0 0 0.9 1.359 1.485 1.485 0 0 0 1.638 -0.297l0.054 -0.054a1.8 1.8 0 1 1 2.547 2.547l-0.054 0.054a1.485 1.485 0 0 0 -0.297 1.638V9.3c0.234 0.54 0.702 0.9 1.296 0.9H20.1a1.8 1.8 0 1 1 0 3.6h-0.081c-0.594 0 -1.062 0.36 -1.359 0.9Z" />
    </SvgBase>
  );
}

export function VolumeIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
      <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
    </SvgBase>
  );
}

export function VolumeOffIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      <line x1="22" y1="9" x2="16" y2="15" />
      <line x1="16" y1="9" x2="22" y2="15" />
    </SvgBase>
  );
}

export function ShieldIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    </SvgBase>
  );
}

export function TrophyIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
      <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
      <path d="M4 22h16" />
      <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
      <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
      <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
    </SvgBase>
  );
}

export function SmartphoneIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="6" y="2" width="12" height="20" rx="2" />
      <line x1="12" y1="18" x2="12.01" y2="18" />
    </SvgBase>
  );
}

export function EyeIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z" />
      <circle cx="12" cy="12" r="3" />
    </SvgBase>
  );
}

export function EyeOffIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
      <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c6.4 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
      <path d="M6.61 6.61A13.53 13.53 0 0 0 2 12s3.6 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
      <line x1="2" y1="2" x2="22" y2="22" />
    </SvgBase>
  );
}

export function HistoryIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5" />
      <path d="M12 7v5l3 2" />
    </SvgBase>
  );
}

export function ListTreeIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M21 12h-8" />
      <path d="M21 6H8" />
      <path d="M21 18h-8" />
      <path d="M3 6v4c0 1.1.9 2 2 2h3" />
      <path d="M3 10v6c0 1.1.9 2 2 2h3" />
    </SvgBase>
  );
}

export function MonitorIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="2" y="3" width="20" height="14" rx="2" />
      <line x1="8" y1="21" x2="16" y2="21" />
      <line x1="12" y1="17" x2="12" y2="21" />
    </SvgBase>
  );
}

export function ReplaceIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M14 4c0-1.1.9-2 2-2" />
      <path d="M20 2c1.1 0 2 .9 2 2" />
      <path d="M22 8c0 1.1-.9 2-2 2" />
      <path d="M16 10c-1.1 0-2-.9-2-2" />
      <path d="m3 7 3 3 3-3" />
      <path d="M6 10V5a3 3 0 0 1 3-3h1" />
      <rect x="2" y="14" width="8" height="8" rx="1.5" />
    </SvgBase>
  );
}

export function ShareIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="18" cy="5" r="3" />
      <circle cx="6" cy="12" r="3" />
      <circle cx="18" cy="19" r="3" />
      <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
      <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
    </SvgBase>
  );
}

export function ColumnsWidthIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <polyline points="8 9 5.5 12 8 15" />
      <polyline points="16 9 18.5 12 16 15" />
      <line x1="5.5" y1="12" x2="18.5" y2="12" />
    </SvgBase>
  );
}

export function TextColorIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M5.5 16L12 4l6.5 12" />
      <line x1="8" y1="12.5" x2="16" y2="12.5" />
      <line x1="4" y1="20" x2="20" y2="20" strokeWidth="2.4" />
    </SvgBase>
  );
}

export function EraserIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21" />
      <path d="M22 21H7" />
      <path d="m5 11 9 9" />
    </SvgBase>
  );
}

export function SplitPaneIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <line x1="12" y1="4" x2="12" y2="20" />
    </SvgBase>
  );
}

export function GraphNetworkIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="6" cy="6" r="2.5" />
      <circle cx="18" cy="7" r="2.5" />
      <circle cx="12" cy="18" r="2.5" />
      <line x1="8.2" y1="7.2" x2="15.8" y2="7" />
      <line x1="7.2" y1="8.2" x2="10.8" y2="15.8" />
      <line x1="16.8" y1="9.2" x2="13.2" y2="15.8" />
    </SvgBase>
  );
}

export function CoverBannerIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <line x1="3" y1="10" x2="21" y2="10" />
      <line x1="7" y1="14.5" x2="14" y2="14.5" />
    </SvgBase>
  );
}

export function RedoIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <polyline points="15 14 20 9 15 4" />
      <path d="M20 9H9.5a5.5 5.5 0 0 0-5.5 5.5v0a5.5 5.5 0 0 0 5.5 5.5H13" />
    </SvgBase>
  );
}

export function CropIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M6 2v14a2 2 0 0 0 2 2h14" />
      <path d="M18 22V8a2 2 0 0 0-2-2H2" />
    </SvgBase>
  );
}

export function RotateCwIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <polyline points="22 4 22 10 16 10" />
      <path d="M19.49 15a9 9 0 1 1-2.12-9.36L22 10" />
    </SvgBase>
  );
}

export function RotateCcwIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <polyline points="2 4 2 10 8 10" />
      <path d="M4.51 15a9 9 0 1 0 2.13-9.36L2 10" />
    </SvgBase>
  );
}

export function FlipHorizontalIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <polyline points="3 7 8 12 3 17 3 7" />
      <polyline points="21 7 16 12 21 17 21 7" />
      <line x1="12" y1="4" x2="12" y2="20" />
    </SvgBase>
  );
}

export function FlipVerticalIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <polyline points="7 3 12 8 17 3 7 3" />
      <polyline points="7 21 12 16 17 21 7 21" />
      <line x1="4" y1="12" x2="20" y2="12" />
    </SvgBase>
  );
}

export function WarpPerspectiveIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <polygon points="5 4 19 4 22 20 2 20" />
      <line x1="12" y1="4" x2="12" y2="20" />
      <line x1="3.5" y1="12" x2="20.5" y2="12" />
    </SvgBase>
  );
}

export function SlidersAdjustIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M5 20v-6M5 10V4M12 20v-8M12 8V4M19 20v-4M19 12V4" />
      <path d="M2.5 14h5M9.5 8h5M16.5 16h5" />
    </SvgBase>
  );
}

export function ScissorsCutIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="6" cy="6" r="3" />
      <circle cx="6" cy="18" r="3" />
      <line x1="20" y1="4" x2="8.12" y2="15.88" />
      <line x1="14.47" y1="14.48" x2="20" y2="20" />
      <line x1="8.12" y1="8.12" x2="12" y2="12" />
    </SvgBase>
  );
}

export function ActivityLogIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
    </SvgBase>
  );
}

export function ColumnsLayoutIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <line x1="9" y1="4" x2="9" y2="20" />
      <line x1="15" y1="4" x2="15" y2="20" />
    </SvgBase>
  );
}

export function PixelateBlurIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <line x1="9" y1="3" x2="9" y2="21" />
      <line x1="15" y1="3" x2="15" y2="21" />
      <line x1="3" y1="9" x2="21" y2="9" />
      <line x1="3" y1="15" x2="21" y2="15" />
    </SvgBase>
  );
}

export function ArrowUpRightIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <line x1="6" y1="18" x2="18" y2="6" />
      <polyline points="9 6 18 6 18 15" />
    </SvgBase>
  );
}

export function ReplaceAllIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="8" cy="8" r="4" />
      <line x1="10.8" y1="10.8" x2="14" y2="14" />
      <polyline points="17 14 20 17 17 20" />
      <path d="M12 17h8" />
    </SvgBase>
  );
}

export function GlobeBrowserIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M3.6 9h16.8" />
      <path d="M3.6 15h16.8" />
      <path d="M12 3a13.5 13.5 0 0 1 0 18" />
      <path d="M12 3a13.5 13.5 0 0 0 0 18" />
    </SvgBase>
  );
}

export function SpellCheckIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="m3.5 15 4.5-11 4.5 11" />
      <path d="M5.2 11h5.6" />
      <path d="m13 18 2.5 2.5 5-5.5" />
    </SvgBase>
  );
}

export function BookOpenIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M12 6.5V20" />
      <path d="M12 6.5C10 4.9 7.2 4.3 3 4.5v13.2c4.2-.2 7 .5 9 2.3" />
      <path d="M12 6.5c2-1.6 4.8-2.2 9-2v13.2c-4.2-.2-7 .5-9 2.3" />
    </SvgBase>
  );
}

export function CloudIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M7.5 18.5h9.5a4 4 0 0 0 .5-7.97A5.5 5.5 0 0 0 7 11.1a3.7 3.7 0 0 0 .5 7.4Z" />
    </SvgBase>
  );
}

export function RefreshCwIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <polyline points="21 4 21 9 16 9" />
      <path d="M20.49 14A8.5 8.5 0 1 1 18.2 6.2L21 9" />
    </SvgBase>
  );
}

export function ClockIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="12" cy="12" r="8.5" />
      <polyline points="12 7.5 12 12 15 14" />
    </SvgBase>
  );
}

export function MapPinIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z" />
      <circle cx="12" cy="10" r="2.4" />
    </SvgBase>
  );
}

export function UsersIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="9" cy="8.5" r="3.2" />
      <path d="M3 19.5c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5" />
      <path d="M15.5 5.6a3.1 3.1 0 0 1 0 5.8" />
      <path d="M17.5 14.3c2.1.6 3.5 2.6 3.5 5.2" />
    </SvgBase>
  );
}

export function UserPlusIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="9" cy="8.5" r="3.2" />
      <path d="M3 19.5c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5" />
      <line x1="18.5" y1="8" x2="18.5" y2="14" />
      <line x1="15.5" y1="11" x2="21.5" y2="11" />
    </SvgBase>
  );
}

export function RepeatIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <polyline points="17 2.5 20.5 6 17 9.5" />
      <path d="M3.5 11V9.5A3.5 3.5 0 0 1 7 6h13.5" />
      <polyline points="7 21.5 3.5 18 7 14.5" />
      <path d="M20.5 13v1.5A3.5 3.5 0 0 1 17 18H3.5" />
    </SvgBase>
  );
}

export function PaletteIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.2 0 1.8-.8 1.8-1.7 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-.9.8-1.7 1.7-1.7h2.1a4.4 4.4 0 0 0 4.4-4.4C21 6.9 17 3.5 12 3.5z" />
      <circle cx="7.5" cy="11.5" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="10" cy="7.5" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="14.5" cy="7.5" r="1.1" fill="currentColor" stroke="none" />
    </SvgBase>
  );
}

export function AlignLeftIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M4 5.25h16M4 9.75h12M4 14.25h16M4 18.75h9" />
    </SvgBase>
  );
}

export function BellIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </SvgBase>
  );
}

export function DatabaseIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <ellipse cx="12" cy="6" rx="7" ry="3" />
      <path d="M5 6v12c0 1.66 3.13 3 7 3s7-1.34 7-3V6" />
      <path d="M5 12c0 1.66 3.13 3 7 3s7-1.34 7-3" />
    </SvgBase>
  );
}

export function FingerprintIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M5.5 9a7 7 0 0 1 13 0" />
      <path d="M8 11a4 4 0 0 1 8 0c0 3-.8 6-2.2 8.5" />
      <path d="M12 11c0 3-.7 6-2 8.5" />
      <path d="M6 13c0 2.2.5 4.3 1.4 6.2" />
      <path d="M18 13.5c0 1.9-.4 3.8-1.1 5.5" />
    </SvgBase>
  );
}

export function PlayIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M5.5 5v14a1 1 0 0 0 1.54.84l11-7a1 1 0 0 0 0-1.68l-11-7A1 1 0 0 0 5.5 5z" />
    </SvgBase>
  );
}

export function PauseIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <line x1="9" y1="5" x2="9" y2="19" />
      <line x1="15" y1="5" x2="15" y2="19" />
    </SvgBase>
  );
}

export function HeadphonesIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M3.5 18v-6a8.5 8.5 0 0 1 17 0v6" />
      <path d="M20.5 17.5a2 2 0 0 1-2 2h-1a1.5 1.5 0 0 1-1.5-1.5v-3.5a1.5 1.5 0 0 1 1.5-1.5h3z" />
      <path d="M3.5 17.5a2 2 0 0 0 2 2h1A1.5 1.5 0 0 0 8 18v-3.5A1.5 1.5 0 0 0 6.5 13h-3z" />
    </SvgBase>
  );
}

export function SkipBackIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M18.5 6v12a1 1 0 0 1-1.6.8l-7.6-6a1 1 0 0 1 0-1.6l7.6-6a1 1 0 0 1 1.6.8z" />
      <line x1="5.5" y1="5.5" x2="5.5" y2="18.5" />
    </SvgBase>
  );
}

export function SkipForwardIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M5.5 6v12a1 1 0 0 0 1.6.8l7.6-6a1 1 0 0 0 0-1.6l-7.6-6a1 1 0 0 0-1.6.8z" />
      <line x1="18.5" y1="5.5" x2="18.5" y2="18.5" />
    </SvgBase>
  );
}

export function FlashcardsIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="4" y="7" width="13" height="13" rx="2" />
      <path d="M8 7V5.5A1.5 1.5 0 0 1 9.5 4h9A1.5 1.5 0 0 1 20 5.5v9a1.5 1.5 0 0 1-1.5 1.5H17" />
    </SvgBase>
  );
}

export function GraduationCapIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M12 5l10 4.5L12 14 2 9.5z" />
      <path d="M6.5 11.5V16c0 1.66 2.46 3 5.5 3s5.5-1.34 5.5-3v-4.5" />
      <path d="M22 9.5V14" />
    </SvgBase>
  );
}

export function BookmarkIcon({ filled = false, ...props }: IconProps & { filled?: boolean }) {
  return (
    <SvgBase {...props}>
      <path d="M6.5 3.5h11v17l-5.5-4-5.5 4z" fill={filled ? 'currentColor' : 'none'} />
    </SvgBase>
  );
}

export function RulerLineIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <line x1="4" y1="6" x2="20" y2="6" />
      <rect x="3" y="10" width="18" height="4" rx="1" />
      <line x1="4" y1="18" x2="20" y2="18" />
    </SvgBase>
  );
}

export function StarIcon({ filled = false, ...props }: IconProps & { filled?: boolean }) {
  return (
    <SvgBase {...props}>
      <path
        d="M12 3.8l2.45 5.05 5.55.78-4.03 3.9.98 5.52L12 16.43l-4.95 2.62.98-5.52L4 9.63l5.55-.78z"
        fill={filled ? 'currentColor' : 'none'}
      />
    </SvgBase>
  );
}

export function WavyLineIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M7 4v6a5 5 0 0 0 10 0V4" />
      <path d="M4 19.5c1.33-1.33 2.67-1.33 4 0s2.67 1.33 4 0 2.67-1.33 4 0 2.67 1.33 4 0" />
    </SvgBase>
  );
}

export function TodayIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="m8.5 12.3 2.4 2.4 4.6-4.9" />
    </SvgBase>
  );
}

export function TargetIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="3" fill="currentColor" stroke="none" />
    </SvgBase>
  );
}

export function SquareIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
    </SvgBase>
  );
}

export function SortIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M7.5 19V5M4 8.5 7.5 5 11 8.5" />
      <path d="M16.5 5v14M13 15.5l3.5 3.5 3.5-3.5" />
    </SvgBase>
  );
}

/** Rows of equal height with pictures of any width. */
export function MosaicIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="3" y="4" width="11" height="7" rx="1.5" />
      <rect x="17" y="4" width="4" height="7" rx="1.5" />
      <rect x="3" y="14" width="5" height="6" rx="1.5" />
      <rect x="11" y="14" width="10" height="6" rx="1.5" />
    </SvgBase>
  );
}

/** One item per line, each with its picture. */
export function RowsIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="3" y="4.5" width="5" height="5" rx="1.2" />
      <rect x="3" y="14.5" width="5" height="5" rx="1.2" />
      <path d="M12 7h9M12 17h9" />
    </SvgBase>
  );
}

/** A list at one side, and what is picked in it at the other. */
export function ListPreviewIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M10.5 4v16M6 8.5h1.5M6 12h1.5M6 15.5h1.5" />
    </SvgBase>
  );
}

/** Payment card for subscriptions and expenses pages. */
export function CreditCardIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="2.5" y="5" width="19" height="14" rx="2.5" />
      <line x1="2.5" y1="9.8" x2="21.5" y2="9.8" />
      <line x1="6.5" y1="14.5" x2="10.5" y2="14.5" />
    </SvgBase>
  );
}

/** Wallet icon for the Finanças & Assinaturas rail destination. */
export function WalletIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M19 7V5.5A1.5 1.5 0 0 0 17.5 4h-12A2.5 2.5 0 0 0 3 6.5v11A2.5 2.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15" />
      <path d="M3 6.5A2.5 2.5 0 0 0 5.5 9H19a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-3.5a2.5 2.5 0 0 1 0-5H20" />
      <circle cx="16" cy="13.5" r="0.75" fill="currentColor" stroke="none" />
    </SvgBase>
  );
}

/** Opposing arrows for account transfers and credit card bill payments. */
export function ArrowLeftRightIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="m7 4-4 4 4 4" />
      <path d="M3 8h14" />
      <path d="m17 20 4-4-4-4" />
      <path d="M21 16H7" />
    </SvgBase>
  );
}

/** Upward trend line for cash-flow projections and financial planning. */
export function TrendingUpIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <polyline points="21 7 13.5 14.5 9 10 3 16" />
      <polyline points="16 7 21 7 21 12" />
    </SvgBase>
  );
}

/** Pie chart icon for financial overview and budget distribution. */
export function PieChartIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M21.2 15.9A10 10 0 1 1 8.1 2.8" />
      <path d="M22 12A10 10 0 0 0 12 2v10z" />
    </SvgBase>
  );
}

/** Calendar frame with a 4-point celebration star for the Eventos system module. */
export function EventsIcon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="3" y="4.5" width="18" height="16.5" rx="2.5" />
      <line x1="8" y1="2.5" x2="8" y2="6.5" />
      <line x1="16" y1="2.5" x2="16" y2="6.5" />
      <line x1="3" y1="9.5" x2="21" y2="9.5" />
      <path d="M12 11.7l1.05 2.45L15.5 15.2l-2.45 1.05L12 18.7l-1.05-2.45L8.5 15.2l2.45-1.05L12 11.7z" />
    </SvgBase>
  );
}
