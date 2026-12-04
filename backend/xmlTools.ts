import fs from 'node:fs/promises';
import path from 'node:path';
import { XMLBuilder, XMLParser, type X2jOptions } from 'fast-xml-parser';

// The checked-in database file. (Was backend/data/Ohana.xml, a path that
// does not exist in the repo, so the server kept creating a fresh empty
// file elsewhere and never read the checked-in one.)
export const XML_PATH =
  process.env.OHANA_XML_PATH ?? path.resolve(process.cwd(), 'backend', 'Ohana.xml');

export const DEFAULT_TREE_ID = 'default-tree';

// ============================================================================
// Preserved Core Data Interfaces (compatible with frontend Member & Relationship)
// ============================================================================

export type RelationKind = 'Parent' | 'Child' | 'Ward' | 'Guardian' | 'Spouse';

export const ALLOWED_RELATION_KINDS: readonly RelationKind[] = [
  'Parent',
  'Child',
  'Ward',
  'Guardian',
  'Spouse',
] as const;

/**
 * Normalizes a raw kind value to one of the five allowed kinds (case
 * insensitive, trims whitespace). Legacy labels from before the restriction
 * map to their replacement ('Spouse / partner' -> 'Spouse',
 * 'Ward / dependent' -> 'Ward'). Anything else returns null.
 */
export function normalizeRelationKind(value: unknown): RelationKind | null {
  if (typeof value !== 'string') return null;
  const cleaned = value.trim();
  const direct = ALLOWED_RELATION_KINDS.find(
    (allowed) => allowed.toLowerCase() === cleaned.toLowerCase()
  );
  if (direct) return direct;
  if (cleaned.toLowerCase() === 'spouse / partner') return 'Spouse';
  if (cleaned.toLowerCase() === 'ward / dependent') return 'Ward';
  return null;
}

export const INVERSE_RELATION_KIND: Record<RelationKind, RelationKind> = {
  Parent: 'Child',
  Child: 'Parent',
  Guardian: 'Ward',
  Ward: 'Guardian',
  Spouse: 'Spouse',
};

export interface Person {
  id: string;
  firstName: string;
  middlename?: string;
  lastName: string;
  suffix?: string;
  preferredName?: string;
  pronouns?: string;
  birthDate?: string;
  deathDate?: string;
  isLiving: boolean;
  notes?: string;
  bio?: string;
  isAdmin?: boolean;
}

export interface Relationship {
  id: string;
  fromId: string;
  toId: string;
  kind: RelationKind;
  type: RelationKind;
  notes?: string;
}

export type SuggestionAction =
  | 'add-member'
  | 'add-relationship'
  | 'edit-member'
  | 'delete-relationship';

export type SuggestionStatus = 'pending' | 'approved' | 'rejected';

export interface TreeSuggestion {
  id: string;
  action: SuggestionAction;
  status: SuggestionStatus;
  submittedBy: string;
  createdAt: string;
  notes?: string;
  member?: Partial<Person>;
  relationship?: Partial<Relationship>;
}

export interface PersonRecord {
  "@_id": string;
  [key: string]: unknown;
}

export type PersonFields = Omit<PersonRecord, "@_id">;

export interface PendingChange extends PersonFields {
  "@_id": string;
  "@_type": "add" | "edit" | "delete";
  "@_authorId": string;
  "@_personId"?: string;
}

export interface FamilyTree {
  id: string;
  name?: string;
  adminUserId?: string;
  people: Person[];
  relationships: Relationship[];
  suggestions: TreeSuggestion[];
  pendingChanges?: PendingChange[];
}

export interface OhanaXML {
  families: {
    tree: FamilyTree[];
  };
}

export interface PendingChangeInput {
  type: "add" | "edit" | "delete";
  authorId: string;
  personId?: string | number;
  data?: PersonFields;
  reason?: string;
}

export type ApprovalResult =
  | { status: "approved"; person?: PersonRecord }
  | { status: "not_found" };

const parserOptions: X2jOptions = {
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  isArray: (tagName) =>
    tagName === 'tree' ||
    tagName === 'person' ||
    tagName === 'relationship' ||
    tagName === 'suggestion' ||
    tagName === 'pendingChange',
};

const builderOptions = {
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  format: true,
  suppressBooleanAttributes: false,
};

const parser = new XMLParser(parserOptions);
const builder = new XMLBuilder(builderOptions);

