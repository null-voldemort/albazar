import {Component, type ErrorInfo, type ReactNode} from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  failed: boolean;
}

/**
 * Last-resort boundary so a render error (or a lazy chunk that no longer exists after a
 * deployment) shows a recoverable screen instead of a blank page. It sits above the
 * providers, so it intentionally uses no context and shows both supported languages.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = {failed: false};

  static getDerivedStateFromError(): ErrorBoundaryState {
    return {failed: true};
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[UI Error]', error, info.componentStack);
  }

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="min-h-screen flex items-center justify-center bg-surface px-4 text-center">
        <div className="max-w-md space-y-3">
          <h1 className="text-2xl font-bold text-heading">Something went wrong</h1>
          <p className="text-sm text-muted">
            An unexpected error occurred. Reloading the page usually fixes it.
          </p>
          <p className="text-sm text-muted">কিছু একটা সমস্যা হয়েছে। পেজটি রিলোড করুন।</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="h-10 rounded-btn bg-primary px-5 text-sm font-semibold text-primary-contrast"
          >
            Reload / রিলোড
          </button>
        </div>
      </div>
    );
  }
}
