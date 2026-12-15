// Auth page logic for Simple Tab Plus

// Apply system theme to auth page
function applySystemThemeToAuth() {
  try {
    const prefersDark =
      window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.setAttribute('data-theme', prefersDark ? 'dark' : 'light');
  } catch (_) {
    document.documentElement.setAttribute('data-theme', 'light');
  }
}

function watchSystemThemeChanges() {
  if (!window.matchMedia) return;
  const mql = window.matchMedia('(prefers-color-scheme: dark)');
  const handler = (e) => {
    document.documentElement.setAttribute('data-theme', e.matches ? 'dark' : 'light');
  };
  if (mql.addEventListener) {
    mql.addEventListener('change', handler);
  } else if (mql.addListener) {
    mql.addListener(handler);
  }
}

const byId = (id) => document.getElementById(id);

// What the one form on this page asks for in each step.
const MODES = {
  signin: {
    title: 'Welcome back!',
    sub: 'New to Simple Tab Plus?',
    link: ['Sign up', 'signup'],
    fields: ['email', 'password'],
    submit: "LET'S GO",
    busy: 'Signing in…',
  },
  signup: {
    title: 'Create your account',
    sub: 'Already have an account?',
    link: ['Sign in', 'signin'],
    fields: ['email', 'password'],
    submit: "LET'S GO",
    busy: 'Creating account…',
  },
  forgot: {
    title: 'Reset your password',
    sub: 'Remembered it?',
    link: ['Sign in', 'signin'],
    fields: ['email'],
    submit: 'Send code',
    busy: 'Sending…',
  },
  reset: {
    title: 'Choose a new password',
    sub: 'No email?',
    link: ['Send another code', 'forgot'],
    fields: ['code', 'password'],
    submit: 'Save password',
    busy: 'Saving…',
  },
  // The code was accepted, but the new password was not.
  newPassword: {
    title: 'Choose a new password',
    sub: 'Keep your old password?',
    link: ['Continue to your tabs', 'app'],
    fields: ['password'],
    submit: 'Save password',
    busy: 'Saving…',
  },
};

let currentMode = 'signin';

function showInlineError(message) {
  byId('auth-error').textContent = message;
}

function showNotice(message) {
  const notice = byId('auth-notice');
  notice.textContent = message;
  notice.hidden = !message;
}

function applyMode(name) {
  const mode = MODES[name];
  currentMode = name;
  byId('auth-title').textContent = mode.title;
  byId('auth-sub').textContent = mode.sub;
  byId('toggle-link').textContent = mode.link[0];
  byId('submit-btn').textContent = mode.submit;
  showInlineError('');
  showNotice('');

  // A hidden field must not take part in the browser's form check.
  document.querySelectorAll('[data-field]').forEach((label) => {
    const used = mode.fields.includes(label.dataset.field);
    label.hidden = !used;
    label.querySelector('input').disabled = !used;
  });

  const password = byId('password');
  password.value = '';
  password.setAttribute('autocomplete', name === 'signin' ? 'current-password' : 'new-password');
  byId('password-label').textContent = name === 'reset' || name === 'newPassword' ? 'New password' : 'Password';
  byId('forgot-row').hidden = name !== 'signin';
  byId('google-signin').hidden = !googleClientId() || !['signin', 'signup'].includes(name);
}

function goTo(name) {
  if (name === 'app') {
    redirectToApp();
    return;
  }
  applyMode(name);
  document.querySelector('[data-field]:not([hidden]) input')?.focus();
}

function redirectToApp() {
  window.location.href = chrome.runtime.getURL('app/pages/newtab.html');
}

// --- Sign in with Google ------------------------------------------------------
//
// Off unless the extension is set up for it: manifest.json needs the
// "identity" permission and an "oauth2" block with a Google client id (the
// README lists the steps). Until then the button is not shown.

