import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Express } from 'express';
import { createApp } from '../../backend/server';
import { hashAdminId } from '../../backend/auth';

// Tree ownership, tested through HTTP with a fake token verifier standing
// in for Google: 'owner-token' is one person, 'other-token' another,
// anything else is an invalid token. No real Google call is made.
const fakeVerifier = async (token: string) => {
  if (token === 'owner-token') return { sub: 'owner-1', email: 'owner@example.com' };
  if (token === 'other-token') return { sub: 'other-2' };
  throw new Error('bad token');
};

let tmpDir: string;
let xmlPath: string;
let app: Express;
let base: string;
let server: ReturnType<Express['listen']>;

beforeEach(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ohana-auth-test-'));
  xmlPath = path.join(tmpDir, 'Ohana.xml');
  app = createApp(xmlPath, { verifyIdToken: fakeVerifier });
  server = app.listen(0);
  await new Promise<void>((resolve) => server.on('listening', resolve));
  const { port } = server.address() as AddressInfo;
  base = `http://127.0.0.1:${port}`;
});

afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

async function req(method: string, url: string, token?: string, body?: unknown, contentType = 'application/json') {
  const res = await fetch(`${base}${url}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'Content-Type': contentType } : {}),
    },
    body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
  });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    // Plain-text error body.
  }
  return { status: res.status, json: json as Record<string, unknown> | null, text };
}

test('hashAdminId is stable, and is not the raw Google sub', () => {
  expect(hashAdminId('owner-1')).toBe(hashAdminId('owner-1'));
  expect(hashAdminId('owner-1')).not.toBe('owner-1');
  expect(hashAdminId('owner-1')).not.toBe(hashAdminId('other-2'));
});

test('the creator owns the tree they create, and one owner can own many trees', async () => {
  const first = await req('POST', '/api/trees', 'owner-token');
  expect(first.status).toBe(201);
  const firstId = String((first.json as { id: string }).id);

  const second = await req('POST', '/api/trees', 'owner-token');
  expect(second.status).toBe(201);
  const secondId = String((second.json as { id: string }).id);
  expect(secondId).not.toBe(firstId);

  const ownerHash = hashAdminId('owner-1');
  for (const treeId of [firstId, secondId]) {
    const asOwner = await req('GET', `/api/trees/${treeId}`, 'owner-token');
    expect(asOwner.status).toBe(200);
    expect(asOwner.json?.adminUserId).toBe(ownerHash);
    expect(asOwner.json?.isOwner).toBe(true);
    const asOther = await req('GET', `/api/trees/${treeId}`, 'other-token');
    expect(asOther.json?.isOwner).toBe(false);
  }
});

test('GET /api/trees lists every tree with counts and ownership', async () => {
  const first = await req('POST', '/api/trees', 'owner-token');
  const second = await req('POST', '/api/trees', 'other-token');
  const firstId = String((first.json as { id: string }).id);
  const secondId = String((second.json as { id: string }).id);
  await req('POST', `/api/trees/${firstId}/people`, 'owner-token', { firstName: 'Al', lastName: 'A' });

  const listed = await req('GET', '/api/trees', 'owner-token');
  expect(listed.status).toBe(200);
  const trees = listed.json as unknown as Array<{ id: string; memberCount: number; pendingCount: number; isOwner: boolean }>;
  const mine = trees.find((t) => t.id === firstId);
  const theirs = trees.find((t) => t.id === secondId);
  expect(mine).toMatchObject({ memberCount: 1, pendingCount: 0, isOwner: true });
  expect(theirs).toMatchObject({ memberCount: 0, pendingCount: 0, isOwner: false });
  // No member data leaks into the list.
  expect(JSON.stringify(listed.json)).not.toContain('Al');
});

test('an unsigned caller may work an unclaimed tree but never a claimed one', async () => {
  const created = await req('POST', '/api/trees');
  expect(created.status).toBe(201);
  const treeId = String((created.json as { id: string }).id);

  // Unclaimed: unsigned mutation is allowed (dev mode).
  const unsigned = await req('POST', `/api/trees/${treeId}/people`, undefined, { firstName: 'Al', lastName: 'A' });
  expect(unsigned.status).toBe(201);

  // First signed-in mutation claims the tree for that caller.
  const claim = await req('POST', `/api/trees/${treeId}/people`, 'owner-token', { firstName: 'Bo', lastName: 'B' });
  expect(claim.status).toBe(201);

  const asOwner = await req('GET', `/api/trees/${treeId}`, 'owner-token');
  expect(asOwner.json?.adminUserId).toBe(hashAdminId('owner-1'));
  expect(asOwner.json?.isOwner).toBe(true);

  expect((await req('POST', `/api/trees/${treeId}/people`, undefined, { firstName: 'Cy', lastName: 'C' })).status).toBe(403);
  expect((await req('POST', `/api/trees/${treeId}/people`, 'other-token', { firstName: 'Cy', lastName: 'C' })).status).toBe(403);
  expect((await req('POST', `/api/trees/${treeId}/people`, 'owner-token', { firstName: 'Cy', lastName: 'C' })).status).toBe(201);
});

test('an invalid token is a 401 on mutation', async () => {
  const created = await req('POST', '/api/trees', 'owner-token');
  const treeId = String((created.json as { id: string }).id);
  const bad = await req('POST', `/api/trees/${treeId}/people`, 'bad-token', { firstName: 'Al', lastName: 'A' });
  expect(bad.status).toBe(401);
});

test('anyone may suggest, only the owner may approve', async () => {
  const created = await req('POST', '/api/trees', 'owner-token');
  const treeId = String((created.json as { id: string }).id);
  const added = await req('POST', `/api/trees/${treeId}/people`, 'owner-token', { firstName: 'Al', lastName: 'A' });
  expect(added.status).toBe(201);
  const personId = String((added.json as { id: string }).id);

  // Suggesting needs no sign-in (shared-link collaborators).
  const suggested = await req('POST', `/api/trees/${treeId}/changes`, undefined, {
    type: 'edit',
    personId,
    data: { lastName: 'B' },
  });
  expect(suggested.status).toBe(201);

  expect((await req('POST', `/api/trees/${treeId}/changes/0/approve`)).status).toBe(403);
  expect((await req('POST', `/api/trees/${treeId}/changes/0/approve`, 'other-token')).status).toBe(403);
  const approved = await req('POST', `/api/trees/${treeId}/changes/0/approve`, 'owner-token');
  expect(approved.status).toBe(200);

  const tree = await req('GET', `/api/trees/${treeId}`, 'owner-token');
  const members = tree.json?.members as Array<Record<string, unknown>>;
  expect(members.find((m) => m.id === personId)?.lastName).toBe('B');
});

test('import cannot overwrite someone else’s tree, and pronouns survive import', async () => {
  const doc =
    '<families><tree id="5" adminUserId="placeholder-user">' +
    '<person id="1"><firstName>Alex</firstName><lastName>A</lastName><pronouns>they/them</pronouns></person>' +
    '</tree></families>';
  const imported = await req('POST', '/api/trees/import', 'owner-token', doc, 'application/xml');
  expect(imported.status).toBe(200);

  const asOwner = await req('GET', '/api/trees/5', 'owner-token');
  expect(asOwner.json?.adminUserId).toBe(hashAdminId('owner-1'));
  const members = asOwner.json?.members as Array<Record<string, unknown>>;
  expect(members[0]?.pronouns).toBe('they/them');

  const overwrite = await req('POST', '/api/trees/import', 'other-token', doc, 'application/xml');
  expect(overwrite.status).toBe(403);
});
