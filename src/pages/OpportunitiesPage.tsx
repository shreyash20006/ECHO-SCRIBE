import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bookmark, BookmarkCheck, Calendar, CheckCircle2, ExternalLink, MapPin, Search, Sparkles } from 'lucide-react';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../lib/supabase';
import { isMissingMentorshipSchemaError } from '../lib/mentorshipCore';

type OpportunityCategory = 'all' | 'internship' | 'hackathon' | 'scholarship' | 'fellowship' | 'workshop' | 'campus_role';

interface OpportunityItem {
  id: string;
  title: string;
  organization: string;
  category: Exclude<OpportunityCategory, 'all'>;
  mode: 'online' | 'campus' | 'hybrid';
  location?: string | null;
  stipend_or_reward?: string | null;
  eligibility?: string | null;
  summary: string;
  apply_url?: string | null;
  deadline_date?: string | null;
  is_verified: boolean;
}

const CATEGORIES: Array<{ id: OpportunityCategory; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'internship', label: 'Internships' },
  { id: 'hackathon', label: 'Hackathons' },
  { id: 'scholarship', label: 'Scholarships' },
  { id: 'fellowship', label: 'Fellowships' },
  { id: 'workshop', label: 'Workshops' },
  { id: 'campus_role', label: 'Campus Roles' },
];

