import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  PROFILE_PHOTO_MAX_BYTES,
  base64ToProfilePhotoFile,
  buildProfilePhotoPath,
  buildProfileSavePayloads,
  formatSavedAddressesText,
  parseSavedAddressesText,
  redactProfileDiagnostics,
  validateProfileFormInput,
  validateProfilePhotoFile,
} from '../src/lib/profileMedia.js';

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('validateProfilePhotoFile supports JPG, JPEG, PNG, and WebP within 5 MB and rejects invalid files', () => {
  assert.deepEqual(
    validateProfilePhotoFile({ name: 'avatar.jpg', type: 'image/jpeg', size: 1024 }),
    { valid: true, mime: 'image/jpeg', error: null },
  );
  assert.deepEqual(
    validateProfilePhotoFile({ name: 'photo.JPEG', type: 'image/jpg', size: 2048 }),
    { valid: true, mime: 'image/jpeg', error: null },
  );
  assert.deepEqual(
    validateProfilePhotoFile({ name: 'pic.png', type: 'image/png', size: 5000 }),
    { valid: true, mime: 'image/png', error: null },
  );
  assert.deepEqual(
    validateProfilePhotoFile({ name: 'pic.webp', type: '', size: 4096 }),
    { valid: true, mime: 'image/webp', error: null },
  );

  // Reject unsupported types
  assert.equal(validateProfilePhotoFile({ name: 'doc.pdf', type: 'application/pdf', size: 1000 }).valid, false);
  assert.equal(validateProfilePhotoFile({ name: 'photo.heic', type: 'image/heic', size: 1000 }).valid, false);
  // Reject mismatched extension & MIME
  assert.equal(validateProfilePhotoFile({ name: 'fake.jpg', type: 'image/png', size: 1000 }).valid, false);
  // Reject empty or > 5 MB
  assert.equal(validateProfilePhotoFile({ name: 'empty.jpg', type: 'image/jpeg', size: 0 }).valid, false);
  assert.equal(
    validateProfilePhotoFile({ name: 'huge.png', type: 'image/png', size: PROFILE_PHOTO_MAX_BYTES + 1 }).valid,
    false,
  );
});

test('base64ToProfilePhotoFile decodes native picker payloads cleanly and rejects unsupported payloads', () => {
  const samplePngBase64 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]).toString('base64');
  const ok = base64ToProfilePhotoFile({
    base64: samplePngBase64,
    mimeType: 'image/png',
    fileName: 'camera shot.png',
  });
  assert.equal(ok.error, null);
  assert.ok(ok.file);
  assert.equal(ok.file.type, 'image/png');
  assert.equal(ok.file.name, 'camera shot.png');
  assert.equal(ok.file.size, 9);

  const badMime = base64ToProfilePhotoFile({
    base64: samplePngBase64,
    mimeType: 'image/heic',
    fileName: 'pic.heic',
  });
  assert.equal(badMime.file, null);
  assert.match(badMime.error, /Unsupported image/i);
});

test('buildProfilePhotoPath scopes uploads strictly to authenticated user folder', () => {
  const pathStr = buildProfilePhotoPath('user-123', 'my avatar (1).jpeg');
  assert.match(pathStr, /^user-123\/[a-zA-Z0-9-]+-my_avatar__1_\.jpeg$/);
});

test('Saved addresses preserve raw newlines during editing and validate cleanly before save', () => {
  assert.equal(formatSavedAddressesText(['Room 12, Hostel A', 'Gate 2']), 'Room 12, Hostel A\nGate 2');
  assert.deepEqual(parseSavedAddressesText('Room 12, Hostel A\n\n  Gate 2  \n'), ['Room 12, Hostel A', 'Gate 2']);

  assert.match(
    validateProfileFormInput({
      profile: { full_name: '   ', phone: '' },
      details: {},
      savedAddressesText: '',
    }) || '',
    /enter your full name/i,
  );

  const elevenAddresses = Array.from({ length: 11 }, (_, i) => `Address ${i + 1}`).join('\n');
  assert.match(
    validateProfileFormInput({
      profile: { full_name: 'Aarav', phone: '9876543210' },
      details: {},
      savedAddressesText: elevenAddresses,
    }) || '',
    /up to 10/i,
  );

  assert.equal(
    validateProfileFormInput({
      profile: { full_name: 'Aarav Kulkarni', phone: '+91 9876543210' },
      details: { student_course: 'B.Tech', student_branch: 'CSE', transport_mode: 'Walking' },
      savedAddressesText: 'Hostel B\nMain Gate',
    }),
    null,
  );
});

