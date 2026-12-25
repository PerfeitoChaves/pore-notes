import { PAGE_COVER_OPTIONS } from '../../data/appearanceCatalog';
import { useMediaUrl } from '../../hooks/useMediaUrl';
import { initialsOf, type CalContact } from '../../lib/calendar';

/** CSS background for a cover value (`preset:<id>`, `media:<id>` resolved URL, or https URL). */
function presetBackground(cover: string): string | null {
  if (!cover.startsWith('preset:')) return null;
  const id = cover.slice('preset:'.length);
  return PAGE_COVER_OPTIONS.find((c) => c.id === id)?.cssBackground ?? null;
}

export function CoverView({
  cover,
  className = '',
  children,
}: {
  cover: string;
  className?: string;
  children?: React.ReactNode;
}) {
  const preset = presetBackground(cover);
  const { url } = useMediaUrl(preset ? '' : cover);
  const style: React.CSSProperties = preset
    ? { backgroundImage: preset }
    : url
      ? { backgroundImage: `url("${url.replace(/"/g, '%22')}")` }
      : {};
  return (
    <div className={`cal-cover ${className}`} style={style} aria-hidden={children ? undefined : true}>
      {children}
    </div>
  );
}

export function Avatar({ contact, size = 22 }: { contact: CalContact; size?: number }) {
  return (
    <span
      className="cal-avatar"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.42), '--fill': contact.color } as React.CSSProperties}
      title={contact.email ? `${contact.name} · ${contact.email}` : contact.name}
    >
      {initialsOf(contact.name)}
    </span>
  );
}

export function AvatarStack({ contacts, max = 3, size = 20 }: { contacts: CalContact[]; max?: number; size?: number }) {
  if (contacts.length === 0) return null;
  const shown = contacts.slice(0, max);
  const extra = contacts.length - shown.length;
  return (
    <span className="cal-avatar-stack" title={contacts.map((c) => c.name).join(', ')}>
      {shown.map((c) => (
        <Avatar key={c.id} contact={c} size={size} />
      ))}
      {extra > 0 && (
        <span className="cal-avatar cal-avatar--more" style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }}>
          +{extra}
        </span>
      )}
    </span>
  );
}

export const COVER_PRESETS = PAGE_COVER_OPTIONS.map((c) => ({ value: `preset:${c.id}`, label: c.label, css: c.cssBackground }));
