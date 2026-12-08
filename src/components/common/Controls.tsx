import type { ReactNode } from 'react';

export const INK_COLORS = ['#000000', '#1F2937', '#2563EB', '#DC2626', '#16A34A', '#9000A8', '#EA580C'];
export const HIGHLIGHT_COLORS = ['#FDE047', '#86EFAC', '#93C5FD', '#F9A8D4', '#FDBA74'];
export const SIGNATURE_COLORS = ['#111111', '#1E3A8A'];

export function ColorSwatches({
  value,
  onChange,
  colors = INK_COLORS,
  allowNone,
  allowCustom = true,
  label,
}: {
  value: string | null;
  onChange: (c: string | null) => void;
  colors?: string[];
  allowNone?: boolean;
  allowCustom?: boolean;
  label: string;
}) {
  const isCustom = value !== null && !colors.some((c) => c.toLowerCase() === value.toLowerCase());
  return (
    <div className="swatches" role="radiogroup" aria-label={label}>
      {allowNone && (
        <button className={`swatch none ${value === null ? 'on' : ''}`} role="radio" aria-checked={value === null} aria-label="No fill" title="None" onClick={() => onChange(null)} />
      )}
      {colors.map((c) => (
        <button
          key={c}
          className={`swatch ${value?.toLowerCase() === c.toLowerCase() ? 'on' : ''}`}
          style={{ background: c }}
          role="radio"
          aria-checked={value?.toLowerCase() === c.toLowerCase()}
          aria-label={c}
          title={c}
          onClick={() => onChange(c)}
        />
      ))}
      {allowCustom && (
        <label className={`swatch custom ${isCustom ? 'on' : ''}`} title="Custom colour" style={isCustom ? { background: value! } : undefined}>
          <input type="color" aria-label="Custom colour" value={value ?? '#000000'} onChange={(e) => onChange(e.target.value)} />
        </label>
      )}
    </div>
  );
}

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="row">
      <label>{label}</label>
      {children}
    </div>
  );
}

export function Slider({
  value,
  min,
  max,
  step = 1,
  onChange,
  onCommit,
  label,
  format = (v) => String(v),
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  onCommit?: () => void;
  label: string;
  format?: (v: number) => string;
}) {
  return (
    <div className="flex items-center gap-2">
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerUp={onCommit}
        onKeyUp={onCommit}
      />
      <span className="tabular" style={{ minWidth: 40, textAlign: 'right', color: 'var(--text-muted)' }}>
        {format(value)}
      </span>
    </div>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: ReactNode; title?: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} role="radio" aria-checked={value === o.value} className={value === o.value ? 'on' : ''} title={o.title} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
