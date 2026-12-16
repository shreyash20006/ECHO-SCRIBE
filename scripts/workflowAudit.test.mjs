import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  formatOrderLifecycleLabel,
  isRunnerActiveOperational,
  isRunnerPendingStatus,
  isValidOrderTransition,
  isValidRunnerApplicationTransition,
  pickPreferredRunnerApplication,
  validateRunnerApplicationInput,
} from '../src/lib/workflowState.js';
import {
  buildSecureHandoverQrValue,
  extractOpaqueHandoverRef,
  isOpaqueHandoverRef,
  isStudentHandoverStage,
  mapHandoverErrorMessage,
  normalizeHandoverOtpInput,
} from '../src/lib/handoverQr.js';

const root = process.cwd();
const migrationSql = fs.readFileSync(
  path.join(root, 'supabase', 'migrations', '20261209120000_end_to_end_workflow_repair.sql'),
  'utf8',
);
const notifAndCodMigrationSql = fs.readFileSync(
  path.join(root, 'supabase', 'migrations', '20261209140000_order_notifications_and_cod_fixes.sql'),
  'utf8',
);
const day1MigrationSql = fs.readFileSync(
  path.join(root, 'supabase', 'migrations', '20261209160000_day1_cancellation_and_qr_handover_hardening.sql'),
  'utf8',
);
const indexCss = fs.readFileSync(path.join(root, 'src', 'index.css'), 'utf8');
const workflowsTsx = fs.readFileSync(path.join(root, 'src', 'pages', 'Workflows.tsx'), 'utf8');
const adminRunnerTsx = fs.readFileSync(path.join(root, 'src', 'components', 'AdminRunnerApplications.tsx'), 'utf8');
const adminOpsTsx = fs.readFileSync(path.join(root, 'src', 'components', 'AdminOperationsSections.tsx'), 'utf8');

test('Runner application validation enforces all required fields and phone rules', () => {
  assert.equal(validateRunnerApplicationInput({}), 'Enter your full name.');
  assert.equal(
    validateRunnerApplicationInput({ name: 'Asha', phone: '123', college: 'COEP', own: 'no', echo: 'yes', partner: 'Independent', areas: 'Pune', campus: 'yes' }),
    'Enter a valid phone number (8 to 20 digits).',
  );
  assert.equal(
    validateRunnerApplicationInput({ name: 'Asha', phone: '9876543210', college: 'COEP', own: 'no', echo: 'yes', partner: '', areas: 'Pune', campus: 'yes' }),
    'Choose a valid partner arrangement.',
  );
  assert.equal(
    validateRunnerApplicationInput({ name: 'Asha', phone: '9876543210', college: 'COEP', own: 'no', echo: 'yes', partner: 'Independent', areas: 'Shivajinagar', campus: 'yes' }),
    null,
  );
});

test('Runner application state machine blocks invalid transitions and preserves valid flow', () => {
  assert.equal(isValidRunnerApplicationTransition('draft', 'submitted'), true);
  assert.equal(isValidRunnerApplicationTransition('submitted', 'pending_review'), true);
  assert.equal(isValidRunnerApplicationTransition('pending_review', 'approved'), true);
  assert.equal(isValidRunnerApplicationTransition('pending_review', 'rejected'), true);
  assert.equal(isValidRunnerApplicationTransition('pending_review', 'changes_requested'), true);
  assert.equal(isValidRunnerApplicationTransition('changes_requested', 'pending_review'), true);

  // Negative transitions
  assert.equal(isValidRunnerApplicationTransition('rejected', 'approved'), false);
  assert.equal(isValidRunnerApplicationTransition('approved', 'pending_review'), false);
  assert.equal(isValidRunnerApplicationTransition('approved', 'draft'), false);
});

test('Runner dashboard activation blocks pending, rejected, changes_requested, inactive, and suspended runners', () => {
  assert.equal(isRunnerPendingStatus('pending_review'), true);
  assert.equal(isRunnerPendingStatus('pending_verification'), true);
  assert.equal(isRunnerPendingStatus('approved'), false);

  assert.equal(isRunnerActiveOperational({ status: 'pending_review', operational_status: 'pending' }), false);
  assert.equal(isRunnerActiveOperational({ status: 'rejected', operational_status: 'pending' }), false);
  assert.equal(isRunnerActiveOperational({ status: 'changes_requested', operational_status: 'pending' }), false);
  assert.equal(isRunnerActiveOperational({ status: 'approved', operational_status: 'suspended' }), false);
  assert.equal(isRunnerActiveOperational({ status: 'approved', operational_status: 'inactive' }), false);
  assert.equal(isRunnerActiveOperational({ status: 'approved', operational_status: 'active' }), true);

  assert.equal(
    pickPreferredRunnerApplication([
      { id: 'pending-new', status: 'pending_verification', operational_status: 'inactive' },
      { id: 'approved-active', status: 'approved', operational_status: 'active' },
    ])?.id,
    'approved-active',
  );
});

