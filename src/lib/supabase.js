import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY; // "sb_publishable_…" — safe in the browser, RLS protects the data

// A request that hangs on a half-dead mobile connection would block the sync queue, so give up after 10 s.
const timed = (input, init = {}) =>
  fetch(input, init.signal || typeof AbortSignal?.timeout !== 'function' ? init : { ...init, signal: AbortSignal.timeout(10000) });

// null when the env vars are missing: the app then behaves as an offline-only app instead of crashing.
export const supabase = url && key ? createClient(url, key, { global: { fetch: timed } }) : null;

// Reading needs no account. Writing (report / confirm / dry) needs *a* user, so we sign in anonymously.
// The session is stored on the device, so this happens once per install.
let pending;
export async function ensureUser() {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  if (data?.session) return data.session.user;
  pending ??= supabase.auth.signInAnonymously()
    .then(({ data: d, error }) => { if (error) throw error; return d.user; })
    .finally(() => { pending = null; });
  return pending;
}
