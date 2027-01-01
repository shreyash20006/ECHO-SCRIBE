import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { AnimatePresence } from 'framer-motion';
import { BarChart3, BookMarked, Home, Sparkles } from 'lucide-react';
import { readLibraryPrefs } from './libraryPrefs';
import './library-mobile.css';

const NAV = [
  { to: '/library/home', label: 'Home', icon: Home },
  { to: '/library/my-library', label: 'My Library', icon: BookMarked },
  { to: '/library/insights', label: 'Insights', icon: BarChart3 },
  { to: '/library/store', label: 'Store', icon: Sparkles },
];

export function LibraryShell() {
  const location = useLocation();
  const prefs = readLibraryPrefs();
  const onboarding = location.pathname === '/library'
    || location.pathname === '/library/onboarding'
    || (!prefs && location.pathname !== '/library/store');

  return (
    <div className="echo-library-app">
      <div className={`echo-library-shell${onboarding ? ' is-onboarding' : ''}`}>
        <AnimatePresence mode="wait">
          <Outlet />
        </AnimatePresence>
      </div>
      {!onboarding && (
        <nav className="echo-library-nav" aria-label="Library">
          {NAV.map(item => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) => (isActive ? 'is-active' : undefined)}
              >
                <Icon size={18} aria-hidden="true" />
                {item.label}
              </NavLink>
            );
          })}
        </nav>
      )}
    </div>
  );
}