test('buildProfileSavePayloads preserves role fields, strips unexpected keys, and enforces DB constraints', () => {
  const { coreProfilePayload, detailsPayload } = buildProfileSavePayloads({
    userId: 'u-1',
    profile: { full_name: '  Riya Patil  ', phone: ' 9876501234 ' },
    details: {
      unexpected_stale_col: 'should-not-pass',
      gender: '',
      student_course: 'B.Pharm',
      student_branch: 'CSE',
      transport_mode: 'Walking',
      vehicle_type: 'Scooter',
      writer_handwriting_type: '  Neat cursive  ',
      writer_accepts_rush: true,
      writer_diagram_capability: false,
      city: ' Pune ',
    },
    savedAddressesText: 'Block A\nLibrary Desk',
    avatarPath: 'u-1/uuid-pic.jpg',
    nowIso: '2026-12-10T18:00:00.000Z',
  });

  assert.deepEqual(coreProfilePayload, {
    id: 'u-1',
    full_name: 'Riya Patil',
    phone: '9876501234',
    avatar_path: 'u-1/uuid-pic.jpg',
    updated_at: '2026-12-10T18:00:00.000Z',
  });

  assert.equal('unexpected_stale_col' in detailsPayload, false);
  assert.equal(detailsPayload.gender, null);
  assert.equal(detailsPayload.student_course, 'B.Pharm');
  assert.equal(detailsPayload.student_branch, null); // cleared when not B.Tech
  assert.equal(detailsPayload.transport_mode, 'Walking');
  assert.equal(detailsPayload.vehicle_type, null); // cleared when not Own vehicle
  assert.equal(detailsPayload.writer_handwriting_type, 'Neat cursive');
  assert.equal(detailsPayload.writer_accepts_rush, true);
  assert.equal(detailsPayload.writer_diagram_capability, false);
  assert.equal(detailsPayload.city, 'Pune');
  assert.deepEqual(detailsPayload.saved_addresses, ['Block A', 'Library Desk']);
});

test('redactProfileDiagnostics scrubs tokens, signed URLs, and PII', () => {
  const sanitized = redactProfileDiagnostics({
    access_token: 'secret-jwt',
    signedUrl: 'https://example.supabase.co/storage/v1/object/sign/profile-photos/u1/a.jpg?token=xyz',
    email: 'student@college.edu',
    phone: '9876543210',
    hasAvatar: true,
    sizeBytes: 12345,
  });

  assert.equal(sanitized.access_token, '[redacted]');
  assert.equal(sanitized.signedUrl, '[redacted]');
  assert.equal(sanitized.email, '[redacted]');
  assert.equal(sanitized.phone, '[redacted]');
  assert.equal(sanitized.hasAvatar, true);
  assert.equal(sanitized.sizeBytes, 12345);
});

test('Android native plugin and ProfileWorkspace wiring match requirements', () => {
  const pluginJava = read('android/app/src/main/java/shop/echoscribe/app/ProfilePhotoPickerPlugin.java');
  const mainActivityJava = read('android/app/src/main/java/shop/echoscribe/app/MainActivity.java');
  const workflowsTsx = read('src/pages/Workflows.tsx');
  const workflowsCss = read('src/workflows.css');

  assert.match(pluginJava, /@CapacitorPlugin\(name = "ProfilePhotoPicker"\)/);
  assert.match(pluginJava, /ACTION_PICK_IMAGES/);
  assert.match(pluginJava, /ACTION_OPEN_DOCUMENT/);
  assert.match(pluginJava, /MAX_PHOTO_BYTES = 5 \* 1024 \* 1024/);

  assert.match(mainActivityJava, /registerPlugin\(ProfilePhotoPickerPlugin\.class\)/);

  assert.match(workflowsTsx, /pickProfilePhotoFromNativeAndroid/);
  assert.match(workflowsTsx, /noValidate/);
  assert.match(workflowsTsx, /maybeSingle\(\)/);
  assert.match(workflowsTsx, /savingRef\.current/);
  assert.match(workflowsCss, /\.profile-photo-input-hidden/);
});

test('ProfileWorkspace save handler resets savingRef and busy state in finally block to allow retries on error', () => {
  const workflowsTsx = read('src/pages/Workflows.tsx');
  assert.match(workflowsTsx, /try\s*\{[\s\S]*\}[\s\S]*finally\s*\{[\s\S]*savingRef\.current\s*=\s*false/);
});
