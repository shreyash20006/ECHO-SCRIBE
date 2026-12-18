import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, ShieldCheck } from 'lucide-react';
import { supabase } from '../lib/supabase';

type GatewayStatus = {
  gateway: string;
  environment?: 'sandbox' | 'production';
  status: string;
  credentials_configured: boolean;
  webhook_configured: boolean;
  provider_connection: string;
  last_successful_payment_at: string | null;
  last_webhook_received_at: string | null;
  last_webhook_status: string | null;
  last_reconciliation_at: string | null;
  operational: boolean;
};

export function CashfreeAdminStatus() {
  const [data, setData] = useState<GatewayStatus | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!supabase) return;
    setBusy(true);
    setError('');
    const result = await supabase.functions.invoke('cashfree-admin-status', { method: 'GET' });
    if (result.error || !result.data || result.data.error) {
      setData(null);
      setError(result.data?.error || 'Cashfree gateway status could not be loaded.');
    } else {
      setData(result.data as GatewayStatus);
    }
    setBusy(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const when = (value: string | null) => (value ? new Date(value).toLocaleString() : 'Not recorded');

  return (
    <section className="dashboard-list gateway-status-card">
      <div className="admin-section-heading">
        <div>
          <span className="eyebrow">PAYMENTS / PROVIDER</span>
          <h2>Cashfree gateway</h2>
        </div>
        <button className="subtle-button" type="button" disabled={busy} onClick={() => void load()}>
          <RefreshCw size={15} /> {busy ? 'Checking…' : 'Refresh status'}
        </button>
      </div>
      {data ? (
        <>
          <div className="gateway-status-grid">
            <div>
              <small>Configuration</small>
              <b>{data.status}</b>
            </div>
            <div>
              <small>Credentials</small>
              <b>{data.credentials_configured ? 'Configured' : 'Missing'}</b>
            </div>
            <div>
              <small>Webhook secret</small>
              <b>{data.webhook_configured ? 'Configured' : 'Missing'}</b>
            </div>
            <div>
              <small>Provider API</small>
              <b>{data.provider_connection.replaceAll('_', ' ')}</b>
            </div>
            <div>
              <small>Last captured payment</small>
              <b>{when(data.last_successful_payment_at)}</b>
            </div>
            <div>
              <small>Last webhook</small>
              <b>
                {when(data.last_webhook_received_at)}
                {data.last_webhook_status ? ` · ${data.last_webhook_status}` : ''}
              </b>
            </div>
            <div>
              <small>Last reconciliation</small>
              <b>{when(data.last_reconciliation_at)}</b>
            </div>
          </div>
          <p>
            <ShieldCheck size={16} />{' '}
            {data.operational
              ? `Cashfree ${data.environment || ''} operational`.trim()
              : 'Not marked operational. Configure CASHFREE_APP_ID, CASHFREE_SECRET_KEY, and CASHFREE_ENV secrets on Supabase.'}
          </p>
        </>
      ) : (
        <p>{error || (busy ? 'Loading Cashfree gateway status…' : 'Cashfree gateway status unavailable.')}</p>
      )}
    </section>
  );
}
