/**
 * Zero-loss automatic quote & writer-quota calculator for ECHO SCRIBE.
 * All currency values are integer paise to prevent floating-point rounding drift.
 *
 * Core guarantee (when platformCommissionBps > pgFeeBps):
 *   platformCommissionPaise - cashfreeFeePaise >= minNetProfitPaise
 */

export interface AutoQuoteConfig {
  baseRatePerPagePaise: number;
  minOrderSubtotalPaise: number;
  platformCommissionBps: number; // e.g. 1500 = 15%
  pgFeeBps: number;              // e.g. 250 = 2.5% (covers Cashfree ~2% + 18% GST)
  runnerFeePaise: number;        // e.g. 2000 = ₹20 charged on top to customer
  minNetProfitPaise: number;     // e.g. 1500 = ₹15 guaranteed net profit floor
  urgentHoursThreshold: number;  // e.g. 48 hours
  urgentMultiplierBps: number;   // e.g. 12500 = 1.25x
  maxActiveOrdersPerWriter: number;
  advancePercent: number;
}

export const DEFAULT_AUTO_QUOTE_CONFIG: AutoQuoteConfig = {
  baseRatePerPagePaise: 500,     // ₹5 / standard text page
  minOrderSubtotalPaise: 2500,   // ₹25 min subtotal (5p × ₹5 = ₹25 + ₹30 delivery = ₹55)
  platformCommissionBps: 1500,   // 15%
  pgFeeBps: 250,                 // 2.5% (covers Cashfree ~2% + 18% GST)
  runnerFeePaise: 3000,          // ₹30 campus delivery (matches live rate card)
  minNetProfitPaise: 200,        // ₹2 guaranteed net profit floor after PG fee
  urgentHoursThreshold: 48,      // < 48h triggers +25% express rush
  urgentMultiplierBps: 12500,    // 1.25x (+25%)
  maxActiveOrdersPerWriter: 3,   // writer quota cap
  advancePercent: 30,            // 30% Cashfree advance gate
};

export interface AutoQuoteBreakdown {
  pages: number;
  isUrgent: boolean;
  rawSubtotalPaise: number;
  subtotalPaise: number;
  floorApplied: boolean;
  minAllowedSubtotalPaise: number;
  runnerFeePaise: number;
  customerTotalPaise: number;
  advanceDuePaise: number;
  cashfreeFeePaise: number;
  platformCommissionPaise: number;
  writerEarningPaise: number;
  netProfitPaise: number;
  isLossFree: boolean;
}

export function validateAutoQuoteConfig(config: AutoQuoteConfig): string | null {
  if (!Number.isFinite(config.baseRatePerPagePaise) || config.baseRatePerPagePaise < 50) {
    return 'Base rate per page must be at least ₹0.50.';
  }
  if (!Number.isFinite(config.minOrderSubtotalPaise) || config.minOrderSubtotalPaise < 0) {
    return 'Minimum order subtotal cannot be negative.';
  }
  if (!Number.isInteger(config.platformCommissionBps) || config.platformCommissionBps < 100 || config.platformCommissionBps > 6000) {
    return 'Platform commission must be between 1% and 60%.';
  }
  if (!Number.isInteger(config.pgFeeBps) || config.pgFeeBps < 0 || config.pgFeeBps > 1500) {
    return 'Payment gateway fee buffer must be between 0% and 15%.';
  }
  if (config.platformCommissionBps <= config.pgFeeBps) {
    return 'Platform commission (%) must be strictly higher than the Cashfree fee buffer (%) to prevent guaranteed loss.';
  }
  if (!Number.isInteger(config.runnerFeePaise) || config.runnerFeePaise < 0) {
    return 'Runner fee cannot be negative.';
  }
  if (!Number.isInteger(config.minNetProfitPaise) || config.minNetProfitPaise < 0) {
    return 'Minimum net profit floor cannot be negative.';
  }
  if (!Number.isInteger(config.urgentMultiplierBps) || config.urgentMultiplierBps < 10000 || config.urgentMultiplierBps > 30000) {
    return 'Urgent multiplier must be between 1.0x and 3.0x.';
  }
  if (!Number.isInteger(config.maxActiveOrdersPerWriter) || config.maxActiveOrdersPerWriter < 1 || config.maxActiveOrdersPerWriter > 50) {
    return 'Max active orders per writer must be between 1 and 50.';
  }
  return null;
}

/**
 * Closed-form minimum service subtotal (in paise) ensuring:
 *   round(subtotal * c) - ceil((subtotal + runnerFee) * f) >= minNetProfitPaise
 */
