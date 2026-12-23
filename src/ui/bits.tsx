import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

const PATHS = {
  upload: 'M12 16V4m0 0 4.5 4.5M12 4 7.5 8.5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3',
  download: 'M12 4v12m0 0 4.5-4.5M12 16l-4.5-4.5M4 20h16',
  plus: 'M12 5v14M5 12h14',
  close: 'm6 6 12 12M18 6 6 18',
  edit: 'm4 20 1-4L16.5 4.5a1.8 1.8 0 0 1 3 3L8 19l-4 1Z',
  table: 'M4 5h16v14H4zM4 10h16M4 14.5h16M10 10v9',
  chart: 'M4 20h16M7 16v-5M12 16V6M17 16v-8',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm0-5v2m0 14v2M3 12h2m14 0h2M5.6 5.6 7 7m10 10 1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4',
  moon: 'M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z',
  chevron: 'm7 10 5 5 5-5',
  filter: 'M4 6h16M7 12h10M10 18h4',
  check: 'm5 12.5 4.5 4.5L19 7.5',
  alert: 'M12 8v5m0 3.2v.1M12 3.5 2.8 19.5h18.4Z',
} as const;

export const Icon = ({ name }: { name: keyof typeof PATHS }) => (
  <svg className="icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={PATHS[name]} />
  </svg>
);

interface PopoverProps {
  label: ReactNode;
  /** The accessible name, when the label is only an icon. */
  name?: string;
  className?: string;
  align?: 'start' | 'end';
  startOpen?: boolean;
  onClose?: () => void;
  children: (close: () => void) => ReactNode;
}

/** A button with a panel under it. Escape and a click elsewhere close it, and focus goes back to the button. */
export function Popover({ label, name, className = 'button', align = 'start', startOpen = false, onClose, children }: PopoverProps) {
  const [open, setOpen] = useState(startOpen);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  const closed = useRef(onClose);
  useEffect(() => {
    closed.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    const leave = () => {
      setOpen(false);
      closed.current?.();
    };
    const onPointer = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) leave();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      leave();
      button.current?.focus();
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    root.current?.querySelector<HTMLElement>('.popover input, .popover select, .popover button')?.focus();
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const close = () => {
    setOpen(false);
    closed.current?.();
    button.current?.focus();
  };

  return (
    <div className="popover-root" ref={root}>
      <button ref={button} type="button" className={className} aria-label={name} title={name} aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => (open ? close() : setOpen(true))}>
        {label}
      </button>
      {open && (
        <div className={`popover ${align}`} id={id}>
          {children(close)}
        </div>
      )}
    </div>
  );
}

interface SelectProps<T extends string> {
  label: string;
  hideLabel?: boolean;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}

export function Select<T extends string>({ label, hideLabel, value, options, onChange }: SelectProps<T>) {
  return (
    <label className="field">
      <span className={hideLabel ? 'sr-only' : 'field-label'}>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
