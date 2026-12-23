import { Check } from 'lucide-react';
import { Link } from 'react-router-dom';
import Button from '../../components/ui/Button';
import Modal from '../../components/ui/Modal';
import { useHelp } from './helpContext';

export function GettingStartedDialog() {
  const help = useHelp();
  if (!help) return null;
  const done = help.steps.filter((step) => help.progress.stepsDone.includes(step.id)).length;

  return (
    <Modal
      isOpen={help.welcomeOpen}
      title="Getting started"
      message={help.intro}
      onClose={help.closeWelcome}
      closeOnOverlay
      size="md"
      footer={<Button onClick={help.dismissWelcome}>Got it</Button>}
      bodyClassName="pb-2"
    >
      <ul className="divide-y divide-[var(--color-divider)]">
        {help.steps.map((step) => {
          const complete = help.progress.stepsDone.includes(step.id);
          return (
            <li key={step.id} className="flex items-center gap-3 py-3">
              <span aria-hidden="true" className={`flex size-5 shrink-0 items-center justify-center rounded-full ${complete ? 'bg-[var(--color-brand-primary)] text-white' : 'border-2 border-[var(--color-border)]'}`}>
                {complete ? <Check className="size-3" strokeWidth={3} /> : null}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-body font-semibold text-[var(--color-text-primary)]">{step.title}{complete && <span className="sr-only"> (done)</span>}</p>
                <p className="text-small text-[var(--color-text-secondary)]">{step.line}</p>
              </div>
              <Link to={step.to} onClick={help.closeWelcome} aria-label={`Open ${step.title}`} className="shrink-0 px-0 text-body font-semibold text-[var(--color-brand-primary)] underline-offset-2 hover:underline">Open</Link>
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-small tabular-nums text-[var(--color-text-secondary)]">{done} of {help.steps.length} done</p>
    </Modal>
  );
}
