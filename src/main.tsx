import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { AuthProvider } from './auth/AuthProvider';
import { ThemeProvider } from './theme/ThemeProvider';
import { RouteErrorBoundary } from './components/RouteErrorBoundary';
import App from './App';
import { consumeDevLandingQuery } from './lib/postLoginLanding';
import './index.css';
import './android-shell.css';
import './student-console.css';
import './web-premium.css';
import './echo-system.css';

consumeDevLandingQuery();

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
