import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL, SUPABASE_ANON_KEY, hasValidSupabaseConfig } from '../config/supabase-config.js';

let _client = null;
// Switched off when the client is thrown away: a token refresh it still has
// under way must not write the session back into storage.
let _clientStorage = null;

export function getSupabase() {
  if (!hasValidSupabaseConfig()) return null;
  if (!_client) {
    const clientStorage = { open: true };
    _clientStorage = clientStorage;
    _client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
        // Chrome extension specific storage configuration
        storage: {
          getItem: async (key) => {
            try {
              const result = await chrome.storage.local.get([key]);
              return result[key] || null;
            } catch (error) {
              console.warn('Failed to get item from storage:', error);
              return null;
            }
          },
          setItem: async (key, value) => {
            if (!clientStorage.open) return;
            try {
              await chrome.storage.local.set({ [key]: value });
            } catch (error) {
              console.warn('Failed to set item in storage:', error);
            }
          },
          removeItem: async (key) => {
            try {
              await chrome.storage.local.remove([key]);
            } catch (error) {
              console.warn('Failed to remove item from storage:', error);
            }
          }
        },
        // Increase session refresh threshold for better persistence
        sessionRefreshThreshold: 300, // 5 minutes before expiry
      },
    });
  }
  return _client;
}

/**
 * Remove the stored session without asking the server, and start over with
 * a new client the next time one is needed.
 */
export async function forgetStoredSession() {
  const client = _client;
  if (_clientStorage) _clientStorage.open = false;
  _client = null;
  _clientStorage = null;
  try {
    await client?.auth.stopAutoRefresh();
  } catch (_) {
    // The client is being dropped either way.
  }
  // The key the Supabase client uses by default.
  const ref = new URL(SUPABASE_URL).hostname.split('.')[0];
  await chrome.storage.local.remove([`sb-${ref}-auth-token`]);
}

export async function getCurrentUser() {
  const supabase = getSupabase();
  if (!supabase) return null;
  const { data } = await supabase.auth.getUser();
  return data?.user ?? null;
}

