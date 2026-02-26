/**
 * Escapes a string for safe insertion into innerHTML.
 * Prefer using textContent or createElement where possible.
 */
export function escapeHtml(str) {
  const d = document.createElement('div');
  d.textContent = String(str ?? '');
  return d.innerHTML;
}
