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

export interface GoogleProfile {
  sub: string;
  name?: string;
  given_name?: string;
  family_name?: string;
  email?: string;
  picture?: string;
  exp?: number;
}

// The ID token's payload, decoded for display only (name, picture, expiry).
// The backend re-verifies the signature, so a token edited here buys
// nothing: this only ever picks which avatar to show.
export function getProfile(): GoogleProfile | null {
  const token = getIdToken();
  if (!token) return null;
  try {
    const payload = token.split('.')[1];
    const json = atob(payload.replace(/-/g, '+').replace(/_/g, '/'));
    return JSON.parse(json) as GoogleProfile;
  } catch {
    return null;
  }
}

// ID tokens live about an hour. An expired token is treated as no token:
// callers offer sign-in again instead of sending a dead token.
export function isTokenExpired(profile?: GoogleProfile | null): boolean {
  const p = profile ?? getProfile();
  if (!p?.exp) return false;
  return p.exp * 1000 <= Date.now();
}

export function signOut(): void {
  clearIdToken();
}
