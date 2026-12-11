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
  const trees = listed.json as unknown as Array<{ id: string; memberCount: number; pendingCount: number; isOwner: boolean; claimed: boolean }>;
  const mine = trees.find((t) => t.id === firstId);
  const theirs = trees.find((t) => t.id === secondId);
  expect(mine).toMatchObject({ memberCount: 1, pendingCount: 0, isOwner: true, claimed: true });
  expect(theirs).toMatchObject({ memberCount: 0, pendingCount: 0, isOwner: false, claimed: true });
  // No member data leaks into the list.
  expect(JSON.stringify(listed.json)).not.toContain('Al');
});

test('creating or listing trees needs a sign-in', async () => {
  expect((await req('POST', '/api/trees')).status).toBe(401);
  expect((await req('GET', '/api/trees')).status).toBe(401);
});

test('GET /api/me reports who is signed in', async () => {
  const anon = await req('GET', '/api/me');
  expect(anon.json).toMatchObject({ authenticated: false, adminId: null });
  const owner = await req('GET', '/api/me', 'owner-token');
  expect(owner.json).toMatchObject({
    authenticated: true,
    adminId: hashAdminId('owner-1'),
    email: 'owner@example.com',
  });
});

test('a token that cannot be verified is a 503 when Google is not configured', async () => {
  // No injected verifier and no GOOGLE_CLIENT_ID: the server cannot check
  // the token at all, so it refuses instead of guessing.
  const saved = process.env.GOOGLE_CLIENT_ID;
  delete process.env.GOOGLE_CLIENT_ID;
  const plainApp = createApp(xmlPath);
  const plainServer = plainApp.listen(0);
  await new Promise<void>((resolve) => plainServer.on('listening', resolve));
  try {
    const { port } = plainServer.address() as AddressInfo;
    const res = await fetch(`http://127.0.0.1:${port}/api/trees`, {
      method: 'POST',
      headers: { Authorization: 'Bearer some-token' },
    });
    expect(res.status).toBe(503);
  } finally {
    await new Promise<void>((resolve) => plainServer.close(() => resolve()));
    if (saved !== undefined) process.env.GOOGLE_CLIENT_ID = saved;
  }
});

test('an unsigned caller may not mutate anything; the first signed-in mutation claims an unclaimed tree', async () => {
  // The app starts with the default tree ("1"), which nobody owns yet.
  const treeId = '1';
  const unsigned = await req('POST', `/api/trees/${treeId}/people`, undefined, { firstName: 'Al', lastName: 'A' });
  expect(unsigned.status).toBe(401);

  // First signed-in mutation claims the tree for that caller.
  const claim = await req('POST', `/api/trees/${treeId}/people`, 'owner-token', { firstName: 'Bo', lastName: 'B' });
  expect(claim.status).toBe(201);

  const asOwner = await req('GET', `/api/trees/${treeId}`, 'owner-token');
  expect(asOwner.json?.adminUserId).toBe(hashAdminId('owner-1'));
  expect(asOwner.json?.isOwner).toBe(true);
  expect(asOwner.json?.claimed).toBe(true);

  expect((await req('POST', `/api/trees/${treeId}/people`, undefined, { firstName: 'Cy', lastName: 'C' })).status).toBe(401);
  expect((await req('POST', `/api/trees/${treeId}/people`, 'other-token', { firstName: 'Cy', lastName: 'C' })).status).toBe(403);
  expect((await req('POST', `/api/trees/${treeId}/people`, 'owner-token', { firstName: 'Cy', lastName: 'C' })).status).toBe(201);
});

test('the claim endpoint claims an unclaimed tree, 409s when owned, 404s when missing', async () => {
  // Default tree "1" starts unclaimed.
  expect((await req('POST', '/api/trees/1/claim')).status).toBe(401);
  const claimed = await req('POST', '/api/trees/1/claim', 'owner-token');
  expect(claimed.status).toBe(200);
  expect(claimed.json).toMatchObject({ id: '1', isOwner: true, claimed: true });
  // Re-claiming your own tree is fine; another admin gets a 409.
  expect((await req('POST', '/api/trees/1/claim', 'owner-token')).status).toBe(200);
  expect((await req('POST', '/api/trees/1/claim', 'other-token')).status).toBe(409);
  expect((await req('POST', '/api/trees/999999/claim', 'owner-token')).status).toBe(404);

  // Claiming records the admin (by hash, never the raw sub) in the file.
  const xml = fs.readFileSync(xmlPath, 'utf-8');
  expect(xml).toContain(hashAdminId('owner-1'));
  expect(xml).not.toContain('owner-1');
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

  expect((await req('POST', `/api/trees/${treeId}/changes/0/approve`)).status).toBe(401);
  expect((await req('POST', `/api/trees/${treeId}/changes/0/approve`, 'other-token')).status).toBe(403);
  const approved = await req('POST', `/api/trees/${treeId}/changes/0/approve`, 'owner-token');
  expect(approved.status).toBe(200);

  const tree = await req('GET', `/api/trees/${treeId}`, 'owner-token');
  const members = tree.json?.members as Array<Record<string, unknown>>;
  expect(members.find((m) => m.id === personId)?.lastName).toBe('B');
});