function getNextId(items: Array<{ "@_id": string }>): string {
  const maxId = items.reduce((max, item) => {
    const parsed = Number.parseInt(item["@_id"], 10);
    return Number.isNaN(parsed) ? max : Math.max(max, parsed);
  }, 0);
  return String(maxId + 1);
}

// ============================================================================
// Normalization: the parser returns attributes as `@_x` keys and single
// child elements as plain objects, while older files (and the checked-in
// Ohana.xml) mix attribute and element forms. These helpers accept both.
// ============================================================================

function asString(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return undefined;
}

function asBool(value: unknown, fallback: boolean): boolean {
  if (typeof value === 'boolean') return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  return fallback;
}

function toArray<T>(value: T | T[] | undefined | null): T[] {
  if (Array.isArray(value)) return value;
  if (value === undefined || value === null) return [];
  return [value];
}

function normalizePerson(raw: Record<string, unknown>): Person {
  const deathDate = asString(raw.deathDate);
  return {
    id: asString(raw['@_id'] ?? raw.id) ?? `person-${Date.now()}`,
    firstName: asString(raw.firstName) ?? 'Unknown',
    middlename: asString(raw.middlename ?? raw.middleName),
    lastName: asString(raw.lastName) ?? '',
    suffix: asString(raw.suffix),
    preferredName: asString(raw.preferredName),
    pronouns: asString(raw.pronouns),
    birthDate: asString(raw.birthDate),
    deathDate,
    isLiving: asBool(raw.isLiving, !deathDate),
    notes: asString(raw.notes),
    bio: asString(raw.bio),
    isAdmin: asBool(raw.isAdmin, false) || undefined,
  };
}

function normalizeRelationship(raw: Record<string, unknown>): Relationship | null {
  const kind = normalizeRelationKind(raw.kind);
  if (!kind) return null;
  return {
    id: asString(raw['@_id'] ?? raw.id) ?? `rel-${Date.now()}`,
    fromId: asString(raw.fromId) ?? '',
    toId: asString(raw.toId) ?? '',
    kind,
    type: kind,
    notes: asString(raw.notes),
  };
}

function normalizeSuggestion(raw: Record<string, unknown>): TreeSuggestion {
  const action = asString(raw.action);
  const status = asString(raw.status);
  const member = raw.member as Record<string, unknown> | undefined;
  const relationship = raw.relationship as Record<string, unknown> | undefined;
  return {
    id: asString(raw['@_id'] ?? raw.id) ?? `sug-${Date.now()}`,
    action: (action === 'add-member' || action === 'add-relationship' || action === 'edit-member' || action === 'delete-relationship'
      ? action
      : 'add-member') as SuggestionAction,
    status: (status === 'approved' || status === 'rejected' ? status : 'pending') as SuggestionStatus,
    submittedBy: asString(raw.submittedBy) ?? 'Collaborator',
    createdAt: asString(raw.createdAt) ?? new Date().toISOString(),
    notes: asString(raw.notes),
    member: member ? normalizePerson(member) : undefined,
    relationship: relationship ? normalizeRelationship(relationship) ?? undefined : undefined,
  };
}

function normalizePendingChange(raw: Record<string, unknown>): PendingChange {
  const { '@_id': _id, '@_type': _type, '@_authorId': _authorId, '@_personId': _personId, ...fields } = raw;
  const type = asString(_type);
  const change: PendingChange = {
    ...Object.fromEntries(
      Object.entries(fields).map(([key, value]) => [key, asString(value) ?? value])
    ),
    "@_id": asString(_id) ?? `chg-${Date.now()}`,
    "@_type": (type === 'edit' || type === 'delete' ? type : 'add') as "add" | "edit" | "delete",
    "@_authorId": asString(_authorId) ?? 'unknown',
  };
  const personId = asString(_personId);
  if (personId !== undefined) change["@_personId"] = personId;
  return change;
}

