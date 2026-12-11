import type { Member, PendingChange, Relationship } from './types/family';
import { authHeaders, clearIdToken } from './auth';

// Reads an error out of a failed response as a human-readable message.
// The backend answers errors as JSON ({"error": "..."}), so reading the
// raw body would show the user `{"error":"Person not found"}` verbatim —
// parse it and return just the message instead.
async function readErrorMessage(response: Response, fallback: string): Promise<string> {
  const text = await response.text().catch(() => '');
  if (!text.trim()) return fallback;
  try {
    const parsed = JSON.parse(text) as { error?: unknown; message?: unknown };
    if (typeof parsed.error === 'string' && parsed.error.trim()) return parsed.error;
    if (typeof parsed.message === 'string' && parsed.message.trim()) return parsed.message;
  } catch {
    // Not JSON — the body itself is the message.
  }
  return text;
}

// The backend answers 401 when the Google ID token is invalid or expired
// (ID tokens last about an hour). Drop the stale token so the next call
// goes out unsigned instead of failing the same way forever; the UI then
// asks the user to sign in again.
export async function apiFetch(url: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(url, init);
  if (response.status === 401) clearIdToken();
  return response;
}

// The API host comes from the container at runtime (window.__ENV__, filled
// in by inject-vars.sh), then from the Vite build env, then localhost for
// local dev. This is shared with the suggestion service — there is one
// place the host lives, not two.
const runtimeApiUrl = window.__ENV__?.VITE_API_URL;
export const API_BASE_URL =
  runtimeApiUrl && runtimeApiUrl !== '__VITE_API_URL__'
    ? runtimeApiUrl
    : import.meta.env?.VITE_API_URL || 'http://localhost:3000';

export interface FamilyDatabasePayload {
  members: Member[];
  // Derived from the person ID links on every read — never stored.
  relationships: Relationship[];
  /** Hash of the tree owner's Google id; 'placeholder-user' while unclaimed. */
  adminUserId?: string;
  /** True when the signed-in caller owns this tree. */
  isOwner?: boolean;
  /** False for a legacy tree nobody has claimed yet. */
  claimed?: boolean;
  /** Display name of the owner, when the backend knows it. */
  adminName?: string;
}

export interface Person {
	id: number;
	firstName: string | undefined;
	middleName: string | undefined;
	lastName: string | undefined;
	suffix: string | undefined;
	birthDate: string | undefined;
	deathDate: string | undefined;
	spouseID: number | undefined;
	parent1ID: number | undefined;
	parent2ID: number | undefined;
	bio: string | undefined;
	pronouns: string | undefined;
}

interface ApiPerson {
  "@_id"?: string;
  id?: string;
  firstName?: string;
  middleName?: string;
  lastName?: string;
  suffix?: string;
  birthDate?: string;
  deathDate?: string;
  spouseID?: string;
  parent1ID?: string;
  parent2ID?: string;
  bio?: string;
  pronouns?: string;
}

export interface Tree {
  id: number;
}

export interface PersonInput {
  firstName: string;
  lastName: string;
  middleName?: string;
  suffix?: string;
  birthDate?: string;
  deathDate?: string;
  bio?: string;
  pronouns?: string;
}

export interface SuggestionInput {
  type: "add" | "edit" | "delete"
  personId?: string | number
  data?: Record<string, unknown>
}

export interface RelationshipInput {
  fromId: string;
  toId: string;
  kind: 'Parent' | 'Child' | 'Spouse';
}

function asArray<T>(value: T | T[] | undefined | null): T[] {
  if (Array.isArray(value)) return value;
  if (value === undefined || value === null) return [];
  return [value];
}

function normalizeDatabasePayload(json: unknown): FamilyDatabasePayload {
  const data = (json ?? {}) as {
    members?: unknown;
    people?: unknown;
    relationships?: unknown;
    adminUserId?: unknown;
    isOwner?: unknown;
    claimed?: unknown;
    adminName?: unknown;
  };
  return {
    members: asArray(data.members ?? data.people) as Member[],
    relationships: asArray(data.relationships) as Relationship[],
    adminUserId: typeof data.adminUserId === 'string' ? data.adminUserId : undefined,
    isOwner: data.isOwner === true,
    claimed: data.claimed === true,
    adminName: typeof data.adminName === 'string' ? data.adminName : undefined,
  };
}

export interface MeResponse {
  authenticated: boolean;
  adminId: string | null;
  email: string | null;
  name: string | null;
}

/** Who is signed in, if anyone (GET /api/me). */
export async function fetchMe(): Promise<MeResponse> {
  const response = await apiFetch(`${API_BASE_URL}/api/me`, { headers: authHeaders() });
  if (!response.ok) {
    throw new Error(await readErrorMessage(response, `Failed to check sign-in (${response.status})`));
  }
  return (await response.json()) as MeResponse;
}