test('the owner edits directly and cannot suggest on their own tree', async () => {
  const created = await req('POST', '/api/trees', 'owner-token');
  const treeId = String((created.json as { id: string }).id);
  const added = await req('POST', `/api/trees/${treeId}/people`, 'owner-token', { firstName: 'Al', lastName: 'A' });
  const personId = String((added.json as { id: string }).id);

  const ownerSuggest = await req('POST', `/api/trees/${treeId}/changes`, 'owner-token', {
    type: 'edit',
    personId,
    data: { lastName: 'B' },
  });
  expect(ownerSuggest.status).toBe(403);

  // A collaborator (and an anonymous viewer with the link) may suggest.
  const collabSuggest = await req('POST', `/api/trees/${treeId}/changes`, 'other-token', {
    type: 'edit',
    personId,
    data: { lastName: 'B' },
  });
  expect(collabSuggest.status).toBe(201);
  const anonSuggest = await req('POST', `/api/trees/${treeId}/changes`, undefined, {
    type: 'edit',
    personId,
    data: { lastName: 'C' },
  });
  expect(anonSuggest.status).toBe(201);
});

test('a suggested link removal clears the link on approval', async () => {
  const created = await req('POST', '/api/trees', 'owner-token');
  const treeId = String((created.json as { id: string }).id);
  const al = await req('POST', `/api/trees/${treeId}/people`, 'owner-token', { firstName: 'Al', lastName: 'A' });
  const bo = await req('POST', `/api/trees/${treeId}/people`, 'owner-token', { firstName: 'Bo', lastName: 'B' });
  const alId = String((al.json as { id: string }).id);
  const boId = String((bo.json as { id: string }).id);
  const linked = await req('POST', '/api/relationships', 'owner-token', {
    treeId,
    fromId: alId,
    toId: boId,
    kind: 'Spouse',
  });
  expect(linked.status).toBe(201);

  // A collaborator suggests removing the link: an 'edit' change with an
  // empty spouseID. The empty value must survive storage and re-read.
  const suggested = await req('POST', `/api/trees/${treeId}/changes`, undefined, {
    type: 'edit',
    personId: alId,
    data: { spouseID: '' },
  });
  expect(suggested.status).toBe(201);
  const pending = await req('GET', `/api/trees/${treeId}/changes`);
  const change = (pending.json as Array<Record<string, unknown>>)[0];
  expect(change?.spouseID).toBe('');

  const approved = await req('POST', `/api/trees/${treeId}/changes/0/approve`, 'owner-token');
  expect(approved.status).toBe(200);
  const tree = await req('GET', `/api/trees/${treeId}`, 'owner-token');
  const members = tree.json?.members as Array<Record<string, unknown>>;
  expect(members.find((m) => m.id === alId)?.spouseID).toBeUndefined();
  expect(members.find((m) => m.id === boId)?.spouseID).toBeUndefined();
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

// E2E test mode: the Selenium login bypass. These tests run the real
// auth path — no injected verifier, no Google client id — exactly what
// a Selenium run talks to. The mode is off unless OHANA_E2E_TEST_TOKEN
// is set, and never runs in production.
describe('e2e test mode', () => {
  let e2eBase: string;
  let e2eServer: ReturnType<Express['listen']>;
  let e2eDir: string;
  const saved = {
    token: process.env.OHANA_E2E_TEST_TOKEN,
    nodeEnv: process.env.NODE_ENV,
    clientId: process.env.GOOGLE_CLIENT_ID,
  };

  beforeAll(async () => {
    e2eDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ohana-e2e-test-'));
    delete process.env.GOOGLE_CLIENT_ID;
    const e2eApp = createApp(path.join(e2eDir, 'Ohana.xml'));
    e2eServer = e2eApp.listen(0);
    await new Promise<void>((resolve) => e2eServer.on('listening', resolve));
    const { port } = e2eServer.address() as AddressInfo;
    e2eBase = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => e2eServer.close(() => resolve()));
    fs.rmSync(e2eDir, { recursive: true, force: true });
    const restore = (key: string, value: string | undefined) => {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    };
    restore('OHANA_E2E_TEST_TOKEN', saved.token);
    restore('NODE_ENV', saved.nodeEnv);
    restore('GOOGLE_CLIENT_ID', saved.clientId);
  });

  async function e2eReq(method: string, url: string, token?: string) {
    const res = await fetch(`${e2eBase}${url}`, {
      method,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    });
    const text = await res.text();
    let json: unknown = null;
    try {
      json = JSON.parse(text);
    } catch {
      // Plain-text error body.
    }
    return { status: res.status, json: json as Record<string, unknown> | null };
  }

  test('the test token is the test admin when the mode is on', async () => {
    process.env.OHANA_E2E_TEST_TOKEN = 'e2e-secret';
    delete process.env.NODE_ENV;
    const me = await e2eReq('GET', '/api/me', 'e2e-secret');
    expect(me.status).toBe(200);
    expect(me.json?.authenticated).toBe(true);
    expect(me.json?.adminId).toBe(hashAdminId('ohana-e2e-test-admin'));
    expect(me.json?.name).toBe('E2E Test Admin');
    const created = await e2eReq('POST', '/api/trees', 'e2e-secret');
    expect(created.status).toBe(201);
  });

  test('the test token buys nothing when the mode is off', async () => {
    delete process.env.OHANA_E2E_TEST_TOKEN;
    delete process.env.NODE_ENV;
    const created = await e2eReq('POST', '/api/trees', 'e2e-secret');
    expect(created.status).toBe(503);
  });

  test('the mode never runs in production', async () => {
    process.env.OHANA_E2E_TEST_TOKEN = 'e2e-secret';
    process.env.NODE_ENV = 'production';
    const created = await e2eReq('POST', '/api/trees', 'e2e-secret');
    expect(created.status).toBe(503);
  });

  test('a wrong token is still rejected when the mode is on', async () => {
    process.env.OHANA_E2E_TEST_TOKEN = 'e2e-secret';
    delete process.env.NODE_ENV;
    const created = await e2eReq('POST', '/api/trees', 'not-the-secret');
    expect(created.status).toBe(503);
  });
});
