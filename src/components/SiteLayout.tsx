import { useState } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { ArrowUpRight, Menu, X } from 'lucide-react';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../lib/supabase';

export function SiteLayout() {
  const [open, setOpen] = useState(false); const { user } = useAuth();
  const links = [['How it works', '/how-it-works'], ['Pricing', '/pricing'], ['Become a writer', '/join/writer']];
  return <><header className="topbar"><Link to="/" className="wordmark"><span className="brand-mark">E</span><span>ECHO<br/><b>SCRIBE</b></span></Link><nav className={open ? 'nav open' : 'nav'}>{links.map(([label, href]) => <NavLink onClick={() => setOpen(false)} key={href} to={href}>{label}</NavLink>)}<Link className="mobile-only" to="/join/delivery-partner">Delivery partner</Link></nav><div className="top-actions"><Link className="login-link" to={user ? '/app' : '/login'}>{user ? 'My account' : 'Sign in / Sign up'}</Link><Link className="button button-small" to={user ? '/app/orders/new' : '/login'}>Order now <ArrowUpRight size={16}/></Link><button className="menu-toggle" onClick={() => setOpen(!open)} aria-label="Toggle navigation">{open ? <X/> : <Menu/>}</button></div></header><main><Outlet/></main><footer className="footer"><div className="footer-main"><div><Link to="/" className="wordmark footer-wordmark"><span className="brand-mark">E</span><span>ECHO<br/><b>SCRIBE</b></span></Link><p>Student-powered campus services, made simpler.</p></div><div className="footer-links"><Link to="/how-it-works">How it works</Link><Link to="/pricing">Pricing</Link><Link to="/terms">Terms</Link><Link to="/privacy">Privacy</Link></div><div className="footer-join"><span>YOUR NEXT MOVE</span><Link to="/join/writer">Write with us ↗</Link><Link to="/join/delivery-partner">Deliver with us ↗</Link></div></div><div className="footer-bottom"><span>© {new Date().getFullYear()} ECHO SCRIBE</span><div className="credit"><span>Crafted with creativity by</span><img src="/brand/echo-media-team.jpeg" alt="ECHO Media Team"/></div></div></footer></>;
}

export function Protected({ children, admin = false }: { children: React.ReactNode; admin?: boolean }) {
  const { user, roles, loading } = useAuth();const location=useLocation();
  if (loading) return <div className="state-screen">Checking your account…</div>;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname+location.search)}`} replace/>;
  if (admin && !roles.includes('admin')) return <div className="state-screen"><h2>Admin access only</h2><p>This account is not authorised for the admin workspace.</p></div>;
  return <>{children}</>;
}
export async function signOut(navigate: ReturnType<typeof useNavigate>) { if (supabase) await supabase.auth.signOut(); navigate('/'); }
