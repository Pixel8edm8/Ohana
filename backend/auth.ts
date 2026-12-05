import { createHash, timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import { OAuth2Client } from 'google-auth-library';
import type { FamilyTree } from './xmlTools.js';

// ============================================================================
// Tree ownership: one owner per tree, derived from the Google sign-in
// ============================================================================
//
// A tree's adminUserId is NOT a username and NOT the raw Google id. It is a
// SHA-256 hash of the owner's Google `sub` (the stable, opaque user id in
// the ID token), with a domain separator so the hash is only meaningful
// inside Ohana. One person can own many trees; each tree has exactly one
// owner. The raw `sub` never reaches the XML file.
//
// Flow: the frontend sends the Google ID token as `Authorization: Bearer
// <token>` (see src/auth.ts). The backend verifies the token against
// Google (signature, audience = GOOGLE_CLIENT_ID, expiry) and hashes the
// `sub`.
//
// There is no placeholder admin. A caller who never signed in is anonymous
// (adminId null) and may read public trees and suggest changes, but may not
// mutate anything. A token that cannot be verified is a 401. A token that
// arrives when GOOGLE_CLIENT_ID is not configured is a 503 — the server
// refuses to guess who the caller is instead of silently treating them as
// an admin. Set GOOGLE_CLIENT_ID to the same value as the frontend's
// VITE_GOOGLE_CLIENT_ID to enable sign-in.
// ============================================================================

export interface Caller {
  /** The admin id to compare against a tree's adminUserId; null when anonymous. */
  adminId: string | null;
  /** True when this caller proved who they are with a verified token. */
  authenticated: boolean;
  sub?: string;
  email?: string;
  name?: string;
}

/** Legacy marker for a tree nobody has claimed yet. Never an identity. */
export const PLACEHOLDER_ADMIN_ID = 'placeholder-user';

// ============================================================================
// E2E test mode: a login bypass for Selenium, off unless asked for
// ============================================================================
//
// Google sign-in cannot be automated (Google blocks it as bot traffic),
// so end-to-end tests need another way in. When OHANA_E2E_TEST_TOKEN is
// set in the server's environment, a caller presenting that exact token
// is the test admin — a fixed identity, never a real person's. The
// frontend sends it when VITE_E2E_TEST_TOKEN holds the same value (see
// src/auth.ts), so a Selenium run is signed in from the first page load.
//
// This is a deliberate backdoor, so it is fenced: the token only works
// when configured in the environment AND NODE_ENV is not 'production'.
// With the token unset, it is just an invalid token and gets a 401 like
// any other. Never set OHANA_E2E_TEST_TOKEN on a deployed server.
export const E2E_TEST_SUB = 'ohana-e2e-test-admin';
export const E2E_TEST_NAME = 'E2E Test Admin';

export function e2eTestToken(): string | null {
  const token = process.env.OHANA_E2E_TEST_TOKEN;
  if (!token || process.env.NODE_ENV === 'production') return null;
  return token;
}

export function e2eTestModeEnabled(): boolean {
  return e2eTestToken() !== null;
}

function isE2eTestToken(token: string): boolean {
  const expected = e2eTestToken();
  if (expected === null) return false;
  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function hashAdminId(sub: string): string {
  return createHash('sha256').update(`ohana-admin:${sub}`).digest('hex');
}

export interface VerifiedToken {
  sub: string;
  email?: string;
  name?: string;
}

export type TokenVerifier = (token: string) => Promise<VerifiedToken>;

export function unauthorizedError(): Error {
  const error = new Error('Invalid or expired sign-in token. Sign in again.');
  (error as NodeJS.ErrnoException).code = 'UNAUTHORIZED';
  return error;
}

export function authNotConfiguredError(): Error {
  const error = new Error(
    'GOOGLE_CLIENT_ID is not configured, so ID tokens cannot be verified. Set it to the same value as the frontend VITE_GOOGLE_CLIENT_ID.',
  );
  (error as NodeJS.ErrnoException).code = 'AUTH_NOT_CONFIGURED';
  return error;
}

let defaultClient: OAuth2Client | null = null;

export function createDefaultVerifier(): TokenVerifier {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) {
    return async () => {
      throw authNotConfiguredError();
    };
  }
  defaultClient ??= new OAuth2Client(clientId);
  const client = defaultClient;
  return async (token: string) => {
    const ticket = await client.verifyIdToken({ idToken: token, audience: clientId });
    const payload = ticket.getPayload();
    if (!payload?.sub) {
      throw new Error('ID token has no subject.');
    }
    return { sub: payload.sub, email: payload.email, name: payload.name };
  };
}

export async function resolveCaller(
  req: Request,
  verify?: TokenVerifier,
): Promise<Caller> {
  const header = req.header('authorization') ?? '';
  // Plain string ops, not a regex: /^Bearer\s+(.+)$/ backtracks
  // polynomially on a header full of spaces (CodeQL js/polynomial-redos).
  if (!header.startsWith('Bearer ')) {
    return { adminId: null, authenticated: false };
  }
  const token = header.slice('Bearer '.length).trim();
  if (!token) {
    return { adminId: null, authenticated: false };
  }
  // E2E test mode (see above): the configured test token is the test
  // admin, no Google verification involved. Checked before everything
  // else so test runs work even with no GOOGLE_CLIENT_ID configured.
  if (isE2eTestToken(token)) {
    return { adminId: hashAdminId(E2E_TEST_SUB), authenticated: true, sub: E2E_TEST_SUB, name: E2E_TEST_NAME };
  }
  // An explicitly provided verifier (tests) is always used.
  if (verify) {
    try {
      const { sub, email, name } = await verify(token);
      return { adminId: hashAdminId(sub), authenticated: true, sub, email, name };
    } catch {
      throw unauthorizedError();
    }
  }
  if (!process.env.GOOGLE_CLIENT_ID) {
    // A token arrived but there is no way to verify it. Refuse, loudly.
    throw authNotConfiguredError();
  }
  try {
    const { sub, email, name } = await createDefaultVerifier()(token);
    return { adminId: hashAdminId(sub), authenticated: true, sub, email, name };
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'AUTH_NOT_CONFIGURED') throw err;
    throw unauthorizedError();
  }
}

/** True when this caller owns the tree. Anonymous callers own nothing. */
export function isOwner(tree: FamilyTree, caller: Caller): boolean {
  return caller.authenticated && caller.adminId !== null && tree.adminUserId === caller.adminId;
}

/**
 * Decides a mutation on a tree. An unclaimed tree (adminUserId
 * 'placeholder-user') is claimed by the first signed-in caller who acts on
 * it; after that only the owner may mutate it. A caller who never signed in
 * may not mutate anything.
 */
export function authorizeMutation(
  tree: FamilyTree,
  caller: Caller,
): { allowed: true; claimed: boolean } | { allowed: false; reason: string } {
  if (tree.adminUserId === PLACEHOLDER_ADMIN_ID || !tree.adminUserId) {
    if (caller.authenticated && caller.adminId !== null) {
      tree.adminUserId = caller.adminId;
      return { allowed: true, claimed: true };
    }
    return {
      allowed: false,
      reason: 'Sign in with Google to do that.',
    };
  }
  if (isOwner(tree, caller)) {
    return { allowed: true, claimed: false };
  }
  return {
    allowed: false,
    reason: 'Only the tree’s owner can do that. Sign in with the Google account that owns this tree.',
  };
}