test('Order lifecycle state machine enforces valid progression and blocks arbitrary jumps', () => {
  assert.equal(isValidOrderTransition('submitted', 'assigned'), true);
  assert.equal(isValidOrderTransition('submitted', 'quoted'), true);
  assert.equal(isValidOrderTransition('quoted', 'quote_confirmed'), true);
  assert.equal(isValidOrderTransition('assigned', 'in_progress'), true);
  assert.equal(isValidOrderTransition('in_progress', 'ready_for_collection'), true);
  assert.equal(isValidOrderTransition('ready_for_collection', 'out_for_delivery'), true);
  assert.equal(isValidOrderTransition('out_for_delivery', 'completed'), true);
  assert.equal(isValidOrderTransition('completed', 'disputed'), true);
  assert.equal(isValidOrderTransition('disputed', 'completed'), true);

  // Negative transitions
  assert.equal(isValidOrderTransition('submitted', 'completed'), false);
  assert.equal(isValidOrderTransition('submitted', 'out_for_delivery'), false);
  assert.equal(isValidOrderTransition('cancelled', 'in_progress'), false);
  assert.equal(isValidOrderTransition('completed', 'submitted'), false);
});

test('Order lifecycle label maps connected marketplace stages accurately', () => {
  assert.equal(formatOrderLifecycleLabel({ status: 'submitted' }), 'Submitted · Awaiting writer');
  assert.equal(
    formatOrderLifecycleLabel({ status: 'assigned', total_amount_paise: 10000, advance_percent: 30 }, 0, [], true),
    'Writer selected · Awaiting payment',
  );
  assert.equal(
    formatOrderLifecycleLabel({ status: 'assigned', total_amount_paise: 10000, advance_percent: 30 }, 3000, [], true),
    'Payment confirmed · Awaiting pickup',
  );
  assert.equal(
    formatOrderLifecycleLabel({ status: 'assigned', total_amount_paise: 10000, advance_percent: 30 }, 3000, ['customer_to_runner'], true),
    'With runner',
  );
  assert.equal(
    formatOrderLifecycleLabel({ status: 'assigned', total_amount_paise: 10000, advance_percent: 30 }, 3000, ['customer_to_runner', 'runner_to_writer'], true),
    'With writer',
  );
  assert.equal(formatOrderLifecycleLabel({ status: 'ready_for_collection' }), 'Ready for return pickup');
  assert.equal(formatOrderLifecycleLabel({ status: 'completed' }), 'Delivered');
});

test('SQL repair migration keeps RLS enabled, enforces atomic task claiming, and secures admin RPCs', () => {
  assert.equal(/disable\s+row\s+level\s+security/i.test(migrationSql), false);
  assert.match(migrationSql, /revoke\s+delete\s+on\s+public\.delivery_partner_applications/i);
  assert.match(migrationSql, /unique\s*\(order_id,\s*job_phase\)/i);
  assert.match(migrationSql, /'first_pickup'/);
  assert.match(migrationSql, /'return_pickup'/);
  assert.match(migrationSql, /select\s+\*\s+into\s+v_offer\s+from\s+public\.runner_job_offers[\s\S]*for\s+update/i);
  assert.match(migrationSql, /admin_review_delivery_application[\s\S]*private\.is_admin\(\)/i);
  assert.match(migrationSql, /admin_review_delivery_application[\s\S]*application_review_events/i);
  assert.match(migrationSql, /admin_assign_runner[\s\S]*update\s+public\.handover_challenges/i);
  assert.equal(/admin_otp_verification_events[\s\S]*?code_hash[\s\S]*?from\s+public\.handover_challenges/i.test(migrationSql), false);
});

