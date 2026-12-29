import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Briefcase, Gift, Sparkles, Wallet } from 'lucide-react';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../lib/supabase';
import { NotificationCentre } from './NotificationCentre';
import { UserAvatar } from './UserAvatar';
import '../pages/campus-home.css';

function formatWallet(paise: number): string {
  return `₹${(Number(paise || 0) / 100).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

export function CampusLoggedInBar({ compact = false, embedded = false }: { compact?: boolean; embedded?: boolean }) {
  const { user, profileDisplayName, profileAvatarUrl } = useAuth();
  const [balancePaise, setBalancePaise] = useState(0);
  const [campusName, setCampusName] = useState('Campus');

  const displayName = String(
    profileDisplayName
    || user?.user_metadata?.full_name
    || user?.user_metadata?.name
    || user?.email?.split('@')[0]
    || 'Student',
  );
  const avatarUrl = String(profileAvatarUrl || user?.user_metadata?.avatar_url || user?.user_metadata?.picture || '');

  useEffect(() => {
    if (!supabase || !user?.id) return;
    let active = true;
    void Promise.all([
      supabase.from('echo_wallets').select('balance_paise').eq('user_id', user.id).maybeSingle(),
      supabase.from('account_profile_details').select('campus_name,institution_name').eq('user_id', user.id).maybeSingle(),
    ]).then(([walletRes, profileRes]) => {
      if (!active) return;
      setBalancePaise(Number(walletRes.data?.balance_paise || 0));
      const campus = String(profileRes.data?.campus_name || profileRes.data?.institution_name || '').trim();
      if (campus) setCampusName(campus);
    });
    return () => {
      active = false;
    };
  }, [user?.id]);

  if (!user) return null;

  return (
    <div className={`${embedded ? 'campus-logged-in-embedded' : 'campus-logged-in-bar'}${compact ? ' is-compact' : ''}`}>
      <div className="campus-logged-in-bar-row">
        <Link to="/app" className="campus-brand-chip" aria-label="Open Campus Home">
          <img src="/brand/echo-scribe-logo.jpeg" alt="" />
          <span>
            <b>ECHO SCRIBE</b>
            <small>{campusName}</small>
          </span>
        </Link>
        <div className="campus-logged-in-actions">
          <Link to="/app/wallet" className="campus-wallet-pill" aria-label={`Echo Wallet balance ${formatWallet(balancePaise)}`}>
            <Wallet size={15} aria-hidden="true" />
            <span>{formatWallet(balancePaise)}</span>
          </Link>
          <NotificationCentre />
          <Link to="/app/profile" className="campus-avatar-link" aria-label="Open profile">
            <UserAvatar src={avatarUrl} name={displayName} email={user.email} size="sm" />
          </Link>
        </div>
      </div>
      {!compact && (
        <nav className="campus-shortcut-row" aria-label="Campus shortcuts">
          <Link to="/app/explore"><BookOpen size={15} aria-hidden="true" /> Lab Manuals</Link>
          <Link to="/mentorship"><Sparkles size={15} aria-hidden="true" /> 1:1 Mentorship</Link>
          <Link to="/library/store"><BookOpen size={15} aria-hidden="true" /> Notes &amp; PYQs</Link>
          <Link to="/app/services"><Briefcase size={15} aria-hidden="true" /> Mini-Services</Link>
          <Link to="/app/wallet"><Wallet size={15} aria-hidden="true" /> Echo Wallet</Link>
          <Link to="/app/refer"><Gift size={15} aria-hidden="true" /> Refer &amp; Earn</Link>
        </nav>
      )}
    </div>
  );
}