function normalizeTree(raw: Record<string, unknown>): FamilyTree {
  const people = toArray(
    (raw.person ?? raw.people) as Record<string, unknown> | Record<string, unknown>[] | undefined
  ).map(normalizePerson);
  const relationships = toArray(
    (raw.relationship ?? raw.relationships) as Record<string, unknown> | Record<string, unknown>[] | undefined
  )
    .map(normalizeRelationship)
    .filter((r): r is Relationship => r !== null);
  const suggestions = toArray(
    (raw.suggestion ?? raw.suggestions) as Record<string, unknown> | Record<string, unknown>[] | undefined
  ).map(normalizeSuggestion);
  const pendingChanges = toArray(
    (raw.pendingChange ?? raw.pendingChanges) as Record<string, unknown> | Record<string, unknown>[] | undefined
  ).map(normalizePendingChange);

  return {
    id: asString(raw['@_id'] ?? raw.id) ?? DEFAULT_TREE_ID,
    name: asString(raw['@_name'] ?? raw.name),
    adminUserId: asString(raw['@_adminUserId'] ?? raw.adminUserId),
    people,
    relationships,
    suggestions,
    ...(pendingChanges.length > 0 ? { pendingChanges } : {}),
  };
}

export async function readXML(filePath = XML_PATH): Promise<OhanaXML> {
  try {
    const xmlContent = await fs.readFile(filePath, 'utf-8');
    if (!xmlContent.trim()) {
      return {
        families: {
          tree: [{ id: DEFAULT_TREE_ID, people: [], relationships: [], suggestions: [] }],
        },
      };
    }

    const parsed = parser.parse(xmlContent) as {
      families?: { tree?: Record<string, unknown> | Record<string, unknown>[] };
    };
    const rawTrees = toArray(parsed?.families?.tree);

    return {
      families: {
        tree:
          rawTrees.length > 0
            ? rawTrees.map(normalizeTree)
            : [{ id: DEFAULT_TREE_ID, people: [], relationships: [], suggestions: [] }],
      },
    };
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      const initial: OhanaXML = {
        families: {
          tree: [{ id: DEFAULT_TREE_ID, people: [], relationships: [], suggestions: [] }],
        },
      };
      await writeXML(initial, filePath);
      return initial;
    }
    throw err;
  }
}

export async function writeXML(data: OhanaXML, filePath = XML_PATH): Promise<OhanaXML> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });

  const serialized = builder.build({
    '?xml': {
      '@_version': '1.0',
      '@_encoding': 'UTF-8',
    },
    families: {
      '@_xmlns:xsi': 'http://www.w3.org/2001/XMLSchema-instance',
      '@_xsi:noNamespaceSchemaLocation': 'OhanaXSD.xsd',
      tree: data.families.tree.map((t) => ({
        '@_id': t.id,
        ...(t.name ? { '@_name': t.name } : {}),
        ...(t.adminUserId ? { '@_adminUserId': t.adminUserId } : {}),
        person: t.people.map((p) => ({
          '@_id': p.id,
          firstName: p.firstName,
          ...(p.middlename ? { middlename: p.middlename } : {}),
          lastName: p.lastName,
          ...(p.suffix ? { suffix: p.suffix } : {}),
          ...(p.preferredName ? { preferredName: p.preferredName } : {}),
          ...(p.pronouns ? { pronouns: p.pronouns } : {}),
          ...(p.birthDate ? { birthDate: p.birthDate } : {}),
          ...(p.deathDate ? { deathDate: p.deathDate } : {}),
          isLiving: p.isLiving,
          ...(p.notes ? { notes: p.notes } : {}),
          ...(p.bio ? { bio: p.bio } : {}),
          ...(p.isAdmin !== undefined ? { isAdmin: p.isAdmin } : {}),
        })),
        relationship: t.relationships
          .filter((r) => Boolean(normalizeRelationKind(r.kind)))
          .map((r) => {
            const kind = normalizeRelationKind(r.kind)!;
            return {
              '@_id': r.id,
              fromId: r.fromId,
              toId: r.toId,
              kind,
              type: kind,
              ...(r.notes ? { notes: r.notes } : {}),
            };
          }),
        suggestion: (t.suggestions ?? []).map((s) => ({
          '@_id': s.id,
          action: s.action,
          status: s.status,
          submittedBy: s.submittedBy,
          createdAt: s.createdAt,
          ...(s.notes ? { notes: s.notes } : {}),
          ...(s.member ? { member: s.member } : {}),
          ...(s.relationship ? { relationship: s.relationship } : {}),
        })),
        pendingChange: (t.pendingChanges ?? []).map((c) => {
          const { '@_id': id, '@_type': type, '@_authorId': authorId, '@_personId': personId, ...fields } = c;
          return {
            '@_id': id,
            '@_type': type,
            '@_authorId': authorId,
            ...(personId !== undefined ? { '@_personId': personId } : {}),
            ...fields,
          };
        }),
      })),
    },
  });

  await fs.writeFile(filePath, serialized, 'utf-8');
  return data;
}

