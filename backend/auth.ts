import { createHash } from 'node:crypto';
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
  const match = /^Bearer\s+(.+)$/.exec(header);
  if (!match) {
    return { adminId: null, authenticated: false };
  }
  const token = match[1].trim();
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
