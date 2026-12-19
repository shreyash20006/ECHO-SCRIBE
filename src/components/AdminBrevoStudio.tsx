import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Mail, RefreshCw, Send, ShieldCheck, Sparkles, Users } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { triggerNativeHaptic } from '../lib/nativeCapabilities';
import {
  BREVO_EMAIL_PRESETS,
  BREVO_REGISTERED_AUDIENCE_OPTIONS,
  sanitizeBrevoActionLink,
  validateBrevoMailerPayload,
} from '../lib/brevoEmailCore.js';

type BrevoListSummary = {
  id: number;
  name: string;
  unique_subscribers: number;
};

type BrevoTemplateSummary = {
  id: number;
  name: string;
  subject: string;
};

type BrevoStatus = {
  configured: boolean;
  sender_email: string;
  sender_name: string;
  remaining_credits: number | null;
  plan_type?: string | null;
  lists: BrevoListSummary[];
  templates: BrevoTemplateSummary[];
  note?: string;
};

async function extractEdgeError(error: unknown, fallback: string) {
  let msg = error instanceof Error && error.message ? error.message : fallback;
  try {
    const ctx = (error as { context?: Response })?.context;
    if (ctx && typeof ctx.json === 'function') {
      const parsed = await ctx.json().catch(() => null);
      if (parsed?.error) msg = String(parsed.error);
    }
  } catch {
    // Keep original message
  }
  return msg;
}

