import type { Member, Relationship, TreeSuggestion } from './types/family';

const API_BASE_URL = 'http://localhost:3000';

export interface FamilyDatabasePayload {
  members: Member[];
  relationships: Relationship[];
  suggestions: TreeSuggestion[];
}

export interface Person {
	id: number;
	firstName: string | undefined;
	middlename: string | undefined;
	lastName: string | undefined;
	suffix: string | undefined;
	birthDate: string | undefined;
	deathDate: string | undefined;
	bio: string | undefined;
}

interface ApiPerson {
  "@_id"?: string;
  id?: string;
  firstName?: string;
  middleName?: string;
  middlename?: string;
  lastName?: string;
  suffix?: string;
  birthDate?: string;
  deathDate?: string;
  bio?: string;
}

export interface Tree {
  id: number;
}

export interface PersonInput {
  firstName: string;
  lastName: string;
  middleName?: string;
  suffix?: string;
  preferredName?: string;
  pronouns?: string;
  birthDate?: string;
  deathDate?: string;
  isLiving?: boolean;
  notes?: string;
  createdAt?: string;
  bio?: string;
}

export interface SuggestionInput {
  type: "add" | "edit" | "delete"
  personId?: string | number
  data?: Record<string, unknown>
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
    suggestions?: unknown;
  };
  return {
    members: asArray(data.members ?? data.people) as Member[],
    relationships: asArray(data.relationships) as Relationship[],
    suggestions: asArray(data.suggestions) as TreeSuggestion[],
  };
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
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to load family tree (${response.status} ${response.statusText})`);
  }
  return normalizeDatabasePayload(await response.json());
}

export async function addPersonToTree(treeId: string, person: Member): Promise<Member> {
  const response = await fetch(
    `${API_BASE_URL}/api/trees/${encodeURIComponent(treeId)}/people`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(person),
    },
  );
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(detail || `Failed to add family member (${response.status})`);
  }
  return (await response.json()) as Member;
}

export async function addRelationshipToTree(
  treeId: string,
  relationship: Relationship,
): Promise<FamilyDatabasePayload> {
  const response = await fetch(`${API_BASE_URL}/api/relationships`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...relationship, treeId }),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(detail || `Failed to add relationship (${response.status})`);
  }
  return normalizeDatabasePayload(await response.json());
}

export async function deleteRelationshipFromDatabase(
  relationshipId: string,
  treeId?: string,
): Promise<FamilyDatabasePayload> {
  const query = treeId ? `?treeId=${encodeURIComponent(treeId)}` : '';
  const response = await fetch(
    `${API_BASE_URL}/api/relationships/${encodeURIComponent(relationshipId)}${query}`,
    { method: 'DELETE' },
  );
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(detail || `Failed to delete relationship (${response.status})`);
  }
  return normalizeDatabasePayload(await response.json());
}

export async function deletePersonFromTree(
  treeId: string,
  personId: string,
): Promise<void> {
  const response = await fetch(
    `${API_BASE_URL}/api/trees/${encodeURIComponent(treeId)}/people/${encodeURIComponent(personId)}`,
    { method: 'DELETE' },
  );
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(detail || `Failed to remove family member (${response.status})`);
  }
}

export async function submitSuggestion(
  treeId: string | number,
  suggestion: SuggestionInput,
): Promise<void> {
  const response = await fetch(
    `${API_BASE_URL}/api/trees/${treeId}/changes`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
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

export async function loadDatabase(treeId: string | number): Promise<Person[]> {
  try {
      const response = await fetch(`${API_BASE_URL}/api/trees/${treeId}/people`);
    if (!response.ok) throw new Error(`Failed to load people (${response.status})`);

    const people = await response.json() as ApiPerson[];
    return people.map((person) => ({
      id: Number(person['@_id'] ?? person.id),
      firstName: person.firstName,
      middlename: person.middlename ?? person.middleName,
      lastName: person.lastName,
      suffix: person.suffix,
      birthDate: person.birthDate,
      deathDate: person.deathDate,
      bio: person.bio,
    }));
  } catch (error) {
    console.error('Failed to acquire data:', error);
    return [];
  }
}

export async function addTree(): Promise<Tree> {
  const response = await fetch(`${API_BASE_URL}/api/trees`, { method: 'POST' });

  if (!response.ok) {
    const result = await response.json().catch(() => ({})) as { error?: string; message?: string };
    throw new Error(result.error ?? result.message ?? `Failed to create tree (${response.status})`);
  }

  const tree = await response.json() as { id: string; "@_id"?: string };
  return { id: Number(tree.id ?? tree['@_id']) };
}

export async function treeExists(treeId: string | number): Promise<boolean> {
  const response = await fetch(
    `http://localhost:3000/api/trees/${encodeURIComponent(String(treeId))}/people`,
  );

  if (response.status === 404) return false;
  if (!response.ok) {
    throw new Error(`Failed to verify family tree (${response.status})`);
  }

  return true;
}

export async function addPerson(
  treeId: string | number,
  person: PersonInput,
): Promise<{ id: string }> {
  const response = await fetch(
    `http://localhost:3000/api/trees/${treeId}/people`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(person),
    },
  );

  if (!response.ok) {
    const result = await response.json().catch(() => ({})) as {
      error?: string;
      message?: string;
    };

    throw new Error(
      result.error ??
      result.message ??
      `Failed to add person (${response.status})`,
    );
  }

  const createdPerson = await response.json() as { '@_id': string };
  return { id: createdPerson['@_id'] };
}

export async function deletePerson(
  treeId: string | number,
  personId: string | number,
): Promise<void> {
  const response = await fetch(
    `http://localhost:3000/api/trees/${treeId}/people/${personId}`,
    { method: 'DELETE' },
  );

  if (!response.ok) {
    const result = await response.json().catch(() => ({})) as {
      error?: string;
      message?: string;
    };

    throw new Error(
      result.error ??
      result.message ??
      `Failed to delete person (${response.status})`,
    );
  }
}

export async function sendToBackend(xmlData: string | null): Promise<void>
{
  const response = await fetch(`${API_BASE_URL}/api/trees/import`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/xml' },
    body: xmlData
  });

  if (!response.ok) {
    const result = await response.json().catch(() => ({})) as { error?: string; message?: string };
    throw new Error(result.error ?? result.message ?? `Failed to save tree data (${response.status})`);
  }
}