export function computeMinZeroLossSubtotalPaise(config: AutoQuoteConfig): number {
  const configError = validateAutoQuoteConfig(config);
  if (configError) throw new Error(configError);

  const spreadBps = config.platformCommissionBps - config.pgFeeBps;
  // M + runnerFee * f (all scaled by 10000 to stay in exact integer arithmetic)
  const numeratorScaled = config.minNetProfitPaise * 10000 + config.runnerFeePaise * config.pgFeeBps;
  const breakEvenFloor = Math.ceil(numeratorScaled / spreadBps);

  // Add ₹1 step safety margin if rounding puts net profit 1–2 paise short.
  let floor = Math.max(Math.round(config.minOrderSubtotalPaise), breakEvenFloor);
  // Round up to nearest whole rupee for clean student-facing pricing.
  floor = Math.ceil(floor / 100) * 100;

  for (let i = 0; i < 20; i += 1) {
    const commission = Math.round((floor * config.platformCommissionBps) / 10000);
    const total = floor + config.runnerFeePaise;
    const pgFee = Math.ceil((total * config.pgFeeBps) / 10000);
    if (commission - pgFee >= config.minNetProfitPaise && floor - commission > 0) {
      return floor;
    }
    floor += 100;
  }
  return floor;
}

export function calculateAutoQuote(
  pageCount: number,
  hoursUntilDeadline: number,
  config: AutoQuoteConfig = DEFAULT_AUTO_QUOTE_CONFIG,
): AutoQuoteBreakdown {
  const pages = Math.max(1, Math.round(Number(pageCount) || 1));
  const minAllowedSubtotalPaise = computeMinZeroLossSubtotalPaise(config);
  const isUrgent = Number.isFinite(hoursUntilDeadline) && hoursUntilDeadline > 0 && hoursUntilDeadline <= config.urgentHoursThreshold;

  const multiplier = isUrgent ? config.urgentMultiplierBps : 10000;
  const rawSubtotalPaise = Math.ceil(((pages * config.baseRatePerPagePaise * multiplier) / 10000) / 100) * 100;
  const subtotalPaise = Math.max(rawSubtotalPaise, minAllowedSubtotalPaise);
  const floorApplied = subtotalPaise > rawSubtotalPaise;

  const runnerFeePaise = config.runnerFeePaise;
  const customerTotalPaise = subtotalPaise + runnerFeePaise;
  const advanceDuePaise = Math.ceil((customerTotalPaise * config.advancePercent) / 100);
  const cashfreeFeePaise = Math.ceil((customerTotalPaise * config.pgFeeBps) / 10000);
  const platformCommissionPaise = Math.round((subtotalPaise * config.platformCommissionBps) / 10000);
  const writerEarningPaise = subtotalPaise - platformCommissionPaise;
  const netProfitPaise = platformCommissionPaise - cashfreeFeePaise;

  return {
    pages,
    isUrgent,
    rawSubtotalPaise,
    subtotalPaise,
    floorApplied,
    minAllowedSubtotalPaise,
    runnerFeePaise,
    customerTotalPaise,
    advanceDuePaise,
    cashfreeFeePaise,
    platformCommissionPaise,
    writerEarningPaise,
    netProfitPaise,
    isLossFree: netProfitPaise >= config.minNetProfitPaise && writerEarningPaise > 0,
  };
}

export function validateWriterQuoteAgainstFloor(
  quoteRupees: number,
  config: AutoQuoteConfig = DEFAULT_AUTO_QUOTE_CONFIG,
): { allowed: boolean; quotePaise: number; minAllowedPaise: number; reason?: string } {
  const minAllowedPaise = computeMinZeroLossSubtotalPaise(config);
  const quotePaise = Math.round(Number(quoteRupees || 0) * 100);
  if (!Number.isFinite(quotePaise) || quotePaise <= 0) {
    return { allowed: false, quotePaise: 0, minAllowedPaise, reason: 'Enter a valid quote amount.' };
  }
  if (quotePaise < minAllowedPaise) {
    return {
      allowed: false,
      quotePaise,
      minAllowedPaise,
      reason: `Quote must be at least ₹${Math.round(minAllowedPaise / 100)} to cover writer payout, Cashfree fees & minimum margin.`,
    };
  }
  return { allowed: true, quotePaise, minAllowedPaise };
}

export function isWriterWithinQuota(params: {
  weeklyPageCapacity: number;
  usedPagesThisWeek: number;
  activeOrderCount: number;
  newOrderPages: number;
  maxActiveOrdersPerWriter: number;
}): { allowed: boolean; reason?: string } {
  const { weeklyPageCapacity, usedPagesThisWeek, activeOrderCount, newOrderPages, maxActiveOrdersPerWriter } = params;
  if (activeOrderCount >= maxActiveOrdersPerWriter) {
    return {
      allowed: false,
      reason: `Writer reached max active orders quota (${activeOrderCount}/${maxActiveOrdersPerWriter}).`,
    };
  }
  if (usedPagesThisWeek + newOrderPages > weeklyPageCapacity) {
    return {
      allowed: false,
      reason: `Writer weekly page quota exceeded (${usedPagesThisWeek + newOrderPages}/${weeklyPageCapacity} pages).`,
    };
  }
  return { allowed: true };
}