export function OpportunitiesPage() {
  const { user } = useAuth();
  const [items, setItems] = useState<OpportunityItem[]>([]);
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  const [appliedIds, setAppliedIds] = useState<Set<string>>(new Set());
  const [category, setCategory] = useState<OpportunityCategory>('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [modulePending, setModulePending] = useState(false);
  const [notice, setNotice] = useState('');

  const loadData = useCallback(async () => {
    if (!supabase) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('opportunities')
        .select('id,title,organization,category,mode,location,stipend_or_reward,eligibility,summary,apply_url,deadline_date,is_verified')
        .eq('status', 'published')
        .order('deadline_date', { ascending: true, nullsFirst: false });

      if (error) {
        if (isMissingMentorshipSchemaError(error)) {
          setModulePending(true);
          setItems([]);
          return;
        }
        throw error;
      }

      setModulePending(false);
      setItems((data ?? []) as OpportunityItem[]);

      if (user?.id) {
        const [sRes, aRes] = await Promise.all([
          supabase.from('saved_items').select('item_id').eq('user_id', user.id).eq('item_type', 'opportunity'),
          supabase.from('opportunity_applications').select('opportunity_id').eq('user_id', user.id),
        ]);
        if (!sRes.error) setSavedIds(new Set((sRes.data ?? []).map(r => String(r.item_id))));
        if (!aRes.error) setAppliedIds(new Set((aRes.data ?? []).map(r => String(r.opportunity_id))));
      }
    } catch {
      setModulePending(true);
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter(item => {
      if (category !== 'all' && item.category !== category) return false;
      if (!q) return true;
      return `${item.title} ${item.organization} ${item.summary} ${item.location || ''}`.toLowerCase().includes(q);
    });
  }, [items, category, search]);

  const toggleSave = async (item: OpportunityItem) => {
    if (!user || !supabase) {
      setNotice('Sign in to save opportunities to your list.');
      return;
    }
    const already = savedIds.has(item.id);
    if (already) {
      const { error } = await supabase
        .from('saved_items')
        .delete()
        .eq('user_id', user.id)
        .eq('item_type', 'opportunity')
        .eq('item_id', item.id);
      if (!error) {
        setSavedIds(prev => {
          const next = new Set(prev);
          next.delete(item.id);
          return next;
        });
      }
    } else {
      const { error } = await supabase.from('saved_items').insert({
        user_id: user.id,
        item_type: 'opportunity',
        item_id: item.id,
        title: item.title,
        subtitle: item.organization,
        target_url: '/opportunities',
      });
      if (!error) {
        setSavedIds(prev => new Set(prev).add(item.id));
        setNotice(`Saved "${item.title}" to Saved Items.`);
      }
    }
  };

  const trackApplication = async (item: OpportunityItem) => {
    if (!user || !supabase) {
      if (item.apply_url?.startsWith('https://')) {
        window.open(item.apply_url, '_blank', 'noopener,noreferrer');
      } else {
        setNotice('Sign in to apply and track your status.');
      }
      return;
    }
    const { error } = await supabase.from('opportunity_applications').upsert(
      { opportunity_id: item.id, user_id: user.id, status: 'applied', updated_at: new Date().toISOString() },
      { onConflict: 'opportunity_id,user_id' },
    );
    if (!error) {
      setAppliedIds(prev => new Set(prev).add(item.id));
      setNotice(`Marked "${item.title}" as Applied.`);
    }
    if (item.apply_url?.startsWith('https://')) {
      window.open(item.apply_url, '_blank', 'noopener,noreferrer');
    }
  };

  return (
    <div className="min-h-screen bg-[#0A0A0A] text-[#F5F5F0] px-4 sm:px-6 lg:px-8 py-10 max-w-6xl mx-auto flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <span className="inline-flex items-center gap-1.5 self-start px-3 py-1 rounded-full bg-[#263500] border border-[#B6F20D]/35 text-[#D7FF81] text-[11px] font-bold tracking-wider uppercase">
          <Sparkles size={13} /> ECHO OPPORTUNITIES
        </span>
        <h1 className="font-headline text-[30px] sm:text-[42px] font-bold leading-tight m-0">
          Verified Internships, Hackathons &amp; Scholarships.
        </h1>
        <p className="text-[14px] sm:text-[15px] text-[#92978F] max-w-2xl m-0">
          Curated campus &amp; remote opportunities verified by the ECHO SCRIBE team. Bookmark or track your applications in one place.
        </p>
      </div>

      {notice && (
        <div className="px-4 py-3 rounded-[12px] bg-[#171817] border border-[#B6F20D]/40 text-[#D7FF81] text-[13px] flex items-center justify-between gap-3" role="status">
          <span className="min-w-0 flex-1">{notice}</span>
          <button type="button" className="subtle-button whitespace-nowrap shrink-0 !px-3.5" onClick={() => setNotice('')}>Dismiss</button>
        </div>
      )}

      <div className="flex flex-col gap-3">
        <label className="relative flex items-center w-full">
          <Search size={17} className="absolute left-3.5 text-[#B6F20D] pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search roles, hackathons, scholarships…"
            className="w-full min-h-[48px] pl-10 pr-4 bg-[#171817] border border-[#343834] rounded-[12px] text-[#F5F5F0]"
          />
        </label>
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Opportunity categories">
          {CATEGORIES.map(c => (
            <button
              key={c.id}
              type="button"
              role="tab"
              aria-selected={category === c.id}
              onClick={() => setCategory(c.id)}
              className={
                category === c.id
                  ? 'min-h-[40px] px-4 rounded-full bg-[#B6F20D] text-[#141F00] text-[12px] font-bold border border-[#B6F20D] cursor-pointer'
                  : 'min-h-[40px] px-4 rounded-full bg-[#171817] text-[#F5F5F0] text-[12px] font-semibold border border-[#343834] hover:border-[#B6F20D] cursor-pointer'
              }
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="p-8 rounded-[16px] bg-[#171817] border border-[#343834] text-center text-[#92978F]">
          Loading opportunities…
        </div>
      ) : filtered.length === 0 ? (
        <section className="p-6 sm:p-8 rounded-[18px] bg-[#171817] border border-[#343834] flex flex-col gap-4 items-start">
          <h2 className="font-headline text-[22px] font-bold m-0">
            {modulePending ? 'Opportunities Board Launching Soon' : 'No matching opportunities right now'}
          </h2>
          <p className="text-[14px] text-[#92978F] m-0 max-w-xl">
            {modulePending
              ? 'Admin-verified internships, hackathons, scholarships, and campus roles will appear here once enabled on staging.'
              : 'Try another filter, or explore ECHO campus earning roles below.'}
          </p>
          <div className="flex flex-wrap gap-2.5">
            <Link to="/join/writer" className="button button-small">Become a Writer</Link>
            <Link to="/join/delivery-partner" className="subtle-button">Become a Runner</Link>
            <Link to="/ambassador" className="subtle-button">Campus Ambassador</Link>
          </div>
        </section>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map(item => {
            const isSaved = savedIds.has(item.id);
            const isApplied = appliedIds.has(item.id);
            return (
              <article key={item.id} className="p-5 rounded-[16px] bg-[#171817] border border-[#343834] flex flex-col gap-3 min-w-0">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 mb-1.5">
                      <span className="px-2.5 py-0.5 rounded-full bg-[#222522] border border-[#343834] text-[10px] font-bold uppercase text-[#D7FF81]">
                        {item.category.replace('_', ' ')}
                      </span>
                      {item.is_verified && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-[#86EFAC] font-semibold">
                          <CheckCircle2 size={13} /> Verified
                        </span>
                      )}
                    </div>
                    <h2 className="font-headline text-[19px] font-bold text-[#F5F5F0] m-0 break-words">{item.title}</h2>
                    <p className="text-[13px] text-[#92978F] m-0 mt-0.5">{item.organization}</p>
                  </div>
                  <button
                    type="button"
                    aria-label={isSaved ? 'Remove bookmark' : 'Save opportunity'}
                    onClick={() => void toggleSave(item)}
                    className="w-11 h-11 rounded-full bg-[#222522] border border-[#343834] hover:border-[#B6F20D] flex items-center justify-center text-[#B6F20D] shrink-0 cursor-pointer"
                  >
                    {isSaved ? <BookmarkCheck size={18} /> : <Bookmark size={18} />}
                  </button>
                </div>

                <p className="text-[13.5px] text-[#C8CDC4] leading-relaxed m-0 break-words">{item.summary}</p>

                <div className="flex flex-wrap gap-2 text-[12px] text-[#92978F]">
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#222522] border border-[#343834]">
                    <MapPin size={12} className="text-[#B6F20D]" /> {item.location || item.mode.toUpperCase()}
                  </span>
                  {item.stipend_or_reward && (
                    <span className="px-2.5 py-1 rounded-full bg-[#263500] text-[#D7FF81] font-semibold">
                      {item.stipend_or_reward}
                    </span>
                  )}
                  {item.deadline_date && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#222522] border border-[#343834]">
                      <Calendar size={12} className="text-[#B6F20D]" /> Apply by {item.deadline_date}
                    </span>
                  )}
                </div>

                <div className="mt-auto pt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    className={isApplied ? 'subtle-button flex-1' : 'button button-small flex-1'}
                    onClick={() => void trackApplication(item)}
                  >
                    {isApplied ? 'Applied — Open Link' : 'Apply & Track'} <ExternalLink size={14} />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
