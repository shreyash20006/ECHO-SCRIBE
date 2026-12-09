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

const root = process.cwd();
const migrationSql = fs.readFileSync(
  path.join(root, 'supabase', 'migrations', '20261209120000_end_to_end_workflow_repair.sql'),
  'utf8',
);
const notifAndCodMigrationSql = fs.readFileSync(
  path.join(root, 'supabase', 'migrations', '20261209140000_order_notifications_and_cod_fixes.sql'),
  'utf8',
);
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