/**
 * Parses a full Ohana XML document posted to POST /api/trees/import and
 * upserts its trees into the database file. Returns the upserted trees.
 */
export async function importOhanaXml(xmlText: string, filePath = XML_PATH): Promise<FamilyTree[]> {
  const parsed = parser.parse(xmlText) as {
    families?: { tree?: Record<string, unknown> | Record<string, unknown>[] };
    tree?: Record<string, unknown> | Record<string, unknown>[];
  };
  const rawTrees = toArray(parsed?.families?.tree ?? parsed?.tree);
  if (rawTrees.length === 0) {
    throw new Error('Import payload contains no <tree> element.');
  }
  const incoming = rawTrees.map(normalizeTree);
  const data = await readXML(filePath);
  for (const tree of incoming) {
    const idx = data.families.tree.findIndex((t) => t.id === tree.id);
    if (idx !== -1) data.families.tree[idx] = tree;
    else data.families.tree.push(tree);
  }
  await writeXML(data, filePath);
  return incoming;
}

function findTree(data: OhanaXML, treeId: string | number): FamilyTree | undefined {
  return data.families.tree.find((t) => t.id === String(treeId));
}

function resolveTree(data: OhanaXML, treeId = DEFAULT_TREE_ID): FamilyTree {
  let tree = findTree(data, treeId);
  if (!tree) {
    tree = { id: String(treeId), people: [], relationships: [], suggestions: [] };
    data.families.tree.push(tree);
  }
  return tree;
}

// ============================================================================
// Preserved Existing Functions (`isAdmin`, `addFamily`, `removeFamily`, `addTree`,
// `addPerson`, `editPerson`, `removePerson`)
// ============================================================================

export async function isAdmin(
  userId: string,
  treeId = DEFAULT_TREE_ID,
  filePath = XML_PATH
): Promise<boolean> {
  const data = await readXML(filePath);
  const tree = resolveTree(data, treeId);
  const user = tree.people.find((p) => p.id === userId);
  return Boolean(user?.isAdmin);
}

export async function addTree(
  adminUserId: string,
  filePath = XML_PATH
): Promise<FamilyTree> {
  const data = await readXML(filePath);
  const created: FamilyTree = {
    id: String(Date.now()),
    adminUserId,
    people: [],
    relationships: [],
    suggestions: [],
  };
  data.families.tree.push(created);
  await writeXML(data, filePath);
  return created;
}

export async function addFamily(
  tree: Partial<FamilyTree> & { id: string },
  filePath = XML_PATH
): Promise<FamilyTree> {
  const data = await readXML(filePath);
  const validRels = (tree.relationships ?? [])
    .filter((r) => Boolean(normalizeRelationKind(r.kind)))
    .map((r) => {
      const kind = normalizeRelationKind(r.kind)!;
      return { ...r, kind, type: kind };
    });

  const normalized: FamilyTree = {
    id: tree.id,
    name: tree.name,
    people: tree.people ?? [],
    relationships: validRels,
    suggestions: tree.suggestions ?? [],
  };

  const idx = data.families.tree.findIndex((t) => t.id === tree.id);
  if (idx !== -1) {
    data.families.tree[idx] = normalized;
  } else {
    data.families.tree.push(normalized);
  }

  await writeXML(data, filePath);
  return normalized;
}

export async function removeFamily(treeId: string, filePath = XML_PATH): Promise<boolean> {
  const data = await readXML(filePath);
  const before = data.families.tree.length;
  data.families.tree = data.families.tree.filter((t) => t.id !== treeId);
  if (data.families.tree.length === before) return false;

  await writeXML(data, filePath);
  return true;
}

export async function addPerson(
  person: Person,
  treeId = DEFAULT_TREE_ID,
  filePath = XML_PATH
): Promise<FamilyTree> {
  const data = await readXML(filePath);
  const tree = resolveTree(data, treeId);

  tree.people = [...tree.people.filter((p) => p.id !== person.id), person];
  await writeXML(data, filePath);
  return tree;
}