export function AdminBrevoStudio() {
  const defaultPreset = BREVO_EMAIL_PRESETS[0];
  const [statusLoading, setStatusLoading] = useState(true);
  const [statusError, setStatusError] = useState('');
  const [brevoStatus, setBrevoStatus] = useState<BrevoStatus | null>(null);

  const [targetMode, setTargetMode] = useState<'brevo_lists' | 'registered_users'>('brevo_lists');
  const [selectedListIds, setSelectedListIds] = useState<number[]>([]);
  const [registeredAudience, setRegisteredAudience] = useState('all_users');

  const [composeMode, setComposeMode] = useState<'custom' | 'template'>('custom');
  const [selectedTemplateId, setSelectedTemplateId] = useState<number>(0);

  const [subject, setSubject] = useState(defaultPreset.subject);
  const [previewText, setPreviewText] = useState(defaultPreset.previewText);
  const [eyebrow, setEyebrow] = useState(defaultPreset.eyebrow);
  const [headline, setHeadline] = useState(defaultPreset.headline);
  const [message, setMessage] = useState(defaultPreset.message);
  const [ctaLabel, setCtaLabel] = useState(defaultPreset.ctaLabel);
  const [ctaUrl, setCtaUrl] = useState(defaultPreset.ctaUrl);
  const [secondaryLabel, setSecondaryLabel] = useState(defaultPreset.secondaryLabel);
  const [secondaryUrl, setSecondaryUrl] = useState(defaultPreset.secondaryUrl);

  const [testEmail, setTestEmail] = useState('');
  const [sendingTest, setSendingTest] = useState(false);
  const [confirmingSend, setConfirmingSend] = useState(false);
  const [sendingLive, setSendingLive] = useState(false);
  const [formError, setFormError] = useState('');
  const [feedback, setFeedback] = useState('');

  const loadBrevoStatus = useCallback(async () => {
    if (!supabase) {
      setStatusLoading(false);
      return;
    }
    setStatusLoading(true);
    setStatusError('');
    try {
      const { data, error } = await supabase.functions.invoke('brevo-admin-mailer', {
        body: { action: 'status' },
      });
      if (error) {
        setStatusError(await extractEdgeError(error, 'Could not connect to Brevo Admin Mailer Edge Function.'));
        return;
      }
      const next = data as BrevoStatus;
      setBrevoStatus(next);
      if (next.lists?.length && selectedListIds.length === 0) {
        setSelectedListIds([next.lists[0].id]);
      }
      if (next.templates?.length && selectedTemplateId === 0) {
        const preferred = next.templates.find(t => t.id === 15) || next.templates[0];
        setSelectedTemplateId(preferred.id);
      }
    } finally {
      setStatusLoading(false);
    }
  }, [selectedListIds.length, selectedTemplateId]);

  useEffect(() => {
    void loadBrevoStatus();
  }, [loadBrevoStatus]);

  const applyPreset = (presetId: string) => {
    const preset = BREVO_EMAIL_PRESETS.find(p => p.id === presetId);
    if (!preset) return;
    setComposeMode('custom');
    setSubject(preset.subject);
    setPreviewText(preset.previewText);
    setEyebrow(preset.eyebrow);
    setHeadline(preset.headline);
    setMessage(preset.message);
    setCtaLabel(preset.ctaLabel);
    setCtaUrl(preset.ctaUrl);
    setSecondaryLabel(preset.secondaryLabel);
    setSecondaryUrl(preset.secondaryUrl);
    setConfirmingSend(false);
    setFormError('');
  };

  const toggleList = (id: number) => {
    setSelectedListIds(prev => (prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]));
    setConfirmingSend(false);
  };

  const buildPayload = (action: 'send_test' | 'send_campaign' | 'send_registered_users') => ({
    action,
    test_email: testEmail.trim(),
    list_ids: selectedListIds,
    registered_audience: registeredAudience,
    ...(composeMode === 'template'
      ? { template_id: selectedTemplateId, subject: subject.trim(), preview_text: previewText.trim() }
      : {
          subject: subject.trim(),
          preview_text: previewText.trim(),
          eyebrow: eyebrow.trim(),
          headline: headline.trim(),
          message: message.trim(),
          cta_label: ctaLabel.trim(),
          cta_url: ctaUrl.trim(),
          secondary_label: secondaryLabel.trim(),
          secondary_url: secondaryUrl.trim(),
        }),
  });

  const handleSendTest = async () => {
    if (!supabase || sendingTest || sendingLive) return;
    setFormError('');
    setFeedback('');
    const err = validateBrevoMailerPayload({
      targetMode,
      composeMode,
      listIds: selectedListIds,
      registeredAudience,
      templateId: selectedTemplateId,
      subject,
      headline,
      message,
      ctaUrl,
      testEmail,
      isTest: true,
    });
    if (err) {
      setFormError(err);
      void triggerNativeHaptic('warning');
      return;
    }

    setSendingTest(true);
    try {
      const { data, error } = await supabase.functions.invoke('brevo-admin-mailer', {
        body: buildPayload('send_test'),
      });
      if (error) {
        setFormError(await extractEdgeError(error, 'Test email failed.'));
        void triggerNativeHaptic('error');
        return;
      }
      setFeedback(`Test email sent to ${testEmail.trim()} (${data?.mode === 'template' ? `Template #${data?.template_id}` : 'Branded HTML'}).`);
      void triggerNativeHaptic('success');
    } finally {
      setSendingTest(false);
    }
  };

  const handleReviewLive = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setFeedback('');
    const err = validateBrevoMailerPayload({
      targetMode,
      composeMode,
      listIds: selectedListIds,
      registeredAudience,
      templateId: selectedTemplateId,
      subject,
      headline,
      message,
      ctaUrl,
      isTest: false,
    });
    if (err) {
      setFormError(err);
      void triggerNativeHaptic('warning');
      return;
    }
    setConfirmingSend(true);
    void triggerNativeHaptic('light');
  };

  const handleLiveSend = async () => {
    if (!supabase || sendingLive || sendingTest) return;
    setSendingLive(true);
    setFormError('');
    setFeedback('');
    try {
      const action = targetMode === 'brevo_lists' ? 'send_campaign' : 'send_registered_users';
      const { data, error } = await supabase.functions.invoke('brevo-admin-mailer', {
        body: buildPayload(action),
      });
      if (error) {
        setFormError(await extractEdgeError(error, 'Campaign send failed.'));
        void triggerNativeHaptic('error');
        return;
      }
      setConfirmingSend(false);
      if (action === 'send_campaign') {
        setFeedback(`Brevo campaign #${data?.campaign_id || ''} sent to selected list(s).`.trim());
      } else {
        setFeedback(`Email broadcast complete: ${data?.delivered_count ?? 0} delivered, ${data?.failed_count ?? 0} failed across ${data?.total_targets ?? 0} registered user(s).`);
      }
      void triggerNativeHaptic('success');
      void loadBrevoStatus();
    } finally {
      setSendingLive(false);
    }
  };

  const activeTemplate = brevoStatus?.templates.find(t => t.id === selectedTemplateId);
  const selectedContactTotal = (brevoStatus?.lists || [])
    .filter(l => selectedListIds.includes(l.id))
    .reduce((sum, l) => sum + (l.unique_subscribers || 0), 0);

  return (
    <section className="dashboard-list admin-broadcast-section">
      <div className="admin-section-heading">
        <div>
          <span className="eyebrow">BREVO DIRECT / EMAIL &amp; CAMPAIGNS</span>
          <h2>Send marketing emails without opening Brevo</h2>
        </div>
        <button type="button" className="subtle-button" onClick={() => void loadBrevoStatus()} disabled={statusLoading}>
          <RefreshCw size={14} /> {statusLoading ? 'Checking…' : 'Refresh Brevo'}
        </button>
      </div>

      <p>
        Send branded ECHO SCRIBE HTML emails or existing Brevo templates directly to your Brevo CRM contact lists or registered users.
      </p>

      {statusError ? (
        <div className="profile-alert-error" role="alert">
          {statusError}
        </div>
      ) : brevoStatus && !brevoStatus.configured ? (
        <div className="profile-alert-error" role="alert">
          <b>Brevo API key missing on Supabase:</b> Run <code>supabase secrets set BREVO_API_KEY=... BREVO_SENDER_EMAIL=no-reply@echoscribe.shop</code> and deploy <code>brevo-admin-mailer</code> to send live from here.
        </div>
      ) : brevoStatus ? (
        <div className="inline-message" style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'center' }}>
          <CheckCircle2 size={16} aria-hidden="true" />
          <span>
            <b>Connected Sender:</b> {brevoStatus.sender_name} ({brevoStatus.sender_email})
            {brevoStatus.remaining_credits !== null ? ` · ${brevoStatus.remaining_credits} email credits left` : ''}
            {` · ${brevoStatus.lists.length} list(s), ${brevoStatus.templates.length} active template(s)`}
          </span>
        </div>
      ) : null}

      <div className="handover-controls" style={{ flexWrap: 'wrap', marginBottom: '12px' }}>
        <button
          type="button"
          className={targetMode === 'brevo_lists' ? 'button button-small' : 'subtle-button'}
          onClick={() => { setTargetMode('brevo_lists'); setConfirmingSend(false); setFormError(''); }}
        >
          <Users size={15} /> Brevo Contact Lists
        </button>
        <button
          type="button"
          className={targetMode === 'registered_users' ? 'button button-small' : 'subtle-button'}
          onClick={() => { setTargetMode('registered_users'); setConfirmingSend(false); setFormError(''); }}
        >
          <Mail size={15} /> Registered ECHO SCRIBE Users
        </button>
        <button
          type="button"
          className={composeMode === 'custom' ? 'button button-small' : 'subtle-button'}
          onClick={() => { setComposeMode('custom'); setConfirmingSend(false); setFormError(''); }}
        >
          <Sparkles size={15} /> Custom Branded HTML
        </button>
        <button
          type="button"
          className={composeMode === 'template' ? 'button button-small' : 'subtle-button'}
          onClick={() => { setComposeMode('template'); setConfirmingSend(false); setFormError(''); }}
        >
          Use Saved Brevo Template
        </button>
      </div>

      <form className="form-grid broadcast-composer" onSubmit={handleReviewLive} noValidate>
        {targetMode === 'brevo_lists' ? (
          <div className="field" style={{ gridColumn: '1 / -1' }}>
            <span>Select Brevo Contact List(s)</span>
            {brevoStatus?.lists?.length ? (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', marginTop: '6px' }}>
                {brevoStatus.lists.map(list => {
                  const checked = selectedListIds.includes(list.id);
                  return (
                    <label
                      key={list.id}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '8px',
                        padding: '10px 14px',
                        borderRadius: '10px',
                        border: `1px solid ${checked ? 'var(--lime)' : 'var(--line)'}`,
                        background: checked ? 'rgba(182,242,13,0.08)' : 'var(--surface-field)',
                        cursor: 'pointer',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleList(list.id)}
                      />
                      <span>
                        <b>{list.name}</b> (#{list.id}) · {list.unique_subscribers} contact(s)
                      </span>
                    </label>
                  );
                })}
              </div>
            ) : (
              <small style={{ color: 'var(--muted)' }}>
                {statusLoading ? 'Loading Brevo contact lists…' : 'No Brevo contact lists loaded yet (deploy brevo-admin-mailer + set BREVO_API_KEY).'}
              </small>
            )}
          </div>
        ) : (
          <label className="field" style={{ gridColumn: '1 / -1' }}>
            <span>Registered user segment</span>
            <select value={registeredAudience} onChange={e => { setRegisteredAudience(e.target.value); setConfirmingSend(false); }}>
              {BREVO_REGISTERED_AUDIENCE_OPTIONS.map(opt => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </label>
        )}

        {composeMode === 'template' ? (
          <label className="field" style={{ gridColumn: '1 / -1' }}>
            <span>Brevo Active Template</span>
            <select
              value={selectedTemplateId || ''}
              onChange={e => { setSelectedTemplateId(Number(e.target.value)); setConfirmingSend(false); }}
            >
              <option value="">Select a template…</option>
              {(brevoStatus?.templates || []).map(tpl => (
                <option key={tpl.id} value={tpl.id}>
                  #{tpl.id} — {tpl.name} {tpl.subject ? `(${tpl.subject})` : ''}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <>
            <div className="field" style={{ gridColumn: '1 / -1' }}>
              <span>Quick Presets</span>
              <div className="handover-controls" style={{ flexWrap: 'wrap', marginTop: '6px' }}>
                {BREVO_EMAIL_PRESETS.map(p => (
                  <button key={p.id} type="button" className="subtle-button" onClick={() => applyPreset(p.id)}>
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <label className="field" style={{ gridColumn: '1 / -1' }}>
              <span>Subject line</span>
              <input maxLength={160} value={subject} onChange={e => { setSubject(e.target.value); setConfirmingSend(false); }} />
            </label>

            <label className="field">
              <span>Preview text (optional)</span>
              <input maxLength={200} value={previewText} onChange={e => { setPreviewText(e.target.value); setConfirmingSend(false); }} />
            </label>

            <label className="field">
              <span>Eyebrow label</span>
              <input maxLength={80} value={eyebrow} onChange={e => { setEyebrow(e.target.value); setConfirmingSend(false); }} />
            </label>

            <label className="field" style={{ gridColumn: '1 / -1' }}>
              <span>Email headline</span>
              <input maxLength={160} value={headline} onChange={e => { setHeadline(e.target.value); setConfirmingSend(false); }} />
            </label>

            <label className="field" style={{ gridColumn: '1 / -1' }}>
              <span>Email body copy</span>
              <textarea rows={4} maxLength={4000} value={message} onChange={e => { setMessage(e.target.value); setConfirmingSend(false); }} />
            </label>

            <label className="field">
              <span>Primary CTA label</span>
              <input maxLength={60} value={ctaLabel} onChange={e => { setCtaLabel(e.target.value); setConfirmingSend(false); }} />
            </label>

            <label className="field">
              <span>Primary CTA link</span>
              <input maxLength={240} value={ctaUrl} onChange={e => { setCtaUrl(e.target.value); setConfirmingSend(false); }} />
            </label>

            <label className="field">
              <span>Secondary link label (optional)</span>
              <input maxLength={60} value={secondaryLabel} onChange={e => { setSecondaryLabel(e.target.value); setConfirmingSend(false); }} />
            </label>

            <label className="field">
              <span>Secondary link URL (optional)</span>
              <input maxLength={240} value={secondaryUrl} onChange={e => { setSecondaryUrl(e.target.value); setConfirmingSend(false); }} />
            </label>
          </>
        )}

        <div className="broadcast-preview" style={{ gridColumn: '1 / -1' }}>
          <span className="eyebrow">BRANDED EMAIL PREVIEW</span>
          {composeMode === 'template' ? (
            <div className="broadcast-preview-card">
              <b>{activeTemplate ? `#${activeTemplate.id} · ${activeTemplate.name}` : 'Select a saved Brevo template'}</b>
              <p>{activeTemplate?.subject || 'Template HTML stored in Brevo will be sent directly.'}</p>
              <small>Sender: {brevoStatus?.sender_name || 'Echo Scribe'} ({brevoStatus?.sender_email || 'no-reply@echoscribe.shop'})</small>
            </div>
          ) : (
            <div
              style={{
                background: '#171817',
                border: '1px solid #343834',
                borderRadius: '14px',
                padding: '20px',
                color: '#F5F5F0',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', paddingBottom: '12px', borderBottom: '1px solid #292D28' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <img src="/brand/echo-scribe-logo.jpeg" alt="ECHO SCRIBE" style={{ width: '36px', height: '36px', borderRadius: '8px', border: '2px solid #B6F20D' }} />
                  <strong style={{ letterSpacing: '0.04em' }}>ECHO <span style={{ color: '#B6F20D' }}>SCRIBE</span></strong>
                </div>
                <small style={{ color: '#92978F', letterSpacing: '0.1em' }}>STUDENT TO STUDENT</small>
              </div>
              <p style={{ color: '#B6F20D', fontSize: '11px', fontWeight: 800, letterSpacing: '0.14em', textTransform: 'uppercase', margin: '14px 0 6px' }}>{eyebrow || 'CAMPUS SERVICE'}</p>
              <h3 style={{ margin: '0 0 10px', fontSize: '20px', lineHeight: 1.2 }}>{headline || subject || 'Headline preview'}</h3>
              <p style={{ margin: '0 0 16px', color: '#D6DAD0', whiteSpace: 'pre-line' }}>{message}</p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
                <span style={{ background: '#B6F20D', color: '#0A0A0A', fontWeight: 800, padding: '10px 16px', borderRadius: '10px', fontSize: '13px' }}>
                  {ctaLabel || 'Join & Register Now ↗'}
                </span>
                {secondaryLabel && secondaryUrl && (
                  <span style={{ background: '#222522', color: '#F5F5F0', border: '1px solid #343834', fontWeight: 700, padding: '9px 14px', borderRadius: '10px', fontSize: '13px' }}>
                    {secondaryLabel}
                  </span>
                )}
              </div>
              <div style={{ marginTop: '14px', paddingTop: '12px', borderTop: '1px solid #292D28', fontSize: '12px', color: '#92978F' }}>
                Website: <span style={{ color: '#B6F20D' }}>https://echoscribe.shop</span> · Instagram: <span style={{ color: '#B6F20D' }}>@echoscribe.shop</span> · Link: <code>{sanitizeBrevoActionLink(ctaUrl)}</code>
              </div>
            </div>
          )}
        </div>

        <label className="field" style={{ gridColumn: '1 / -1' }}>
          <span>Test recipient email (optional check before bulk send)</span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
            <input
              type="email"
              placeholder="e.g. sb108750@gmail.com"
              value={testEmail}
              onChange={e => setTestEmail(e.target.value)}
              style={{ flex: '1 1 240px' }}
            />
            <button type="button" className="subtle-button" disabled={sendingTest || sendingLive} onClick={() => void handleSendTest()}>
              <Mail size={15} /> {sendingTest ? 'Sending test…' : 'Send Test Email'}
            </button>
          </div>
        </label>

        {formError && (
          <div className="profile-alert-error" role="alert" style={{ gridColumn: '1 / -1' }}>
            {formError}
          </div>
        )}
        {feedback && (
          <div className="inline-message" role="status" style={{ gridColumn: '1 / -1' }}>
            {feedback}
          </div>
        )}

        {confirmingSend ? (
          <div className="broadcast-confirm-box" style={{ gridColumn: '1 / -1' }}>
            <b><ShieldCheck size={16} style={{ display: 'inline', verticalAlign: '-3px' }} /> Confirm Brevo live dispatch</b>
            <p>
              Target:{' '}
              <b>
                {targetMode === 'brevo_lists'
                  ? `${selectedListIds.length} Brevo list(s) (~${selectedContactTotal} contacts)`
                  : BREVO_REGISTERED_AUDIENCE_OPTIONS.find(o => o.value === registeredAudience)?.label}
              </b>
              {' · '}Mode: <b>{composeMode === 'template' ? `Template #${selectedTemplateId}` : subject}</b>
            </p>
            <div className="handover-controls">
              <button type="button" className="button button-small" disabled={sendingLive} onClick={() => void handleLiveSend()}>
                <Send size={15} /> {sendingLive ? 'Sending…' : 'Confirm & Send Emails Now'}
              </button>
              <button type="button" className="subtle-button" disabled={sendingLive} onClick={() => setConfirmingSend(false)}>
                Edit Email
              </button>
            </div>
          </div>
        ) : (
          <div className="handover-controls" style={{ gridColumn: '1 / -1' }}>
            <button type="submit" className="button button-small" disabled={sendingLive || sendingTest}>
              <Send size={15} /> Review &amp; Send Campaign
            </button>
          </div>
        )}
      </form>
    </section>
  );
}
