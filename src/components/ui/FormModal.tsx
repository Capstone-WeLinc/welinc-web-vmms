import { useId, type FormEvent, type ReactNode } from 'react';
import Button from './Button';
import Modal, { type ModalProps } from './Modal';

export interface FormModalProps extends Omit<ModalProps, 'children' | 'footer' | 'onConfirm'> {
  children: ReactNode;
  submitLabel: string;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void | Promise<void>;
  submitDisabled?: boolean;
}

/** Accessible, reusable form shell for modal workflows. */
export default function FormModal({
  children,
  submitLabel,
  onSubmit,
  submitDisabled = false,
  onClose,
  cancelLabel = 'Cancel',
  busy = false,
  isOpen,
  ...modalProps
}: FormModalProps) {
  const formId = useId();

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void onSubmit(event);
  };

  return (
    <Modal
      {...modalProps}
      isOpen={isOpen}
      onClose={onClose}
      busy={busy}
      footer={(
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>
            {cancelLabel}
          </Button>
          <Button
            type="submit"
            form={formId}
            variant={modalProps.confirmVariant ?? 'primary'}
            disabled={submitDisabled || busy}
            loading={busy}
          >
            {submitLabel}
          </Button>
        </div>
      )}
    >
      <form id={formId} onSubmit={handleSubmit} className="space-y-4">
        {children}
      </form>
    </Modal>
  );
}
