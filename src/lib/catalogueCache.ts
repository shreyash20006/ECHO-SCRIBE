import type { SupabaseClient } from '@supabase/supabase-js';

export interface CachedCourse {
  id: string;
  code: string;
  name: string;
}

export interface CachedBranch {
  id: string;
  course_id: string;
  code: string;
  name: string;
  sort_order: number | null;
}

export interface CachedTerm {
  id: string;
  course_id: string;
  branch_id: string | null;
  name: string;
  sort_order: number | null;
}

export interface CachedSubject {
  id: string;
  term_id: string;
  name: string;
}

export interface CachedManualType {
  id: string;
  name: string;
}

export interface CachedPricingRule {
  rule_key: string;
  amount_per_page: number | null;
  is_estimate: boolean | null;
}

export interface CatalogueSnapshot {
  courses: CachedCourse[];
  branches: CachedBranch[];
  terms: CachedTerm[];
  subjects: CachedSubject[];
  manualTypes: CachedManualType[];
  pricingRules: CachedPricingRule[];
}

const DEFAULT_TTL_MS = 60_000;

let cachedSnapshot: { data: CatalogueSnapshot; expiresAt: number } | null = null;
let inflightSnapshot: Promise<CatalogueSnapshot> | null = null;

export function invalidateCatalogueCache(): void {
  cachedSnapshot = null;
  inflightSnapshot = null;
}

export async function getCachedCatalogueSnapshot(
  client: SupabaseClient | null,
  options: { force?: boolean; ttlMs?: number } = {},
): Promise<CatalogueSnapshot> {
  const empty: CatalogueSnapshot = {
    courses: [],
    branches: [],
    terms: [],
    subjects: [],
    manualTypes: [],
    pricingRules: [],
  };

  if (!client) return empty;

  const now = Date.now();
  const ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;

  if (!options.force && cachedSnapshot && cachedSnapshot.expiresAt > now) {
    return cachedSnapshot.data;
  }

  if (!options.force && inflightSnapshot) {
    return inflightSnapshot;
  }

  inflightSnapshot = (async () => {
    const [coursesRes, branchesRes, termsRes, subjectsRes, typesRes, pricingRes] = await Promise.all([
      client.from('courses').select('id,code,name').eq('active', true).order('name'),
      client.from('course_branches').select('id,course_id,code,name,sort_order').eq('active', true).order('sort_order'),
      client.from('terms').select('id,course_id,branch_id,name,sort_order').eq('active', true).order('sort_order'),
      client.from('subjects').select('id,term_id,name').eq('active', true).order('name'),
      client.from('manual_types').select('id,name').eq('active', true).order('name'),
      client.from('pricing_rules').select('rule_key,amount_per_page,is_estimate').eq('active', true),
    ]);

    const firstError =
      coursesRes.error ||
      branchesRes.error ||
      termsRes.error ||
      subjectsRes.error ||
      typesRes.error ||
      pricingRes.error;

    if (firstError) {
      throw firstError;
    }

    const snapshot: CatalogueSnapshot = {
      courses: (coursesRes.data ?? []) as CachedCourse[],
      branches: (branchesRes.data ?? []) as CachedBranch[],
      terms: (termsRes.data ?? []) as CachedTerm[],
      subjects: (subjectsRes.data ?? []) as CachedSubject[],
      manualTypes: (typesRes.data ?? []) as CachedManualType[],
      pricingRules: (pricingRes.data ?? []) as CachedPricingRule[],
    };

    cachedSnapshot = {
      data: snapshot,
      expiresAt: Date.now() + ttlMs,
    };

    return snapshot;
  })().finally(() => {
    inflightSnapshot = null;
  });

  return inflightSnapshot;
}
