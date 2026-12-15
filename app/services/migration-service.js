import { getSupabase, getCurrentUser } from './supabaseClient.js';
import { requestSync } from './sync-service.js';

export async function migrateLocalToCloud() {
  const supabase = getSupabase();
  if (!supabase) return { ok: false, reason: 'Supabase not configured' };
  const user = await getCurrentUser();
  if (!user) return { ok: false, reason: 'Not signed in' };

  // A regular sync uploads everything that only exists locally.
  return await requestSync();
}

