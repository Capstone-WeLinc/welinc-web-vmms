import { Component, type ReactNode } from 'react';

export default class PageErrorBoundary extends Component<{ children: ReactNode }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <section role="alert" className="rounded-lg border border-[var(--color-divider)] p-5">
        <h1 className="text-lg font-semibold">This page couldn't load</h1>
        <p className="my-2">Reload to try again, or choose another page from the navigation.</p>
        <button type="button" className="font-semibold underline" onClick={() => window.location.reload()}>
          Reload page
        </button>
      </section>
    );
  }
}
