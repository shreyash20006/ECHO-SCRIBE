import { useState } from 'react';
import { ArrowLeft, Headphones, Pencil, Footprints, Check, Zap } from 'lucide-react';

export type EchoTrackingOrder = {
  id: string;
  status: string;
  page_count?: number;
  pickup_location?: string;
  deadline_at?: string;
  title?: string;
  subtitle?: string;
};

type Props = {
  order: EchoTrackingOrder;
  statusLabel: string;
  verifiedStages: string[];
  writerName?: string;
  writerStatus?: string;
  runnerName?: string;
  runnerStatus?: string;
  onBack: () => void;
  children?: React.ReactNode; // Existing Razorpay / Quote / Handover QR buttons
};

const TIMELINE_STAGES = [
  { key: 'pickup_pending', title: 'Pickup pending', desc: 'Blank manual pickup scheduled on campus.' },
  { key: 'collected', title: 'Collected', desc: 'Student → Runner handover verified.' },
  { key: 'handed_to_writer', title: 'Handed to writer', desc: 'Runner → Writer handover verified. Preparation active.' },
  { key: 'manual_ready', title: 'Manual ready', desc: 'Writer marks manual ready for pickup.' },
  { key: 'collected_from_writer', title: 'Collected from writer', desc: 'Writer → Runner handover verified.' },
  { key: 'out_for_delivery', title: 'Out for delivery', desc: 'Runner en route to campus drop-off point.' },
  { key: 'delivered', title: 'Delivered', desc: 'Runner → Student handover verified.' },
];

function resolveActiveStageIndex(status: string, verifiedStages: string[]): number {
  if (status === 'completed' || verifiedStages.includes('runner_to_customer')) return 6;
  if (status === 'out_for_delivery') return 5;
  if (verifiedStages.includes('writer_to_runner')) return 4;
  if (status === 'ready_for_collection') return 3;
  if (status === 'in_progress' || verifiedStages.includes('runner_to_writer')) return 2;
  if (verifiedStages.includes('customer_to_runner')) return 1;
  return 0;
}

