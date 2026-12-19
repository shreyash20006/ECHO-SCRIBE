import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  ECHO_CONNECT_PAGE_KEY,
  startMentorshipPresenceCore,
} from '../src/lib/mentorshipPresenceCore.js';

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function createMockEventTarget() {
  const listeners = new Map();
  return {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatch(type) {
      for (const fn of listeners.get(type) ?? []) fn();
    },
  };
}

function createSimulatedEchoConnectBackend() {
  let clock = 1_700_000_000_000;
  const visits = new Map(); // visit_id -> { page_key, created_at }
  const presence = new Map(); // anonymous_tab_id -> { page_key, last_seen_at, expires_at }
  const subscribers = new Set();
  let failNext = false;

  const cleanup = () => {
    for (const [tabId, row] of presence.entries()) {
      if (row.expires_at <= clock) presence.delete(tabId);
    }
  };

  const snapshot = () => {
    cleanup();
    return {
      ok: true,
      page_key: ECHO_CONNECT_PAGE_KEY,
      live_now: presence.size,
      total_visits: visits.size,
    };
  };

  const notifyRealtime = () => {
    for (const cb of subscribers) cb();
  };

  const fetchImpl = async (_url, init) => {
    if (failNext) {
      return { ok: false, status: 503, json: async () => ({ error: 'Service unavailable' }) };
    }
    const payload = JSON.parse(String(init?.body || '{}'));
    if (payload.page_key !== ECHO_CONNECT_PAGE_KEY) {
      return { ok: false, status: 400, json: async () => ({ error: 'Unsupported page_key' }) };
    }
    if (!UUID_RE.test(String(payload.anonymous_tab_id || ''))) {
      return { ok: false, status: 400, json: async () => ({ error: 'Invalid anonymous_tab_id' }) };
    }

    if (payload.action === 'visit') {
      if (!UUID_RE.test(String(payload.visit_id || ''))) {
        return { ok: false, status: 400, json: async () => ({ error: 'Invalid visit_id' }) };
      }
      if (!visits.has(payload.visit_id)) {
        visits.set(payload.visit_id, { page_key: payload.page_key, created_at: clock });
      }
      presence.set(payload.anonymous_tab_id, {
        page_key: payload.page_key,
        last_seen_at: clock,
        expires_at: clock + 45_000,
      });
      notifyRealtime();
      return { ok: true, status: 200, json: async () => snapshot() };
    }

    if (payload.action === 'heartbeat') {
      presence.set(payload.anonymous_tab_id, {
        page_key: payload.page_key,
        last_seen_at: clock,
        expires_at: clock + 45_000,
      });
      notifyRealtime();
      return { ok: true, status: 200, json: async () => snapshot() };
    }

    if (payload.action === 'release') {
      presence.delete(payload.anonymous_tab_id);
      notifyRealtime();
      return { ok: true, status: 200, json: async () => snapshot() };
    }

    return { ok: false, status: 400, json: async () => ({ error: 'Bad action' }) };
  };

  const mountClient = ({ visitId = crypto.randomUUID(), tabId = crypto.randomUUID(), strictModeDeferMs = 10 } = {}) => {
    const windowObj = createMockEventTarget();
    const documentObj = {
      ...createMockEventTarget(),
      visibilityState: 'visible',
    };
    const navigatorObj = {
      onLine: true,
      sendBeacon(_url, blob) {
        void blob.text().then(text => fetchImpl('', { method: 'POST', body: text }));
        return true;
      },
    };
    const realtimeClient = {
      channel() {
        const ch = {
          _cb: null,
          on(_ev, _filter, cb) {
            ch._cb = cb;
            subscribers.add(cb);
            return ch;
          },
          subscribe() {
            return ch;
          },
        };
        return ch;
      },
      async removeChannel(ch) {
        if (ch?._cb) subscribers.delete(ch._cb);
      },
    };

    let latest = { liveNow: null, totalVisits: null };
    const stop = startMentorshipPresenceCore({
      onMetrics: next => { latest = next; },
      visitId,
      tabId,
      supabaseUrl: 'https://example.supabase.co',
      supabaseKey: 'sb_publishable_test',
      realtimeClient,
      fetchImpl,
      navigatorObj,
      windowObj,
      documentObj,
      heartbeatMs: 15_000,
      totalRefreshMs: 30_000,
      strictModeDeferMs,
    });

    return {
      visitId,
      tabId,
      windowObj,
      documentObj,
      navigatorObj,
      getLatest: () => latest,
      stop,
    };
  };

  return {
    advanceTime(ms) {
      clock += ms;
    },
    setFailMode(val) {
      failNext = val;
    },
    snapshot,
    mountClient,
  };
}

const flush = (ms = 40) => new Promise(r => setTimeout(r, ms));

test('1 & 2. Two simultaneous tabs and two different browsers count 2 live and 2 total visits', async () => {
  const backend = createSimulatedEchoConnectBackend();
  const tabA = backend.mountClient();
  const tabB = backend.mountClient();

  await flush();
  assert.equal(tabB.getLatest().liveNow, 2);
  assert.equal(tabB.getLatest().totalVisits, 2);

  tabA.stop();
  tabB.stop();
  await flush();
});

test('3. Visitor opens and leaves decrements LIVE NOW without losing TOTAL VISITS', async () => {
  const backend = createSimulatedEchoConnectBackend();
  const tabA = backend.mountClient();
  const tabB = backend.mountClient();

  await flush();
  assert.equal(backend.snapshot().live_now, 2);

  tabA.stop();
  await flush();
  assert.equal(backend.snapshot().live_now, 1);
  assert.equal(backend.snapshot().total_visits, 2);

  tabB.stop();
  await flush();
  assert.equal(backend.snapshot().live_now, 0);
  assert.equal(backend.snapshot().total_visits, 2);
});

