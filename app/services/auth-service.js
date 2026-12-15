import { getSupabase, forgetStoredSession } from './supabaseClient.js';

const UNREACHABLE_MESSAGE = 'Could not reach the server. Check your connection and try again.';

/** What pages are given about the user. Never the session's tokens. */
export function publicUser(user) {
  return user ? { id: user.id, email: user.email, user_metadata: user.user_metadata || {} } : null;
}

/** No answer, or one that says the server is in trouble: it decided nothing. */
export function isUnreachable(error) {
  if (!error) return false;
  return error.name === 'AuthRetryableFetchError' || !error.status || error.status >= 500;
}

/**
 * Create an account. `needsConfirmation` is true when Supabase wants the
 * address confirmed first: there is no session then, and the link in the
 * email leads to the project's Site URL.
 */
export async function signUp({ email, password }) {
  const supabase = getSupabase();
  if (!supabase) return { error: { message: 'Supabase not configured' } };

  const { data, error } = await supabase.auth.signUp({ email, password });
  if (error) {
    // A bad password is the user's to fix and says nothing about accounts.
    if (error.code === 'weak_password') return { data, error };
    if (isUnreachable(error)) return { data, error: { ...error, message: UNREACHABLE_MESSAGE } };
    // Do not say whether an account with this address exists.
    return {
      data,
      error: { ...error, message: 'Could not create the account. If you already have one, sign in instead.' },
    };
  }
  return { data, error: null, needsConfirmation: !data?.session };
}

export async function signIn({ email, password }) {
  const supabase = getSupabase();
  if (!supabase) return { error: { message: 'Supabase not configured' } };
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    if (isUnreachable(error)) return { data, error: { ...error, message: UNREACHABLE_MESSAGE } };
    // Avoid account-enumeration: do not distinguish "no such user" from "wrong password"
    // or "email not confirmed" in the message returned to the UI.
    return { data, error: { ...error, message: 'Invalid email or password.' } };
  }
  return { data, error };
}

/**
 * Finish a Google sign-in started on the auth page. `token` is the ID token
 * Google returned; `nonce` is the unhashed value whose SHA-256 was sent to
 * Google, so Supabase can check the token was issued for this attempt.
 */
export async function signInWithGoogleIdToken({ token, nonce }) {
  const supabase = getSupabase();
  if (!supabase) return { error: { message: 'Supabase not configured' } };
  if (!token) return { error: { message: 'Google did not return a sign-in token.' } };
  const { data, error } = await supabase.auth.signInWithIdToken({ provider: 'google', token, nonce });
  return { data, error };
}

/**
 * Send a code for choosing a new password. The "Reset password" email
 * template has to contain `{{ .Token }}`; a link could not lead back into
 * the extension. Never says whether the address has an account.
 */
export async function requestPasswordReset(email) {
  const supabase = getSupabase();
  if (!supabase) return { error: { message: 'Supabase not configured' } };
  const { error } = await supabase.auth.resetPasswordForEmail(email);
  if (!error) return { error: null };
  if (isUnreachable(error)) return { error: { ...error, message: UNREACHABLE_MESSAGE } };
  if (error.status === 429) {
    return { error: { ...error, message: 'Too many requests. Wait a minute and try again.' } };
  }
  console.warn('Password reset request refused:', error.message);
  return { error: null };
}

/**
 * Finish a password reset. A correct code signs the user in, so once it has
 * been accepted the code is used up; `signedIn` says so when only setting
 * the new password failed.
 */
export async function resetPassword({ email, code, password }) {
  const supabase = getSupabase();
  if (!supabase) return { error: { message: 'Supabase not configured' } };

  const { data, error } = await supabase.auth.verifyOtp({ email, token: code, type: 'recovery' });
  if (error) {
    const message = isUnreachable(error)
      ? UNREACHABLE_MESSAGE
      : 'That code is not valid or has expired. Request a new one.';
    return { data, error: { ...error, message } };
  }
  return { data, ...(await setPassword(password)) };
}

/** Set the password of the signed-in user. */
export async function setPassword(password) {
  const supabase = getSupabase();
  if (!supabase) return { error: { message: 'Supabase not configured' } };
  const { error } = await supabase.auth.updateUser({ password });
  // Choosing the password they already had is as good as changing it.
  if (!error || error.code === 'same_password') return { signedIn: true, error: null };
  return {
    signedIn: true,
    error: isUnreachable(error) ? { ...error, message: UNREACHABLE_MESSAGE } : error,
  };
}

/**
 * Sign out on this device. Other devices stay signed in. Offline, Supabase
 * cannot end the session on the server and would keep it here as well, so
 * it is then removed from this browser directly.
 */
export async function signOut() {
  const supabase = getSupabase();
  if (!supabase) return { error: { message: 'Supabase not configured' } };
  let failure = null;
  try {
    ({ error: failure } = await supabase.auth.signOut({ scope: 'local' }));
  } catch (error) {
    failure = error;
  }
  if (failure) {
    console.warn('Signing out on the server failed:', failure.message || failure);
    await forgetStoredSession();
  }
  return { error: null };
}

export async function getSession() {
  const supabase = getSupabase();
  if (!supabase) return { data: null, error: { message: 'Supabase not configured' } };
  try {
    return await supabase.auth.getSession();
  } catch (error) {
    console.error('Session check failed:', error);
    return { data: null, error };
  }
}

/**
 * Who is signed in, as `{ status, user }`:
 *   'signed-in'   `user` is set
 *   'signed-out'  there is no session, or the server has ended it
 *   'unknown'     a session is stored but could not be checked just now
 */
export async function validateSession(retries = 2) {
  let lastError = null;
  for (let attempt = 0; attempt < retries; attempt++) {
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 1000));
    const { data, error } = await getSession();
    const user = data?.session?.user;
    if (user) {
      // Lets pages show whose data this is while offline.
      await chrome.storage.local.set({ cachedUser: publicUser(user) });
      return { status: 'signed-in', user: publicUser(user) };
    }
    if (!error || !isUnreachable(error)) {
      await chrome.storage.local.remove(['cachedUser']);
      return { status: 'signed-out', user: null };
    }
    lastError = error;
  }
  console.warn('The session could not be checked:', lastError?.message || lastError);
  return { status: 'unknown', user: null };
}