export function EchoOrderTrackingView({
  order,
  statusLabel,
  verifiedStages,
  writerName = 'Verified Writer',
  writerStatus = 'Assigned',
  runnerName = 'Campus Runner',
  runnerStatus = 'Assigned',
  onBack,
  children,
}: Props) {
  const [showSupport, setShowSupport] = useState(false);
  const activeIdx = resolveActiveStageIndex(order.status, verifiedStages);
  const isDelivered = order.status === 'completed' || activeIdx >= 6;
  const shortId = order.id.slice(0, 12).toUpperCase();

  return (
    <div className="min-h-screen w-full max-w-[412px] mx-auto bg-dark-background text-dark-on-background flex flex-col pb-8 font-body">
      {/* Header */}
      <header className="px-4 pt-5 pb-4 border-b border-dark-outline-variant flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to Student Home"
          className="inline-flex items-center justify-center w-11 h-11 rounded-full bg-dark-surface-container border border-dark-outline-variant text-dark-on-surface"
        >
          <ArrowLeft size={20} />
        </button>

        <div className="text-center min-w-0">
          <h1 className="font-title text-title-lg text-dark-on-surface">Order Tracking</h1>
          <span className="font-mono text-mono-md text-dark-on-surface-variant tabular-nums">
            {shortId}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setShowSupport((v) => !v)}
          aria-label="Contact support"
          className="inline-flex items-center justify-center w-11 h-11 rounded-full bg-dark-surface-container border border-dark-outline-variant text-dark-on-surface"
        >
          <Headphones size={20} />
        </button>
      </header>

      <main className="px-4 py-5 flex flex-col gap-6">
        {/* Status Summary Card */}
        <article className="rounded-lg bg-dark-surface-container border border-dark-outline-variant p-4 flex flex-col gap-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="font-label text-label-sm text-dark-on-surface-variant block">
                {order.subtitle || (order.page_count ? `Manual · ${order.page_count} pages` : 'Campus Manual Order')}
              </span>
              <h2 className="font-title text-title-lg text-dark-on-surface">
                {order.title || 'Engineering Lab Manual'}
              </h2>
            </div>
            <span
              className={`inline-flex items-center px-2.5 py-1 rounded-full bg-dark-surface-container-high font-label text-label-sm shrink-0 ${
                isDelivered ? 'text-dark-success' : 'text-dark-primary'
              }`}
            >
              {statusLabel}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-2 border-t border-dark-outline-variant">
            <div>
              <span className="font-label text-label-sm text-dark-on-surface-variant block">
                Handover Location
              </span>
              <span className="font-body text-body-md text-dark-on-surface">
                {order.pickup_location || 'Main Campus Desk'}
              </span>
            </div>
            <div>
              <span className="font-label text-label-sm text-dark-on-surface-variant block">
                Expected Completion
              </span>
              <span className="font-body text-body-md text-dark-on-surface">
                {order.deadline_at ? new Date(order.deadline_at).toLocaleDateString() : 'Scheduled per quote'}
              </span>
            </div>
          </div>

          {children && (
            <div className="pt-2 border-t border-dark-outline-variant flex flex-col gap-2">
              {children}
            </div>
          )}
        </article>

        {/* Writer & Runner Cards */}
        <section className="grid grid-cols-2 gap-3 items-stretch">
          <article className="h-full rounded-lg bg-dark-surface-container border border-dark-outline-variant p-3.5 flex flex-col justify-between gap-2">
            <div className="flex items-center gap-2">
              <Pencil size={18} className="text-dark-primary" />
              <span className="font-label text-label-sm text-dark-on-surface-variant">Writer</span>
            </div>
            <div>
              <p className="font-title text-title-md text-dark-on-surface">{writerName}</p>
              <span className="font-label text-label-sm text-dark-success">{writerStatus}</span>
            </div>
          </article>

          <article className="h-full rounded-lg bg-dark-surface-container border border-dark-outline-variant p-3.5 flex flex-col justify-between gap-2">
            <div className="flex items-center gap-2">
              <Footprints size={18} className="text-dark-primary" />
              <span className="font-label text-label-sm text-dark-on-surface-variant">Runner</span>
            </div>
            <div>
              <p className="font-title text-title-md text-dark-on-surface">{runnerName}</p>
              <span className="font-label text-label-sm text-dark-on-tertiary-container">{runnerStatus}</span>
            </div>
          </article>
        </section>

        {/* 7-Stage Delivery Timeline */}
        <section className="flex flex-col gap-3">
          <h2 className="font-title text-title-md text-dark-on-surface">Delivery Timeline</h2>
          <div className="rounded-lg bg-dark-surface-container border border-dark-outline-variant p-4 flex flex-col gap-4">
            {TIMELINE_STAGES.map((stage, idx) => {
              const completed = idx < activeIdx || (isDelivered && idx === 6);
              const active = idx === activeIdx && !isDelivered;
              return (
                <div key={stage.key} className="flex items-start gap-3">
                  {completed ? (
                    <div className="w-6 h-6 rounded-full bg-dark-primary text-dark-on-primary flex items-center justify-center shrink-0 mt-0.5">
                      <Check size={14} strokeWidth={3} />
                    </div>
                  ) : active ? (
                    <div className="w-6 h-6 rounded-full bg-dark-primary text-dark-on-primary flex items-center justify-center shrink-0 mt-0.5">
                      <Zap size={14} strokeWidth={2.5} />
                    </div>
                  ) : (
                    <div className="w-6 h-6 rounded-full bg-dark-surface-container-high border border-dark-outline-variant flex items-center justify-center shrink-0 mt-0.5">
                      <span className="w-2 h-2 rounded-full bg-dark-outline" />
                    </div>
                  )}
                  <div>
                    <p
                      className={`font-title text-title-md ${
                        active ? 'text-dark-primary' : 'text-dark-on-surface'
                      }`}
                    >
                      {stage.title}
                    </p>
                    <p className="font-body text-body-md text-dark-on-surface-variant">
                      {stage.desc}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Support Notice Sheet */}
        {showSupport && (
          <div className="rounded-lg bg-dark-surface-container-high border border-dark-outline-variant p-4 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="font-title text-title-md text-dark-on-surface">
                Campus Order Support
              </span>
              <button
                type="button"
                onClick={() => setShowSupport(false)}
                className="min-h-[44px] px-2 font-label text-label-sm text-dark-primary"
              >
                Close
              </button>
            </div>
            <p className="font-body text-body-md text-dark-on-surface-variant">
              Reach support@echoscribe.shop with your Order ID ({shortId}) for handover or quote help.
            </p>
          </div>
        )}
      </main>
    </div>
  );
}
