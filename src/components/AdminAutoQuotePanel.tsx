import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { RefreshCw, ShieldCheck, Sparkles, Zap } from 'lucide-react';
import { supabase } from '../lib/supabase';
import {
  DEFAULT_AUTO_QUOTE_CONFIG,
  calculateAutoQuote,
  validateAutoQuoteConfig,
  type AutoQuoteConfig,
} from '../lib/autoQuoteEngine';

const inr = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

export function AdminAutoQuotePanel({ onMessage }: { onMessage: (msg: string) => void }) {
  const [config, setConfig] = useState<AutoQuoteConfig>(DEFAULT_AUTO_QUOTE_CONFIG);
  const [autoEnabled, setAutoEnabled] = useState(true);
  const [quoteExpiryHours, setQuoteExpiryHours] = useState(48);
  const [schemaPending, setSchemaPending] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [simPages, setSimPages] = useState(10);
  const [simUrgent, setSimUrgent] = useState(false);

  const load = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('marketplace_finance_settings')
        .select('*')
        .eq('id', true)
        .maybeSingle();
      if (error || !data) return;

      const hasNewCols = 'min_net_profit_paise' in data && 'auto_quote_enabled' in data;
      setSchemaPending(!hasNewCols);
      setConfig({
        baseRatePerPagePaise: Number(data.base_rate_per_page_paise ?? DEFAULT_AUTO_QUOTE_CONFIG.baseRatePerPagePaise),
        minOrderSubtotalPaise: Number(data.min_order_subtotal_paise ?? DEFAULT_AUTO_QUOTE_CONFIG.minOrderSubtotalPaise),
        platformCommissionBps: Number(data.platform_commission_bps ?? DEFAULT_AUTO_QUOTE_CONFIG.platformCommissionBps),
        pgFeeBps: Number(data.pg_fee_bps ?? DEFAULT_AUTO_QUOTE_CONFIG.pgFeeBps),
        runnerFeePaise: Number(data.runner_fee_paise ?? DEFAULT_AUTO_QUOTE_CONFIG.runnerFeePaise),
        minNetProfitPaise: Number(data.min_net_profit_paise ?? DEFAULT_AUTO_QUOTE_CONFIG.minNetProfitPaise),
        urgentHoursThreshold: Number(data.urgent_hours_threshold ?? DEFAULT_AUTO_QUOTE_CONFIG.urgentHoursThreshold),
        urgentMultiplierBps: Number(data.urgent_multiplier_bps ?? DEFAULT_AUTO_QUOTE_CONFIG.urgentMultiplierBps),
        maxActiveOrdersPerWriter: Number(data.max_active_orders_per_writer ?? DEFAULT_AUTO_QUOTE_CONFIG.maxActiveOrdersPerWriter),
        advancePercent: Number(data.advance_percent ?? DEFAULT_AUTO_QUOTE_CONFIG.advancePercent),
      });
      setAutoEnabled(Boolean(data.auto_quote_enabled ?? true));
      setQuoteExpiryHours(Number(data.quote_expiry_hours ?? 48));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const configError = useMemo(() => validateAutoQuoteConfig(config), [config]);
  const sim = useMemo(() => {
    if (configError) return null;
    return calculateAutoQuote(simPages, simUrgent ? Math.max(1, config.urgentHoursThreshold - 6) : 120, config);
  }, [config, configError, simPages, simUrgent]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    if (configError) {
      onMessage(configError);
      return;
    }
    if (schemaPending) {
      onMessage('Run docs/sql-proposals/auto_quote_zero_loss_engine.sql in Supabase SQL Editor first to enable DB-level auto-quoting.');
      return;
    }
    setSaving(true);
    try {
      const userRes = await supabase.auth.getUser();
      const { error } = await supabase
        .from('marketplace_finance_settings')
        .update({
          auto_quote_enabled: autoEnabled,
          base_rate_per_page_paise: Math.round(config.baseRatePerPagePaise),
          min_order_subtotal_paise: Math.round(config.minOrderSubtotalPaise),
          platform_commission_bps: Math.round(config.platformCommissionBps),
          pg_fee_bps: Math.round(config.pgFeeBps),
          runner_fee_paise: Math.round(config.runnerFeePaise),
          min_net_profit_paise: Math.round(config.minNetProfitPaise),
          urgent_hours_threshold: Math.round(config.urgentHoursThreshold),
          urgent_multiplier_bps: Math.round(config.urgentMultiplierBps),
          max_active_orders_per_writer: Math.round(config.maxActiveOrdersPerWriter),
          quote_expiry_hours: Math.round(quoteExpiryHours),
          advance_percent: Math.round(config.advancePercent),
          updated_by: userRes.data.user?.id ?? null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', true);
      if (error) onMessage(`Auto-quote settings failed: ${error.message}`);
      else {
        onMessage('Zero-loss auto-quote & writer quota rules saved live!');
        await load();
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="dashboard-list flex flex-col gap-4">
      <div className="list-heading">
        <div>
          <span className="eyebrow">AUTOMATION / ZERO-LOSS GUARDRAIL</span>
          <h2>Auto-Quote &amp; Writer Quota Engine</h2>
        </div>
        <button type="button" className="subtle-button" disabled={loading} onClick={() => void load()}>
          <RefreshCw size={15} className={loading ? 'spin' : ''} /> Refresh
        </button>
      </div>

      {schemaPending && (
        <div className="inline-message" role="status">
          Simulator is live! To activate automatic DB quoting &amp; hard writer quota/floor blocking on Supabase, run{' '}
          <code>docs/sql-proposals/auto_quote_zero_loss_engine.sql</code> in Supabase SQL Editor.
        </div>
      )}

      <form onSubmit={e => void handleSave(e)} className="mentorship-slot-studio">
        <div className="mentorship-slot-studio-head">
          <div>
            <span className="eyebrow">ZERO MANUAL QUOTING</span>
            <h3>Guarantee profit on every manual order</h3>
          </div>
          <label className="flex items-center gap-2 text-[12.5px] font-semibold text-[#D7FF81] cursor-pointer">
            <input type="checkbox" checked={autoEnabled} onChange={e => setAutoEnabled(e.target.checked)} />
            Auto-quote ON
          </label>
        </div>

        <div className="mentorship-slot-grid">
          <div className="mentorship-slot-field">
            <label>Base Rate / Page (₹)</label>
            <input
              type="number"
              min="0.5"
              step="0.5"
              value={config.baseRatePerPagePaise / 100}
              onChange={e => setConfig(c => ({ ...c, baseRatePerPagePaise: Math.round(Number(e.target.value || 0) * 100) }))}
            />
          </div>
          <div className="mentorship-slot-field">
            <label>Min Order Subtotal (₹)</label>
            <input
              type="number"
              min="0"
              step="5"
              value={config.minOrderSubtotalPaise / 100}
              onChange={e => setConfig(c => ({ ...c, minOrderSubtotalPaise: Math.round(Number(e.target.value || 0) * 100) }))}
            />
          </div>
          <div className="mentorship-slot-field">
            <label>Platform Commission (%)</label>
            <input
              type="number"
              min="1"
              max="60"
              step="0.5"
              value={config.platformCommissionBps / 100}
              onChange={e => setConfig(c => ({ ...c, platformCommissionBps: Math.round(Number(e.target.value || 0) * 100) }))}
            />
          </div>
          <div className="mentorship-slot-field">
            <label>Cashfree PG Fee Buffer (%)</label>
            <input
              type="number"
              min="0"
              max="15"
              step="0.1"
              value={config.pgFeeBps / 100}
              onChange={e => setConfig(c => ({ ...c, pgFeeBps: Math.round(Number(e.target.value || 0) * 100) }))}
            />
          </div>
          <div className="mentorship-slot-field">
            <label>Runner Delivery Fee (₹)</label>
            <input
              type="number"
              min="0"
              step="1"
              value={config.runnerFeePaise / 100}
              onChange={e => setConfig(c => ({ ...c, runnerFeePaise: Math.round(Number(e.target.value || 0) * 100) }))}
            />
          </div>
          <div className="mentorship-slot-field">
            <label>Min Net Profit Floor (₹)</label>
            <input
              type="number"
              min="0"
              step="1"
              value={config.minNetProfitPaise / 100}
              onChange={e => setConfig(c => ({ ...c, minNetProfitPaise: Math.round(Number(e.target.value || 0) * 100) }))}
            />
          </div>
          <div className="mentorship-slot-field">
            <label>Urgent Threshold (hrs)</label>
            <input
              type="number"
              min="1"
              max="720"
              step="1"
              value={config.urgentHoursThreshold}
              onChange={e => setConfig(c => ({ ...c, urgentHoursThreshold: Number(e.target.value || 48) }))}
            />
          </div>
          <div className="mentorship-slot-field">
            <label>Urgent Multiplier (×)</label>
            <input
              type="number"
              min="1"
              max="3"
              step="0.05"
              value={config.urgentMultiplierBps / 10000}
              onChange={e => setConfig(c => ({ ...c, urgentMultiplierBps: Math.round(Number(e.target.value || 1) * 10000) }))}
            />
          </div>
          <div className="mentorship-slot-field">
            <label>Max Active Orders / Writer</label>
            <input
              type="number"
              min="1"
              max="50"
              step="1"
              value={config.maxActiveOrdersPerWriter}
              onChange={e => setConfig(c => ({ ...c, maxActiveOrdersPerWriter: Number(e.target.value || 3) }))}
            />
          </div>
          <div className="mentorship-slot-field">
            <label>Quote Auto-Expiry (hrs)</label>
            <input
              type="number"
              min="1"
              max="336"
              step="1"
              value={quoteExpiryHours}
              onChange={e => setQuoteExpiryHours(Number(e.target.value || 48))}
            />
          </div>
        </div>

        {configError && (
          <div className="inline-message" role="alert" style={{ color: '#FCA5A5', borderColor: 'rgba(220,38,38,0.5)' }}>
            {configError}
          </div>
        )}

        <div className="mentorship-slot-footer">
          <span className="inline-flex items-center gap-1.5 text-[12px] text-[#86EFAC]">
            <ShieldCheck size={14} /> Blocks ₹1 / ₹4 loss quotes automatically
          </span>
          <button type="submit" className="button button-small" disabled={saving || Boolean(configError)}>
            <Zap size={14} /> {saving ? 'Saving…' : 'Save Zero-Loss Rules'}
          </button>
        </div>
      </form>

      {/* Live Profit Simulator */}
      <div className="p-4 rounded-[14px] bg-[#141714] border border-[#2C312C] flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-wider text-[#D7FF81]">
            <Sparkles size={13} /> Live Zero-Loss Simulator
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {[1, 10, 25, 50].map(p => (
              <button
                key={p}
                type="button"
                className={`mentorship-quick-chip${simPages === p ? ' is-active' : ''}`}
                onClick={() => setSimPages(p)}
              >
                {p} pg
              </button>
            ))}
            <button
              type="button"
              className={`mentorship-quick-chip${simUrgent ? ' is-active' : ''}`}
              onClick={() => setSimUrgent(u => !u)}
            >
              {simUrgent ? 'Urgent ON' : 'Standard'}
            </button>
          </div>
        </div>

        {sim && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            <div className="p-3 rounded-[10px] bg-[#0D0F0D] border border-[#262B26]">
              <small className="block text-[10.5px] text-[#92978F]">Student Pays</small>
              <b className="font-mono-code text-[15px] text-[#F5F5F0]">{inr(sim.customerTotalPaise)}</b>
            </div>
            <div className="p-3 rounded-[10px] bg-[#0D0F0D] border border-[#262B26]">
              <small className="block text-[10.5px] text-[#92978F]">Writer Earns</small>
              <b className="font-mono-code text-[15px] text-[#F5F5F0]">{inr(sim.writerEarningPaise)}</b>
            </div>
            <div className="p-3 rounded-[10px] bg-[#0D0F0D] border border-[#262B26]">
              <small className="block text-[10.5px] text-[#92978F]">Runner Fee</small>
              <b className="font-mono-code text-[15px] text-[#F5F5F0]">{inr(sim.runnerFeePaise)}</b>
            </div>
            <div className="p-3 rounded-[10px] bg-[#0D0F0D] border border-[#262B26]">
              <small className="block text-[10.5px] text-[#92978F]">Cashfree Fee</small>
              <b className="font-mono-code text-[15px] text-[#FCA5A5]">-{inr(sim.cashfreeFeePaise)}</b>
            </div>
            <div className="p-3 rounded-[10px] bg-[#1D2806] border border-[#B6F20D]/40">
              <small className="block text-[10.5px] text-[#D7FF81]">Guaranteed Net Profit</small>
              <b className="font-mono-code text-[15px] text-[#B6F20D]">{inr(sim.netProfitPaise)}</b>
            </div>
          </div>
        )}
        {sim?.floorApplied && (
          <small className="text-[11.5px] text-[#D7FF81]">
            Minimum zero-loss floor applied automatically ({inr(sim.rawSubtotalPaise)} → {inr(sim.subtotalPaise)}) so this order never makes a loss.
          </small>
        )}
      </div>
    </section>
  );
}
