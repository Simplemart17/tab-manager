export function generateUuid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const hex = () => Math.floor((1 + Math.random()) * 0x10000).toString(16).slice(1);
  return hex() + hex() + '-' + hex() + '-' + hex() + '-' + hex() + '-' + hex() + hex() + hex();
}

/**
 * A UUID that is always the same for the same namespace UUID and name
 * (RFC 4122 version 5). Two devices that derive an id this way agree on it
 * without talking to each other.
 */
export async function uuidFromName(namespace, name) {
  const namespaceBytes = (String(namespace).replace(/-/g, '').match(/../g) || []).map((hex) => parseInt(hex, 16));
  if (namespaceBytes.length !== 16 || namespaceBytes.some(Number.isNaN)) {
    throw new Error('uuidFromName: the namespace must be a UUID');
  }
  const input = new Uint8Array([...namespaceBytes, ...new TextEncoder().encode(name)]);
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-1', input)).slice(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50; // version 5
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // RFC 4122 variant
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