export async function editPerson(
  personId: string,
  updates: Partial<Person>,
  treeId = DEFAULT_TREE_ID,
  filePath = XML_PATH
): Promise<FamilyTree | null> {
  const data = await readXML(filePath);
  const tree = resolveTree(data, treeId);
  const idx = tree.people.findIndex((p) => p.id === personId);
  if (idx === -1) return null;

  tree.people[idx] = { ...tree.people[idx], ...updates, id: personId };
  await writeXML(data, filePath);
  return tree;
}

export async function removePerson(
  personId: string,
  treeId = DEFAULT_TREE_ID,
  filePath = XML_PATH
): Promise<{ tree: FamilyTree; removed: boolean }> {
  const data = await readXML(filePath);
  const tree = resolveTree(data, treeId);
  const before = tree.people.length;

  tree.people = tree.people.filter((p) => p.id !== personId);
  tree.relationships = tree.relationships.filter(
    (r) => r.fromId !== personId && r.toId !== personId
  );

  const removed = tree.people.length < before;
  if (removed) {
    await writeXML(data, filePath);
  }
  return { tree, removed };
}

// ============================================================================
// Minimal Additions: Relationship Deletion & Collaborator Suggestions in XML
// ============================================================================

export async function addRelationship(
  relationship: Relationship,
  treeId = DEFAULT_TREE_ID,
  filePath = XML_PATH
): Promise<FamilyTree | null> {
  const kind = normalizeRelationKind(relationship.kind);
  if (!kind) return null;
  const data = await readXML(filePath);
  const tree = resolveTree(data, treeId);

  const record: Relationship = {
    id: relationship.id || `rel-${Date.now()}`,
    fromId: relationship.fromId,
    toId: relationship.toId,
    kind,
    type: kind,
    notes: relationship.notes,
  };
  tree.relationships = [...tree.relationships.filter((r) => r.id !== record.id), record];
  await writeXML(data, filePath);
  return tree;
}

export async function removeRelationship(
  match: Partial<Relationship> & { id?: string },
  treeId = DEFAULT_TREE_ID,
  filePath = XML_PATH
): Promise<{ tree: FamilyTree; deletedCount: number }> {
  const data = await readXML(filePath);
  const tree = resolveTree(data, treeId);

  const targets = tree.relationships.filter((r) => {
    if (match.id) return r.id === match.id;
    return (
      r.fromId === match.fromId &&
      r.toId === match.toId &&
      (match.kind === undefined || r.kind === match.kind)
    );
  });

  const idsToDelete = new Set<string>();
  for (const target of targets) {
    idsToDelete.add(target.id);
    // Reciprocal link (Parent <-> Child, Guardian <-> Ward, Spouse <-> Spouse)
    const reciprocalKind = INVERSE_RELATION_KIND[target.kind];
    for (const rel of tree.relationships) {
      if (
        rel.fromId === target.toId &&
        rel.toId === target.fromId &&
        rel.kind === reciprocalKind
      ) {
        idsToDelete.add(rel.id);
      }
    }
  }

  const before = tree.relationships.length;
  tree.relationships = tree.relationships.filter((r) => !idsToDelete.has(r.id));
  const deletedCount = before - tree.relationships.length;
  if (deletedCount > 0) {
    await writeXML(data, filePath);
  }
  return { tree, deletedCount };
}

export async function addSuggestion(
  suggestion: TreeSuggestion,
  treeId = DEFAULT_TREE_ID,
  filePath = XML_PATH
): Promise<FamilyTree> {
  const data = await readXML(filePath);
  const tree = resolveTree(data, treeId);

  tree.suggestions = [
    ...tree.suggestions.filter((s) => s.id !== suggestion.id),
    suggestion,
  ];
  await writeXML(data, filePath);
  return tree;
}

