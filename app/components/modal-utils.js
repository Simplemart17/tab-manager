// Modal accessibility helper.
//
// Any element with class `.modal` participates automatically — this hook
// observes class changes on every `.modal` and, when `.show` is toggled,
// applies:
//   - focus trap (Tab / Shift+Tab cycle inside the dialog)
//   - Escape to close (clicks the modal's `#cancel-*` button)
//   - focus restoration to the opener on close
//   - role=dialog + aria-modal + aria-labelledby from the first heading
//
// No per-modal call site changes are needed.

import { clearFieldErrors } from './dialogs.js';

const openerMap = new WeakMap();

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

function getFocusable(modal) {
  return Array.from(modal.querySelectorAll(FOCUSABLE_SELECTOR)).filter((el) => {
    if (el.getAttribute('aria-hidden') === 'true') return false;
    // offsetParent is null for hidden ancestors (display:none)
    return el.offsetParent !== null || el === document.activeElement;
  });
}

function onOpen(modal) {
  if (!modal.hasAttribute('role')) modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');

  const heading = modal.querySelector('h1, h2, h3');
  if (heading && !modal.hasAttribute('aria-labelledby')) {
    if (!heading.id) {
      heading.id = 'modal-title-' + Math.random().toString(36).slice(2, 9);
    }
    modal.setAttribute('aria-labelledby', heading.id);
  }

  openerMap.set(modal, document.activeElement);

  // Focus first useful control after the browser paints the modal.
  requestAnimationFrame(() => {
    const focusables = getFocusable(modal);
    if (focusables.length === 0) return;
    // Prefer the first non-cancel/close control so the user lands on the
    // primary action area, not the "Cancel" button. A destructive button is
    // never the starting point: a held or repeated Enter must not delete.
    const primary = focusables.find((el) => {
      const id = (el.id || '').toLowerCase();
      return !id.includes('cancel') && !id.startsWith('close-') && !el.classList.contains('danger');
    });
    (primary || focusables[0]).focus();
  });
}

function onClose(modal) {
  // A validation message left under a field must not greet the next opening.
  clearFieldErrors(modal);
  const opener = openerMap.get(modal);
  openerMap.delete(modal);
  if (opener && typeof opener.focus === 'function') {
    try { opener.focus(); } catch (_) { /* opener may be gone */ }
  }
}

function topmostOpenModal() {
  const open = document.querySelectorAll('.modal.show');
  return open.length ? open[open.length - 1] : null;
}

function clickCancelButton(modal) {
  // Most newtab modals use `cancel-*`; popup's confirm-modal uses
  // `confirm-modal-cancel`. Match both via substring.
  const cancel = modal.querySelector('button[id*="cancel"]');
  if (cancel) {
    cancel.click();
    return true;
  }
  return false;
}

export function initModalA11y() {
  // Global keydown handler: Escape + Tab trap, only active when a modal is open.
  document.addEventListener('keydown', (e) => {
    const modal = topmostOpenModal();
    if (!modal) return;

    if (e.key === 'Escape') {
      // Don't swallow Escape if no cancel button exists; let the app handle it.
      if (clickCancelButton(modal)) e.preventDefault();
      return;
    }

    if (e.key === 'Tab') {
      const focusables = getFocusable(modal);
      if (focusables.length === 0) {
        e.preventDefault();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || !modal.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });

  // Observe `.show` class toggles on every modal.
  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (m.type !== 'attributes' || m.attributeName !== 'class') continue;
      const modal = m.target;
      const wasOpen = modal.dataset._a11yOpen === '1';
      const isOpen = modal.classList.contains('show');
      if (isOpen && !wasOpen) {
        modal.dataset._a11yOpen = '1';
        onOpen(modal);
      } else if (!isOpen && wasOpen) {
        modal.dataset._a11yOpen = '0';
        onClose(modal);
      }
    }
  });

  document.querySelectorAll('.modal').forEach((modal) => {
    observer.observe(modal, { attributes: true, attributeFilter: ['class'] });
  });
}
