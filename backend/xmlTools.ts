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

export interface Person {
  id: string;
  firstName: string;
  lastName: string;
  preferredName?: string;
  pronouns?: string;
  birthDate?: string;
  deathDate?: string;
  isLiving: boolean;
  notes?: string;
  isAdmin?: boolean;
}

export interface Relationship {
  id: string;
  fromId: string;
  toId: string;
  kind: RelationKind;
  type: RelationKind | string;
  notes?: string;
}

export interface TreeSuggestion {
  id: string;
  action: 'add-member' | 'add-relationship' | 'edit-member' | 'delete-relationship';
  status: 'pending' | 'approved' | 'rejected';
  submittedBy: string;
  createdAt: string;
  notes?: string;
  member?: Partial<Person>;
  relationship?: Partial<Relationship>;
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

// ============================================================================
// Preserved XML Parser / Builder & Core I/O (`readXML`, `writeXML`)
// ============================================================================

const parser = new XMLParser({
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
  indentBy: '  ',
  suppressEmptyNode: true,
});

export function normalizeRelationKind(raw: unknown): RelationKind | null {
  if (typeof raw !== 'string') return null;
  const match = ALLOWED_RELATION_KINDS.find(
    (allowed) => allowed.toLowerCase() === raw.trim().toLowerCase()
  );
  return match ?? null;
}

function normalizeTree(raw: Record<string, unknown>): FamilyTree {
  const rawPeople = Array.isArray(raw.person) ? raw.person : [];
  const rawRels = Array.isArray(raw.relationship) ? raw.relationship : [];
  const rawSuggestions = Array.isArray(raw.suggestion) ? raw.suggestion : [];

  const people: Person[] = rawPeople
    .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object' && p.id))
    .map((p) => {
      const deathDate = typeof p.deathDate === 'string' && p.deathDate ? p.deathDate : undefined;
      const isLiving =
        typeof p.isLiving === 'boolean'
          ? p.isLiving
          : typeof p.isLiving === 'string'
            ? p.isLiving.toLowerCase() === 'true'
            : !deathDate;

      return {
        id: String(p.id),
        firstName: typeof p.firstName === 'string' ? p.firstName : 'Unknown',
        lastName: typeof p.lastName === 'string' ? p.lastName : '',
        preferredName: typeof p.preferredName === 'string' ? p.preferredName : undefined,
        pronouns: typeof p.pronouns === 'string' ? p.pronouns : undefined,
        birthDate: typeof p.birthDate === 'string' ? p.birthDate : undefined,
        deathDate,
        isLiving,
        notes: typeof p.notes === 'string' ? p.notes : undefined,
        ...(p.isAdmin !== undefined
          ? { isAdmin: p.isAdmin === true || String(p.isAdmin).toLowerCase() === 'true' }
          : {}),
      };
    });

  // Enforce Parent, Child, Ward, Guardian, and Spouse only
  const relationships: Relationship[] = rawRels
    .filter(
      (r): r is Record<string, unknown> =>
        Boolean(r && typeof r === 'object' && r.fromId && r.toId && normalizeRelationKind(r.kind))
    )
    .map((r, idx) => {
      const kind = normalizeRelationKind(r.kind)!;
      return {
        id: typeof r.id === 'string' && r.id ? r.id : `rel-${r.fromId}-${r.toId}-${idx}`,
        fromId: String(r.fromId),
        toId: String(r.toId),
        kind,
        type: kind,
        notes: typeof r.notes === 'string' ? r.notes : undefined,
      };
    });

  const suggestions: TreeSuggestion[] = rawSuggestions
    .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object' && s.id))
    .map((s) => ({
      id: String(s.id),
      action: (typeof s.action === 'string'
        ? s.action
        : 'add-member') as TreeSuggestion['action'],
      status: (typeof s.status === 'string' ? s.status : 'pending') as TreeSuggestion['status'],
      submittedBy: typeof s.submittedBy === 'string' ? s.submittedBy : 'Collaborator',
      createdAt: typeof s.createdAt === 'string' ? s.createdAt : new Date().toISOString(),
      notes: typeof s.notes === 'string' ? s.notes : undefined,
      member:
        typeof s.member === 'object' && s.member !== null
          ? (s.member as Partial<Person>)
          : undefined,
      relationship:
        typeof s.relationship === 'object' && s.relationship !== null
          ? (s.relationship as Partial<Relationship>)
          : undefined,
    }));

  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : DEFAULT_TREE_ID,
    name: typeof raw.name === 'string' ? raw.name : undefined,
    people,
    relationships,
    suggestions,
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

export async function addRelationship(
  relationship: Relationship,
  treeId = DEFAULT_TREE_ID,
  filePath = XML_PATH
): Promise<FamilyTree> {
  const kind = normalizeRelationKind(relationship.kind);
  if (!kind) {
    throw new Error(
      `Invalid relation kind '${relationship.kind}'. Must be one of: ${ALLOWED_RELATION_KINDS.join(', ')}.`
    );
  }

  const data = await readXML(filePath);
  const tree = resolveTree(data, treeId);

  const cleanRel: Relationship = {
    ...relationship,
    id: relationship.id || `rel-${Date.now()}`,
    kind,
    type: kind,
  };

  tree.relationships = [...tree.relationships.filter((r) => r.id !== cleanRel.id), cleanRel];
  await writeXML(data, filePath);
  return tree;
}

/**
 * Deletes a relationship (and its reciprocal counterpart: Parent<->Child, Guardian<->Ward, Spouse<->Spouse)
 * directly from `Ohana.xml`.
 */
export async function removeRelationship(
  target: { id?: string; fromId?: string; toId?: string; kind?: string },
  treeId = DEFAULT_TREE_ID,
  filePath = XML_PATH
): Promise<{ tree: FamilyTree; deletedCount: number }> {
  const data = await readXML(filePath);
  const tree = resolveTree(data, treeId);

  const resolved =
    target.id && (!target.fromId || !target.toId)
      ? (tree.relationships.find((r) => r.id === target.id) ?? target)
      : target;

  const inverseKindMap: Record<string, string> = {
    parent: 'child',
    child: 'parent',
    guardian: 'ward',
    ward: 'guardian',
    spouse: 'spouse',
  };

  const before = tree.relationships.length;
  tree.relationships = tree.relationships.filter((rel) => {
    if (resolved.id && rel.id === resolved.id) return false;

    if (resolved.fromId && resolved.toId) {
      const sameDir = rel.fromId === resolved.fromId && rel.toId === resolved.toId;
      const reverseDir = rel.fromId === resolved.toId && rel.toId === resolved.fromId;
      if (!sameDir && !reverseDir) return true;

      if (!resolved.kind) return false;
      const rKind = rel.kind.trim().toLowerCase();
      const tKind = resolved.kind.trim().toLowerCase();

      if (sameDir && rKind === tKind) return false;
      if (reverseDir && rKind === (inverseKindMap[tKind] ?? tKind)) return false;
    }

    return true;
  });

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
  if (suggestion.relationship?.kind) {
    const kind = normalizeRelationKind(suggestion.relationship.kind);
    if (!kind) {
      throw new Error(
        `Invalid suggested relation kind '${suggestion.relationship.kind}'. Must be one of: ${ALLOWED_RELATION_KINDS.join(', ')}.`
      );
    }
    suggestion.relationship = { ...suggestion.relationship, kind, type: kind };
  }

  const data = await readXML(filePath);
  const tree = resolveTree(data, treeId);

  tree.suggestions = [...tree.suggestions.filter((s) => s.id !== suggestion.id), suggestion];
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