import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown } from 'lucide-react';

export type MenuItem =
  | { label: string; icon?: ReactNode; shortcut?: string; onClick: () => void; danger?: boolean; disabled?: boolean; checked?: boolean }
  | 'sep';

export function Menu({ x, y, items, onClose }: { x: number; y: number; items: MenuItem[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({
      left: Math.max(4, Math.min(x, window.innerWidth - r.width - 4)),
      top: Math.max(4, y + r.height > window.innerHeight - 4 ? y - r.height : y),
    });
    el.querySelector<HTMLButtonElement>('.item:not(:disabled)')?.focus();
  }, [x, y]);

  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const btns = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('.item:not(:disabled)') ?? []);
        const i = btns.indexOf(document.activeElement as HTMLButtonElement);
        btns[(i + (e.key === 'ArrowDown' ? 1 : -1) + btns.length) % btns.length]?.focus();
      }
    };
    const blur = () => onClose();
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('keydown', key, true);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('blur', blur);
    };
  }, [onClose]);

  return createPortal(
    <div ref={ref} className="menu" role="menu" style={pos} onContextMenu={(e) => e.preventDefault()}>
      {items.map((it, i) =>
        it === 'sep' ? (
          <div key={i} className="sep" role="separator" />
        ) : (
          <button
            key={i}
            role="menuitem"
            className={`item ${it.danger ? 'danger' : ''}`}
            disabled={it.disabled}
            onClick={() => {
              onClose();
              it.onClick();
            }}
          >
            <span style={{ width: 16, display: 'inline-grid', placeItems: 'center' }}>{it.checked ? '✓' : it.icon}</span>
            {it.label}
            {it.shortcut && <span className="shortcut">{it.shortcut}</span>}
          </button>
        ),
      )}
    </div>,
    document.body,
  );
}

/** A toolbar button that opens a menu under itself. */
export function MenuButton({
  label,
  icon,
  items,
  title,
  active,
  showLabel = true,
  disabled,
}: {
  label: string;
  icon: ReactNode;
  items: MenuItem[] | (() => MenuItem[]);
  title?: string;
  active?: boolean;
  showLabel?: boolean;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState<{ x: number; y: number } | null>(null);
  return (
    <>
      <button
        className={`tool-btn ${active ? 'active' : ''}`}
        title={title ?? label}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={!!open}
        disabled={disabled}
        onClick={(e) => {
          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
          setOpen(open ? null : { x: r.left, y: r.bottom + 4 });
        }}
      >
        {icon}
        {showLabel && <span className="label">{label}</span>}
        <ChevronDown size={14} className="caret" />
      </button>
      {open && <Menu x={open.x} y={open.y} items={typeof items === 'function' ? items() : items} onClose={() => setOpen(null)} />}
    </>
  );
}