/**
 * Loads one tree (or the default tree when no id is given) from the XML
 * database on the backend. This is the only read path FamilyTreeView uses;
 * there is intentionally no localStorage fallback — Ohana.xml is the single
 * source of truth.
 */
export async function fetchFamilyDatabaseData(treeId?: string): Promise<FamilyDatabasePayload> {
  const url = treeId
    ? `${API_BASE_URL}/api/trees/${encodeURIComponent(treeId)}`
    : `${API_BASE_URL}/api/family`;
  const response = await apiFetch(url, { headers: authHeaders() });
  if (!response.ok) {
    throw new Error(`Failed to load family tree (${response.status} ${response.statusText})`);
  }
  return normalizeDatabasePayload(await response.json());
}

// The backend assigns the person's id (next positive integer) — the client
// never invents one.
export async function addPersonToTree(treeId: string, person: Partial<Member>): Promise<Member> {
  const response = await apiFetch(
    `${API_BASE_URL}/api/trees/${encodeURIComponent(treeId)}/people`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify(person),
    },
  );
  if (!response.ok) {
    const detail = await readErrorMessage(response, `Failed to add family member (${response.status})`);
    throw new Error(detail);
  }
  return (await response.json()) as Member;
}

// A relationship is a link written onto the people: Parent sets the child's
// parent1ID/parent2ID, Child the same from the other side, Spouse sets both
// spouseIDs. There is no relationship record to store.
export async function addRelationshipToTree(
  treeId: string,
  relationship: RelationshipInput,
): Promise<FamilyDatabasePayload> {
  const response = await apiFetch(`${API_BASE_URL}/api/relationships`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ ...relationship, treeId }),
  });
  if (!response.ok) {
    const detail = await readErrorMessage(response, `Failed to add relationship (${response.status})`);
    throw new Error(detail);
  }
  return normalizeDatabasePayload(await response.json());
}

export async function deleteRelationshipFromDatabase(
  relationship: RelationshipInput,
  treeId?: string,
): Promise<FamilyDatabasePayload> {
  const params = new URLSearchParams({
    fromId: relationship.fromId,
    toId: relationship.toId,
    kind: relationship.kind,
    ...(treeId ? { treeId } : {}),
  });
  const response = await apiFetch(
    `${API_BASE_URL}/api/relationships?${params.toString()}`,
    { method: 'DELETE', headers: authHeaders() },
  );
  if (!response.ok) {
    const detail = await readErrorMessage(response, `Failed to delete relationship (${response.status})`);
    throw new Error(detail);
  }
  return normalizeDatabasePayload(await response.json());
}

export async function deletePersonFromTree(
  treeId: string,
  personId: string,
): Promise<void> {
  const response = await apiFetch(
    `${API_BASE_URL}/api/trees/${encodeURIComponent(treeId)}/people/${encodeURIComponent(personId)}`,
    { method: 'DELETE', headers: authHeaders() },
  );
  if (!response.ok) {
    const detail = await readErrorMessage(response, `Failed to remove family member (${response.status})`);
    throw new Error(detail);
  }
}

