import { useEffect, useRef, type ReactNode } from 'react';
import { id as copy, t } from '../i18n/id';
import { Icon } from './icons';

interface ModalProps {
  open: boolean;
  title: string;
  children: ReactNode;
  onClose: () => void;
  footer: ReactNode;
  tone?: 'default' | 'danger';
}

export function Modal({ open, title, children, onClose, footer, tone = 'default' }: ModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    // Move focus into the dialog for keyboard and screen-reader users.
    const focusTarget = panelRef.current?.querySelector<HTMLElement>('[data-autofocus]') ?? panelRef.current;
    focusTarget?.focus();
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/55 p-3 backdrop-blur-[2px] sm:items-center sm:p-5"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
        tabIndex={-1}
        className="w-full max-w-md rounded-[1.75rem] border-2 border-ink bg-paper p-5 shadow-pop-lg outline-none sm:p-6"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <span
              className={`flex h-11 w-11 flex-none items-center justify-center rounded-2xl border-2 border-ink ${
                tone === 'danger' ? 'bg-coral text-white' : 'bg-sun text-ink'
              }`}
            >
              <Icon name={tone === 'danger' ? 'alert' : 'info'} className="h-5 w-5" />
            </span>
            <h2 id="modal-title" className="font-display text-xl font-semibold leading-tight sm:text-2xl">
              {title}
            </h2>
          </div>
          <button
            type="button"
            className="icon-btn -mr-1 -mt-1 flex-none"
            onClick={onClose}
            aria-label={t(copy.common.close)}
          >
            <Icon name="close" className="h-5 w-5" />
          </button>
        </div>
        <div className="mt-4 text-[0.95rem] leading-relaxed text-ink-soft">{children}</div>
        <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end [&>*]:w-full sm:[&>*]:w-auto">
          {footer}
        </div>
      </div>
    </div>
  );
}
