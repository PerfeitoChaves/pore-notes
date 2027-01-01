import { useRef, useState, type CSSProperties, type ReactNode } from 'react';
import {
  ICON_ACCENT_OPTIONS,
  resolveIconAccentColors,
  SURFACE_THEME_OPTIONS,
} from '../data/appearanceCatalog';
import { accentHue, withHue } from '../lib/accentColor';
import { normalizeHexColor } from '../lib/storage';
import { contrast, DEVICE_WIDGETS, widgetTheme, type WidgetColors, type WidgetTheme } from '../lib/widgetTheme';
import type { SurfaceTone, ThemeMode, UserPrefs, WidgetColorSource } from '../types/note';
import { CheckIcon } from './Icons';

const fill = (backgroundColor: string): CSSProperties => ({ backgroundColor });

/** The modes that the app goes through: both when it follows the system. */
const modesOf = (prefs: UserPrefs): ThemeMode[] => (prefs.themePreference === 'system' ? ['light', 'dark'] : [prefs.theme]);

/** One picture, or the light and the dark one meeting on a slant. */
function Picture({ modes, draw }: { modes: ThemeMode[]; draw: (mode: ThemeMode) => ReactNode }) {
  return (
    <span className="look-picture" aria-hidden="true">
      {modes.map(draw)}
    </span>
  );
}

interface PalettePickerProps {
  prefs: UserPrefs;
  /** A narrow screen has no frame around the page, nor the list beside it. */
  narrow: boolean;
  onPick: (tone: SurfaceTone, origin: { x: number; y: number }) => void;
}

/** The app in each palette, in the mode and with the accent that are on. */
export function PalettePicker({ prefs, narrow, onPick }: PalettePickerProps) {
  return (
    <div className="look-grid look-grid--palettes" role="group" aria-label="Paleta de cores">
      {SURFACE_THEME_OPTIONS.map((palette) => (
        <button
          key={palette.id}
          type="button"
          className="look-card"
          aria-pressed={prefs.surfaceTone === palette.id}
          title={palette.desc}
          onClick={(e) => onPick(palette.id, { x: e.clientX, y: e.clientY })}
        >
          <Picture
            modes={modesOf(prefs)}
            draw={(mode) => {
              const colours = palette[mode];
              const { accent } = resolveIconAccentColors(prefs.iconAccent, palette.id, mode, prefs.customAccent);
              return (
                <span key={mode} className={`look-app${narrow ? ' look-app--narrow' : ''}`} data-mode={mode}>
                  {!narrow && <span className="look-app-frame" data-part="frame" style={fill(colours.frame)} />}
                  <span className="look-app-page" data-part="page" style={{ ...fill(colours.bg), color: colours.ink }}>
                    {!narrow && <span className="look-app-list" data-part="list" style={fill(colours.sidebar)} />}
                    <span className="look-app-text">
                      <i />
                      <i />
                      <i data-part="accent" style={fill(accent)} />
                    </span>
                    <span className="look-app-button" data-part="solid" style={fill(colours.accent)} />
                  </span>
                </span>
              );
            }}
          />
          <span className="look-name">{palette.label}</span>
        </button>
      ))}
    </div>
  );
}

interface AccentPickerProps {
  prefs: UserPrefs;
  onUpdatePrefs: (patch: Partial<UserPrefs>) => void;
}

export function AccentPicker({ prefs, onUpdatePrefs }: AccentPickerProps) {
  const own = prefs.iconAccent === 'custom';
  const colourOf = (id: UserPrefs['iconAccent']) => resolveIconAccentColors(id, prefs.surfaceTone, prefs.theme, prefs.customAccent).accent;
  const palette = (SURFACE_THEME_OPTIONS.find((t) => t.id === prefs.surfaceTone) ?? SURFACE_THEME_OPTIONS[0])[prefs.theme];
  const swatch = (id: UserPrefs['iconAccent'], label: string, desc: string, background: string) => (
    <button
      key={id}
      type="button"
      className="look-accent"
      aria-pressed={prefs.iconAccent === id}
      title={desc}
      onClick={() => onUpdatePrefs({ iconAccent: id })}
    >
      <span className="look-accent-dot" style={{ background, color: contrast(colourOf(id), '#ffffff') >= 2.5 ? '#ffffff' : '#141414' }} aria-hidden="true">
        {prefs.iconAccent === id && <CheckIcon size={16} />}
      </span>
      <span className="look-name">{label}</span>
    </button>
  );
  return (
    <>
      <div className="look-grid look-grid--accents" role="group" aria-label="Cor de destaque">
        {ICON_ACCENT_OPTIONS.map(({ id, label, desc }) =>
          swatch(id, label, desc, id === 'theme' ? `linear-gradient(115deg, ${palette.accent} 50%, ${colourOf(id)} 50%)` : colourOf(id)))}
        {swatch('custom', 'Sua cor', 'Qualquer cor', own ? prefs.customAccent : 'conic-gradient(from 90deg, #f43f5e, #f59e0b, #22c55e, #06b6d4, #6366f1, #d946ef, #f43f5e)')}
      </div>
      {own && <OwnAccent value={prefs.customAccent} onChange={(customAccent) => onUpdatePrefs({ customAccent })} />}
    </>
  );
}

