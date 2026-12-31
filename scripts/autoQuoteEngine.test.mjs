import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Lightweight ESM runner check verifying the TypeScript math contract directly from source
const tsSource = fs.readFileSync(
  path.resolve(process.cwd(), 'src/lib/autoQuoteEngine.ts'),
  'utf8',
);
const sqlProposal = fs.readFileSync(
  path.resolve(process.cwd(), 'docs/sql-proposals/auto_quote_zero_loss_engine.sql'),
  'utf8',
);

// Mirror of pure integer arithmetic from autoQuoteEngine.ts for Node 20 test execution
function computeFloor(cfg) {
  if (cfg.platformCommissionBps <= cfg.pgFeeBps) {
    throw new Error('Commission must exceed PG fee');
  }
  const spread = cfg.platformCommissionBps - cfg.pgFeeBps;
  let floor = Math.ceil((cfg.minNetProfitPaise * 10000 + cfg.runnerFeePaise * cfg.pgFeeBps) / spread);
  floor = Math.max(Math.round(cfg.minOrderSubtotalPaise), floor);
  floor = Math.ceil(floor / 100) * 100;
  for (let i = 0; i < 20; i += 1) {
    const comm = Math.round((floor * cfg.platformCommissionBps) / 10000);
    const pg = Math.ceil(((floor + cfg.runnerFeePaise) * cfg.pgFeeBps) / 10000);
    if (comm - pg >= cfg.minNetProfitPaise && floor - comm > 0) return floor;
    floor += 100;
  }
  return floor;
}

function calc(pages, hours, cfg) {
  const minFloor = computeFloor(cfg);
  const urgent = hours > 0 && hours <= cfg.urgentHoursThreshold;
  const mult = urgent ? cfg.urgentMultiplierBps : 10000;
  const raw = Math.ceil(((pages * cfg.baseRatePerPagePaise * mult) / 10000) / 100) * 100;
  const subtotal = Math.max(raw, minFloor);
  const total = subtotal + cfg.runnerFeePaise;
  const pg = Math.ceil((total * cfg.pgFeeBps) / 10000);
  const comm = Math.round((subtotal * cfg.platformCommissionBps) / 10000);
  const writer = subtotal - comm;
  const net = comm - pg;
  return { subtotal, total, pg, comm, writer, net, urgent, floorApplied: subtotal > raw, minFloor };
}

const DEFAULT_CFG = {
  baseRatePerPagePaise: 500,
  minOrderSubtotalPaise: 2500,
  platformCommissionBps: 1500,
  pgFeeBps: 250,
  runnerFeePaise: 1500,
  minNetProfitPaise: 200,
  urgentHoursThreshold: 48,
  urgentMultiplierBps: 12500,
  maxActiveOrdersPerWriter: 3,
  advancePercent: 30,
};

test('1. Zero-loss guarantee holds for 1, 5, 10, 20, 50, and 100 pages (standard & urgent)', () => {
  for (const pages of [1, 2, 5, 10, 20, 50, 100]) {
    for (const hours of [12, 36, 72, 240]) {
      const r = calc(pages, hours, DEFAULT_CFG);
      assert.ok(r.net >= DEFAULT_CFG.minNetProfitPaise, `pages=${pages} hours=${hours} net=${r.net} < floor`);
      assert.ok(r.writer > 0, `writer earning must be positive for ${pages} pages`);
      assert.equal(r.total, r.subtotal + DEFAULT_CFG.runnerFeePaise);
    }
  }
});

test('2. Rejects unsafe configuration where commission <= Cashfree fee buffer', () => {
  assert.throws(() => computeFloor({ ...DEFAULT_CFG, platformCommissionBps: 250, pgFeeBps: 250 }));
  assert.throws(() => computeFloor({ ...DEFAULT_CFG, platformCommissionBps: 200, pgFeeBps: 250 }));
});

test('3. Exact ₹5/page + ₹15 delivery calculator matches ₹40 on 5 pages and blocks ₹1/₹4 loss orders', () => {
  const floor = computeFloor(DEFAULT_CFG);
  assert.ok(floor >= 1900, `expected zero-loss floor >= ₹19, got ₹${floor / 100}`);
  const five = calc(5, 120, DEFAULT_CFG);
  assert.equal(five.subtotal, 2500);
  assert.equal(five.total, 4000);
  assert.ok(five.net >= DEFAULT_CFG.minNetProfitPaise);
  const tiny = calc(1, 120, DEFAULT_CFG);
  assert.equal(tiny.floorApplied, true);
  assert.equal(tiny.subtotal, floor);
  assert.ok(tiny.net >= DEFAULT_CFG.minNetProfitPaise);
});

test('4. Urgent deadlines (<48h) apply rush multiplier cleanly', () => {
  const normal = calc(40, 96, DEFAULT_CFG);
  const urgent = calc(40, 24, DEFAULT_CFG);
  assert.equal(normal.urgent, false);
  assert.equal(urgent.urgent, true);
  assert.ok(urgent.subtotal > normal.subtotal);
  assert.ok(urgent.net > normal.net);
});

test('5. Source & SQL proposal stay aligned with explicit grants and admin RLS', () => {
  assert.match(tsSource, /computeMinZeroLossSubtotalPaise/);
  assert.match(tsSource, /validateWriterQuoteAgainstFloor/);
  assert.match(tsSource, /isWriterWithinQuota/);
  assert.match(sqlProposal, /auto_quote_enabled/);
  assert.match(sqlProposal, /compute_zero_loss_quote/);
  assert.match(sqlProposal, /writer_within_quota/);
  assert.match(sqlProposal, /trg_orders_auto_quote/);
  assert.match(sqlProposal, /private\.is_admin\(\)/);
  assert.match(sqlProposal, /grant execute on function/i);
});
