import 'reflect-metadata';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {ErrorBoundary} from './components/ErrorBoundary';
import {AuthProvider} from './contexts/AuthContext';
import './index.css';

if (typeof window !== 'undefined') {
  const win = window as unknown as {process?: {argv?: unknown}};
  if (win.process && !Array.isArray(win.process.argv)) {
    try {
      win.process.argv = [];
    } catch {
      try {
        Object.defineProperty(win.process, 'argv', {
          value: [],
          writable: true,
          configurable: true,
        });
      } catch {
        try {
          win.process = {...win.process, argv: []};
        } catch {
          // Ignore non-configurable host process object
        }
      }
    }
  }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  (window as unknown as {__PRISTINE_STANDALONE_HTML__?: string}).__PRISTINE_STANDALONE_HTML__ =
    '<!doctype html>\n' + document.documentElement.outerHTML;
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <AuthProvider>
      <App />
    </AuthProvider>
  </ErrorBoundary>,
);
