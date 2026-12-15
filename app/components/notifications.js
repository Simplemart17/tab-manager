// Short messages in the corner of the page. They stack, so that a later one
// never covers the Undo button of an earlier one.

const SHOW_MS = { error: 6000, warning: 5000, success: 3500 };

function stack() {
  let element = document.getElementById('notification-stack');
  if (!element) {
    element = document.createElement('div');
    element.id = 'notification-stack';
    element.className = 'notification-stack';
    document.body.appendChild(element);
  }
  return element;
}

function show(message, type, timeoutMs, extraButton = null) {
  const notification = document.createElement('div');
  notification.className = `notification ${type}`;
  // Errors get role=alert (assertive); success/info uses polite status so it
  // doesn't interrupt the user mid-task.
  notification.setAttribute('role', type === 'error' ? 'alert' : 'status');

  const text = document.createElement('span');
  text.className = 'notification-message';
  text.textContent = message;
  notification.appendChild(text);
  if (extraButton) notification.appendChild(extraButton);

  let closed = false;
  const dismiss = () => {
    if (closed) return;
    closed = true;
    notification.classList.add('fade-out');
    setTimeout(() => notification.remove(), 300);
  };

  const closeBtn = document.createElement('button');
  closeBtn.className = 'notification-close';
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', 'Dismiss notification');
  closeBtn.textContent = '×';
  closeBtn.addEventListener('click', dismiss);
  notification.appendChild(closeBtn);

  stack().appendChild(notification);
  setTimeout(dismiss, timeoutMs);
  return dismiss;
}

export function showNotification(message, type = 'success') {
  show(message, type, SHOW_MS[type] || SHOW_MS.success);
}

/**
 * Show a notification with an Undo button. Calls `onUndo()` if clicked before
 * the timeout elapses. Used for recoverable destructive actions (delete).
 */
export function showUndoNotification(message, onUndo, timeoutMs = 6000) {
  const undoBtn = document.createElement('button');
  undoBtn.className = 'notification-undo';
  undoBtn.type = 'button';
  undoBtn.textContent = 'Undo';
  undoBtn.setAttribute('aria-label', 'Undo last action');

  const dismiss = show(message, 'success', timeoutMs, undoBtn);

  undoBtn.addEventListener(
    'click',
    async () => {
      dismiss();
      try {
        await onUndo();
        showNotification('Action undone');
      } catch (err) {
        console.error('Undo failed:', err);
        showNotification('Could not undo', 'error');
      }
    },
    { once: true }
  );
}