export async function reviewSuggestion(
  suggestionId: string,
  decision: 'approved' | 'rejected',
  treeId = DEFAULT_TREE_ID,
  filePath = XML_PATH
): Promise<FamilyTree | null> {
  const data = await readXML(filePath);
  const tree = resolveTree(data, treeId);
  const idx = tree.suggestions.findIndex((s) => s.id === suggestionId);
  if (idx === -1) return null;

  const suggestion = { ...tree.suggestions[idx], status: decision };
  tree.suggestions[idx] = suggestion;

  if (decision === 'approved') {
    if (suggestion.action === 'add-member' && suggestion.member) {
      const person: Person = {
        id: suggestion.member.id ?? `person-${Date.now()}`,
        firstName: suggestion.member.firstName ?? 'Unknown',
        middlename: suggestion.member.middlename,
        lastName: suggestion.member.lastName ?? '',
        suffix: suggestion.member.suffix,
        preferredName: suggestion.member.preferredName,
        pronouns: suggestion.member.pronouns,
        birthDate: suggestion.member.birthDate,
        deathDate: suggestion.member.deathDate,
        isLiving: suggestion.member.isLiving ?? !suggestion.member.deathDate,
        notes: suggestion.member.notes,
      };
      tree.people = [...tree.people.filter((p) => p.id !== person.id), person];
    } else if (suggestion.action === 'edit-member' && suggestion.member?.id) {
      const pIdx = tree.people.findIndex((p) => p.id === suggestion.member?.id);
      if (pIdx !== -1) {
        tree.people[pIdx] = { ...tree.people[pIdx], ...suggestion.member, id: suggestion.member.id };
      }
    } else if (
      suggestion.action === 'add-relationship' &&
      suggestion.relationship?.fromId &&
      suggestion.relationship?.toId
    ) {
      const kind = normalizeRelationKind(suggestion.relationship.kind ?? 'Parent');
      if (kind) {
        const rel: Relationship = {
          id: suggestion.relationship.id ?? `rel-${Date.now()}`,
          fromId: suggestion.relationship.fromId,
          toId: suggestion.relationship.toId,
          kind,
          type: kind,
          notes: suggestion.relationship.notes,
        };
        tree.relationships = [...tree.relationships.filter((r) => r.id !== rel.id), rel];
      }
    } else if (suggestion.action === 'delete-relationship' && suggestion.relationship) {
      await writeXML(data, filePath);
      const { tree: afterDelete } = await removeRelationship(
        suggestion.relationship,
        treeId,
        filePath
      );
      return afterDelete;
    }
  }

  await writeXML(data, filePath);
  return tree;
}

// ============================================================================
// Collaborator change proposals (PendingChange flow used by
// POST /api/trees/:treeId/changes). Stored on the tree in Ohana.xml.
// ============================================================================

function getChangeFields(change: PendingChange): PersonFields {
  const {
    "@_id": _id,
    "@_type": _type,
    "@_authorId": _authorId,
    "@_personId": _personId,
    ...fields
  } = change;
  return fields;
}

<<<<<<< HEAD
export async function readXML(): Promise<FamilyTree[]> {
  const xmlContent = await readFile(await getDatabaseFile(), "utf8");
  const parsed = parser.parse(xmlContent) as ParsedFamilies;
  return parsed.families?.tree ?? [];
}

export async function writeXML(trees: FamilyTree[]): Promise<void> {
  const builtXml = builder.build({
    families: { ...rootAttributes, tree: trees },
  });
  await writeFile(await getDatabaseFile(), builtXml, "utf8");
}

export async function addTree(adminUserId: string): Promise<FamilyTree> {
  const trees = await readXML();
  const newTree: FamilyTree = {
    "@_id": getNextId(trees),
    "@_adminUserId": adminUserId,
  };
  trees.push(newTree);
  await writeXML(trees);
  return newTree;
}

export async function removeTree(treeID: string | number): Promise<boolean> {
  const trees = await readXML();
  const targetId = String(treeID);
  const filtered = trees.filter((tree) => tree["@_id"] !== targetId);

  if (filtered.length === trees.length) {
    return false;
  }

  await writeXML(filtered);
  return true;
}

export async function addPerson(
  personData: PersonFields,
  treeID: string | number
): Promise<PersonRecord | null> {
  const trees = await readXML();
  const targetTree = getTree(trees, treeID);

  if (!targetTree) {
    return null;
  }

  if (!targetTree.person) {
    targetTree.person = [];
  }

  const newPerson: PersonRecord = {
    ...personData,
    "@_id": getNextId(targetTree.person),
  };

  targetTree.person.push(newPerson);
  await writeXML(trees);
  return newPerson;
}

export async function editPerson(
  personID: string | number,
  changes: Partial<PersonFields>,
  treeID: string | number
): Promise<PersonRecord | null> {
  const trees = await readXML();
  const targetTree = getTree(trees, treeID);

  if (!targetTree?.person) {
    return null;
  }

  const personIndex = targetTree.person.findIndex(
    (person) => person["@_id"] === String(personID)
  );

  if (personIndex === -1) {
    return null;
  }

  const existing = targetTree.person[personIndex]!;
  const updated: PersonRecord = {
    ...existing,
    ...changes,
    "@_id": existing["@_id"],
  };

  targetTree.person[personIndex] = updated;
  await writeXML(trees);
  return updated;
}

