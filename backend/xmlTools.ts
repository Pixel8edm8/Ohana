import fs from 'node:fs/promises';
import path from 'node:path';
import { XMLBuilder, XMLParser } from 'fast-xml-parser';

export const XML_PATH =
  process.env.OHANA_XML_PATH ?? path.resolve(process.cwd(), 'backend', 'data', 'Ohana.xml');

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
  people: Person[];
  relationships: Relationship[];
  suggestions: TreeSuggestion[];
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
}

export type ApprovalResult =
  | { status: "approved"; person?: PersonRecord }
  | { status: "not_found" };

const file = new URL("Ohana.xml", import.meta?.url);

async function getDatabaseFile(): Promise<URL> {
  try {
    await access(file);
    return file;
  } catch {
    return new URL("../Ohana.xml", import.meta.url);
  }
}

const parserOptions: X2jOptions = {
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  isArray: (tagName) =>
    tagName === 'tree' ||
    tagName === 'person' ||
    tagName === 'relationship' ||
    tagName === 'suggestion',
});

const builder = new XMLBuilder({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  format: true,
  suppressBooleanAttributes: false,
};

const rootAttributes = {
  "@_xmlns:xsi": "http://www.w3.org/2001/XMLSchema-instance",
  "@_xsi:noNamespaceSchemaLocation": "OhanaXSD.xsd",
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

function getTree(trees: FamilyTree[], treeID: string | number): FamilyTree | undefined {
  return trees.find((tree) => tree["@_id"] === String(treeID));
}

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
      families?: { tree?: Record<string, unknown>[] };
    };
    const rawTrees = Array.isArray(parsed?.families?.tree) ? parsed.families.tree : [];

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
        id: t.id,
        ...(t.name ? { name: t.name } : {}),
        person: t.people.map((p) => ({
          id: p.id,
          firstName: p.firstName,
          lastName: p.lastName,
          ...(p.preferredName ? { preferredName: p.preferredName } : {}),
          ...(p.pronouns ? { pronouns: p.pronouns } : {}),
          ...(p.birthDate ? { birthDate: p.birthDate } : {}),
          ...(p.deathDate ? { deathDate: p.deathDate } : {}),
          isLiving: p.isLiving,
          ...(p.notes ? { notes: p.notes } : {}),
          ...(p.isAdmin !== undefined ? { isAdmin: p.isAdmin } : {}),
        })),
        relationship: t.relationships
          .filter((r) => Boolean(normalizeRelationKind(r.kind)))
          .map((r) => {
            const kind = normalizeRelationKind(r.kind)!;
            return {
              id: r.id,
              fromId: r.fromId,
              toId: r.toId,
              kind,
              type: kind,
              ...(r.notes ? { notes: r.notes } : {}),
            };
          }),
        suggestion: (t.suggestions ?? []).map((s) => ({
          id: s.id,
          action: s.action,
          status: s.status,
          submittedBy: s.submittedBy,
          createdAt: s.createdAt,
          ...(s.notes ? { notes: s.notes } : {}),
          ...(s.member ? { member: s.member } : {}),
          ...(s.relationship ? { relationship: s.relationship } : {}),
        })),
      })),
    },
  });

  await fs.writeFile(filePath, serialized, 'utf-8');
  return data;
}

function resolveTree(data: OhanaXML, treeId = DEFAULT_TREE_ID): FamilyTree {
  let tree = data.families.tree.find((t) => t.id === treeId) ?? data.families.tree[0];
  if (!tree) {
    tree = { id: treeId, people: [], relationships: [], suggestions: [] };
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
  treeId: string,
  name?: string,
  filePath = XML_PATH
): Promise<FamilyTree> {
  const data = await readXML(filePath);
  const existing = data.families.tree.find((t) => t.id === treeId);
  if (existing) return existing;

  const created: FamilyTree = {
    id: treeId,
    name,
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

export async function submitChange(
  change: PendingChangeInput,
  treeID: string | number
): Promise<PendingChange | null> {
  const trees = await readXML();
  const targetTree = getTree(trees, treeID);

  if (!targetTree) {
    return null;
  }

  targetTree.pendingChanges ??= [];
  const pendingChange: PendingChange = {
    ...(change.data ?? {}),
    "@_id": getNextId(targetTree.pendingChanges),
    "@_type": change.type,
    "@_authorId": change.authorId,
    ...(change.personId === undefined ? {} : { "@_personId": String(change.personId) }),
  };

  targetTree.pendingChanges.push(pendingChange);
  await writeXML(trees);
  return pendingChange;
}

export async function getPendingChanges(
  treeID: string | number
): Promise<PendingChange[] | null> {
  const trees = await readXML();
  const targetTree = getTree(trees, treeID);
  return targetTree ? targetTree.pendingChanges ?? [] : null;
}

export async function approveChange(
  changeID: string | number,
  treeID: string | number
): Promise<ApprovalResult> {
  const trees = await readXML();
  const targetTree = getTree(trees, treeID);
  const change = targetTree?.pendingChanges?.find(
    (item) => item["@_id"] === String(changeID)
  );

  if (!targetTree || !change) {
    return { status: "not_found" };
  }

  if (change["@_type"] === "add") {
    targetTree.person ??= [];
    const person: PersonRecord = {
      ...getChangeFields(change),
      "@_id": getNextId(targetTree.person),
    };
    targetTree.person.push(person);
    targetTree.pendingChanges = targetTree.pendingChanges.filter(
      (item) => item["@_id"] !== change["@_id"]
    );
    await writeXML(trees);
    return { status: "approved", person };
  }

  const person = targetTree.person?.find(
    (item) => item["@_id"] === change["@_personId"]
  );

  if (!person) {
    return { status: "not_found" };
  }

  if (change["@_type"] === "edit") {
    Object.assign(person, getChangeFields(change));
  } else {
    targetTree.person = targetTree.person!.filter(
      (item) => item["@_id"] !== change["@_personId"]
    );
  }

  targetTree.pendingChanges = targetTree.pendingChanges.filter(
    (item) => item["@_personId"] !== change["@_personId"]
  );
  await writeXML(trees);
  return { status: "approved", ...(change["@_type"] === "edit" ? { person } : {}) };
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
        lastName: suggestion.member.lastName ?? '',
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