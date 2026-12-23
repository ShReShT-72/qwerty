import { AlertTriangle, Home, RotateCw } from 'lucide-react';
import { Component, type ErrorInfo, type ReactNode } from 'react';

const SESSION_STORAGE_KEY = 'ipl_franchise_active_session_v1';

interface AppErrorBoundaryProps {
  children: ReactNode;
  onReturnHome?: () => void;
  onReload?: () => void;
}

interface AppErrorBoundaryState {
  hasError: boolean;
}

function resetStoredRouteToHome(): void {
  try {
    const raw = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (parsed && typeof parsed === 'object') {
      parsed.route = 'HOME';
      window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(parsed));
    }
  } catch {
    // Non-fatal: keep recovery flow safe even if storage is unavailable
  }
}

export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  constructor(props: AppErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): AppErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error('[AppErrorBoundary] Unexpected rendering error:', error.message, errorInfo.componentStack);
  }

  private handleReturnHome = (): void => {
    resetStoredRouteToHome();
    if (this.props.onReturnHome) {
      this.setState({ hasError: false });
      this.props.onReturnHome();
      return;
    }
    this.setState({ hasError: false });
    try {
      window.location.assign('/');
    } catch {
      // Fallback already cleared boundary state
    }
  };

  private handleReload = (): void => {
    if (this.props.onReload) {
      this.props.onReload();
      return;
    }
    try {
      window.location.reload();
    } catch {
      this.setState({ hasError: false });
    }
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        role="alert"
        className="flex min-h-screen items-center justify-center bg-[#050811] px-4 py-12 text-slate-100"
      >
        <div className="w-full max-w-lg rounded-2xl border border-white/10 bg-[#0B111E] p-6 sm:p-8 shadow-2xl">
          <div className="flex items-center gap-3 text-amber-400">
            <AlertTriangle className="h-6 w-6 shrink-0" aria-hidden="true" />
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-wide text-white">
              Something went wrong
            </h1>
          </div>

          <p className="mt-3 text-sm leading-relaxed text-slate-300">
            An unexpected display issue interrupted this screen. Your saved auctions and tournament
            progress on the server are safe.
          </p>

          <p className="mt-2 text-xs text-slate-400">
            Return to the Home screen to continue, or reload the page to try again.
          </p>

          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <button
              type="button"
              onClick={this.handleReturnHome}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-4 py-2.5 text-sm font-bold text-slate-950 transition-colors hover:from-amber-300 hover:to-amber-400 cursor-pointer"
            >
              <Home className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Return Home</span>
            </button>
            <button
              type="button"
              onClick={this.handleReload}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/5 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-white/10 cursor-pointer"
            >
              <RotateCw className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Reload</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}
