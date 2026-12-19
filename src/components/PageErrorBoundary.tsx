import { Component, type ReactNode } from 'react';
import { AlertTriangle, RotateCw } from 'lucide-react';

export default class PageErrorBoundary extends Component<{ children: ReactNode }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <section role="alert" className="rounded-xl border border-[var(--color-brand-danger)]/25 bg-[var(--color-card-bg)] p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--color-brand-danger)]/10 text-[var(--color-brand-danger)]">
            <AlertTriangle aria-hidden="true" size={19} />
          </span>
          <div className="min-w-0">
            <h1 className="text-subheading font-semibold text-[var(--color-text-primary)]">This page couldn’t load</h1>
            <p className="mt-1 text-body text-[var(--color-text-secondary)]">Reload the page to try again, or choose another page from the navigation.</p>
            <button
              type="button"
              className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-lg bg-[var(--color-brand-primary)] px-4 py-2 text-body font-semibold text-white transition hover:bg-[var(--color-brand-dark)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-brand-primary)]/30 focus-visible:ring-offset-2"
              onClick={() => window.location.reload()}
            >
              <RotateCw aria-hidden="true" size={16} />
              Reload page
            </button>
          </div>
        </div>
      </section>
    );
  }
}
