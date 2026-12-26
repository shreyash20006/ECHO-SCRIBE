import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Calculator,
  FileText,
  Lock,
  Presentation,
  ShieldCheck,
  Sparkles,
  Tag,
  Truck,
  Zap,
} from 'lucide-react';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../lib/supabase';
import { StudentConsoleShell } from '../components/StudentConsoleShell';

interface LiveRates {
  textPerPage: number;
  diagramPerPage: number;
  rushMinPct: number;
  rushMaxPct: number;
  deliveryFee: number;
  advancePct: number;
  loading: boolean;
}

const DEFAULT_RATES: LiveRates = {
  textPerPage: 5,
  diagramPerPage: 10,
  rushMinPct: 25,
  rushMaxPct: 35,
  deliveryFee: 30,
  advancePct: 30,
  loading: true,
};

function formatInr(amount: number): string {
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

export function PricingRatesContent() {
  const [rates, setRates] = useState<LiveRates>(DEFAULT_RATES);
  const [textPages, setTextPages] = useState(40);
  const [diagramPages, setDiagramPages] = useState(10);
  const [isRush, setIsRush] = useState(false);
  const [pptSlides, setPptSlides] = useState(0);
  const [pptTier, setPptTier] = useState<'standard' | 'premium'>('standard');
  const [applyPromo, setApplyPromo] = useState(true);

  useEffect(() => {
    let active = true;
    if (!supabase) {
      setRates(r => ({ ...r, loading: false }));
      return;
    }
    void Promise.all([
      supabase.from('pricing_rules').select('rule_key,amount_per_page,min_percent,max_percent,active').eq('active', true),
      supabase.from('marketplace_finance_settings').select('runner_fee_paise,advance_percent').eq('id', true).maybeSingle(),
    ]).then(([rulesRes, settingsRes]) => {
      if (!active) return;
      const next: LiveRates = { ...DEFAULT_RATES, loading: false };
      for (const row of (rulesRes.data ?? []) as any[]) {
        if (row.rule_key === 'text_page' && row.amount_per_page != null) next.textPerPage = Number(row.amount_per_page);
        if (row.rule_key === 'diagram_page' && row.amount_per_page != null) next.diagramPerPage = Number(row.amount_per_page);
        if (row.rule_key === 'rush') {
          if (row.min_percent != null) next.rushMinPct = Number(row.min_percent);
          if (row.max_percent != null) next.rushMaxPct = Number(row.max_percent);
        }
      }
      if (settingsRes.data) {
        if (settingsRes.data.runner_fee_paise != null) next.deliveryFee = Math.round(Number(settingsRes.data.runner_fee_paise) / 100);
        if (settingsRes.data.advance_percent != null) next.advancePct = Number(settingsRes.data.advance_percent);
      }
      setRates(next);
    }).catch(() => {
      if (active) setRates(r => ({ ...r, loading: false }));
    });
    return () => { active = false; };
  }, []);

  const calc = useMemo(() => {
    const manualSub = textPages * rates.textPerPage + diagramPages * rates.diagramPerPage;
    const rushExtra = isRush ? Math.round(manualSub * (rates.rushMinPct / 100)) : 0;
    const pptRate = pptTier === 'premium' ? 40 : 25;
    const pptSub = pptSlides * pptRate;
    const hasPhysical = textPages + diagramPages > 0;
    const delivery = hasPhysical ? rates.deliveryFee : 0;
    const subtotal = manualSub + rushExtra + pptSub + delivery;
    const promoEligible = subtotal >= 299;
    const promoDiscount = applyPromo && promoEligible ? Math.min(50, Math.round(subtotal * 0.1)) : 0;
    const finalTotal = Math.max(0, subtotal - promoDiscount);
    const advanceDue = Math.round(finalTotal * (rates.advancePct / 100));
    return { manualSub, rushExtra, pptSub, pptRate, delivery, subtotal, promoEligible, promoDiscount, finalTotal, advanceDue };
  }, [textPages, diagramPages, isRush, pptSlides, pptTier, applyPromo, rates]);

  return (
    <div className="max-w-6xl w-full flex flex-col gap-6">
      {/* Live Rate Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <div className="p-5 rounded-[18px] bg-[#171817] border border-[#343834] flex flex-col gap-2">
          <div className="inline-flex items-center gap-2 text-[#B6F20D] text-[11px] font-bold uppercase tracking-wider">
            <FileText size={15} /> Standard Text Page
          </div>
          <div className="font-headline text-[32px] font-bold text-[#F5F5F0] leading-none">
            {formatInr(rates.textPerPage)}<span className="text-[14px] text-[#92978F] font-medium"> / page</span>
          </div>
          <p className="text-[12.5px] text-[#92978F] m-0">A4 ruled / unruled neat formatting · 3–5 days standard turnaround.</p>
        </div>

        <div className="p-5 rounded-[18px] bg-[#171817] border border-[#343834] flex flex-col gap-2">
          <div className="inline-flex items-center gap-2 text-[#B6F20D] text-[11px] font-bold uppercase tracking-wider">
            <Sparkles size={15} /> Diagram / Practical Page
          </div>
          <div className="font-headline text-[32px] font-bold text-[#F5F5F0] leading-none">
            {formatInr(rates.diagramPerPage)}<span className="text-[14px] text-[#92978F] font-medium"> / page</span>
          </div>
          <p className="text-[12.5px] text-[#92978F] m-0">Scientific figures, anatomical sketches, graphs &amp; lab records.</p>
        </div>

        <div className="p-5 rounded-[18px] bg-[#171817] border border-[#343834] flex flex-col gap-2">
          <div className="inline-flex items-center gap-2 text-[#B6F20D] text-[11px] font-bold uppercase tracking-wider">
            <Zap size={15} /> Express / Rush
          </div>
          <div className="font-headline text-[32px] font-bold text-[#F5F5F0] leading-none">
            +{rates.rushMinPct}–{rates.rushMaxPct}%
          </div>
          <p className="text-[12.5px] text-[#92978F] m-0">Priority 24–48 hour coordination before tight submission deadlines.</p>
        </div>

        <div className="p-5 rounded-[18px] bg-[#171817] border border-[#343834] flex flex-col gap-2">
          <div className="inline-flex items-center gap-2 text-[#B6F20D] text-[11px] font-bold uppercase tracking-wider">
            <Presentation size={15} /> PPT Presentation
          </div>
          <div className="font-headline text-[32px] font-bold text-[#F5F5F0] leading-none">
            ₹25–₹40<span className="text-[14px] text-[#92978F] font-medium"> / slide</span>
          </div>
          <p className="text-[12.5px] text-[#92978F] m-0">Standard ₹25/slide · Premium (design + speaker notes) ₹40/slide. ₹0 delivery!</p>
        </div>

        <div className="p-5 rounded-[18px] bg-[#171817] border border-[#343834] flex flex-col gap-2">
          <div className="inline-flex items-center gap-2 text-[#B6F20D] text-[11px] font-bold uppercase tracking-wider">
            <Truck size={15} /> Campus Pickup &amp; Drop
          </div>
          <div className="font-headline text-[32px] font-bold text-[#F5F5F0] leading-none">
            {formatInr(rates.deliveryFee)}<span className="text-[14px] text-[#92978F] font-medium"> / order</span>
          </div>
          <p className="text-[12.5px] text-[#92978F] m-0">Verified student runner with QR/OTP handover inside safe campus zones.</p>
        </div>

        <div className="p-5 rounded-[18px] bg-[#263500] border border-[#B6F20D]/40 flex flex-col gap-2">
          <div className="inline-flex items-center gap-2 text-[#B6F20D] text-[11px] font-bold uppercase tracking-wider">
            <Tag size={15} /> Live Offer · ECHO10
          </div>
          <div className="font-headline text-[32px] font-bold text-[#F5F5F0] leading-none">
            10% OFF<span className="text-[14px] text-[#D7FF81] font-medium"> up to ₹50</span>
          </div>
          <p className="text-[12.5px] text-[#D7FF81] m-0">Valid once per student on prepaid orders ₹299+ till 31 Jan 2027.</p>
        </div>
      </div>

      {/* Interactive Calculator */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-7 p-6 rounded-[20px] bg-[#171817] border border-[#343834] flex flex-col gap-5">
          <div className="flex items-center gap-2.5">
            <Calculator size={18} className="text-[#B6F20D]" />
            <h2 className="font-headline text-[20px] font-bold text-[#F5F5F0] m-0">Instant Estimate Calculator</h2>
          </div>

          <label className="flex flex-col gap-2 text-[13px] font-semibold text-[#F5F5F0]">
            <span className="flex justify-between">
              <span>Standard Text Pages ({formatInr(rates.textPerPage)}/p)</span>
              <span className="text-[#B6F20D]">{textPages} pages</span>
            </span>
            <input type="range" min={0} max={150} step={5} value={textPages} onChange={e => setTextPages(Number(e.target.value))} className="accent-[#B6F20D]" />
          </label>

          <label className="flex flex-col gap-2 text-[13px] font-semibold text-[#F5F5F0]">
            <span className="flex justify-between">
              <span>Diagram / Practical Pages ({formatInr(rates.diagramPerPage)}/p)</span>
              <span className="text-[#B6F20D]">{diagramPages} pages</span>
            </span>
            <input type="range" min={0} max={60} step={2} value={diagramPages} onChange={e => setDiagramPages(Number(e.target.value))} className="accent-[#B6F20D]" />
          </label>

          <label className="flex flex-col gap-2 text-[13px] font-semibold text-[#F5F5F0]">
            <span className="flex justify-between">
              <span>PPT Presentation Slides (₹{calc.pptRate}/slide)</span>
              <span className="text-[#B6F20D]">{pptSlides} slides</span>
            </span>
            <input type="range" min={0} max={30} step={1} value={pptSlides} onChange={e => setPptSlides(Number(e.target.value))} className="accent-[#B6F20D]" />
          </label>

          {pptSlides > 0 && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setPptTier('standard')}
                className={`px-3.5 py-2 rounded-full text-[12px] font-semibold border cursor-pointer ${pptTier === 'standard' ? 'bg-[#B6F20D] text-[#0A0A0A] border-[#B6F20D]' : 'bg-[#222522] text-[#F5F5F0] border-[#343834]'}`}
              >
                Standard PPT (₹25/slide)
              </button>
              <button
                type="button"
                onClick={() => setPptTier('premium')}
                className={`px-3.5 py-2 rounded-full text-[12px] font-semibold border cursor-pointer ${pptTier === 'premium' ? 'bg-[#B6F20D] text-[#0A0A0A] border-[#B6F20D]' : 'bg-[#222522] text-[#F5F5F0] border-[#343834]'}`}
              >
                Premium PPT + Script (₹40/slide)
              </button>
            </div>
          )}

          <div className="flex flex-wrap gap-4 pt-1">
            <label className="inline-flex items-center gap-2 text-[13px] text-[#F5F5F0] cursor-pointer">
              <input type="checkbox" checked={isRush} onChange={e => setIsRush(e.target.checked)} className="accent-[#B6F20D] w-4 h-4" />
              Express / 24–48h Rush (+{rates.rushMinPct}%)
            </label>
            <label className="inline-flex items-center gap-2 text-[13px] text-[#F5F5F0] cursor-pointer">
              <input type="checkbox" checked={applyPromo} onChange={e => setApplyPromo(e.target.checked)} className="accent-[#B6F20D] w-4 h-4" />
              Apply ECHO10 (min ₹299)
            </label>
          </div>
        </div>

        <aside className="lg:col-span-5 p-6 rounded-[20px] bg-[#171817] border border-[#343834] flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h3 className="font-headline text-[18px] font-bold text-[#F5F5F0] m-0">Estimated Breakdown</h3>
            <span className="text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-[#263500] text-[#B6F20D] border border-[#B6F20D]/30">
              {rates.loading ? 'Syncing…' : 'Live Rates'}
            </span>
          </div>
          <div className="flex flex-col gap-2 text-[13px] pt-1">
            <div className="flex justify-between"><span className="text-[#92978F]">Manual writing</span><span className="text-[#F5F5F0]">{formatInr(calc.manualSub)}</span></div>
            {calc.rushExtra > 0 && <div className="flex justify-between"><span className="text-[#92978F]">Rush surcharge</span><span className="text-[#F5F5F0]">+{formatInr(calc.rushExtra)}</span></div>}
            {calc.pptSub > 0 && <div className="flex justify-between"><span className="text-[#92978F]">PPT deck ({pptSlides} slides)</span><span className="text-[#F5F5F0]">{formatInr(calc.pptSub)}</span></div>}
            <div className="flex justify-between"><span className="text-[#92978F]">Campus delivery</span><span className="text-[#F5F5F0]">{formatInr(calc.delivery)}</span></div>
            {calc.promoDiscount > 0 && <div className="flex justify-between text-[#86EFAC]"><span>ECHO10 discount</span><span>-{formatInr(calc.promoDiscount)}</span></div>}
            {applyPromo && !calc.promoEligible && calc.subtotal > 0 && (
              <p className="text-[11.5px] text-[#FCD34D] m-0">Add {formatInr(299 - calc.subtotal)} more to unlock ECHO10!</p>
            )}
          </div>
          <div className="h-px bg-[#343834] my-1" />
          <div className="flex justify-between items-baseline">
            <span className="font-headline text-[16px] font-bold text-[#F5F5F0]">Estimated Total</span>
            <span className="font-headline text-[28px] font-bold text-[#B6F20D]">{formatInr(calc.finalTotal)}</span>
          </div>
          <div className="flex justify-between text-[12px] text-[#92978F]">
            <span>{rates.advancePct}% Cashfree Advance to start</span>
            <span className="text-[#F5F5F0] font-semibold">{formatInr(calc.advanceDue)}</span>
          </div>
          <Link to="/app/orders/new" className="button w-full mt-2" style={{ justifyContent: 'center' }}>
            Create Order Request <ArrowRight size={16} />
          </Link>
          <p className="text-[11px] text-[#92978F] m-0 inline-flex items-center gap-1.5">
            <ShieldCheck size={14} className="text-[#B6F20D] shrink-0" />
            Final quote is always confirmed before work begins.
          </p>
        </aside>
      </div>

      {/* Mentorship Pricing Ladder */}
      <div className="p-6 rounded-[20px] bg-[#171817] border border-[#343834] flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-headline text-[20px] font-bold text-[#F5F5F0] m-0">Mentorship &amp; Sessions Pricing</h3>
            <p className="text-[12.5px] text-[#92978F] m-0 mt-1">Server-gated Google Meet links unlock automatically after Cashfree payment.</p>
          </div>
          <Link to="/app/mentorship" className="subtle-button">View Live Sessions <ArrowRight size={14} /></Link>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="p-4 rounded-[14px] bg-[#222522] border border-[#343834]">
            <div className="text-[11px] font-bold uppercase text-[#B6F20D]">Open Talk</div>
            <div className="font-headline text-[24px] font-bold text-[#F5F5F0] my-1">Free – ₹29</div>
            <p className="text-[12px] text-[#92978F] m-0">Intro exam &amp; campus sessions (GPAT / GATE / Placements).</p>
          </div>
          <div className="p-4 rounded-[14px] bg-[#222522] border border-[#343834]">
            <div className="text-[11px] font-bold uppercase text-[#B6F20D]">Focused Bootcamp</div>
            <div className="font-headline text-[24px] font-bold text-[#F5F5F0] my-1">₹99 – ₹149</div>
            <p className="text-[12px] text-[#92978F] m-0">60–90 min interactive workshop, notes &amp; live Q&amp;A.</p>
          </div>
          <div className="p-4 rounded-[14px] bg-[#222522] border border-[#343834]">
            <div className="text-[11px] font-bold uppercase text-[#B6F20D]">1:1 Career Call</div>
            <div className="font-headline text-[24px] font-bold text-[#F5F5F0] my-1">₹299 – ₹499</div>
            <p className="text-[12px] text-[#92978F] m-0">Personal resume review, mock interview &amp; study roadmap.</p>
          </div>
        </div>
      </div>
    </div>
  );
}

export function PricingLockedGate() {
  return (
    <div className="max-w-2xl mx-auto p-8 rounded-[24px] bg-[#171817] border border-[#343834] text-center flex flex-col items-center gap-4">
      <span className="w-14 h-14 rounded-2xl bg-[#263500] border border-[#B6F20D]/40 text-[#B6F20D] flex items-center justify-center">
        <Lock size={24} />
      </span>
      <h2 className="font-headline text-[26px] sm:text-[32px] font-bold text-[#F5F5F0] m-0">
        Sign in to unlock <span className="text-[#B6F20D]">Live Pricing.</span>
      </h2>
      <p className="text-[14px] text-[#92978F] m-0 max-w-md leading-relaxed">
        Detailed per-page manual rates, PPT deck pricing, campus delivery charges, mentorship fees, our instant cost calculator, and the live <strong className="text-[#F5F5F0]">ECHO10</strong> discount are available to verified ECHO SCRIBE members.
      </p>
      <div className="flex flex-wrap items-center justify-center gap-3 mt-2">
        <Link to="/login?next=/app/pricing" className="button">
          Sign in to View Pricing <ArrowRight size={16} />
        </Link>
        <Link to="/login?mode=signup&next=/app/pricing" className="subtle-button">
          Create Free Account
        </Link>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2 pt-3 border-t border-[#343834] w-full text-[12px] text-[#92978F]">
        <img src="/brand/cashfree-logo.png" alt="Cashfree Payments" className="h-[16px] w-auto object-contain bg-[#F5F5F0] px-1.5 py-0.5 rounded" />
        <span>Transparent quotes before work starts · Zero hidden charges</span>
      </div>
    </div>
  );
}

export function PricingRatesPage() {
  const { user } = useAuth();
  if (!user) {
    return (
      <div className="section-wrap page-frame">
        <PricingLockedGate />
      </div>
    );
  }
  return (
    <StudentConsoleShell
      title="Live Pricing & Calculator"
      subtitle="Transparent rates synced from ECHO SCRIBE · Manuals, PPTs, delivery & mentorship"
    >
      <PricingRatesContent />
    </StudentConsoleShell>
  );
}