export async function removePerson(
  personID: string | number,
  treeID: string | number
): Promise<boolean> {
  const trees = await readXML();
  const targetTree = getTree(trees, treeID);

  if (!targetTree?.person) {
    return false;
  }

  const targetId = String(personID);
  const initialLength = targetTree.person.length;
  targetTree.person = targetTree.person.filter(
    (person) => person["@_id"] !== targetId
  );

  if (targetTree.person.length === initialLength) {
    return false;
  }

  if (targetTree.pendingChanges) {
    targetTree.pendingChanges = targetTree.pendingChanges.filter(
      (change) => change["@_personId"] !== targetId,
    );
  }

  await writeXML(trees);
  return true;
}

=======
>>>>>>> 17332bddd2fbce3ad421adee350eb96c79f85c16
export async function submitChange(
  change: PendingChangeInput,
  treeId: string | number,
  filePath = XML_PATH
): Promise<PendingChange | null> {
  const data = await readXML(filePath);
  const tree = resolveTree(data, String(treeId));

  tree.pendingChanges ??= [];
  const pendingChange: PendingChange = {
    ...(change.data ?? {}),
    "@_id": getNextId(tree.pendingChanges),
    "@_type": change.type,
    "@_authorId": change.authorId,
    ...(change.personId === undefined ? {} : { "@_personId": String(change.personId) }),
  };

  tree.pendingChanges.push(pendingChange);
  await writeXML(data, filePath);
  return pendingChange;
}

export async function getPendingChanges(
  treeId: string | number,
  filePath = XML_PATH
): Promise<PendingChange[] | null> {
  const data = await readXML(filePath);
  const tree = findTree(data, treeId);
  return tree ? tree.pendingChanges ?? [] : null;
}

export async function approveChange(
  changeId: string | number,
  treeId: string | number,
  filePath = XML_PATH
): Promise<ApprovalResult> {
  const data = await readXML(filePath);
  const tree = findTree(data, treeId);
  const change = tree?.pendingChanges?.find(
    (item) => item["@_id"] === String(changeId)
  );

  if (!tree || !change) {
    return { status: "not_found" };
  }

  if (change["@_type"] === "add") {
    const person: Person = {
      ...(getChangeFields(change) as unknown as Partial<Person>),
      id: `person-${Date.now()}`,
      firstName: asString(change.firstName) ?? 'Unknown',
      lastName: asString(change.lastName) ?? '',
      isLiving: asBool(change.isLiving, !change.deathDate),
    };
    tree.people.push(person);
    tree.pendingChanges = tree.pendingChanges.filter(
      (item) => item["@_id"] !== change["@_id"]
    );
    await writeXML(data, filePath);
    return { status: "approved", person: { "@_id": person.id, ...getChangeFields(change) } };
  }

  const person = tree.people.find((item) => item.id === change["@_personId"]);

  if (!person) {
    return { status: "not_found" };
  }

  if (change["@_type"] === "edit") {
    Object.assign(person, getChangeFields(change), { id: person.id });
  } else {
    tree.people = tree.people.filter((item) => item.id !== change["@_personId"]);
    tree.relationships = tree.relationships.filter(
      (r) => r.fromId !== change["@_personId"] && r.toId !== change["@_personId"]
    );
  }

  tree.pendingChanges = tree.pendingChanges.filter(
    (item) => item["@_id"] !== change["@_id"]
  );
  await writeXML(data, filePath);
  return { status: "approved", ...(change["@_type"] === "edit" ? { person: { "@_id": person.id, ...getChangeFields(change) } } : {}) };
}

export async function rejectChange(
  changeId: string | number,
  treeId: string | number,
  filePath = XML_PATH
): Promise<boolean> {
  const data = await readXML(filePath);
  const tree = findTree(data, treeId);
  if (!tree?.pendingChanges) return false;
  const before = tree.pendingChanges.length;
  tree.pendingChanges = tree.pendingChanges.filter(
    (item) => item["@_id"] !== String(changeId)
  );
  if (tree.pendingChanges.length === before) return false;
  await writeXML(data, filePath);
  return true;
}