test('4. Browser Back navigation / pagehide sends release beacon cleanly', async () => {
  const backend = createSimulatedEchoConnectBackend();
  const tab = backend.mountClient();
  await flush();
  assert.equal(backend.snapshot().live_now, 1);

  tab.windowObj.dispatch('pagehide');
  await flush();
  assert.equal(backend.snapshot().live_now, 0);

  tab.stop();
  await flush();
});

test('5. Deliberate page refresh creates a new visit while replacing tab presence cleanly', async () => {
  const backend = createSimulatedEchoConnectBackend();
  const sharedTabId = crypto.randomUUID();

  const load1 = backend.mountClient({ tabId: sharedTabId, visitId: crypto.randomUUID() });
  await flush();
  assert.equal(backend.snapshot().live_now, 1);
  assert.equal(backend.snapshot().total_visits, 1);

  load1.stop();
  await flush();

  const load2 = backend.mountClient({ tabId: sharedTabId, visitId: crypto.randomUUID() });
  await flush();
  assert.equal(backend.snapshot().live_now, 1);
  assert.equal(backend.snapshot().total_visits, 2);

  load2.stop();
  await flush();
});

test('6. Network disconnect hides metrics and reconnect resumes heartbeat without double-counting visits', async () => {
  const backend = createSimulatedEchoConnectBackend();
  const tab = backend.mountClient();
  await flush();
  assert.equal(tab.getLatest().liveNow, 1);
  assert.equal(tab.getLatest().totalVisits, 1);

  tab.navigatorObj.onLine = false;
  tab.windowObj.dispatch('offline');
  assert.equal(tab.getLatest().liveNow, null);
  assert.equal(tab.getLatest().totalVisits, null);

  tab.navigatorObj.onLine = true;
  tab.windowObj.dispatch('online');
  await flush();
  assert.equal(tab.getLatest().liveNow, 1);
  assert.equal(tab.getLatest().totalVisits, 1);

  tab.stop();
  await flush();
});

test('7. Stale presence expiry removes inactive tabs automatically', async () => {
  const backend = createSimulatedEchoConnectBackend();
  const tab = backend.mountClient();
  await flush();
  assert.equal(backend.snapshot().live_now, 1);

  backend.advanceTime(46_000);
  assert.equal(backend.snapshot().live_now, 0);
  assert.equal(backend.snapshot().total_visits, 1);

  tab.stop();
  await flush();
});

test('8. Backend unavailable hides metrics safely without exposing fake counts', async () => {
  const backend = createSimulatedEchoConnectBackend();
  backend.setFailMode(true);
  const tab = backend.mountClient();
  await flush();

  assert.equal(tab.getLatest().liveNow, null);
  assert.equal(tab.getLatest().totalVisits, null);

  tab.stop();
  await flush();
});

test('9. Repeated React StrictMode mounts/renders register only one visit', async () => {
  const backend = createSimulatedEchoConnectBackend();
  const visitId = crypto.randomUUID();
  const tabId = crypto.randomUUID();

  // Mount 1 (StrictMode initial pass -> immediate unmount before defer timer fires)
  const firstPass = backend.mountClient({ visitId, tabId, strictModeDeferMs: 15 });
  firstPass.stop();
  // Mount 2 (StrictMode settled pass)
  const secondPass = backend.mountClient({ visitId, tabId, strictModeDeferMs: 15 });
  await flush(60);

  assert.equal(backend.snapshot().live_now, 1);
  assert.equal(backend.snapshot().total_visits, 1);

  secondPass.stop();
  await flush();
});

test('10. Simultaneous page visits & security/scope rules hold cleanly', async () => {
  const backend = createSimulatedEchoConnectBackend();
  const tabs = Array.from({ length: 5 }, () => backend.mountClient());
  await flush(60);

  assert.equal(backend.snapshot().live_now, 5);
  assert.equal(backend.snapshot().total_visits, 5);

  for (const tab of tabs) tab.stop();
  await flush(60);
  assert.equal(backend.snapshot().live_now, 0);

  // Static verification of SQL, Edge Function, config, .env.example, and exclusive Mentorship Coming Soon scope
  const sql = read('supabase/migrations/20261219210000_echo_connect_mentorship_telemetry.sql');
  assert.match(sql, /create table if not exists public\.echo_connect_visits/i);
  assert.match(sql, /create table if not exists public\.echo_connect_presence/i);
  assert.match(sql, /page_key = 'echo-connect'/);
  assert.match(sql, /revoke all on public\.echo_connect_visits from public, anon, authenticated/i);
  assert.match(sql, /revoke all on public\.echo_connect_presence from public, anon, authenticated/i);
  assert.match(sql, /cron\.schedule/i);
  assert.match(sql, /supabase_realtime/i);

  const fn = read('supabase/functions/echo-connect/index.ts');
  assert.match(fn, /serviceRpc/);
  assert.match(fn, /echo-connect/);
  assert.match(fn, /UUID_RE/);

  const toml = read('supabase/config.toml');
  assert.match(toml, /\[functions\.echo-connect\]/);

  const envExample = read('.env.example');
  assert.match(envExample, /VITE_ECHO_CONNECT_HEARTBEAT_MS/);

  const comingSoonPage = read('src/pages/MentorshipComingSoonPage.tsx');
  assert.match(comingSoonPage, /startMentorshipPresence/);
  assert.match(comingSoonPage, /LIVE NOW/);
  assert.match(comingSoonPage, /TOTAL VISITS/);

  const pages = read('src/pages/Pages.tsx');
  assert.doesNotMatch(pages, /startMentorshipPresence/);
});