test('Frontend portals contain required confirmation copy and real error/retry handling', () => {
  assert.match(workflowsTsx, /Application submitted successfully!/);
  assert.match(workflowsTsx, /Your application is now under Admin review\. We will notify you once a decision is made\./);
  assert.match(workflowsTsx, /You cannot accept orders until your application is approved\./);
  assert.match(workflowsTsx, /Congratulations! Your ECHO SCRIBE Runner application has been approved\./);
  assert.match(workflowsTsx, /Your application is under review\. You cannot accept orders yet\./);
  assert.match(workflowsTsx, /Availability toggle disabled until approval/);
  assert.match(workflowsTsx, /Pickup History/);
  assert.match(workflowsTsx, /Delivery History/);
  assert.match(adminRunnerTsx, /Pending Applications/);
  assert.match(adminRunnerTsx, /Approved Applications/);
  assert.match(adminRunnerTsx, /Rejected Applications/);
  assert.match(adminRunnerTsx, /Request Changes/);
  assert.match(adminOpsTsx, /admin_list_students/);
  assert.match(adminOpsTsx, /admin_otp_verification_events/);
  assert.match(adminOpsTsx, /admin_system_audit_logs/);
});

import {
  buildStorageObjectPath,
  buildTusMetadata,
  fileSignature,
  formatBytes,
  formatFileTypeLabel,
  shouldUseResumableUpload,
  validateReferenceFile,
} from '../src/lib/referenceUpload.js';

const storageMigrationSql = fs.readFileSync(
  path.join(root, 'supabase', 'migrations', '20261209130000_order_reference_storage_and_rls.sql'),
  'utf8',
);
const uploaderTsx = fs.readFileSync(path.join(root, 'src', 'components', 'StudentReferenceUploader.tsx'), 'utf8');
const previewModalTsx = fs.readFileSync(path.join(root, 'src', 'components', 'FilePreviewModal.tsx'), 'utf8');

test('Student upload validation supports small/large PDFs and JPG/JPEG/PNG/WEBP while blocking invalid files', () => {
  const smallPdf = validateReferenceFile({ name: 'notes.pdf', type: 'application/pdf', size: 512_000 });
  assert.equal(smallPdf.valid, true);
  assert.equal(smallPdf.mime, 'application/pdf');
  assert.equal(shouldUseResumableUpload(512_000), false);

  const largePdf = validateReferenceFile({ name: 'manual-scan.pdf', type: 'application/pdf', size: 15 * 1024 * 1024 });
  assert.equal(largePdf.valid, true);
  assert.equal(shouldUseResumableUpload(15 * 1024 * 1024), true);

  for (const [name, type] of [
    ['page1.jpg', 'image/jpeg'],
    ['page2.jpeg', 'image/jpeg'],
    ['diagram.png', 'image/png'],
    ['cover.webp', 'image/webp'],
  ]) {
    const res = validateReferenceFile({ name, type, size: 250_000 });
    assert.equal(res.valid, true, `Expected ${name} to be valid`);
  }

  // Negative cases: unsupported extension, mismatched MIME, empty, oversized
  assert.equal(validateReferenceFile({ name: 'script.exe', type: 'application/octet-stream', size: 1000 }).valid, false);
  assert.equal(validateReferenceFile({ name: 'fake.pdf', type: 'image/png', size: 1000 }).valid, false);
  assert.equal(validateReferenceFile({ name: 'empty.pdf', type: 'application/pdf', size: 0 }).valid, false);
  assert.equal(
    validateReferenceFile({ name: 'huge.pdf', type: 'application/pdf', size: 30 * 1024 * 1024 }, { maxFileBytes: 26214400 }).valid,
    false,
  );
});

test('Upload helpers generate scoped paths, duplicate signatures, TUS metadata, and readable sizes', () => {
  const pathStr = buildStorageObjectPath('student-123', 'Lab Manual #1.pdf');
  assert.match(pathStr, /^student-123\/[0-9a-zA-Z-]+-Lab_Manual__1\.pdf$/);

  assert.equal(
    fileSignature({ name: 'a.png', size: 1200, lastModified: 42 }),
    fileSignature({ name: 'a.png', size: 1200, lastModified: 42 }),
  );
  assert.notEqual(
    fileSignature({ name: 'a.png', size: 1200, lastModified: 42 }),
    fileSignature({ name: 'a.png', size: 1201, lastModified: 42 }),
  );

  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(2048), '2.0 KB');
  assert.equal(formatBytes(1024 * 1024), '1.00 MB');
  assert.equal(formatFileTypeLabel('application/pdf', 'x.pdf'), 'PDF Document');

  const meta = buildTusMetadata('order-references', 'u1/f1.pdf', 'application/pdf');
  assert.match(meta, /bucketName /);
  assert.match(meta, /objectName /);
  assert.match(meta, /contentType /);
});

