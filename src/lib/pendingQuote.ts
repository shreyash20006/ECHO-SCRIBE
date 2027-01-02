export const PENDING_QUOTE_KEY = 'echo_pending_quote';
export const PENDING_QUOTE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

export interface PendingQuoteDraft {
  pages: number;
  course: 'B.Pharm' | 'B.Tech' | 'Other' | string;
  urgent: boolean;
  savedAt: number;
}

/**
 * Safely reads a homepage quote draft from localStorage.
 * Intentionally ignores stored price totals so OrderPage always recalculates
 * from live database pricing rules.
 */
export function readPendingQuote(nowMs = Date.now()): PendingQuoteDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(PENDING_QUOTE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const savedAt = Number(parsed?.savedAt ?? 0);
    if (!Number.isFinite(savedAt) || savedAt <= 0 || nowMs - savedAt > PENDING_QUOTE_TTL_MS) {
      return null;
    }
    const pages = Math.round(Number(parsed?.pages ?? 0));
    if (!Number.isFinite(pages) || pages < 1 || pages > 1000) {
      return null;
    }
    const course = typeof parsed?.course === 'string' && parsed.course.trim() ? parsed.course.trim() : 'Other';
    const urgent = Boolean(parsed?.urgent);
    return { pages, course, urgent, savedAt };
  } catch {
    return null;
  }
}

export function clearPendingQuote(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(PENDING_QUOTE_KEY);
  } catch {
    // Storage unavailable
  }
}
