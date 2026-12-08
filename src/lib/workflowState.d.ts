export const RUNNER_APPLICATION_STATES: readonly [
  'draft',
  'submitted',
  'pending_verification',
  'pending_review',
  'changes_requested',
  'approved',
  'rejected',
];

export type RunnerApplicationStatus = (typeof RUNNER_APPLICATION_STATES)[number];

export const RUNNER_OPERATIONAL_STATES: readonly ['pending', 'active', 'inactive', 'suspended'];
export type RunnerOperationalStatus = (typeof RUNNER_OPERATIONAL_STATES)[number];

export const ORDER_STATUS_TRANSITIONS: Record<string, readonly string[]>;
export const RUNNER_APP_TRANSITIONS: Record<string, readonly string[]>;

export function isValidOrderTransition(fromStatus: string, toStatus: string): boolean;
export function isValidRunnerApplicationTransition(fromStatus: string, toStatus: string): boolean;
export function isRunnerPendingStatus(status: string | null | undefined): boolean;
export function isRunnerActiveOperational(application: { status?: string | null; operational_status?: string | null } | null | undefined): boolean;
export function pickPreferredRunnerApplication<T extends { status?: string | null; operational_status?: string | null }>(applications: T[] | null | undefined): T | null;
export function formatOrderLifecycleLabel(
  order: { status: string; total_amount_paise?: number | null; advance_percent?: number | null },
  paidPaise?: number,
  verifiedStages?: string[],
  hasAssignment?: boolean,
): string;

export type RunnerApplicationInput = {
  name?: string;
  phone?: string;
  college?: string;
  college_id?: string;
  own?: string;
  echo?: string;
  partner?: string;
  areas?: string;
  campus?: string;
};

export function validateRunnerApplicationInput(input: RunnerApplicationInput): string | null;
export function formatMoneyInr(paise: number): string;
