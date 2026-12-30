import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Bookmark, Trash2 } from 'lucide-react';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../lib/supabase';
import { isMissingMentorshipSchemaError } from '../lib/mentorshipCore';
import { StudentConsoleShell } from '../components/StudentConsoleShell';
import { signOut } from '../components/SiteLayout';

interface SavedRow {
  id: string;
  item_type: 'subject' | 'library_resource' | 'mentor' | 'opportunity';
  item_id: string;
  title: string;
  subtitle: string | null;
  target_url: string;
  created_at: string;
}

export function SavedItemsPage() {
  const { user } = useAuth();
  const nav = useNavigate();
  const [items, setItems] = useState<SavedRow[]>([]);
  const [filter, setFilter] = useState<'all' | SavedRow['item_type']>('all');
  const [loading, setLoading] = useState(true);
  const [modulePending, setModulePending] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const loadSaved = useCallback(async () => {
    if (!supabase || !user?.id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('saved_items')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false });
      if (error) {
        if (isMissingMentorshipSchemaError(error)) {
          setModulePending(true);
          setItems([]);
          return;
        }
        throw error;
      }
      setModulePending(false);
      setItems((data ?? []) as SavedRow[]);
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    void loadSaved();
  }, [loadSaved]);

  const removeSaved = async (id: string) => {
    if (!supabase || !user?.id) return;
    const { error } = await supabase.from('saved_items').delete().eq('id', id).eq('user_id', user.id);
    if (!error) setItems(prev => prev.filter(row => row.id !== id));
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut(nav);
    } finally {
      setSigningOut(false);
    }
  };

  const visible = filter === 'all' ? items : items.filter(i => i.item_type === filter);

  return (
    <StudentConsoleShell
      title="Saved Items"
      subtitle="Your bookmarked manuals, notes, mentors & opportunities"
      onSignOut={() => void handleSignOut()}
      signingOut={signingOut}
    >
      <div className="flex flex-wrap gap-2">
        {(['all', 'subject', 'library_resource', 'mentor', 'opportunity'] as const).map(f => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={
              filter === f
                ? 'min-h-[40px] px-4 rounded-full bg-[#B6F20D] text-[#141F00] text-[12px] font-bold border border-[#B6F20D] cursor-pointer uppercase'
                : 'min-h-[40px] px-4 rounded-full bg-[#171817] text-[#F5F5F0] text-[12px] font-semibold border border-[#343834] cursor-pointer uppercase'
            }
          >
            {f.replace('_', ' ')}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="p-6 rounded-[16px] bg-[#171817] border border-[#343834] text-[#92978F]">Loading saved items…</div>
      ) : visible.length === 0 ? (
        <section className="p-6 sm:p-8 rounded-[18px] bg-[#171817] border border-[#343834] flex flex-col gap-3 items-start">
          <Bookmark size={24} className="text-[#B6F20D]" />
          <h2 className="font-headline text-[20px] font-bold m-0">
            {modulePending ? 'Saved Items Coming Online' : 'No saved items yet'}
          </h2>
          <p className="text-[13.5px] text-[#92978F] m-0 max-w-lg">
            {modulePending
              ? 'Unified bookmarks activate once the Phase 3 SQL migration is applied in staging.'
              : 'Bookmark any internship, hackathon, manual subject, mentor, or note to keep it handy here.'}
          </p>
          <div className="flex flex-wrap gap-2">
            <Link to="/opportunities" className="button button-small">Browse Opportunities</Link>
            <Link to="/library/store" className="subtle-button">Notes Store</Link>
          </div>
        </section>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {visible.map(row => (
            <article key={row.id} className="p-4 rounded-[16px] bg-[#171817] border border-[#343834] flex items-start justify-between gap-3 min-w-0">
              <div className="min-w-0 flex-1">
                <span className="px-2 py-0.5 rounded-full bg-[#222522] border border-[#343834] text-[10px] font-bold uppercase text-[#D7FF81]">
                  {row.item_type.replace('_', ' ')}
                </span>
                <h3 className="font-headline text-[16px] font-bold text-[#F5F5F0] m-0 mt-2 break-words">{row.title}</h3>
                {row.subtitle && <p className="text-[12.5px] text-[#92978F] m-0 mt-0.5 break-words">{row.subtitle}</p>}
                <Link to={row.target_url} className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-[#B6F20D] mt-2 no-underline hover:underline">
                  Open <ArrowRight size={13} />
                </Link>
              </div>
              <button
                type="button"
                aria-label="Remove saved item"
                onClick={() => void removeSaved(row.id)}
                className="w-10 h-10 rounded-full bg-[#222522] border border-[#343834] text-[#FCA5A5] flex items-center justify-center shrink-0 cursor-pointer"
              >
                <Trash2 size={15} />
              </button>
            </article>
          ))}
        </div>
      )}
    </StudentConsoleShell>
  );
}
