// In-app replacements for window.confirm() and for alert()-style form
// validation. The confirm dialog uses the static `#confirm-modal` markup of
// the page, so it gets the same focus trap, Escape handling and styling as
// every other modal (see modal-utils.js).

let settle = null;

/**
 * Ask the user to confirm something.
 * @param {object} options
 * @param {string} options.title
 * @param {string} options.message
 * @param {string} [options.confirmLabel]
 * @param {string} [options.cancelLabel]
 * @param {boolean} [options.danger] style the confirm button as destructive
 * @returns {Promise<boolean>} true when confirmed, false when cancelled
 */
export function confirmDialog({
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = false,
}) {
  const modal = document.getElementById('confirm-modal');
  const okBtn = document.getElementById('confirm-modal-ok');
  const cancelBtn = document.getElementById('confirm-modal-cancel');
  if (!modal || !okBtn || !cancelBtn) {
    console.error('Confirm dialog markup is missing from this page');
    return Promise.resolve(false);
  }

  // A second question while one is open answers the first with "no".
  if (settle) settle(false);

  document.getElementById('confirm-modal-title').textContent = title;
  document.getElementById('confirm-modal-message').textContent = message;
  okBtn.textContent = confirmLabel;
  cancelBtn.textContent = cancelLabel;
  okBtn.classList.toggle('danger', danger);
  okBtn.classList.toggle('primary', !danger);

  return new Promise((resolve) => {
    const onOk = () => settle(true);
    const onCancel = () => settle(false);
    const onBackdrop = (e) => {
      if (e.target === modal) settle(false);
    };
    settle = (result) => {
      settle = null;
      okBtn.removeEventListener('click', onOk);
      cancelBtn.removeEventListener('click', onCancel);
      modal.removeEventListener('click', onBackdrop);
      modal.classList.remove('show');
      resolve(result);
    };
    okBtn.addEventListener('click', onOk);
    cancelBtn.addEventListener('click', onCancel);
    modal.addEventListener('click', onBackdrop);
    modal.classList.add('show');
  });
}

/**
 * Show a validation message under a form control and move focus to it. The
 * message disappears as soon as the user changes the value.
 */
export function showFieldError(control, message) {
  if (!control) return;
  clearFieldError(control);

  const error = document.createElement('div');
  error.className = 'field-error';
  error.id = `${control.id || 'field'}-error`;
  error.setAttribute('role', 'alert');
  error.textContent = message;

  control.classList.add('invalid');
  control.setAttribute('aria-invalid', 'true');
  control.setAttribute('aria-describedby', error.id);
  control.insertAdjacentElement('afterend', error);

  const clear = () => clearFieldError(control);
  control.addEventListener('input', clear, { once: true });
  control.addEventListener('change', clear, { once: true });
  control.focus();
}

export function clearFieldError(control) {
  if (!control) return;
  control.classList.remove('invalid');
  control.removeAttribute('aria-invalid');
  control.removeAttribute('aria-describedby');
  const next = control.nextElementSibling;
  if (next && next.classList.contains('field-error')) next.remove();
}

/** Remove every validation message inside a container (e.g. when a modal opens). */
export function clearFieldErrors(container) {
  if (!container) return;
  container.querySelectorAll('.invalid').forEach((control) => clearFieldError(control));
}

/**
 * Run a dialog's action when its confirm button is clicked, or Enter is
 * pressed in one of its one-line fields. The button is disabled until the
 * action is done, so a double click does not do it twice.
 */
export function wireConfirm(button, action) {
  if (!button) return;
  button.addEventListener('click', async () => {
    if (button.disabled) return;
    button.disabled = true;
    try {
      await action();
    } finally {
      button.disabled = false;
    }
  });
  button.closest('.modal')?.addEventListener('keydown', (e) => {
    // `isComposing`: Enter is also how an input method accepts a word.
    if (e.key !== 'Enter' || e.isComposing || !e.target.matches('input[type="text"]')) return;
    e.preventDefault();
    button.click();
  });
}
