import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useBodyScrollLock } from '../../lib/hooks/useBodyScrollLock';
import Button from './Button';

export interface ModalProps {
  isOpen: boolean;
  title?: React.ReactNode;
  message?: React.ReactNode;
  children?: React.ReactNode;
  footer?: React.ReactNode;
  onClose: () => void;
  onConfirm?: () => void;
  confirmLabel?: string;
  cancelLabel?: string;
  confirmVariant?: 'primary' | 'danger' | 'warning';
  size?: 'sm' | 'md' | 'lg';
  presentation?: 'dialog' | 'slide-over';
  slideOverFrom?: 'left' | 'right';
  className?: string;
  bodyClassName?: string;
  overlayClassName?: string;
  ariaLabel?: string;
  closeOnOverlay?: boolean;
  closeOnEscape?: boolean;
  closeDisabled?: boolean;
  busy?: boolean;
  confirmDisabled?: boolean;
  showCloseButton?: boolean;
  dialogRole?: 'dialog' | 'alertdialog';
}

const Modal: React.FC<ModalProps> = ({
  isOpen,
  title,
  message,
  children,
  footer,
  onClose,
  onConfirm,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  confirmVariant = 'primary',
  size = 'md',
  presentation = 'dialog',
  slideOverFrom = 'right',
  className = '',
  bodyClassName = '',
  overlayClassName = '',
  ariaLabel,
  closeOnOverlay = true,
  closeOnEscape = true,
  closeDisabled = false,
  busy = false,
  confirmDisabled = false,
  showCloseButton = true,
  dialogRole = 'dialog',
}) => {
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);

  const handleConfirm = () => {
    const controls = dialogRef.current?.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
      'input:not([type="hidden"]), select, textarea',
    );
    if (controls) {
      for (const control of controls) {
        if (!control.disabled && !control.checkValidity()) {
          control.reportValidity();
          return;
        }
      }
    }
    onConfirm?.();
  };

  useBodyScrollLock(isOpen);

  useEffect(() => {
    if (!isOpen) return;
    const opener = document.activeElement;
    const focusInitialTarget = () => {
      const dialog = dialogRef.current;
      if (!dialog) return;
      const initialTarget = dialog.querySelector<HTMLElement>('[data-autofocus]')
        ?? dialog.querySelector<HTMLElement>('input:not([type="hidden"]):not(:disabled), select:not(:disabled), textarea:not(:disabled)')
        ?? dialog.querySelector<HTMLElement>('button:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])');
      (initialTarget ?? dialog).focus();
    };
    const useAnimationFrame = typeof window.requestAnimationFrame === 'function';
    const focusTimer = useAnimationFrame
      ? window.requestAnimationFrame(focusInitialTarget)
      : window.setTimeout(focusInitialTarget, 0);
    return () => {
      if (useAnimationFrame) window.cancelAnimationFrame(focusTimer);
      else window.clearTimeout(focusTimer);
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, [isOpen]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const dialog = dialogRef.current;
      if (!dialog || document.activeElement?.closest('[role="dialog"], [role="alertdialog"]') !== dialog) return;
      if (e.defaultPrevented) return;
      if (e.key === 'Tab') {
        const controls = Array.from(dialog.querySelectorAll<HTMLElement>(
          'a[href], button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
        )).filter(el => el.tabIndex >= 0 && el.getClientRects().length > 0);
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (!first) {
          e.preventDefault();
          dialog.focus();
        } else if (e.shiftKey && (document.activeElement === first || document.activeElement === dialog)) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && (document.activeElement === last || document.activeElement === dialog)) {
          e.preventDefault();
          first.focus();
        }
      }
      if (e.key === 'Escape' && closeOnEscape && !closeDisabled && !busy) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };

    const keepFocusInside = (event: FocusEvent) => {
      const dialog = dialogRef.current;
      const target = event.target;
      const openDialogs = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"], [role="alertdialog"]'));
      if (openDialogs[openDialogs.length - 1] !== dialog) return;
      if (
        !dialog ||
        !(target instanceof Node) ||
        dialog.contains(target) ||
        (target instanceof Element && target.closest('[data-modal-portal]'))
      ) return;
      const targetToFocus = dialog.querySelector<HTMLElement>('[data-autofocus]')
        ?? dialog.querySelector<HTMLElement>('button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])');
      (targetToFocus ?? dialog).focus();
    };

    if (isOpen) {
      document.addEventListener('keydown', handleKeyDown);
      document.addEventListener('focusin', keepFocusInside);
      return () => {
        document.removeEventListener('keydown', handleKeyDown);
        document.removeEventListener('focusin', keepFocusInside);
      };
    }
  }, [isOpen, onClose, closeOnEscape, closeDisabled, busy]);

  if (!isOpen) return null;

  const sizeStyles = {
    sm: 'max-w-sm',
    md: 'max-w-md',
    lg: 'max-w-lg',
  };
  const presentationStyles = presentation === 'slide-over'
    ? 'sm:w-3/4 sm:max-w-sm'
    : sizeStyles[size];
  const headerColorClass = {
    primary: 'bg-[var(--color-brand-primary)]/10 text-[var(--color-brand-primary)]',
    danger: 'bg-[var(--color-error-bg)] text-[var(--color-brand-danger)]',
    warning: 'bg-[var(--color-warning-bg)] text-[var(--color-brand-warning)]',
  }[confirmVariant];
  const closeColorClass = {
    primary: 'text-[var(--color-brand-primary)] hover:bg-[var(--color-brand-primary)]/10 hover:text-[var(--color-brand-primary)]',
    danger: 'text-[var(--color-brand-danger)] hover:bg-[var(--color-error-bg)]',
    warning: 'text-[var(--color-brand-warning)] hover:bg-[var(--color-warning-bg)]',
  }[confirmVariant];

  return createPortal((
    <div
      className={`modal-overlay ${presentation === 'slide-over' ? 'modal-overlay--slide-over' : ''} ${overlayClassName}`.trim()}
      onClick={(e) => {
        if (closeOnOverlay && !closeDisabled && !busy && e.target === e.currentTarget) {
          onClose();
        }
      }}
      role="presentation"
    >
      <div
        ref={dialogRef}
        className={`modal-content ${presentationStyles} ${presentation === 'slide-over' ? `modal-content--slide-over modal-content--slide-over-${slideOverFrom}` : ''} ${className}`.trim()}
        role={dialogRole}
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-label={!title ? ariaLabel : undefined}
        aria-describedby={message !== undefined ? descriptionId : undefined}
        tabIndex={-1}
      >
        {/* Header */}
        {title && (
          <div className={`flex shrink-0 items-start justify-between gap-4 px-6 pt-6 pb-4 pr-16 ${headerColorClass}`}>
            <h2
              id={titleId}
              className="min-w-0 text-subheading font-semibold leading-6 text-[var(--color-text-primary)]"
            >
              {title}
            </h2>
            {showCloseButton && <button
              type="button"
              aria-label={`Close ${typeof title === 'string' ? title : 'dialog'}`}
              disabled={closeDisabled || busy}
              onClick={onClose}
              className={`absolute top-3 right-3 inline-flex size-10 shrink-0 items-center justify-center rounded-lg outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[var(--color-focus-ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--color-card-bg)] disabled:cursor-not-allowed disabled:opacity-50 ${closeColorClass}`}
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>}
          </div>
        )}

        {/* Content */}
        {(message !== undefined || children !== undefined) && (
          <div className={`min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4 sm:px-6 ${bodyClassName}`.trim()}>
            {message !== undefined && (
              <div id={descriptionId} className="text-body text-[var(--color-text-secondary)]">
                {message}
              </div>
            )}
            {children}
          </div>
        )}

        {/* Footer */}
        {(footer !== undefined || onConfirm) && (
          <div className="shrink-0 border-t border-[var(--color-divider)] px-4 py-4 sm:px-6">
            {footer !== undefined ? (
              <div className="modal-footer-actions flex flex-col-reverse gap-2 md:flex-row md:justify-end">
                {footer}
              </div>
            ) : (
              <div className="modal-footer-actions flex flex-col-reverse justify-end gap-2 md:flex-row">
                <Button
                  variant="secondary"
                  onClick={onClose}
                  disabled={busy}
                >
                  {cancelLabel}
                </Button>
                {onConfirm && (
                  <Button
                    variant={confirmVariant}
                    onClick={handleConfirm}
                    disabled={confirmDisabled || busy}
                    loading={busy}
                  >
                    {confirmLabel}
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  ), document.body);
};

export default Modal;
