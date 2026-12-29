import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BookOpenCheck,
  FileCheck2,
  FileText,
  GraduationCap,
  Mic,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../lib/supabase';
import { StudentConsoleShell } from '../components/StudentConsoleShell';

interface ServiceDef {
  key: 'viva_qa_pack' | 'ats_resume_review' | 'project_report_formatting' | 'sop_lor_review' | 'mock_interview_call';
  title: string;
  price: number;
  eta: string;
  summary: string;
  icon: typeof FileText;
}

export const MINI_SERVICES: ServiceDef[] = [
  {
    key: 'viva_qa_pack',
    title: 'Viva Q&A Revision Pack',
    price: 99,
    eta: '24 hrs',
    summary: 'Top 25 expected external viva questions + crisp answers tailored to your lab subject.',
    icon: BookOpenCheck,
  },
  {
    key: 'ats_resume_review',
    title: 'ATS Resume Review & Rewrite',
    price: 149,
    eta: '24–48 hrs',
    summary: 'Keyword optimization, clean LaTeX/PDF layout, and bullet-point upgrades for placements.',
    icon: FileCheck2,
  },
  {
    key: 'project_report_formatting',
    title: 'Project Report Formatting',
    price: 199,
    eta: '48 hrs',
    summary: 'IEEE or college-standard formatting: TOC, page numbers, citations, diagrams & cover page.',
    icon: FileText,
  },
  {
    key: 'sop_lor_review',
    title: 'SOP / LOR Polish',
    price: 299,
    eta: '48–72 hrs',
    summary: 'Structured editing & grammar polish for MS, M.Pharm, M.Tech & fellowship applications.',
    icon: GraduationCap,
  },
  {
    key: 'mock_interview_call',
    title: '1:1 Mock Interview Call',
    price: 399,
    eta: 'Scheduled',
    summary: '45-minute technical + HR mock interview with live feedback & improvement notes.',
    icon: Mic,
  },
];

interface MiniOrder {
  id: string;
  service_title: string;
  price_paise: number;
  payment_status: string;
  order_status: string;
  target_deadline: string | null;
  deliverable_url: string | null;
  created_at: string;
}

