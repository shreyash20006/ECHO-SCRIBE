export const CANONICAL_APP_ORIGIN: 'https://www.echoscribe.shop';
export const HANDOVER_STAGES: readonly [
  'customer_to_runner',
  'runner_to_writer',
  'writer_to_runner',
  'runner_to_customer',
];
export const STUDENT_ALLOWED_HANDOVER_STAGES: readonly ['customer_to_runner', 'runner_to_customer'];

export function isStudentHandoverStage(stage: string): boolean;
export function isOpaqueHandoverRef(value: string | null | undefined): boolean;
export function buildSecureHandoverQrValue(handoverRef: string): string;
export function extractOpaqueHandoverRef(rawInput: string | null | undefined): string;
export function normalizeHandoverOtpInput(raw: string | null | undefined): string;
export function mapHandoverErrorMessage(rawMessage: string | null | undefined): string;
