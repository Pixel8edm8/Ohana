// The Google ID token from sign-in, kept for this tab only (sessionStorage,
// so closing the tab signs out). The backend verifies it and hashes the
// Google `sub` into the tree's adminUserId — the raw id never leaves the
// browser except inside the token itself, and never reaches Ohana.xml.
const TOKEN_KEY = 'ohana-google-id-token';

// E2E test mode (Selenium): Google sign-in cannot be automated, so when
// VITE_E2E_TEST_TOKEN is set the app skips Google entirely — every API
// call carries the test token and the profile is a fake test admin, so a
// test run is signed in from the first page load. The backend only
// honours the token when OHANA_E2E_TEST_TOKEN holds the same value and
// NODE_ENV is not production (see backend/auth.ts), so setting this on a
// deployed frontend alone buys nothing but 401s.
export function e2eTestToken(): string | null {
  const token = import.meta.env?.VITE_E2E_TEST_TOKEN as string | undefined;
  return token ? token : null;
}

export function e2eTestModeEnabled(): boolean {
  return e2eTestToken() !== null;
}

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
  // E2E test mode: the test token rides on every call, no sign-in needed.
  const testToken = e2eTestToken();
  if (testToken) return testToken;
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
  // E2E test mode: a fake profile so the admin pages open without Google.
  // No exp, so isTokenExpired never sends a test run back to sign-in.
  if (e2eTestModeEnabled()) {
    return { sub: 'ohana-e2e-test-admin', name: 'E2E Test Admin', email: 'e2e@ohana.test' };
  }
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
