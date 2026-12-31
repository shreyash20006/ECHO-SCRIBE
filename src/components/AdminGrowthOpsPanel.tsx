import { useCallback, useEffect, useState } from 'react';
import { BookOpenCheck, Briefcase, ExternalLink, RefreshCw, Users } from 'lucide-react';
import { supabase } from '../lib/supabase';

interface MiniServiceRow {
  id: string;
  user_id: string;
  service_key: string;
  service_title: string;
  price_paise: number;
  payment_status: string;
  order_status: string;
  target_deadline: string | null;
  reference_url: string | null;
  instructions: string;
  deliverable_url: string | null;
  created_at: string;
}

interface AmbassadorRow {
  id: string;
  user_id: string;
  full_name: string;
  college_name: string;
  city: string;
  course_semester: string;
  whatsapp_or_instagram: string;
  why_join: string | null;
  status: string;
  created_at: string;
}

interface NotesSaleRow {
  id: string;
  user_id: string;
  resource_id: string;
  price_paise: number;
  creator_share_paise: number;
  platform_share_paise: number;
  payment_method: string;
  created_at: string;
}

function formatInr(paise: number): string {
  return `₹${Math.round(Number(paise || 0) / 100).toLocaleString('en-IN')}`;
}

export function AdminGrowthOpsPanel({ onMessage }: { onMessage: (msg: string) => void }) {
  const [tab, setTab] = useState<'services' | 'ambassadors' | 'sales'>('services');
  const [loading, setLoading] = useState(false);
  const [services, setServices] = useState<MiniServiceRow[]>([]);
  const [ambassadors, setAmbassadors] = useState<AmbassadorRow[]>([]);
  const [sales, setSales] = useState<NotesSaleRow[]>([]);
  const [deliverableDrafts, setDeliverableDrafts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState('');

  const loadAll = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    try {
      const [sRes, aRes, pRes] = await Promise.all([
        supabase.from('mini_service_orders').select('*').order('created_at', { ascending: false }).limit(50),
        supabase.from('campus_ambassadors').select('*').order('created_at', { ascending: false }).limit(50),
        supabase.from('library_resource_purchases').select('*').order('created_at', { ascending: false }).limit(50),
      ]);
      if (!sRes.error) setServices((sRes.data ?? []) as MiniServiceRow[]);
      if (!aRes.error) setAmbassadors((aRes.data ?? []) as AmbassadorRow[]);
      if (!pRes.error) setSales((pRes.data ?? []) as NotesSaleRow[]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const updateServiceOrder = async (row: MiniServiceRow, nextStatus: string) => {
    if (!supabase) return;
    setBusyId(row.id);
    try {
      const deliverable = (deliverableDrafts[row.id] ?? row.deliverable_url ?? '').trim() || null;
      const { error } = await supabase
        .from('mini_service_orders')
        .update({
          order_status: nextStatus,
          deliverable_url: deliverable,
          updated_at: new Date().toISOString(),
        })
        .eq('id', row.id);
      if (error) onMessage(`Mini-service update failed: ${error.message}`);
      else {
        onMessage(`Mini-service marked ${nextStatus.replaceAll('_', ' ')}.`);
        if (nextStatus === 'delivered') {
          void supabase.functions.invoke('growth-notify', {
            body: { event: 'mini_service_delivered', order_id: row.id },
          }).catch(() => undefined);
        }
        await loadAll();
      }
    } finally {
      setBusyId('');
    }
  };

  const updateAmbassadorStatus = async (row: AmbassadorRow, status: 'approved' | 'rejected') => {
    if (!supabase) return;
    setBusyId(row.id);
    try {
      const { error } = await supabase
        .from('campus_ambassadors')
        .update({ status, updated_at: new Date().toISOString() })
        .eq('id', row.id);
      if (error) onMessage(`Ambassador update failed: ${error.message}`);
      else {
        onMessage(`Ambassador ${row.full_name} marked ${status}.`);
        void supabase.functions.invoke('growth-notify', {
          body: { event: 'ambassador_status_updated', application_id: row.id, status },
        }).catch(() => undefined);
        await loadAll();
      }
    } finally {
      setBusyId('');
    }
  };

  const totalNotesGross = sales.reduce((sum, s) => sum + Number(s.price_paise || 0), 0);
  const totalCreatorShare = sales.reduce((sum, s) => sum + Number(s.creator_share_paise || 0), 0);
  const totalPlatformShare = sales.reduce((sum, s) => sum + Number(s.platform_share_paise || 0), 0);
  const totalMiniPaid = services
    .filter(s => s.payment_status === 'paid_wallet')
    .reduce((sum, s) => sum + Number(s.price_paise || 0), 0);

  return (
    <section className="dashboard-list flex flex-col gap-4">
      <div className="list-heading">
        <div>
          <span className="eyebrow">GROWTH OPS / REVENUE STREAMS</span>
          <h2>Mini-Services, Ambassadors &amp; Paid Notes</h2>
        </div>
        <button type="button" className="subtle-button" disabled={loading} onClick={() => void loadAll()}>
          <RefreshCw size={15} className={loading ? 'spin' : ''} /> Refresh
        </button>
      </div>

      <div className="mentorship-kpi-grid">
        <div className="mentorship-kpi">
          <small>Mini-Service Orders</small>
          <b>{services.length}</b>
          <span>{formatInr(totalMiniPaid)} wallet paid</span>
        </div>
        <div className="mentorship-kpi">
          <small>Ambassadors</small>
          <b>{ambassadors.length}</b>
          <span>{ambassadors.filter(a => a.status === 'pending').length} pending review</span>
        </div>
        <div className="mentorship-kpi mentorship-kpi--accent">
          <small>Notes Store Sales</small>
          <b>{formatInr(totalNotesGross)}</b>
          <span>{formatInr(totalPlatformShare)} platform · {formatInr(totalCreatorShare)} creator</span>
        </div>
      </div>

      <div className="tab-row" role="tablist">
        <button type="button" className={tab === 'services' ? 'tab active' : 'tab'} onClick={() => setTab('services')}>
          <Briefcase size={15} /> Mini-Services ({services.length})
        </button>
        <button type="button" className={tab === 'ambassadors' ? 'tab active' : 'tab'} onClick={() => setTab('ambassadors')}>
          <Users size={15} /> Ambassadors ({ambassadors.length})
        </button>
        <button type="button" className={tab === 'sales' ? 'tab active' : 'tab'} onClick={() => setTab('sales')}>
          <BookOpenCheck size={15} /> Paid Notes ({sales.length})
        </button>
      </div>

      {tab === 'services' && (
        <div className="mentorship-list">
          {services.map(row => (
            <article key={row.id} className="mentorship-card">
              <div className="mentorship-card-head">
                <div className="mentorship-card-title">
                  <b>{row.service_title}</b>
                  <small>
                    #{row.id.slice(0, 8).toUpperCase()} · {formatInr(row.price_paise)} · {row.payment_status.replaceAll('_', ' ')}
                    {row.target_deadline ? ` · Due ${row.target_deadline}` : ''}
                  </small>
                </div>
                <span className={`mentorship-status-pill ${row.order_status === 'completed' ? 'mentorship-status-pill--live' : 'mentorship-status-pill--draft'}`}>
                  {row.order_status.replaceAll('_', ' ').toUpperCase()}
                </span>
              </div>
              <p className="mentorship-card-desc">{row.instructions}</p>
              {row.reference_url && (
                <a href={row.reference_url} target="_blank" rel="noopener noreferrer" className="mentorship-meta-chip" style={{ width: 'fit-content', textDecoration: 'none' }}>
                  <ExternalLink size={13} /> Reference Link
                </a>
              )}
              <div className="mentorship-meet-row">
                <input
                  type="url"
                  placeholder="Deliverable URL (Drive / PDF / Notion)"
                  value={deliverableDrafts[row.id] ?? row.deliverable_url ?? ''}
                  onChange={e => setDeliverableDrafts(prev => ({ ...prev, [row.id]: e.target.value }))}
                />
                <button
                  type="button"
                  className="subtle-button"
                  disabled={busyId === row.id}
                  onClick={() => void updateServiceOrder(row, 'in_progress')}
                >
                  In Progress
                </button>
                <button
                  type="button"
                  className="button button-small"
                  disabled={busyId === row.id}
                  onClick={() => void updateServiceOrder(row, 'completed')}
                >
                  Mark Completed
                </button>
                <button
                  type="button"
                  className="subtle-button text-[#FCA5A5]"
                  disabled={busyId === row.id}
                  onClick={() => void updateServiceOrder(row, 'cancelled')}
                >
                  Cancel
                </button>
              </div>
            </article>
          ))}
          {services.length === 0 && (
            <div className="mentorship-empty-card">No mini-service orders yet.</div>
          )}
        </div>
      )}

      {tab === 'ambassadors' && (
        <div className="mentorship-list">
          {ambassadors.map(row => (
            <article key={row.id} className="mentorship-card">
              <div className="mentorship-card-head">
                <div className="mentorship-card-title">
                  <b>{row.full_name}</b>
                  <small>{row.college_name} · {row.city} · {row.course_semester}</small>
                </div>
                <span className={`mentorship-status-pill ${row.status === 'approved' ? 'mentorship-status-pill--live' : row.status === 'rejected' ? 'mentorship-status-pill--cancelled' : 'mentorship-status-pill--draft'}`}>
                  {row.status.toUpperCase()}
                </span>
              </div>
              <div className="mentorship-meta-row">
                <span className="mentorship-meta-chip">Contact: <strong>{row.whatsapp_or_instagram}</strong></span>
              </div>
              {row.why_join && <p className="mentorship-card-desc">{row.why_join}</p>}
              <div className="mentorship-card-actions">
                {row.status !== 'approved' && (
                  <button type="button" className="button button-small" disabled={busyId === row.id} onClick={() => void updateAmbassadorStatus(row, 'approved')}>
                    Approve
                  </button>
                )}
                {row.status !== 'rejected' && (
                  <button type="button" className="subtle-button text-[#FCA5A5]" disabled={busyId === row.id} onClick={() => void updateAmbassadorStatus(row, 'rejected')}>
                    Reject
                  </button>
                )}
              </div>
            </article>
          ))}
          {ambassadors.length === 0 && (
            <div className="mentorship-empty-card">No campus ambassador applications yet.</div>
          )}
        </div>
      )}

      {tab === 'sales' && (
        <div className="mentorship-list">
          {sales.map(row => (
            <article key={row.id} className="mentorship-card">
              <div className="mentorship-card-head">
                <div className="mentorship-card-title">
                  <b>Purchase #{row.id.slice(0, 8).toUpperCase()}</b>
                  <small>
                    Resource {row.resource_id.slice(0, 8)} · {new Date(row.created_at).toLocaleDateString('en-IN')} · {row.payment_method}
                  </small>
                </div>
                <span className="mentorship-slot-price-pill">{formatInr(row.price_paise)}</span>
              </div>
              <div className="mentorship-meta-row">
                <span className="mentorship-meta-chip">Creator (70%): <strong>{formatInr(row.creator_share_paise)}</strong></span>
                <span className="mentorship-meta-chip">Platform (30%): <strong>{formatInr(row.platform_share_paise)}</strong></span>
              </div>
            </article>
          ))}
          {sales.length === 0 && (
            <div className="mentorship-empty-card">No paid note sales recorded yet.</div>
          )}
        </div>
      )}
    </section>
  );
}
