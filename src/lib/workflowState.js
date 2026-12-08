export const RUNNER_APPLICATION_STATES = [
  'draft',
  'submitted',
  'pending_verification',
  'pending_review',
  'changes_requested',
  'approved',
  'rejected',
];

export const RUNNER_OPERATIONAL_STATES = ['pending', 'active', 'inactive', 'suspended'];

export const ORDER_STATUS_TRANSITIONS = {
  submitted: ['quoted', 'matching', 'assigned', 'cancellation_requested', 'cancelled', 'expired'],
  quoted: ['quoted', 'quote_confirmed', 'cancellation_requested', 'cancelled', 'expired'],
  quote_confirmed: ['matching', 'assigned', 'cancellation_requested', 'cancelled', 'expired'],
  matching: ['matching', 'assigned', 'cancellation_requested', 'cancelled', 'expired'],
  assigned: ['in_progress', 'ready_for_collection', 'cancellation_requested', 'disputed', 'cancelled'],
  in_progress: ['ready_for_collection', 'cancellation_requested', 'disputed', 'cancelled'],
  ready_for_collection: ['out_for_delivery', 'cancellation_requested', 'disputed', 'cancelled'],
  out_for_delivery: ['completed', 'cancellation_requested', 'disputed'],
  completed: ['disputed'],
  cancellation_requested: ['cancelled', 'disputed', 'submitted', 'quoted', 'quote_confirmed', 'matching', 'assigned', 'in_progress', 'ready_for_collection'],
  disputed: ['completed', 'cancelled'],
  cancelled: [],
  expired: [],
};

export const RUNNER_APP_TRANSITIONS = {
  draft: ['submitted', 'pending_review'],
  submitted: ['pending_review', 'approved', 'rejected', 'changes_requested'],
  pending_verification: ['pending_review', 'approved', 'rejected', 'changes_requested'],
  pending_review: ['approved', 'rejected', 'changes_requested'],
  changes_requested: ['pending_review', 'approved', 'rejected'],
  approved: [],
  rejected: [],
};

export function isValidOrderTransition(fromStatus, toStatus) {
  if (fromStatus === toStatus) return true;
  return (ORDER_STATUS_TRANSITIONS[fromStatus] || []).includes(toStatus);
}

export function isValidRunnerApplicationTransition(fromStatus, toStatus) {
  if (fromStatus === toStatus) return true;
  return (RUNNER_APP_TRANSITIONS[fromStatus] || []).includes(toStatus);
}

export function isRunnerPendingStatus(status) {
  return status === 'pending_review' || status === 'pending_verification' || status === 'submitted' || status === 'draft';
}

export function isRunnerActiveOperational(application) {
  return Boolean(application && application.status === 'approved' && application.operational_status === 'active');
}

export function pickPreferredRunnerApplication(applications) {
  if (!Array.isArray(applications) || applications.length === 0) return null;
  return (
    applications.find((row) => row?.status === 'approved' && row?.operational_status === 'active') ||
    applications.find((row) => row?.status === 'approved') ||
    applications[0] ||
    null
  );
}

export function formatOrderLifecycleLabel(order, paidPaise = 0, verifiedStages = [], hasAssignment = false) {
  const status = order.status;
  if (status === 'submitted') return 'Submitted · Awaiting writer';
  if (status === 'quoted') return 'Quoted · Awaiting confirmation';
  if (status === 'quote_confirmed') return 'Awaiting payment / writer match';
  if (status === 'matching') return 'Matching writer';
  if (status === 'assigned') {
    const total = Number(order.total_amount_paise ?? 0);
    const advPercent = Number(order.advance_percent ?? 30);
    const required = total > 0 ? Math.ceil((total * advPercent) / 100) : 0;
    if (verifiedStages.includes('runner_to_writer')) return 'With writer';
    if (verifiedStages.includes('customer_to_runner')) return 'With runner';
    if (required > 0 && paidPaise >= required) return 'Payment confirmed · Awaiting pickup';
    if (hasAssignment) return 'Writer selected · Awaiting payment';
    return 'Assigned';
  }
  if (status === 'in_progress') return 'Manual in progress';
  if (status === 'ready_for_collection') return 'Ready for return pickup';
  if (status === 'out_for_delivery') return 'Out for delivery';
  if (status === 'completed') return 'Delivered';
  if (status === 'cancellation_requested') return 'Cancellation requested';
  if (status === 'disputed') return 'Disputed';
  if (status === 'cancelled') return 'Cancelled';
  if (status === 'expired') return 'Expired';
  return String(status || '').replaceAll('_', ' ');
}

export function validateRunnerApplicationInput(input) {
  const name = String(input?.name ?? '').trim();
  const phone = String(input?.phone ?? '').trim();
  const college = String(input?.college ?? '').trim();
  const areas = String(input?.areas ?? '').trim();

  if (name.length < 2) return 'Enter your full name.';
  if (phone.length < 8 || phone.length > 20 || !/^[+\d\s()-]{8,20}$/.test(phone)) {
    return 'Enter a valid phone number (8 to 20 digits).';
  }
  if (college.length < 2) return 'Enter your college or institution.';
  if (input?.own !== 'yes' && input?.own !== 'no') return 'Select whether you have your own delivery team.';
  if (input?.echo !== 'yes' && input?.echo !== 'no') return 'Select whether you would like to use ECHO’s delivery network.';
  if (input?.partner !== 'Independent' && input?.partner !== 'ECHO-appointed') return 'Choose a valid partner arrangement.';
  if (areas.length < 2) return 'Enter the service areas you can cover.';
  if (input?.campus !== 'yes' && input?.campus !== 'no') return 'Select whether you can visit campus when required.';
  return null;
}

export function formatMoneyInr(paise) {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format((Number(paise) || 0) / 100);
}
