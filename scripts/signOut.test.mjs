import assert from 'node:assert/strict';
import test from 'node:test';
import { signOutAndRedirect } from '../src/auth/signOut.js';

test('successful sign-out redirects to the public homepage and replaces history', async () => {
  let signOutCalls = 0;
  const navigations = [];
  await signOutAndRedirect(
    { signOut: async () => { signOutCalls += 1; return { error: null }; } },
    (...args) => navigations.push(args),
  );
  assert.equal(signOutCalls, 1);
  assert.deepEqual(navigations, [['/', { replace: true }]]);
});

test('Supabase sign-out errors do not redirect and are returned to the UI', async () => {
  const error = new Error('session revoke failed');
  const navigations = [];
  await assert.rejects(
    signOutAndRedirect({ signOut: async () => ({ error }) }, (...args) => navigations.push(args)),
    error,
  );
  assert.deepEqual(navigations, []);
});

test('a rejected sign-out request does not redirect', async () => {
  const error = new Error('network unavailable');
  const navigations = [];
  await assert.rejects(
    signOutAndRedirect({ signOut: async () => { throw error; } }, (...args) => navigations.push(args)),
    error,
  );
  assert.deepEqual(navigations, []);
});

test('missing Supabase auth reports failure instead of pretending to log out', async () => {
  const navigations = [];
  await assert.rejects(signOutAndRedirect(null, (...args) => navigations.push(args)), /Authentication is unavailable/);
  assert.deepEqual(navigations, []);
});
