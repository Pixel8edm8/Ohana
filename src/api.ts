import { XMLParser } from 'fast-xml-parser';
import type { Member, Relationship } from './types/family';

export const MEMBER_STORAGE_KEY = 'ohana-family-members-v1';
export const RELATION_STORAGE_KEY = 'ohana-family-relationships-v1';

const getApiBaseUrl = (): string =>
  window.__ENV__?.VITE_API_URL || import.meta.env.VITE_API_URL || '/api';

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '',
  // Ensure single-element XML lists still parse as arrays
  isArray: (tagName) => tagName === 'member' || tagName === 'relationship',
});

export interface FamilyDatabasePayload {
  members: Member[];
  relationships: Relationship[];
}

/**
 * Transmits XML or JSON family tree payloads to the Express backend with session cookies.
 * Supports both `sendToBackend(payload)` and `sendToBackend(endpoint, payload, method)`.
 */
export async function sendToBackend<T = unknown>(
  payloadOrEndpoint: string | Record<string, unknown>,
  maybePayload?: unknown,
  method = 'POST'
): Promise<T> {
  const baseUrl = getApiBaseUrl().replace(/\/$/, '');
  const hasExplicitEndpoint =
    typeof payloadOrEndpoint === 'string' &&
    (payloadOrEndpoint.startsWith('/') || payloadOrEndpoint.startsWith('http'));

  const url = hasExplicitEndpoint
    ? payloadOrEndpoint.startsWith('http')
      ? payloadOrEndpoint
      : `${baseUrl}${payloadOrEndpoint}`
    : `${baseUrl}/family`;

  const payload = hasExplicitEndpoint ? maybePayload : payloadOrEndpoint;
  const isXmlString = typeof payload === 'string' && payload.trim().startsWith('<');

  const headers: Record<string, string> = {};
  let body: string | undefined;

  if (payload !== undefined) {
    if (typeof payload === 'string') {
      headers['Content-Type'] = isXmlString ? 'application/xml' : 'text/plain';
      body = payload;
    } else {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(payload);
    }
  }

  const response = await fetch(url, {
    method,
    credentials: 'include',
    headers,
    body,
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => response.statusText);
    throw new Error(`Backend request failed (${response.status}): ${errorText || response.statusText}`);
  }

  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    return (await response.json()) as T;
  }

  return (await response.text()) as unknown as T;
}

/**
 * Normalizes raw member records from XML or JSON into strict `Member` objects.
 */
export function normalizeMembers(rawList: unknown): Member[] {
  if (!Array.isArray(rawList)) return [];

  return rawList
    .filter(
      (item): item is Record<string, unknown> =>
        typeof item === 'object' && item !== null && typeof item.id === 'string'
    )
    .map((item) => {
      const deathDate = typeof item.deathDate === 'string' && item.deathDate ? item.deathDate : undefined;
      const parsedLiving =
        typeof item.isLiving === 'boolean'
          ? item.isLiving
          : typeof item.isLiving === 'string'
            ? item.isLiving.toLowerCase() === 'true'
            : !deathDate;

      return {
        id: String(item.id),
        firstName: typeof item.firstName === 'string' ? item.firstName : 'Unknown',
        lastName: typeof item.lastName === 'string' ? item.lastName : '',
        preferredName:
          typeof item.preferredName === 'string' && item.preferredName ? item.preferredName : undefined,
        pronouns: typeof item.pronouns === 'string' && item.pronouns ? item.pronouns : undefined,
        birthDate: typeof item.birthDate === 'string' && item.birthDate ? item.birthDate : undefined,
        deathDate,
        isLiving: parsedLiving,
        notes: typeof item.notes === 'string' && item.notes ? item.notes : undefined,
      };
    });
}

/**
 * Normalizes raw relationship records (`fromId`, `toId`, `kind`, `type`) from XML or JSON.
 */
export function normalizeRelationships(rawList: unknown): Relationship[] {
  if (!Array.isArray(rawList)) return [];

  return rawList
    .filter(
      (item): item is Record<string, unknown> =>
        typeof item === 'object' &&
        item !== null &&
        typeof item.fromId === 'string' &&
        typeof item.toId === 'string'
    )
    .map((item, idx) => ({
      id: typeof item.id === 'string' && item.id ? item.id : `rel-${item.fromId}-${item.toId}-${idx}`,
      fromId: String(item.fromId),
      toId: String(item.toId),
      kind: typeof item.kind === 'string' ? item.kind : 'Parent',
      type: typeof item.type === 'string' ? item.type : 'Biological',
      notes: typeof item.notes === 'string' && item.notes ? item.notes : undefined,
    }));
}

/**
 * Parses an Ohana XML document (`<family><members>...</members><relationships>...</relationships></family>`)
 * into typed `Member[]` and `Relationship[]` arrays.
 */
export function parseOhanaXmlPayload(xmlText: string): FamilyDatabasePayload {
  const parsed = xmlParser.parse(xmlText) as {
    family?: {
      members?: { member?: unknown[] };
      relationships?: { relationship?: unknown[] };
    };
  };

  const rawMembers = parsed?.family?.members?.member ?? [];
  const rawRelationships = parsed?.family?.relationships?.relationship ?? [];

  return {
    members: normalizeMembers(rawMembers),
    relationships: normalizeRelationships(rawRelationships),
  };
}

/**
 * Reads cached family tree data from `localStorage` if the backend database is unreachable.
 */
export function readLocalFamilyStorage(): FamilyDatabasePayload {
  try {
    const rawMembers = localStorage.getItem(MEMBER_STORAGE_KEY);
    const rawRelations = localStorage.getItem(RELATION_STORAGE_KEY);
    return {
      members: rawMembers ? normalizeMembers(JSON.parse(rawMembers)) : [],
      relationships: rawRelations ? normalizeRelationships(JSON.parse(rawRelations)) : [],
    };
  } catch {
    return { members: [], relationships: [] };
  }
}

/**
 * Fetches all members and relationships from the Ohana backend database.
 * Handles both XML and JSON responses and falls back to local storage on network failure.
 */
export async function fetchFamilyDatabaseData(): Promise<FamilyDatabasePayload> {
  const baseUrl = getApiBaseUrl().replace(/\/$/, '');

  try {
    const response = await fetch(`${baseUrl}/family`, {
      credentials: 'include',
      headers: { Accept: 'application/xml, application/json' },
    });

    if (!response.ok) {
      throw new Error(`Database request failed (${response.status} ${response.statusText})`);
    }

    const contentType = response.headers.get('content-type') ?? '';
    const bodyText = await response.text();

    if (
      contentType.includes('xml') ||
      bodyText.trim().startsWith('<?xml') ||
      bodyText.trim().startsWith('<family')
    ) {
      return parseOhanaXmlPayload(bodyText);
    }

    const json = JSON.parse(bodyText) as { members?: unknown[]; relationships?: unknown[] };
    return {
      members: normalizeMembers(json.members ?? []),
      relationships: normalizeRelationships(json.relationships ?? []),
    };
  } catch (error) {
    const cached = readLocalFamilyStorage();
    if (cached.members.length > 0) {
      return cached;
    }
    throw error;
  }
}