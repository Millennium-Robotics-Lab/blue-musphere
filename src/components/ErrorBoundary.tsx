import * as React from 'react';

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('Blue Musphere render error:', error, info);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="flex h-dvh w-screen items-center justify-center bg-[var(--canvas-bg)] p-6 text-[var(--ink)]">
        <div className="panel-surface max-w-md rounded-2xl border border-[var(--border)] p-6 text-center">
          <h1 className="text-base font-semibold">Something went wrong</h1>
          <p className="mt-2 text-xs leading-relaxed text-[var(--ink-secondary)]">
            Blue Musphere encountered an unexpected error while rendering the atlas.
          </p>
          <p className="mt-2 break-words rounded-lg bg-[var(--surface-subtle)] px-3 py-2 font-mono text-[11px] text-[var(--ink-muted)]">
            {this.state.error.message}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-4 inline-flex items-center justify-center rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-medium text-white hover:opacity-90"
          >
            Reload atlas
          </button>
        </div>
      </div>
    );
  }
}
