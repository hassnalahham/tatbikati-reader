import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

export function Dialog({
  title,
  size = 'sm',
  onClose,
  onEnter,
  footer,
  children,
}: {
  title: string;
  size?: 'sm' | 'md' | 'lg';
  onClose: () => void;
  onEnter?: () => void;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const restore = useRef<Element | null>(null);

  useEffect(() => {
    restore.current = document.activeElement;
    const el = ref.current;
    // prefer, in order: explicit autofocus, a text field, the primary button, then anything else
    const pick = ['[autofocus]', '.content input:not([type=checkbox]):not([type=range]), .content textarea', 'button.primary:not(:disabled)', 'footer button', 'button'];
    for (const sel of pick) {
      const target = el?.querySelector<HTMLElement>(sel);
      if (target) {
        target.focus({ preventScroll: true });
        break;
      }
    }
    return () => (restore.current as HTMLElement | null)?.focus?.();
  }, []);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onClose();
    } else if (e.key === 'Enter' && onEnter && !(e.target instanceof HTMLTextAreaElement) && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault();
      onEnter();
    } else if (e.key === 'Tab') {
      // simple focus trap
      const f = Array.from(ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input, select, textarea, [tabindex="0"]') ?? []);
      if (!f.length) return;
      const i = f.indexOf(document.activeElement as HTMLElement);
      if (e.shiftKey && i <= 0) {
        e.preventDefault();
        f[f.length - 1].focus();
      } else if (!e.shiftKey && i === f.length - 1) {
        e.preventDefault();
        f[0].focus();
      }
    }
    e.stopPropagation();
  };

  return createPortal(
    <div className="backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} className={`dialog ${size}`} role="dialog" aria-modal="true" aria-label={title} onKeyDown={onKeyDown}>
        <header>
          <h2>{title}</h2>
          <button className="icon-btn" aria-label="Close" title="Close" onClick={onClose}>
            <X size={16} />
          </button>
        </header>
        <div className="content">{children}</div>
        {footer && <footer>{footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}
