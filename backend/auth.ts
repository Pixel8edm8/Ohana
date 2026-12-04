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
// `sub`. Unverified tokens are rejected with 401.
//
// GOOGLE_CLIENT_ID must be set for verification (same value as the
// frontend's VITE_GOOGLE_CLIENT_ID; in Docker it comes from .env). Without
// it the server cannot verify anyone, so it runs in dev mode: every caller
// is the placeholder, mutations are allowed, and nothing is claimed. A
// warning is logged at startup so this is never silent in production.
// ============================================================================

export interface Caller {
  /** The admin id to compare against a tree's adminUserId. */
  adminId: string;
  /** True when this caller proved who they are with a verified token. */
  authenticated: boolean;
  sub?: string;
  email?: string;
}

export const PLACEHOLDER_ADMIN_ID = 'placeholder-user';

export function hashAdminId(sub: string): string {
  return createHash('sha256').update(`ohana-admin:${sub}`).digest('hex');
}

export type TokenVerifier = (token: string) => Promise<{ sub: string; email?: string }>;

let defaultClient: OAuth2Client | null = null;

export function createDefaultVerifier(): TokenVerifier {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) {
    return async () => {
      throw new Error('GOOGLE_CLIENT_ID is not configured, so ID tokens cannot be verified.');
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
    return { sub: payload.sub, email: payload.email };
  };
}

export async function resolveCaller(
  req: Request,
  verify?: TokenVerifier,
): Promise<Caller> {
  const header = req.header('authorization') ?? '';
  const match = /^Bearer\s+(.+)$/.exec(header);
  if (!match) {
    return { adminId: PLACEHOLDER_ADMIN_ID, authenticated: false };
  }
  const token = match[1].trim();
  const unauthorizedError = (): Error => {
    const error = new Error('Invalid or expired sign-in token. Sign in again.');
    (error as NodeJS.ErrnoException).code = 'UNAUTHORIZED';
    return error;
  };
  // An explicitly provided verifier (tests) is always used.
  if (verify) {
    try {
      const { sub, email } = await verify(token);
      return { adminId: hashAdminId(sub), authenticated: true, sub, email };
    } catch {
      throw unauthorizedError();
    }
  }
  if (!process.env.GOOGLE_CLIENT_ID) {
    // Dev mode (see above): no verifier is configured, so a token cannot
    // be trusted. Treat the caller as the placeholder and say so.
    console.warn(
      '[ohana-auth] GOOGLE_CLIENT_ID is not set; ignoring the Authorization header and treating the caller as placeholder-user.',
    );
    return { adminId: PLACEHOLDER_ADMIN_ID, authenticated: false };
  }
  try {
    const { sub, email } = await createDefaultVerifier()(token);
    return { adminId: hashAdminId(sub), authenticated: true, sub, email };
  } catch {
    throw unauthorizedError();
  }
}

/** True when this caller owns the tree. */
export function isOwner(tree: FamilyTree, caller: Caller): boolean {
  return caller.authenticated && tree.adminUserId === caller.adminId;
}

/**
 * Decides a mutation on a tree. An unclaimed tree (adminUserId
 * 'placeholder-user') is claimed by the first signed-in caller who acts on
 * it; after that only the owner may mutate it. A caller who never signed
 * in may mutate an unclaimed tree (dev mode) but never a claimed one.
 */
export function authorizeMutation(
  tree: FamilyTree,
  caller: Caller,
): { allowed: true; claimed: boolean } | { allowed: false; reason: string } {
  if (tree.adminUserId === PLACEHOLDER_ADMIN_ID) {
    if (caller.authenticated) {
      tree.adminUserId = caller.adminId;
      return { allowed: true, claimed: true };
    }
    return { allowed: true, claimed: false };
  }
  if (isOwner(tree, caller)) {
    return { allowed: true, claimed: false };
  }
  return {
    allowed: false,
    reason: 'Only the tree\u2019s owner can do that. Sign in with the Google account that owns this tree.',
  };
}
