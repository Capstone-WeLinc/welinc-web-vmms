import React, { useEffect, useId, useRef } from 'react';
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
  className?: string;
  overlayClassName?: string;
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
  className = '',
  overlayClassName = '',
}) => {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);

  useBodyScrollLock(isOpen);

  useEffect(() => {
    if (!isOpen) return;
    const opener = document.activeElement;
    dialogRef.current?.focus();
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, [isOpen]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const dialog = dialogRef.current;
      if (!dialog || (document.activeElement?.closest('[role=dialog]') !== dialog)) return;
      if (e.defaultPrevented) return;
      if (e.key === 'Tab') {
        const controls = Array.from(dialog.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, [tabindex]'))
          .filter(el => el.tabIndex >= 0 && !el.matches(':disabled') && el.getClientRects().length > 0);
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (!first || (e.shiftKey && [first, dialog].includes(document.activeElement as HTMLElement)) || (!e.shiftKey && document.activeElement === last)) {
          e.preventDefault();
          ((e.shiftKey ? last : first) ?? dialog).focus();
        }
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };

    if (isOpen) {
      document.addEventListener('keydown', handleKeyDown);
      return () => document.removeEventListener('keydown', handleKeyDown);
    }
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const sizeStyles = {
    sm: 'max-w-sm',
    md: 'max-w-md',
    lg: 'max-w-lg',
  };

  return (
    <div
      className={`modal-overlay ${overlayClassName}`.trim()}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      role="presentation"
    >
      <div
        ref={dialogRef}
        className={`modal-content ${sizeStyles[size]} ${className}`.trim()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        tabIndex={-1}
      >
        {/* Header */}
        {title && (
          <div className="shrink-0 border-b border-[var(--color-divider)] px-6 py-4">
            <h2
              id={titleId}
              className="text-lg font-bold text-[var(--color-text-primary)]"
            >
              {title}
            </h2>
          </div>
        )}

        {/* Content */}
        {(message !== undefined || children !== undefined) && (
          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
            {message !== undefined && (
              <p className="text-sm text-[var(--color-text-secondary)]">
                {message}
              </p>
            )}
            {children}
          </div>
        )}

        {/* Footer */}
        {(footer !== undefined || onConfirm) && (
          <div className="shrink-0 border-t border-[var(--color-divider)] px-6 py-4">
            {footer !== undefined ? (
              footer
            ) : (
              <div className="flex gap-3 justify-end">
                <Button
                  variant="secondary"
                  onClick={onClose}
                >
                  {cancelLabel}
                </Button>
                {onConfirm && (
                  <Button
                    variant={confirmVariant}
                    onClick={onConfirm}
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
  );
};

export default Modal;
