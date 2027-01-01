import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { AuthProvider } from './auth/AuthProvider';
import { ThemeProvider } from './theme/ThemeProvider';
import { RouteErrorBoundary, triggerChunkRecoveryReload } from './components/RouteErrorBoundary';
import App from './App';
import './index.css';
import './android-shell.css';
import './student-console.css';
import './web-premium.css';
import './theme/light-redesign.css';

// Clean up any cache-busting query param added after a deploy-chunk reload
if (typeof window !== 'undefined' && window.location.search.includes('_echo_r=')) {
  const cleanUrl = new URL(window.location.href);
  cleanUrl.searchParams.delete('_echo_r');
  window.history.replaceState({}, '', `${cleanUrl.pathname}${cleanUrl.search}${cleanUrl.hash}`);
}

// Vite's official hook for stale dynamic import chunks after a fresh Vercel deployment
window.addEventListener('vite:preloadError', event => {
  event.preventDefault();
  triggerChunkRecoveryReload(false);
});

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ThemeProvider>
      <BrowserRouter>
        <AuthProvider>
          <RouteErrorBoundary>
            <App />
          </RouteErrorBoundary>
        </AuthProvider>
      </BrowserRouter>
    </ThemeProvider>
  </React.StrictMode>,
);