test('Storage migration enforces owner-only reads, protects submitted order_files from deletion, and keeps RLS enabled', () => {
  assert.equal(/disable\s+row\s+level\s+security/i.test(storageMigrationSql), false);
  assert.match(storageMigrationSql, /order_ref_read_participants[\s\S]*\(storage\.foldername\(name\)\)\[1\]\s*=\s*\(select auth\.uid\(\)\)::text/i);
  assert.match(storageMigrationSql, /order_ref_delete_unsubmitted_own[\s\S]*not exists\s*\([\s\S]*from public\.order_files f/i);
  assert.match(storageMigrationSql, /order_files_read_participants_admin[\s\S]*customer_id\s*=\s*\(select auth\.uid\(\)\)/i);
  assert.match(storageMigrationSql, /revoke insert, update, delete on public\.order_files from anon, authenticated/i);
  assert.match(storageMigrationSql, /get_reference_upload_config/i);
});

test('Uploader and preview modal expose progress, retry, zoom/fit, PDF pagination, and refresh URL controls', () => {
  assert.match(uploaderTsx, /Retry/);
  assert.match(uploaderTsx, /Maximize/);
  assert.match(uploaderTsx, /Replace/);
  assert.match(uploaderTsx, /Remove/);
  assert.match(uploaderTsx, /upload-progress-bar/);
  assert.match(uploaderTsx, /Refresh URL/);
  assert.match(previewModalTsx, /Fit screen/);
  assert.match(previewModalTsx, /Zoom in/);
  assert.match(previewModalTsx, /Zoom out/);
  assert.match(previewModalTsx, /Previous PDF page/);
  assert.match(previewModalTsx, /Next PDF page/);
  assert.match(previewModalTsx, /Minimize/);
  assert.match(previewModalTsx, /Close/);
});

test('Order notification, writer wildcard, COD on assigned order, and Razorpay ambiguity fixes stay intact', () => {
  assert.match(notifAndCodMigrationSql, /'everything'/i);
  assert.match(notifAndCodMigrationSql, /order_offers f/);
  assert.match(notifAndCodMigrationSql, /status in \('quote_confirmed', 'matching', 'assigned'\)/);
  assert.match(notifAndCodMigrationSql, /sum\(p\.amount_paise\)/);
});

test('Day 1 opaque QR helpers never embed raw OTPs or location.origin and block writer-only stages for students', () => {
  const validRef = 'echohv_0123456789abcdef0123456789abcdef';
  assert.equal(isOpaqueHandoverRef(validRef), true);
  assert.equal(isOpaqueHandoverRef('123456'), false);
  assert.throws(() => buildSecureHandoverQrValue('123456'), /opaque/);

  const qr = buildSecureHandoverQrValue(validRef);
  assert.equal(qr, `https://www.echoscribe.shop/app/handover?ref=${validRef}`);
  assert.doesNotMatch(qr, /localhost/);
  assert.doesNotMatch(qr, /code=/);

  assert.equal(extractOpaqueHandoverRef(qr), validRef);
  assert.equal(extractOpaqueHandoverRef('https://www.echoscribe.shop/app/handover?order=o1&stage=runner_to_customer&code=654321'), '');
  assert.equal(extractOpaqueHandoverRef(validRef.toUpperCase()), validRef);

  assert.equal(isStudentHandoverStage('customer_to_runner'), true);
  assert.equal(isStudentHandoverStage('runner_to_customer'), true);
  assert.equal(isStudentHandoverStage('runner_to_writer'), false);
  assert.equal(isStudentHandoverStage('writer_to_runner'), false);

  assert.equal(normalizeHandoverOtpInput(' 12-34 56 '), '123456');
  assert.match(mapHandoverErrorMessage('Handover expired'), /10-minute window/);
  assert.match(mapHandoverErrorMessage('already been used'), /already been used/);
});

test('Day 1 cancellation restore, student handover UI, no-OTP-in-URL QR, and safe-area CSS rules hold', () => {
  assert.doesNotMatch(adminOpsTsx, /p_restore_status:\s*'submitted'/);
  assert.doesNotMatch(workflowsTsx, /\$\{location\.origin\}\/app\/handover/);
  assert.doesNotMatch(workflowsTsx, /verify_handover_code[^\n]*params\.get/);
  assert.match(workflowsTsx, /For your security, one-time codes are never read from URL parameters/);
  assert.match(workflowsTsx, /createStudentHandover/);
  assert.match(workflowsTsx, /verifyStudentHandover/);
  assert.match(day1MigrationSql, /add column if not exists previous_status/i);
  assert.match(day1MigrationSql, /create_handover_challenge/i);
  assert.match(day1MigrationSql, /verify_handover_reference/i);
  assert.match(day1MigrationSql, /ref_hash/i);
  assert.match(indexCss, /--safe-top:env\(safe-area-inset-top,0px\)/);
  assert.match(indexCss, /--safe-bottom:env\(safe-area-inset-bottom,0px\)/);
});

const day16SqlTestHarness = fs.readFileSync(
  path.join(root, 'scripts', 'day1_6_db_security_test.sql'),
  'utf8',
);

test('Day 1.6 P0 ACL hardening revokes PUBLIC and anon on every migration RPC', () => {
  const requiredFns = [
    'public.customer_request_cancellation(uuid, text)',
    'public.admin_resolve_cancellation_request(uuid, boolean, public.order_status, text)',
    'public.create_handover_challenge(uuid, public.handover_stage)',
    'public.create_handover_code(uuid, public.handover_stage)',
    'public.verify_handover_reference(text)',
    'public.verify_handover_code(uuid, public.handover_stage, text)',
  ];
  for (const sig of requiredFns) {
    const escaped = sig.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    assert.match(day1MigrationSql, new RegExp(`revoke all on function ${escaped} from public, anon;`, 'i'));
    assert.match(day1MigrationSql, new RegExp(`grant execute on function ${escaped} to authenticated;`, 'i'));
  }
  assert.match(
    day1MigrationSql,
    /revoke all on function public\.create_marketplace_event_notifications\(\) from public, anon, authenticated;/i,
  );
  assert.doesNotMatch(day1MigrationSql, /grant execute on function public\.create_marketplace_event_notifications\(\) to authenticated/i);
});

test('Day 1.6 P0/P1 verify_handover_reference fixes attempt persistence, zero-leakage, expiry boundary, state guards, and lock order', () => {
  // Attempts increment must commit via `return query select false, null::uuid, null::public.handover_stage, null::public.order_status`
  // and MUST NOT be followed immediately by `raise exception`.
  assert.match(
    day1MigrationSql,
    /if not v_is_authorized then[\s\S]*?set attempts = attempts \+ 1[\s\S]*?return query select false, null::uuid, null::public\.handover_stage, null::public\.order_status;/i,
  );
  assert.doesNotMatch(
    day1MigrationSql,
    /set attempts = attempts \+ 1 where id = v_challenge\.id;\s*raise exception/i,
  );

  // Expiry boundary must use <= now()
  assert.match(day1MigrationSql, /v_challenge\.expires_at <= now\(\)/i);
  assert.doesNotMatch(day1MigrationSql, /v_challenge\.expires_at < now\(\)/i);

  // Blocked order statuses & duplicate stage verification enforced on backend
  assert.match(
    day1MigrationSql,
    /v_order\.status in \('cancellation_requested', 'cancelled', 'disputed', 'expired', 'completed'\)/i,
  );
  assert.match(day1MigrationSql, /This handover stage has already been verified/i);

  // Canonical lock ordering in verify_handover_reference: orders FOR UPDATE before handover_challenges FOR UPDATE
  const verifyRefSection = day1MigrationSql.slice(
    day1MigrationSql.indexOf('create or replace function public.verify_handover_reference'),
    day1MigrationSql.indexOf('create or replace function public.verify_handover_code'),
  );
  const lockOrdersIdx = verifyRefSection.indexOf('from public.orders o');
  const lockChallengeIdx = verifyRefSection.indexOf('from public.handover_challenges hc\n  where hc.ref_hash = v_ref_hash\n  for update');
  assert.ok(lockOrdersIdx > 0 && lockChallengeIdx > lockOrdersIdx);
});

test('Day 1.6 P1 cancellation integrity avoids duplicate events/notifications, flags unverified backfill, and guards disputed orders', () => {
  const custCancelSection = day1MigrationSql.slice(
    day1MigrationSql.indexOf('create or replace function public.customer_request_cancellation'),
    day1MigrationSql.indexOf('create or replace function public.admin_resolve_cancellation_request'),
  );
  assert.doesNotMatch(custCancelSection, /insert into public\.marketplace_order_events/i);

  assert.match(day1MigrationSql, /idx_cancellation_requests_one_pending_per_order/i);
  assert.match(day1MigrationSql, /needs_status_review/i);
  assert.match(day1MigrationSql, /'matching'/i);
  assert.match(day1MigrationSql, /'in_progress'/i);
  assert.match(day1MigrationSql, /v_order\.status <> 'cancellation_requested'/i);
  assert.match(day1MigrationSql, /if new\.event_type = 'order\.cancellation_approved' then\s*return new;/i);
  assert.match(day16SqlTestHarness, /TEST 15 FAILED/);
  assert.match(day16SqlTestHarness, /TEST 16 FAILED/);
});