/**
 * Turns the colour round the wheel. A new accent makes the browser work out the style of the whole app
 * again, too long for each step of a finger: the app takes the colour when the finger rests.
 */
function OwnAccent({ value, onChange }: { value: string; onChange: (hex: string) => void }) {
  const [turned, setTurned] = useState<{ from: string; hue: number } | null>(null);
  const rest = useRef<number | undefined>(undefined);
  const hue = turned ? turned.hue : accentHue(value);
  return (
    <div className="look-own">
      <input
        type="range"
        min={0}
        max={359}
        className="look-hue"
        aria-label="Tom da sua cor"
        value={hue}
        style={{ '--look-hue': `hsl(${hue} 75% 50%)` } as CSSProperties}
        onChange={(e) => {
          const from = turned?.from ?? value;
          const next = Number(e.target.value);
          setTurned({ from, hue: next });
          window.clearTimeout(rest.current);
          rest.current = window.setTimeout(() => onChange(withHue(from, next)), 90);
        }}
      />
      <label className="look-exact">
        <span>Cor exata</span>
        <input
          type="color"
          value={value}
          onChange={(e) => {
            const hex = normalizeHexColor(e.target.value);
            if (!hex) return;
            window.clearTimeout(rest.current);
            setTurned(null);
            onChange(hex);
          }}
        />
      </label>
    </div>
  );
}

function MiniWidget({ colours, mode }: { colours: WidgetColors; mode: ThemeMode }) {
  return (
    <span className="look-widget" data-mode={mode}>
      <span className="look-widget-card" data-part="widget" style={{ ...fill(colours.canvas), color: colours.ink }}>
        <span className="look-widget-head">
          <i />
          <i style={fill(colours.muted)} />
        </span>
        <span className="look-widget-plus" data-part="solid" style={{ ...fill(colours.solid), color: colours.on_solid }} />
        <span className="look-widget-tiles">
          {[0, 1, 2].map((n) => (
            <span key={n} style={fill(n ? colours.chip : colours.soft)}>
              <i style={fill(n ? colours.muted : colours.accent)} />
            </span>
          ))}
        </span>
      </span>
    </span>
  );
}

interface WidgetColorPickerProps {
  prefs: UserPrefs;
  onPick: (source: WidgetColorSource) => void;
}

/** A widget of the home screen in the colours of each side. */
export function WidgetColorPicker({ prefs, onPick }: WidgetColorPickerProps) {
  const choices: Array<{ id: WidgetColorSource; label: string; look: WidgetTheme; modes: ThemeMode[] }> = [
    { id: 'device', label: 'Do aparelho', look: DEVICE_WIDGETS, modes: ['light', 'dark'] },
    { id: 'app', label: 'Do pore.', look: widgetTheme({ ...prefs, widgetColors: 'app' }) ?? DEVICE_WIDGETS, modes: modesOf(prefs) },
  ];
  return (
    <div className="look-grid look-grid--widgets" role="group" aria-label="Cor dos widgets">
      {choices.map(({ id, label, look, modes }) => (
        <button key={id} type="button" className="look-card" aria-pressed={prefs.widgetColors === id} onClick={() => onPick(id)}>
          <Picture modes={modes} draw={(mode) => <MiniWidget key={mode} mode={mode} colours={look[mode]} />} />
          <span className="look-name">{label}</span>
        </button>
      ))}
    </div>
  );
}
