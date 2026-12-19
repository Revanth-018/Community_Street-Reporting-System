import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
  operation: string | null;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    message: '',
    operation: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    let message = error.message || 'An unexpected application error occurred.';
    let operation: string | null = null;
    try {
      const parsed = JSON.parse(error.message) as { error?: string; operationType?: string };
      if (parsed && typeof parsed.error === 'string') {
        message = parsed.error;
        operation = parsed.operationType ?? null;
      }
    } catch {
      // keep raw message
    }
    return { hasError: true, message, operation };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('StreetLedger boundary caught error:', error, info);
  }

  private handleReload = (): void => {
    this.setState({ hasError: false, message: '', operation: null });
    window.location.reload();
  };

  public render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex items-center gap-3 text-red-700 mb-3">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h1 className="text-lg font-semibold text-slate-900">Unable to load view</h1>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed mb-4">
              {this.state.message}
            </p>
            {this.state.operation && (
              <p className="text-xs font-mono text-slate-500 mb-5">
                Operation: {this.state.operation}
              </p>
            )}
            <button
              type="button"
              onClick={this.handleReload}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              Reload workspace
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