function googleClientId() {
  try {
    const { oauth2 } = chrome.runtime.getManifest();
    return chrome.identity && oauth2 && oauth2.client_id ? oauth2.client_id : null;
  } catch (_) {
    return null;
  }
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

// Opens Google's sign-in window and resolves with the ID token it returns.
async function requestGoogleIdToken(clientId) {
  const manifest = chrome.runtime.getManifest();
  // Google gets the hash; Supabase gets the original and checks they match.
  const nonce = crypto.randomUUID();

  const url = new URL('https://accounts.google.com/o/oauth2/auth');
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('response_type', 'id_token');
  url.searchParams.set('redirect_uri', `https://${chrome.runtime.id}.chromiumapp.org`);
  url.searchParams.set('scope', (manifest.oauth2.scopes || ['openid', 'email', 'profile']).join(' '));
  url.searchParams.set('nonce', await sha256Hex(nonce));

  const redirectedTo = await chrome.identity.launchWebAuthFlow({ url: url.href, interactive: true });
  if (!redirectedTo) throw new Error('Google sign-in did not finish.');
  const params = new URLSearchParams(new URL(redirectedTo).hash.replace(/^#/, ''));
  const token = params.get('id_token');
  if (!token) throw new Error(params.get('error_description') || params.get('error') || 'Google did not return a sign-in token.');
  return { token, nonce };
}

function setupGoogleSignIn() {
  const button = byId('google-btn');
  const clientId = googleClientId();
  if (!clientId) return;

  button.addEventListener('click', async () => {
    showInlineError('');
    const labelEl = byId('google-btn-label');
    const label = labelEl.textContent;
    button.disabled = true;
    labelEl.textContent = 'Waiting for Google…';
    try {
      const { token, nonce } = await requestGoogleIdToken(clientId);
      labelEl.textContent = 'Signing in…';
      const resp = await chrome.runtime.sendMessage({ action: 'authGoogle', token, nonce });
      if (resp?.error) throw new Error(resp.error);
      redirectToApp();
    } catch (error) {
      console.error('Google sign-in failed:', error);
      // Closing Google's window is not an error worth a message.
      const cancelled = /user did not approve|cancel|closed/i.test(error?.message || '');
      if (!cancelled) showInlineError('Could not sign in with Google. Please try again or use your email.');
      button.disabled = false;
      labelEl.textContent = label;
    }
  });
}

// --- The form -----------------------------------------------------------------

async function send(message) {
  try {
    return (await chrome.runtime.sendMessage(message)) || { error: 'Something went wrong. Please try again.' };
  } catch (error) {
    console.error('Auth message failed:', error);
    return { error: 'Something went wrong. Please try again.' };
  }
}

async function submit() {
  const email = byId('email').value.trim();
  const password = byId('password').value;

  if (currentMode === 'forgot') {
    const resp = await send({ action: 'authRequestReset', email });
    if (resp.error) return showInlineError(resp.error);
    goTo('reset');
    return showNotice(`If ${email} has an account, a code is on its way to that inbox. Enter it here with your new password.`);
  }

  if (currentMode === 'reset' || currentMode === 'newPassword') {
    const resp = await send(
      currentMode === 'reset'
        ? { action: 'authResetPassword', email, code: byId('reset-code').value.replace(/\s/g, ''), password }
        : { action: 'authSetPassword', password }
    );
    if (!resp.error) return redirectToApp();
    if (resp.codeAccepted && currentMode === 'reset') goTo('newPassword');
    return showInlineError(resp.error);
  }

  const resp = await send({ action: currentMode === 'signup' ? 'authRegister' : 'authLogin', email, password });
  if (resp.error) return showInlineError(resp.error);
  if (resp.needsConfirmation) {
    goTo('signin');
    return showNotice(`Check your inbox to confirm your account. We sent a link to ${email}. Open it, then sign in here.`);
  }
  return redirectToApp();
}

// Initialize
window.addEventListener('DOMContentLoaded', async () => {
  applySystemThemeToAuth();
  watchSystemThemeChanges();

  // If already signed in, go to the app immediately
  const session = await send({ action: 'authGetSession' });
  if (session?.data?.session?.user) {
    redirectToApp();
    return;
  }

  applyMode(window.location.hash.toLowerCase().startsWith('#signup') ? 'signup' : 'signin');
  // Keep the address bar tidy
  if (window.location.hash) window.history.replaceState(null, '', window.location.pathname);

  byId('toggle-link').addEventListener('click', () => goTo(MODES[currentMode].link[1]));
  byId('forgot-link').addEventListener('click', () => goTo('forgot'));
  setupGoogleSignIn();

  const passwordInput = byId('password');
  const toggle = byId('toggle-password');
  toggle.setAttribute('aria-pressed', 'false');
  toggle.setAttribute('aria-controls', 'password');
  toggle.addEventListener('click', () => {
    const visible = passwordInput.type === 'password';
    passwordInput.type = visible ? 'text' : 'password';
    toggle.setAttribute('aria-label', visible ? 'Hide password' : 'Show password');
    toggle.setAttribute('aria-pressed', String(visible));
  });

  const submitBtn = byId('submit-btn');
  byId('auth-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (submitBtn.disabled) return;
    showInlineError('');
    submitBtn.classList.add('loading');
    submitBtn.disabled = true;
    submitBtn.textContent = MODES[currentMode].busy;
    try {
      await submit();
    } finally {
      submitBtn.classList.remove('loading');
      submitBtn.disabled = false;
      submitBtn.textContent = MODES[currentMode].submit;
    }
  });
});
