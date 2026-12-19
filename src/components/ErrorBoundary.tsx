import { Component, ErrorInfo, ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || '應用程式發生未預期的錯誤',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('ErrorBoundary caught error:', error, info);
  }

  handleReload = () => {
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#14161f] p-6 text-[#f3efe7]">
          <div className="max-w-md w-full rounded-xl border border-white/15 bg-[#1b1f2c] p-6 shadow-2xl">
            <h2 className="text-lg font-bold text-amber-300">系統發生異常</h2>
            <p className="mt-2 text-xs leading-relaxed text-[#c9cedb] break-all">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={this.handleReload}
              className="mt-4 rounded-lg border border-amber-300/40 bg-amber-400/20 px-4 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-400/30 cursor-pointer"
            >
              重新載入畫面
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
