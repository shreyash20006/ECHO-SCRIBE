import type { SupabaseClient, User } from '@supabase/supabase-js';

export interface EnsuredProfile {
  id: string;
  full_name: string | null;
  phone: string | null;
  avatar_path: string | null;
}

export type EnsureProfileResult =
  | { ok: true; profile: EnsuredProfile }
  | { ok: false; message: string };

/**
 * Retrieves the authenticated user's profile row or creates it idempotently on first sign-in.
 * Prevents duplicate profile records via primary-key conflict handling and surfaces real errors.
 */
export async function ensureUserProfile(
  client: SupabaseClient | null,
  user: Pick<User, 'id' | 'email' | 'phone' | 'user_metadata'> | null | undefined,
): Promise<EnsureProfileResult> {
  if (!client || !user?.id) {
    return { ok: false, message: 'Active user session is required to initialize your profile.' };
  }

  const existing = await client
    .from('profiles')
    .select('id,full_name,phone,avatar_path')
    .eq('id', user.id)
    .maybeSingle();

  if (existing.error) {
    return {
      ok: false,
      message: `Could not verify your account profile: ${existing.error.message}`,
    };
  }

  if (existing.data) {
    return { ok: true, profile: existing.data as EnsuredProfile };
  }

  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const rawName = String(meta.full_name ?? meta.name ?? '').trim();
  const fallbackName = rawName || (user.email ? user.email.split('@')[0] : 'ECHO Student');
  const cleanPhone = String(meta.phone ?? user.phone ?? '').replace(/\s+/g, '').slice(0, 20);

  const created = await client
    .from('profiles')
    .upsert(
      {
        id: user.id,
        full_name: fallbackName,
        phone: cleanPhone || null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id', ignoreDuplicates: true },
    )
    .select('id,full_name,phone,avatar_path')
    .maybeSingle();

  if (created.error) {
    return {
      ok: false,
      message: `Profile setup failed after verification: ${created.error.message}`,
    };
  }

  if (created.data) {
    return { ok: true, profile: created.data as EnsuredProfile };
  }

  const reread = await client
    .from('profiles')
    .select('id,full_name,phone,avatar_path')
    .eq('id', user.id)
    .maybeSingle();

  if (reread.error || !reread.data) {
    return {
      ok: false,
      message: reread.error?.message || 'Account verified, but profile creation could not be confirmed.',
    };
  }

  return { ok: true, profile: reread.data as EnsuredProfile };
}
