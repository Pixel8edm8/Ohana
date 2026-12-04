// The Google ID token from sign-in, kept for this tab only (sessionStorage,
// so closing the tab signs out). The backend verifies it and hashes the
// Google `sub` into the tree's adminUserId — the raw id never leaves the
// browser except inside the token itself, and never reaches Ohana.xml.
const TOKEN_KEY = 'ohana-google-id-token';

export function setIdToken(token: string): void {
  try {
    sessionStorage.setItem(TOKEN_KEY, token);
  } catch {
    // Private mode / storage blocked: requests just go out unsigned.
  }
}

export function clearIdToken(): void {
  try {
    sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    // Nothing to clear.
  }
}

export function getIdToken(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

// Sent on every API call when the user is signed in; empty when they are
// not, so shared-link viewing and suggesting still work unsigned.
export function authHeaders(): Record<string, string> {
  const token = getIdToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}