function ServicesGrid({ onSelect }: { onSelect?: (s: ServiceDef) => void }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
      {MINI_SERVICES.map(svc => {
        const Icon = svc.icon;
        return (
          <div key={svc.key} className="p-5 rounded-[18px] bg-[#171817] border border-[#343834] flex flex-col justify-between gap-4">
            <div className="flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="w-10 h-10 rounded-[12px] bg-[#263500] border border-[#B6F20D]/40 text-[#B6F20D] flex items-center justify-center">
                  <Icon size={19} />
                </span>
                <span className="text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-[#222522] border border-[#343834] text-[#C8CDC4]">
                  {svc.eta}
                </span>
              </div>
              <h3 className="font-headline text-[19px] font-bold text-[#F5F5F0] m-0">{svc.title}</h3>
              <p className="text-[12.5px] text-[#92978F] m-0 leading-relaxed">{svc.summary}</p>
            </div>

            <div className="flex items-center justify-between gap-3 pt-3 border-t border-[#343834]">
              <strong className="font-headline text-[24px] font-bold text-[#B6F20D]">₹{svc.price}</strong>
              {onSelect ? (
                <button type="button" onClick={() => onSelect(svc)} className="button">
                  Book Now <ArrowRight size={15} />
                </button>
              ) : (
                <Link to="/login?next=/app/services" className="button">
                  Book Now <ArrowRight size={15} />
                </Link>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function MiniServicesPublicPage() {
  return (
    <div className="section-wrap page-frame">
      <div className="eyebrow">ECHO SCRIBE / MINI-SERVICES HUB</div>
      <h1 style={{ fontSize: 'clamp(34px, 5.5vw, 60px)', margin: '12px 0' }}>
        Career &amp; Viva <span>Mini-Services.</span>
      </h1>
      <p className="text-[15px] text-[#92978F] max-w-2xl mb-8">
        Fast, fixed-price academic &amp; placement help delivered digitally — zero delivery fees. Pay instantly using your Echo Wallet!
      </p>
      <ServicesGrid />
    </div>
  );
}

export function MiniServicesPage() {
  const { user } = useAuth();
  const [orders, setOrders] = useState<MiniOrder[]>([]);
  const [walletBalance, setWalletBalance] = useState(0);
  const [selected, setSelected] = useState<ServiceDef | null>(null);
  const [instructions, setInstructions] = useState('');
  const [referenceUrl, setReferenceUrl] = useState('');
  const [deadline, setDeadline] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [errMsg, setErrMsg] = useState('');

  const loadData = useCallback(async () => {
    if (!supabase || !user?.id) return;
    const [oRes, wRes] = await Promise.all([
      supabase.from('mini_service_orders').select('id,service_title,price_paise,payment_status,order_status,target_deadline,deliverable_url,created_at').eq('user_id', user.id).order('created_at', { ascending: false }),
      supabase.from('echo_wallets').select('balance_paise').eq('user_id', user.id).maybeSingle(),
    ]);
    setOrders((oRes.data ?? []) as MiniOrder[]);
    setWalletBalance(Number(wRes.data?.balance_paise || 0));
  }, [user?.id]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const submitOrder = async (payWithWallet: boolean) => {
    if (!supabase || !selected || busy) return;
    if (instructions.trim().length < 10) {
      setErrMsg('Please enter at least 10 characters describing your requirement.');
      return;
    }
    setBusy(true);
    setMsg('');
    setErrMsg('');
    try {
      const { data: orderId, error } = await supabase.rpc('create_mini_service_order', {
        p_service_key: selected.key,
        p_instructions: instructions.trim(),
        p_reference_url: referenceUrl.trim() || null,
        p_target_deadline: deadline.trim() || null,
        p_pay_with_wallet: payWithWallet,
      });
      if (error) {
        setErrMsg(error.message || 'Could not place mini-service request.');
        return;
      }
      if (typeof orderId === 'string' && orderId) {
        void supabase.functions
          .invoke('growth-notify', {
            body: { event: 'mini_service_booked', order_id: orderId },
          })
          .catch(() => undefined);
      }
      setMsg(payWithWallet ? `${selected.title} booked & paid via Echo Wallet! Confirmation emailed to you.` : `${selected.title} request submitted! Confirmation emailed to you.`);
      setSelected(null);
      setInstructions('');
      setReferenceUrl('');
      setDeadline('');
      await loadData();
    } finally {
      setBusy(false);
    }
  };

  return (
    <StudentConsoleShell
      title="Mini-Services Hub"
      subtitle="Resume review, project formatting, viva packs & mock interviews — zero delivery charges"
      headerAction={
        <Link to="/app/wallet" className="subtle-button">
          <Wallet size={15} /> ₹{(walletBalance / 100).toLocaleString('en-IN')}
        </Link>
      }
    >
      <div className="max-w-6xl w-full flex flex-col gap-6">
        {msg && <div className="p-3.5 rounded-[12px] bg-[#143520] border border-[#22C55E]/40 text-[#86EFAC] text-[13px]">{msg}</div>}
        {errMsg && <div className="p-3.5 rounded-[12px] bg-[#3B1214] border border-[#DC2626]/50 text-[#FCA5A5] text-[13px]">{errMsg}</div>}

        <ServicesGrid onSelect={svc => { setSelected(svc); setErrMsg(''); setMsg(''); }} />

        <section className="p-6 rounded-[20px] bg-[#171817] border border-[#343834] flex flex-col gap-3">
          <h3 className="font-headline text-[19px] font-bold text-[#F5F5F0] m-0">My Mini-Service Orders</h3>
          {orders.length === 0 ? (
            <p className="text-[13px] text-[#92978F] m-0">No mini-service requests yet. Pick any service above to get started!</p>
          ) : (
            <div className="flex flex-col gap-2.5">
              {orders.map(o => (
                <div key={o.id} className="p-4 rounded-[14px] bg-[#222522] border border-[#343834] flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <b className="text-[14px] text-[#F5F5F0] block">{o.service_title}</b>
                    <small className="text-[12px] text-[#92978F]">
                      ₹{Math.round(o.price_paise / 100)} · {o.payment_status.replace(/_/g, ' ')} · {new Date(o.created_at).toLocaleDateString('en-IN')}
                      {o.target_deadline ? ` · Due ${o.target_deadline}` : ''}
                    </small>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-1 rounded-full text-[11px] font-bold uppercase bg-[#0A0A0A] border border-[#343834] text-[#B6F20D]">
                      {o.order_status.replace(/_/g, ' ')}
                    </span>
                    {o.deliverable_url && (
                      <a href={o.deliverable_url} target="_blank" rel="noopener noreferrer" className="button">
                        Download <ArrowRight size={14} />
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {selected && (
          <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
            <div className="max-w-lg w-full rounded-[22px] bg-[#171817] border border-[#343834] p-6 flex flex-col gap-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="text-[11px] font-bold uppercase text-[#B6F20D]">₹{selected.price} · {selected.eta}</span>
                  <h3 className="font-headline text-[22px] font-bold text-[#F5F5F0] m-0 mt-0.5">{selected.title}</h3>
                </div>
                <button type="button" onClick={() => setSelected(null)} aria-label="Close" className="w-9 h-9 rounded-[10px] bg-[#222522] border border-[#343834] text-[#F5F5F0] flex items-center justify-center cursor-pointer">
                  <X size={16} />
                </button>
              </div>
              <label className="flex flex-col gap-1.5 text-[12.5px] font-semibold text-[#C8CDC4]">
                <span>Requirements / Subject / Role *</span>
                <textarea rows={3} value={instructions} onChange={e => setInstructions(e.target.value)} placeholder="Describe your exact requirement, branch/subject, target job role, or formatting template…" className="rounded-[10px] bg-[#0A0A0A] border border-[#343834] px-3.5 py-2.5 text-[13.5px] text-[#F5F5F0]" />
              </label>
              <label className="flex flex-col gap-1.5 text-[12.5px] font-semibold text-[#C8CDC4]">
                <span>Google Drive / Docs / GitHub Link (optional)</span>
                <input value={referenceUrl} onChange={e => setReferenceUrl(e.target.value)} placeholder="https://drive.google.com/..." className="rounded-[10px] bg-[#0A0A0A] border border-[#343834] px-3.5 py-2.5 text-[13.5px] text-[#F5F5F0]" />
              </label>
              <label className="flex flex-col gap-1.5 text-[12.5px] font-semibold text-[#C8CDC4]">
                <span>Target Date (optional)</span>
                <input type="date" value={deadline} onChange={e => setDeadline(e.target.value)} className="rounded-[10px] bg-[#0A0A0A] border border-[#343834] px-3.5 py-2.5 text-[13.5px] text-[#F5F5F0]" />
              </label>
              <div className="flex flex-wrap gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={busy || walletBalance < selected.price * 100}
                  onClick={() => void submitOrder(true)}
                  className="button flex-1"
                  style={{ justifyContent: 'center' }}
                >
                  Pay ₹{selected.price} via Wallet
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void submitOrder(false)}
                  className="subtle-button"
                >
                  Request First
                </button>
              </div>
              {walletBalance < selected.price * 100 && (
                <p className="text-[11.5px] text-[#FCD34D] m-0">
                  Wallet balance ₹{(walletBalance / 100).toFixed(0)}. <Link to="/app/wallet" className="text-[#B6F20D] underline">Top up via Cashfree</Link> for instant booking!
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </StudentConsoleShell>
  );
}