// Edit a person who already exists (PATCH /api/trees/:treeId/people/:id).
// An empty string clears a field — e.g. deathDate when someone is living
// again. Links are untouched; relationships are edited via the connect form.
export async function updatePersonInTree(
  treeId: string,
  personId: string,
  person: Partial<Member>,
): Promise<Member> {
  const response = await apiFetch(
    `${API_BASE_URL}/api/trees/${encodeURIComponent(treeId)}/people/${encodeURIComponent(personId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify(person),
    },
  );
  if (!response.ok) {
    const detail = await readErrorMessage(response, `Failed to update family member (${response.status})`);
    throw new Error(detail);
  }
  return (await response.json()) as Member;
}

export async function submitSuggestion(
  treeId: string | number,
  suggestion: SuggestionInput,
): Promise<void> {
  const response = await apiFetch(
    `${API_BASE_URL}/api/trees/${treeId}/changes`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...authHeaders(),
      },
      body: JSON.stringify(suggestion),
    },
  )

  if (!response.ok) {
    const result = await response.json().catch(() => ({})) as {
      error?: string
      message?: string
    }

    throw new Error(
      result.error ??
      result.message ??
      `Failed to submit suggestion (${response.status})`,
    )
  }
}

export async function fetchPendingChanges(treeId: string | number): Promise<PendingChange[]> {
  const response = await apiFetch(`${API_BASE_URL}/api/trees/${encodeURIComponent(String(treeId))}/changes`, { headers: authHeaders() });
  if (!response.ok) {
    throw new Error(`Failed to load suggestions (${response.status} ${response.statusText})`);
  }
  return (await response.json()) as PendingChange[];
}

export async function approveChange(treeId: string | number, changeId: string): Promise<void> {
  const response = await apiFetch(
    `${API_BASE_URL}/api/trees/${encodeURIComponent(String(treeId))}/changes/${encodeURIComponent(changeId)}/approve`,
    { method: 'POST', headers: authHeaders() },
  );
  if (!response.ok) {
    const detail = await readErrorMessage(response, `Failed to approve suggestion (${response.status})`);
    throw new Error(detail);
  }
}

export async function rejectChange(treeId: string | number, changeId: string): Promise<void> {
  const response = await apiFetch(
    `${API_BASE_URL}/api/trees/${encodeURIComponent(String(treeId))}/changes/${encodeURIComponent(changeId)}/reject`,
    { method: 'POST', headers: authHeaders() },
  );
  if (!response.ok) {
    const detail = await readErrorMessage(response, `Failed to deny suggestion (${response.status})`);
    throw new Error(detail);
  }
}

export async function loadDatabase(treeId: string | number): Promise<Person[]> {
  try {
      const response = await apiFetch(`${API_BASE_URL}/api/trees/${treeId}/people`, { headers: authHeaders() });
    if (!response.ok) throw new Error(`Failed to load people (${response.status})`);

    const people = await response.json() as ApiPerson[];
    return people.map((person) => ({
      id: Number(person['@_id'] ?? person.id),
      firstName: person.firstName,
      middleName: person.middleName,
      lastName: person.lastName,
      suffix: person.suffix,
      birthDate: person.birthDate,
      deathDate: person.deathDate,
      spouseID: person.spouseID !== undefined ? Number(person.spouseID) : undefined,
      parent1ID: person.parent1ID !== undefined ? Number(person.parent1ID) : undefined,
      parent2ID: person.parent2ID !== undefined ? Number(person.parent2ID) : undefined,
      bio: person.bio,
      pronouns: person.pronouns,
    }));
  } catch (error) {
    console.error('Failed to acquire data:', error);
    return [];
  }
}

export async function addTree(): Promise<Tree> {
  const response = await apiFetch(`${API_BASE_URL}/api/trees`, { method: 'POST', headers: authHeaders() });

  if (!response.ok) {
    const result = await response.json().catch(() => ({})) as { error?: string; message?: string };
    throw new Error(result.error ?? result.message ?? `Failed to create tree (${response.status})`);
  }

  const tree = await response.json() as { id: string; "@_id"?: string };
  return { id: Number(tree.id ?? tree['@_id']) };
}

export interface TreeSummary {
  id: string;
  memberCount: number;
  pendingCount: number;
  isOwner: boolean;
  /** False for a legacy tree nobody has claimed yet. */
  claimed: boolean;
  /** Display name of the owner, when the backend knows it. */
  adminName?: string;
}

// Every tree on the backend, as summaries (no member data). One admin can
// own many trees — the manager lists the caller's own first.
export async function fetchTrees(): Promise<TreeSummary[]> {
  const response = await apiFetch(`${API_BASE_URL}/api/trees`, { headers: authHeaders() });
  if (!response.ok) {
    throw new Error(await readErrorMessage(response, `Failed to list trees (${response.status} ${response.statusText})`));
  }
  return (await response.json()) as TreeSummary[];
}

/** Claim a legacy unclaimed tree for the signed-in admin. */
export async function claimTree(treeId: string): Promise<TreeSummary> {
  const response = await apiFetch(
    `${API_BASE_URL}/api/trees/${encodeURIComponent(treeId)}/claim`,
    { method: 'POST', headers: authHeaders() },
  );
  if (!response.ok) {
    throw new Error(await readErrorMessage(response, `Failed to claim tree (${response.status})`));
  }
  return (await response.json()) as TreeSummary;
}

// Deleting a tree is owner-only on the backend (403 otherwise).
export async function deleteTree(treeId: string): Promise<void> {
  const response = await apiFetch(
    `${API_BASE_URL}/api/tree/${encodeURIComponent(treeId)}`,
    { method: 'DELETE', headers: authHeaders() },
  );
  if (!response.ok) {
    const detail = await readErrorMessage(response, `Failed to delete tree (${response.status})`);
    throw new Error(detail);
  }
}

export async function sendToBackend(xmlData: string | null): Promise<void>
{
  const response = await apiFetch(`${API_BASE_URL}/api/trees/import`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/xml', ...authHeaders() },
    body: xmlData
  });

  if (!response.ok) {
    const result = await response.json().catch(() => ({})) as { error?: string; message?: string };
    throw new Error(result.error ?? result.message ?? `Failed to save tree data (${response.status})`);
  }
}
