// Account menu in the page header: identity, settings shortcut, log out.

import { showSettingsModal } from './preferences.js';
import { goToSignIn } from './auth.js';
import { showNotification } from './utils.js';

function displayNameFor(user) {
  const meta = user?.user_metadata || {};
  if (meta.full_name || meta.name) return meta.full_name || meta.name;
  // No profile name: the part of the email before "@" reads better in the
  // header than the full address, which is shown inside the menu instead.
  const email = user?.email || '';
  return email.split('@')[0] || 'Account';
}

export function initUserMenu(user) {
  const profile = document.getElementById('user-profile');
  const button = document.getElementById('user-btn');
  const menu = document.getElementById('user-menu');
  if (!profile || !button || !menu) return;

  const name = displayNameFor(user);
  const initial = name.trim().charAt(0).toUpperCase() || '?';
  const setText = (id, text) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  };
  setText('user-name', name);
  setText('user-avatar', initial);
  setText('user-menu-name', name);
  setText('user-menu-avatar', initial);
  setText('user-menu-email', user?.email && user.email !== name ? user.email : '');

  const items = () => Array.from(menu.querySelectorAll('[role="menuitem"]'));
  const isOpen = () => profile.classList.contains('open');

  const close = ({ restoreFocus = false } = {}) => {
    if (!isOpen()) return;
    const focusWasInside = menu.contains(document.activeElement);
    profile.classList.remove('open');
    button.setAttribute('aria-expanded', 'false');
    menu.inert = true;
    if (restoreFocus || focusWasInside) button.focus();
  };

  const open = ({ focusFirst = false } = {}) => {
    profile.classList.add('open');
    button.setAttribute('aria-expanded', 'true');
    menu.inert = false;
    if (focusFirst) items()[0]?.focus();
  };

  // Closed until asked for. `inert` keeps the hidden panel out of the tab
  // order and unclickable.
  menu.inert = true;

  button.addEventListener('click', (e) => {
    // A click fired by Enter/Space has no pointer position (detail === 0).
    if (isOpen()) close();
    else open({ focusFirst: e.detail === 0 });
  });

  button.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      open({ focusFirst: true });
    }
  });

  menu.addEventListener('keydown', (e) => {
    const list = items();
    const index = list.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      list[(index + 1) % list.length]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      list[(index - 1 + list.length) % list.length]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      list[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      list[list.length - 1]?.focus();
    } else if (e.key === 'Tab') {
      close();
    }
  });

  // Capturing, so that this runs before the page's other Escape handlers;
  // they leave an Escape alone that was already used.
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Escape' || !isOpen()) return;
      e.preventDefault();
      close({ restoreFocus: true });
    },
    true
  );

  document.addEventListener('click', (e) => {
    if (!profile.contains(e.target)) close();
  });

  document.getElementById('user-menu-settings')?.addEventListener('click', () => {
    close();
    showSettingsModal();
  });

  const logoutButton = document.getElementById('logout-link');
  logoutButton?.addEventListener('click', async () => {
    // Logging out uploads pending changes first; show that something is
    // happening and prevent a second click.
    const label = logoutButton.querySelector('span');
    const text = label.textContent;
    logoutButton.disabled = true;
    label.textContent = 'Logging out…';
    try {
      const response = await chrome.runtime.sendMessage({ action: 'authLogout' });
      if (!response?.success) throw new Error(response?.error || 'No answer');
      goToSignIn();
    } catch (error) {
      console.error('Logout failed:', error);
      showNotification('Could not log out. Please try again.', 'error');
      logoutButton.disabled = false;
      label.textContent = text;
    }
  });
}
