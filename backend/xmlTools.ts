import fs from 'node:fs/promises';
import path from 'node:path';
import { XMLBuilder, XMLParser, type X2jOptions } from 'fast-xml-parser';

// ============================================================================
// Ohana XML — the schema is the law (backend/OhanaXSD.xsd)
// ============================================================================
//
// The stored document is EXACTLY this:
//
//   <families>
//     <tree id="positiveInteger" adminUserId="string">
//       <person id="positiveInteger">
//         <firstName/> <middleName/> <lastName/> <suffix/>
//         <birthDate/> <deathDate/>
//         <spouseID/> <parent1ID/> <parent2ID/>   (positive integers)
//         <bio/>
//       </person>
//       <pendingChanges>
//         <change type="add|edit|delete" personId="positiveInteger?">
//           ... same person fields as above, in the same order ...
//         </change>
//       </pendingChanges>
//     </tree>
//   </families>
//
// There are NO <relationship> or <suggestion> elements, no Ward/Guardian
// roles, no UUIDs, no preferredName/isLiving/notes/isAdmin.
// Relationships are stored ONLY as ID links on the person: a spouse link is
// two people pointing spouseID at each other; a parent link is a child
// pointing parent1ID/parent2ID at the parent. Children are derived, never
// stored. Lines in the tree view are drawn from those IDs.
//
// writeXML enforces this: it validates the data AND the serialized bytes
// against the schema rules before touching the file, and throws instead of
// writing invalid XML. readXML stays lenient — it migrates legacy files
// (UUID ids, <relationship> records, <pendingChange>, middlename, ...) into
// this model, so old data loads and the next save writes it schema-clean.
// ============================================================================

export const XML_PATH =
  process.env.OHANA_XML_PATH ?? path.resolve(process.cwd(), 'backend', 'Ohana.xml');

// The default tree is the checked-in one (id "1"). Tree ids must be positive
// integers, so the old 'default-tree' string id is gone.
export const DEFAULT_TREE_ID = '1';

// Person fields in XSD sequence order. Only these may ever be written.
export const PERSON_FIELD_ORDER = [
  'firstName',
  'middleName',
  'lastName',
  'suffix',
  'birthDate',
  'deathDate',
  'spouseID',
  'parent1ID',
  'parent2ID',
  'bio',
  'pronouns',
] as const;

export type PersonField = (typeof PERSON_FIELD_ORDER)[number];

const PERSON_FIELDS = new Set<string>(PERSON_FIELD_ORDER);

export interface Person {
  id: string; // xs:positiveInteger
  firstName?: string;
  middleName?: string;
  lastName?: string;
  suffix?: string;
  birthDate?: string;
  deathDate?: string;
  spouseID?: string; // xs:positiveInteger
  parent1ID?: string; // xs:positiveInteger
  parent2ID?: string; // xs:positiveInteger
  bio?: string;
  pronouns?: string;
}

// A relationship is a DERIVED view of the ID links, never stored. `id` is
// synthetic and deterministic, so the UI can address a link for deletion.
export type RelationKind = 'Parent' | 'Child' | 'Spouse';

export interface Relationship {
  id: string;
  fromId: string;
  toId: string;
  kind: RelationKind;
  type: RelationKind;
}

// A pending change is a <change> element: required type, optional personId,
// then any subset of the person fields in schema order. No id, no author —
// the schema has no place for them. The API addresses a change by its index
// in the tree's pendingChanges array.
export interface PendingChange {
  type: 'add' | 'edit' | 'delete';
  personId?: string; // xs:positiveInteger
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
}

export interface PendingChangeView extends PendingChange {
  id: string; // index in pendingChanges, as a string
}

export interface PendingChangeInput {
  type: 'add' | 'edit' | 'delete';
  personId?: string | number;
  data?: Partial<Record<PersonField, unknown>>;
}

export interface FamilyTree {
  id: string; // xs:positiveInteger
  adminUserId: string; // required by the schema
  people: Person[];
  pendingChanges?: PendingChange[];
}

// One row of the <admins> registry: the verified admins, keyed by the hash
// of their Google `sub`. The raw `sub` is never stored. A tree's
// adminUserId points at one of these ids; a tree whose adminUserId is the
// legacy placeholder has no row here yet — it is unclaimed.
export interface AdminRecord {
  id: string;
  provider?: string;
  email?: string;
  name?: string;
  firstSeen?: string;
}

export interface OhanaXML {
  families: {
    admins?: AdminRecord[];
    tree: FamilyTree[];
  };
}

/** The legacy marker for a tree nobody has claimed yet. Never an identity. */
export const LEGACY_UNCLAIMED_ADMIN_ID = 'placeholder-user';

/** True when no verified admin owns this tree yet. */
export function isUnclaimed(tree: FamilyTree): boolean {
  return !tree.adminUserId || tree.adminUserId === LEGACY_UNCLAIMED_ADMIN_ID;
}

export interface TreeSummary {
  id: string;
  memberCount: number;
  pendingCount: number;
  isOwner: boolean;
  claimed: boolean;
  adminName?: string;
}

/** List every tree as a summary: id, size, waiting suggestions, and whether
 * the caller owns it. No member data leaves here — the tree manager only
 * needs the counts. One admin can own many trees; there is no per-admin
 * limit. */
export function summarizeTrees(data: OhanaXML, callerAdminId: string | null): TreeSummary[] {
  const byId = new Map((data.families.admins ?? []).map((a) => [a.id, a]));
  return data.families.tree.map((t) => ({
    id: t.id,
    memberCount: t.people.length,
    pendingCount: t.pendingChanges?.length ?? 0,
    isOwner: callerAdminId !== null && t.adminUserId === callerAdminId,
    claimed: !isUnclaimed(t),
    adminName: byId.get(t.adminUserId)?.name,
  }));
}

const POSITIVE_INTEGER = /^[1-9]\d*$/;

export function isPositiveInteger(value: unknown): value is string {
  return typeof value === 'string' && POSITIVE_INTEGER.test(value);
}

// ============================================================================
// Schema validation — the gate every write must pass
// ============================================================================

export function validateOhanaXml(data: OhanaXML): string[] {
  const errors: string[] = [];
  if (!data || !data.families || !Array.isArray(data.families.tree)) {
    return ['Document must have a <families> element containing <tree> elements.'];
  }
  for (const admin of data.families.admins ?? []) {
    if (typeof admin.id !== 'string' || admin.id.trim() === '') {
      errors.push('An <admin> record is missing its id.');
    }
  }
  const treeIds = new Set<string>();
  for (const tree of data.families.tree) {
    if (!isPositiveInteger(tree.id)) {
      errors.push(`Tree id "${tree.id}" is not a positive integer.`);
    } else if (treeIds.has(tree.id)) {
      errors.push(`Duplicate tree id "${tree.id}".`);
    } else {
      treeIds.add(tree.id);
    }
    if (typeof tree.adminUserId !== 'string' || tree.adminUserId.trim() === '') {
      errors.push(`Tree "${tree.id}" is missing the required adminUserId attribute.`);
    }
    const personIds = new Set<string>();
    for (const person of tree.people ?? []) {
      if (!isPositiveInteger(person.id)) {
        errors.push(`Person id "${person.id}" in tree "${tree.id}" is not a positive integer.`);
      } else if (personIds.has(person.id)) {
        errors.push(`Duplicate person id "${person.id}" in tree "${tree.id}".`);
      } else {
        personIds.add(person.id);
      }
      for (const [key, value] of Object.entries(person)) {
        if (key === 'id') continue;
        if (!PERSON_FIELDS.has(key)) {
          errors.push(`Person "${person.id}" has field "${key}", which is not in Ohana.xsd.`);
        } else if (value !== undefined && typeof value !== 'string') {
          errors.push(`Person "${person.id}" field "${key}" must be a string.`);
        } else if (
          (key === 'spouseID' || key === 'parent1ID' || key === 'parent2ID') &&
          value !== undefined &&
          value !== '' &&
          !isPositiveInteger(value)
        ) {
          errors.push(`Person "${person.id}" field "${key}" ("${value}") is not a positive integer.`);
        }
      }
    }
    for (const change of tree.pendingChanges ?? []) {
      if (change.type !== 'add' && change.type !== 'edit' && change.type !== 'delete') {
        errors.push(`Pending change in tree "${tree.id}" has invalid type "${change.type}".`);
      }
      if (
        change.personId !== undefined &&
        change.personId !== '' &&
        !isPositiveInteger(change.personId)
      ) {
        errors.push(`Pending change personId "${change.personId}" is not a positive integer.`);
      }
      for (const [key, value] of Object.entries(change)) {
        if (key === 'type' || key === 'personId') continue;
        if (!PERSON_FIELDS.has(key)) {
          errors.push(`Pending change in tree "${tree.id}" has field "${key}", which is not in Ohana.xsd.`);
        } else if (value !== undefined && typeof value !== 'string') {
          errors.push(`Pending change field "${key}" must be a string.`);
        } else if (
          (key === 'spouseID' || key === 'parent1ID' || key === 'parent2ID') &&
          value !== undefined &&
          value !== '' &&
          !isPositiveInteger(value)
        ) {
          errors.push(`Pending change field "${key}" ("${value}") is not a positive integer.`);
        }
      }
    }
  }
  return errors;
}

export function assertValidOhanaXml(data: OhanaXML): void {
  const errors = validateOhanaXml(data);
  if (errors.length > 0) {
    throw new Error(`Refusing to write invalid Ohana XML:\n- ${errors.join('\n- ')}`);
  }
}

// Validates the SERIALIZED bytes, not just the data model: element names,
// attribute names, and child order must match the schema exactly.
export function validateSerializedXml(xml: string): string[] {
  const errors: string[] = [];
  const parsed = parser.parse(xml) as Record<string, unknown>;
  const families = parsed.families as Record<string, unknown> | undefined;
  if (!families) return ['Root element must be <families>.'];
  for (const tree of toArray(families.tree as Record<string, unknown> | Record<string, unknown>[] | undefined)) {
    if (!isPositiveInteger(asString(tree['@_id']))) {
      errors.push(`Serialized <tree> is missing a positive-integer id attribute.`);
    }
    if (typeof tree['@_adminUserId'] !== 'string' || (tree['@_adminUserId'] as string).trim() === '') {
      errors.push(`Serialized <tree id="${asString(tree['@_id'])}"> is missing adminUserId.`);
    }
    for (const key of Object.keys(tree)) {
      if (key.startsWith('@_') || key === 'person' || key === 'pendingChanges') continue;
      if (key === '#text') continue;
      errors.push(`Serialized <tree> contains unexpected element <${key}>.`);
    }
    for (const person of toArray(tree.person as Record<string, unknown> | Record<string, unknown>[] | undefined)) {
      if (!isPositiveInteger(asString(person['@_id']))) {
        errors.push(`Serialized <person> is missing a positive-integer id attribute.`);
      }
      const childKeys = Object.keys(person).filter((k) => !k.startsWith('@_') && k !== '#text');
      const order = childKeys.map((k) => PERSON_FIELD_ORDER.indexOf(k as PersonField));
      if (order.some((i) => i === -1)) {
        errors.push(`Serialized <person id="${asString(person['@_id'])}"> contains an element not in Ohana.xsd.`);
      }
      for (let i = 1; i < order.length; i++) {
        if (order[i] < order[i - 1]) {
          errors.push(`Serialized <person id="${asString(person['@_id'])}"> has child elements out of schema order.`);
          break;
        }
      }
    }
    const pending = tree.pendingChanges as Record<string, unknown> | undefined;
    if (pending) {
      for (const key of Object.keys(pending)) {
        if (key === 'change' || key === '#text') continue;
        errors.push(`Serialized <pendingChanges> contains unexpected element <${key}>.`);
      }
      for (const change of toArray(pending.change as Record<string, unknown> | Record<string, unknown>[] | undefined)) {
        if (typeof change['@_type'] !== 'string' || !['add', 'edit', 'delete'].includes(change['@_type'] as string)) {
          errors.push(`Serialized <change> is missing a valid type attribute.`);
        }
        if (change['@_personId'] !== undefined && !isPositiveInteger(asString(change['@_personId']))) {
          errors.push(`Serialized <change> personId "${asString(change['@_personId'])}" is not a positive integer.`);
        }
        for (const key of Object.keys(change)) {
          if (key.startsWith('@_') || key === '#text') continue;
          if (!PERSON_FIELDS.has(key)) {
            errors.push(`Serialized <change> contains element <${key}>, which is not in Ohana.xsd.`);
          }
        }
      }
    }
  }
  return errors;
}

// ============================================================================
// Parser / builder
// ============================================================================

const parserOptions: X2jOptions = {
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  isArray: (tagName) =>
    tagName === 'tree' ||
    tagName === 'person' ||
    tagName === 'change',
};

const builderOptions = {
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  format: true,
  suppressBooleanAttributes: false,
};

const parser = new XMLParser(parserOptions);
const builder = new XMLBuilder(builderOptions);

function asString(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return undefined;
}

function toArray<T>(value: T | T[] | undefined | null): T[] {
  if (Array.isArray(value)) return value;
  if (value === undefined || value === null) return [];
  return [value];
}

function pickFields(raw: Record<string, unknown>): Partial<Record<PersonField, string>> {
  const out: Partial<Record<PersonField, string>> = {};
  for (const field of PERSON_FIELD_ORDER) {
    const value = asString(raw[field]);
    if (value !== undefined && value !== '') out[field] = value;
  }
  return out;
}

// ============================================================================
// Lenient read: migrate legacy files into the schema model
// ============================================================================

function normalizePerson(
  raw: Record<string, unknown>,
  idRemap: Map<string, string>,
  knownIds: Set<string>,
): Person | null {
  const rawId = asString(raw['@_id'] ?? raw.id) ?? '';
  const id = idRemap.get(rawId) ?? (isPositiveInteger(rawId) ? rawId : '');
  if (!id) return null;

  const remapLink = (value: unknown): string | undefined => {
    const rawLink = asString(value);
    if (!rawLink) return undefined;
    const mapped = idRemap.get(rawLink) ?? rawLink;
    return knownIds.has(mapped) ? mapped : undefined;
  };

  const person: Person = { id };
  // Legacy spellings: middlename -> middleName, notes -> bio.
  const middleName = asString(raw.middleName ?? raw.middlename);
  if (middleName !== undefined && middleName !== '') person.middleName = middleName;
  const bio = asString(raw.bio ?? raw.notes);
  if (bio !== undefined && bio !== '') person.bio = bio;
  for (const field of ['firstName', 'lastName', 'suffix', 'birthDate', 'deathDate', 'pronouns'] as const) {
    const value = asString(raw[field]);
    if (value !== undefined && value !== '') person[field] = value;
  }
  const spouseID = remapLink(raw.spouseID);
  if (spouseID !== undefined) person.spouseID = spouseID;
  const parent1ID = remapLink(raw.parent1ID);
  if (parent1ID !== undefined) person.parent1ID = parent1ID;
  const parent2ID = remapLink(raw.parent2ID);
  if (parent2ID !== undefined) person.parent2ID = parent2ID;
  return person;
}

function normalizePendingChange(
  raw: Record<string, unknown>,
  idRemap: Map<string, string>,
  knownIds: Set<string>,
): PendingChange | null {
  const type = asString(raw['@_type'] ?? raw.type);
  if (type !== 'add' && type !== 'edit' && type !== 'delete') return null;
  const rawPersonId = asString(raw['@_personId'] ?? raw.personId);
  let personId: string | undefined;
  if (rawPersonId !== undefined && rawPersonId !== '') {
    const mapped = idRemap.get(rawPersonId) ?? rawPersonId;
    if (isPositiveInteger(mapped) && knownIds.has(mapped)) personId = mapped;
  }
  if ((type === 'edit' || type === 'delete') && personId === undefined) return null;

  const change: PendingChange = { type, ...(personId !== undefined ? { personId } : {}) };
  const middleName = asString(raw.middleName ?? raw.middlename);
  if (middleName !== undefined && middleName !== '') change.middleName = middleName;
  else if (middleName === '') change.middleName = '';
  const bio = asString(raw.bio ?? raw.notes);
  if (bio !== undefined && bio !== '') change.bio = bio;
  else if (bio === '') change.bio = '';
  for (const field of ['firstName', 'lastName', 'suffix', 'birthDate', 'deathDate', 'pronouns'] as const) {
    const value = asString(raw[field]);
    if (value !== undefined && value !== '') change[field] = value;
    else if (value === '') change[field] = '';
  }
  for (const field of ['spouseID', 'parent1ID', 'parent2ID'] as const) {
    const rawLink = asString(raw[field]);
    if (rawLink === '') {
      // An empty link element is a proposal to clear that link.
      change[field] = '';
    } else if (rawLink !== undefined && rawLink !== '') {
      const mapped = idRemap.get(rawLink) ?? rawLink;
      if (isPositiveInteger(mapped) && knownIds.has(mapped)) change[field] = mapped;
    }
  }
  return change;
}

function normalizeTree(raw: Record<string, unknown>): FamilyTree {
  const rawPeople = toArray(
    (raw.person ?? raw.people) as Record<string, unknown> | Record<string, unknown>[] | undefined
  );

  // First pass: give every person a positive-integer id, remapping legacy
  // ids (UUIDs, names) to fresh numbers so their links survive.
  const usedNumeric = new Set<string>();
  for (const rawPerson of rawPeople) {
    const rawId = asString(rawPerson['@_id'] ?? rawPerson.id) ?? '';
    if (isPositiveInteger(rawId)) usedNumeric.add(rawId);
  }
  let nextId = usedNumeric.size > 0 ? Math.max(...[...usedNumeric].map(Number)) + 1 : 1;
  const idRemap = new Map<string, string>();
  const knownIds = new Set<string>(usedNumeric);
  for (const rawPerson of rawPeople) {
    const rawId = asString(rawPerson['@_id'] ?? rawPerson.id) ?? '';
    if (!isPositiveInteger(rawId) && !idRemap.has(rawId)) {
      const fresh = String(nextId++);
      idRemap.set(rawId, fresh);
      knownIds.add(fresh);
    }
  }

  const people: Person[] = [];
  const byId = new Map<string, Person>();
  for (const rawPerson of rawPeople) {
    const person = normalizePerson(rawPerson, idRemap, knownIds);
    if (!person) continue;
    if (byId.has(person.id)) continue;
    byId.set(person.id, person);
    people.push(person);
  }

  // Old-model <relationship> records become ID links on the people.
  // Ward/Guardian have no home in the schema and are dropped.
  const setParent = (childId: string, parentId: string) => {
    const child = byId.get(childId);
    if (!child || childId === parentId) return;
    if (child.parent1ID === parentId || child.parent2ID === parentId) return;
    if (child.parent1ID === undefined) child.parent1ID = parentId;
    else if (child.parent2ID === undefined) child.parent2ID = parentId;
  };
  for (const rawRel of toArray(
    (raw.relationship ?? raw.relationships) as Record<string, unknown> | Record<string, unknown>[] | undefined
  )) {
    // Old relationship records carry their ends as attributes (fromId/toId)
    // or as child elements; accept either.
    const fromRaw = asString(rawRel['@_fromId'] ?? rawRel.fromId) ?? '';
    const toRaw = asString(rawRel['@_toId'] ?? rawRel.toId) ?? '';
    const fromId = idRemap.get(fromRaw) ?? fromRaw;
    const toId = idRemap.get(toRaw) ?? toRaw;
    if (!byId.has(fromId) || !byId.has(toId) || fromId === toId) continue;
    const kind = asString(rawRel['@_kind'] ?? rawRel.kind)?.trim().toLowerCase();
    if (kind === 'parent') setParent(toId, fromId);
    else if (kind === 'child') setParent(fromId, toId);
    else if (kind === 'spouse' || kind === 'spouse / partner') {
      const a = byId.get(fromId)!;
      const b = byId.get(toId)!;
      a.spouseID = toId;
      b.spouseID = fromId;
    }
    // Anything else (Ward, Guardian, ...) is an erroneous role: dropped.
  }

  // Pending changes: branch <pendingChange> elements, <pendingChanges> with
  // <change> children, or the checked-in file's attribute-carrying wrapper.
  const pendingChanges: PendingChange[] = [];
  const rawPending = toArray(
    (raw.pendingChange ?? raw.pendingChanges) as Record<string, unknown> | Record<string, unknown>[] | undefined
  );
  for (const entry of rawPending) {
    const nested = toArray(entry.change as Record<string, unknown> | Record<string, unknown>[] | undefined);
    const candidates = nested.length > 0 ? nested : [entry];
    for (const candidate of candidates) {
      const change = normalizePendingChange(candidate, idRemap, knownIds);
      if (change) pendingChanges.push(change);
    }
  }

  const rawTreeId = asString(raw['@_id'] ?? raw.id) ?? '';
  return {
    id: isPositiveInteger(rawTreeId) ? rawTreeId : String(Date.now()),
    adminUserId: asString(raw['@_adminUserId'] ?? raw.adminUserId) ?? 'placeholder-user',
    people,
    ...(pendingChanges.length > 0 ? { pendingChanges } : {}),
  };
}

function normalizeAdmins(raw: unknown): AdminRecord[] {
  const entries = toArray(
    (raw as { admin?: Record<string, unknown> | Record<string, unknown>[] } | undefined)?.admin,
  );
  return entries
    .map((entry) => ({
      id: asString(entry['@_id'] ?? entry.id) ?? '',
      provider: asString(entry['@_provider'] ?? entry.provider),
      email: asString(entry.email),
      name: asString(entry.name),
      firstSeen: asString(entry.firstSeen),
    }))
    .filter((admin) => admin.id !== '');
}

export async function readXML(filePath = XML_PATH): Promise<OhanaXML> {
  try {
    const xmlContent = await fs.readFile(filePath, 'utf-8');
    if (!xmlContent.trim()) {
      return {
        families: {
          tree: [{ id: DEFAULT_TREE_ID, adminUserId: 'placeholder-user', people: [] }],
        },
      };
    }
    const parsed = parser.parse(xmlContent) as {
      families?: {
        admins?: unknown;
        tree?: Record<string, unknown> | Record<string, unknown>[];
      };
    };
    const rawTrees = toArray(parsed?.families?.tree);
    const admins = normalizeAdmins(parsed?.families?.admins);
    return {
      families: {
        ...(admins.length > 0 ? { admins } : {}),
        tree:
          rawTrees.length > 0
            ? rawTrees.map(normalizeTree)
            : [{ id: DEFAULT_TREE_ID, adminUserId: 'placeholder-user', people: [] }],
      },
    };
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      const initial: OhanaXML = {
        families: {
          tree: [{ id: DEFAULT_TREE_ID, adminUserId: 'placeholder-user', people: [] }],
        },
      };
      await writeXML(initial, filePath);
      return initial;
    }
    throw err;
  }
}

function personToXml(p: Person): Record<string, unknown> {
  const out: Record<string, unknown> = { '@_id': p.id };
  for (const field of PERSON_FIELD_ORDER) {
    const value = p[field];
    if (value !== undefined && value !== '') out[field] = value;
  }
  return out;
}

function changeToXml(c: PendingChange): Record<string, unknown> {
  const out: Record<string, unknown> = { '@_type': c.type };
  if (c.personId !== undefined && c.personId !== '') out['@_personId'] = c.personId;
  for (const field of PERSON_FIELD_ORDER) {
    const value = c[field];
    // An empty string is a real proposal: it clears the field on approval
    // (see approveChange). Writing it out as an empty element keeps the
    // key present through a re-read.
    if (value !== undefined) out[field] = value;
  }
  return out;
}

export async function writeXML(data: OhanaXML, filePath = XML_PATH): Promise<OhanaXML> {
  // Required gate: nothing invalid ever reaches the file.
  assertValidOhanaXml(data);
  await fs.mkdir(path.dirname(filePath), { recursive: true });

  const serialized = builder.build({
    '?xml': {
      '@_version': '1.0',
      '@_encoding': 'UTF-8',
    },
    families: {
      '@_xmlns:xsi': 'http://www.w3.org/2001/XMLSchema-instance',
      '@_xsi:noNamespaceSchemaLocation': 'OhanaXSD.xsd',
      ...(data.families.admins && data.families.admins.length > 0
        ? {
            admins: {
              admin: data.families.admins.map((a) => ({
                '@_id': a.id,
                ...(a.provider ? { '@_provider': a.provider } : {}),
                ...(a.email ? { email: a.email } : {}),
                ...(a.name ? { name: a.name } : {}),
                ...(a.firstSeen ? { firstSeen: a.firstSeen } : {}),
              })),
            },
          }
        : {}),
      tree: data.families.tree.map((t) => ({
        '@_id': t.id,
        '@_adminUserId': t.adminUserId,
        person: t.people.map(personToXml),
        ...(t.pendingChanges && t.pendingChanges.length > 0
          ? { pendingChanges: { change: t.pendingChanges.map(changeToXml) } }
          : {}),
      })),
    },
  });

  const serializedErrors = validateSerializedXml(serialized);
  if (serializedErrors.length > 0) {
    throw new Error(`Refusing to write invalid Ohana XML:\n- ${serializedErrors.join('\n- ')}`);
  }

  await fs.writeFile(filePath, serialized, 'utf-8');
  return data;
}

/**
 * Parses a full Ohana XML document posted to POST /api/trees/import and
 * upserts its trees into the database file. The import is validated against
 * the schema before anything is written; an invalid document is rejected.
 */
export async function importOhanaXml(xmlText: string, filePath = XML_PATH): Promise<FamilyTree[]> {
  return importTrees(parseOhanaImport(xmlText), filePath);
}

// Merges already-parsed (and validated) trees into the file. The import
// route uses this so it can claim an unclaimed tree for the importer
// before writing — re-parsing the raw text would lose the claim.
export async function importTrees(incoming: FamilyTree[], filePath = XML_PATH): Promise<FamilyTree[]> {
  const data = await readXML(filePath);
  for (const tree of incoming) {
    const idx = data.families.tree.findIndex((t) => t.id === tree.id);
    if (idx !== -1) data.families.tree[idx] = tree;
    else data.families.tree.push(tree);
  }
  assertValidOhanaXml(data);
  await writeXML(data, filePath);
  return incoming;
}

/** Parses (and validates the shape of) an import document without writing it. */
export function parseOhanaImport(xmlText: string): FamilyTree[] {
  const parsed = parser.parse(xmlText) as {
    families?: { tree?: Record<string, unknown> | Record<string, unknown>[] };
    tree?: Record<string, unknown> | Record<string, unknown>[];
  };
  const rawTrees = toArray(parsed?.families?.tree ?? parsed?.tree);
  if (rawTrees.length === 0) {
    throw new Error('Import payload contains no <tree> element.');
  }
  validateRawImportTrees(rawTrees);
  return rawTrees.map(normalizeTree);
}

// Person fields the lenient reader understands, legacy spellings included.
// Anything else in an imported person is not in the schema and is rejected.
const RAW_PERSON_FIELDS = new Set([
  'id', 'firstName', 'middleName', 'middlename', 'lastName', 'suffix',
  'birthDate', 'deathDate', 'spouseID', 'parent1ID', 'parent2ID', 'bio', 'pronouns', 'notes',
]);

function validateRawImportTrees(rawTrees: Record<string, unknown>[]): void {
  for (const rawTree of rawTrees) {
    const treeId = asString(rawTree['@_id'] ?? rawTree.id);
    if (!isPositiveInteger(treeId)) {
      throw new Error(`Import payload: tree id "${treeId ?? ''}" is not a positive integer.`);
    }
    const adminUserId = asString(rawTree['@_adminUserId'] ?? rawTree.adminUserId);
    if (adminUserId === undefined || adminUserId.trim() === '') {
      throw new Error(`Import payload: tree "${treeId}" is missing the required adminUserId.`);
    }
    const rawPeople = toArray(
      (rawTree.person ?? rawTree.people) as Record<string, unknown> | Record<string, unknown>[] | undefined
    );
    for (const rawPerson of rawPeople) {
      const personId = asString(rawPerson['@_id'] ?? rawPerson.id);
      if (!isPositiveInteger(personId)) {
        throw new Error(`Import payload: person id "${personId ?? ''}" is not a positive integer.`);
      }
      for (const key of Object.keys(rawPerson)) {
        if (key.startsWith('@_') || key === '#text') continue;
        if (!RAW_PERSON_FIELDS.has(key)) {
          throw new Error(`Import payload: person "${personId}" has field "${key}", which is not in Ohana.xsd.`);
        }
      }
      for (const linkField of ['spouseID', 'parent1ID', 'parent2ID'] as const) {
        const link = asString(rawPerson[linkField]);
        if (link !== undefined && link !== '' && !isPositiveInteger(link)) {
          throw new Error(`Import payload: person "${personId}" field "${linkField}" ("${link}") is not a positive integer.`);
        }
      }
    }
  }
}

function findTree(data: OhanaXML, treeId: string | number): FamilyTree | undefined {
  return data.families.tree.find((t) => t.id === String(treeId));
}

function resolveTree(data: OhanaXML, treeId = DEFAULT_TREE_ID): FamilyTree {
  let tree = findTree(data, treeId);
  if (!tree) {
    tree = { id: String(treeId), adminUserId: 'placeholder-user', people: [] };
    data.families.tree.push(tree);
  }
  return tree;
}

export function nextPersonId(tree: FamilyTree): string {
  const maxId = tree.people.reduce((max, p) => {
    const n = Number(p.id);
    return Number.isInteger(n) && n > 0 ? Math.max(max, n) : max;
  }, 0);
  return String(maxId + 1);
}

// ============================================================================
// Derived relationships — lines drawn from the ID links, never stored
// ============================================================================

export function deriveRelationships(tree: FamilyTree): Relationship[] {
  const byId = new Map(tree.people.map((p) => [p.id, p]));
  const relationships: Relationship[] = [];
  for (const person of tree.people) {
    if (person.spouseID !== undefined && byId.has(person.spouseID) && person.spouseID !== person.id) {
      relationships.push({
        id: `rel-${person.id}-${person.spouseID}-Spouse`,
        fromId: person.id,
        toId: person.spouseID,
        kind: 'Spouse',
        type: 'Spouse',
      });
    }
    for (const parentId of [person.parent1ID, person.parent2ID]) {
      if (parentId !== undefined && byId.has(parentId) && parentId !== person.id) {
        relationships.push({
          id: `rel-${parentId}-${person.id}-Parent`,
          fromId: parentId,
          toId: person.id,
          kind: 'Parent',
          type: 'Parent',
        });
        relationships.push({
          id: `rel-${person.id}-${parentId}-Child`,
          fromId: person.id,
          toId: parentId,
          kind: 'Child',
          type: 'Child',
        });
      }
    }
  }
  return relationships;
}

// ============================================================================
// Trees and people
// ============================================================================

export async function addTree(
  adminUserId: string,
  filePath = XML_PATH,
  adminProfile?: { email?: string; name?: string },
): Promise<FamilyTree> {
  const data = await readXML(filePath);
  // Millisecond timestamps collide when two trees are created in the same
  // millisecond (e.g. double-clicking "Create"); bump until the id is
  // unused so a second tree never silently lands in the first one's id.
  let id = Date.now();
  while (data.families.tree.some((t) => t.id === String(id))) id += 1;
  const created: FamilyTree = {
    id: String(id),
    adminUserId,
    people: [],
  };
  data.families.tree.push(created);
  if (adminUserId && adminUserId !== LEGACY_UNCLAIMED_ADMIN_ID) {
    upsertAdminInPlace(data, {
      id: adminUserId,
      provider: 'google',
      email: adminProfile?.email,
      name: adminProfile?.name,
      firstSeen: new Date().toISOString(),
    });
  }
  await writeXML(data, filePath);
  return created;
}

/** Insert or refresh one row of the <admins> registry in already-read data. */
export function upsertAdminInPlace(data: OhanaXML, admin: AdminRecord): AdminRecord {
  const admins = (data.families.admins ??= []);
  const existing = admins.find((a) => a.id === admin.id);
  if (existing) {
    if (admin.email) existing.email = admin.email;
    if (admin.name) existing.name = admin.name;
    existing.firstSeen ??= admin.firstSeen ?? new Date().toISOString();
    return existing;
  }
  const record: AdminRecord = {
    id: admin.id,
    provider: admin.provider ?? 'google',
    email: admin.email,
    name: admin.name,
    firstSeen: admin.firstSeen ?? new Date().toISOString(),
  };
  admins.push(record);
  return record;
}

/** Record a verified admin (by hashed id) in the file, creating the row. */
export async function registerAdmin(
  admin: AdminRecord,
  filePath = XML_PATH,
): Promise<AdminRecord> {
  const data = await readXML(filePath);
  const record = upsertAdminInPlace(data, admin);
  await writeXML(data, filePath);
  return record;
}

/**
 * Claim an unclaimed tree for a verified admin. Returns null when the tree
 * does not exist, and `{ alreadyOwned: true }` when another admin owns it —
 * a claim never takes a tree away from its owner.
 */
export async function claimTree(
  treeId: string,
  adminId: string,
  filePath = XML_PATH,
  adminProfile?: { email?: string; name?: string },
): Promise<FamilyTree | { alreadyOwned: true } | null> {
  const data = await readXML(filePath);
  const tree = data.families.tree.find((t) => t.id === treeId);
  if (!tree) return null;
  if (!isUnclaimed(tree)) {
    return tree.adminUserId === adminId ? tree : { alreadyOwned: true };
  }
  tree.adminUserId = adminId;
  upsertAdminInPlace(data, {
    id: adminId,
    provider: 'google',
    email: adminProfile?.email,
    name: adminProfile?.name,
    firstSeen: new Date().toISOString(),
  });
  await writeXML(data, filePath);
  return tree;
}

export async function addFamily(
  tree: Partial<FamilyTree> & { id: string },
  filePath = XML_PATH
): Promise<FamilyTree> {
  const data = await readXML(filePath);
  const normalized: FamilyTree = {
    id: isPositiveInteger(tree.id) ? tree.id : String(Date.now()),
    adminUserId: tree.adminUserId ?? 'placeholder-user',
    people: (tree.people ?? []).map((p) => ({
      id: p.id,
      ...pickFields(p as unknown as Record<string, unknown>),
    })),
    ...(tree.pendingChanges && tree.pendingChanges.length > 0
      ? { pendingChanges: tree.pendingChanges }
      : {}),
  };
  const idx = data.families.tree.findIndex((t) => t.id === normalized.id);
  if (idx !== -1) data.families.tree[idx] = normalized;
  else data.families.tree.push(normalized);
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
  person: Partial<Person> & { firstName?: string; lastName?: string },
  treeId = DEFAULT_TREE_ID,
  filePath = XML_PATH
): Promise<{ tree: FamilyTree; person: Person }> {
  const data = await readXML(filePath);
  const tree = resolveTree(data, treeId);
  const id =
    person.id !== undefined && isPositiveInteger(person.id) && !tree.people.some((p) => p.id === person.id)
      ? person.id
      : nextPersonId(tree);
  const record: Person = { id, ...pickFields(person as unknown as Record<string, unknown>) };
  tree.people = [...tree.people.filter((p) => p.id !== id), record];
  await writeXML(data, filePath);
  return { tree, person: record };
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

  const fields = pickFields(updates as unknown as Record<string, unknown>);
  // An empty string clears a field (e.g. deathDate when someone is living again).
  for (const field of PERSON_FIELD_ORDER) {
    if (field in updates) {
      const value = asString((updates as unknown as Record<string, unknown>)[field]);
      if (value === '') fields[field] = undefined as unknown as string;
    }
  }
  const updated: Person = { ...tree.people[idx], ...fields, id: personId };
  for (const field of PERSON_FIELD_ORDER) {
    if (updated[field] === undefined) delete updated[field];
  }
  tree.people[idx] = updated;

  // A spouse link is always mutual: point the other side back, and clear the
  // back-link of anyone this person used to be married to.
  if (fields.spouseID !== undefined || (updates as Record<string, unknown>).spouseID === '') {
    const newSpouseId = updated.spouseID;
    for (const other of tree.people) {
      if (other.id !== personId && other.spouseID === personId && other.id !== newSpouseId) {
        delete other.spouseID;
      }
    }
    if (newSpouseId !== undefined) {
      const spouse = tree.people.find((p) => p.id === newSpouseId);
      if (spouse) {
        for (const other of tree.people) {
          if (other.id !== newSpouseId && other.spouseID === newSpouseId && other.id !== personId) {
            delete other.spouseID;
          }
        }
        spouse.spouseID = personId;
      }
    }
  }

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
  // Nobody may keep pointing at a deleted person.
  for (const other of tree.people) {
    if (other.spouseID === personId) delete other.spouseID;
    if (other.parent1ID === personId) delete other.parent1ID;
    if (other.parent2ID === personId) delete other.parent2ID;
  }
  tree.pendingChanges = (tree.pendingChanges ?? []).filter(
    (c) => !(c.personId === personId && c.type !== 'add')
  );
  const removed = tree.people.length < before;
  if (removed) {
    await writeXML(data, filePath);
  }
  return { tree, removed };
}

// ============================================================================
// Links: set / clear a parent or spouse link by writing the ID fields
// ============================================================================

function applySpouseLink(tree: FamilyTree, aId: string, bId: string): boolean {
  const a = tree.people.find((p) => p.id === aId);
  const b = tree.people.find((p) => p.id === bId);
  if (!a || !b || aId === bId) return false;
  for (const person of tree.people) {
    if (person.id !== aId && person.spouseID === aId) delete person.spouseID;
    if (person.id !== bId && person.spouseID === bId) delete person.spouseID;
  }
  a.spouseID = bId;
  b.spouseID = aId;
  return true;
}

function applyParentLink(tree: FamilyTree, childId: string, parentId: string): boolean {
  const child = tree.people.find((p) => p.id === childId);
  const parent = tree.people.find((p) => p.id === parentId);
  if (!child || !parent || childId === parentId) return false;
  if (child.parent1ID === parentId || child.parent2ID === parentId) return true;
  // A parent link that would make someone their own ancestor is a cycle:
  // walk up from the would-be parent; if the child is already up there,
  // refuse the link so the layered layout stays a tree.
  const byId = new Map(tree.people.map((p) => [p.id, p]));
  const seen = new Set<string>();
  const queue = [parentId];
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current === childId) return false;
    if (seen.has(current)) continue;
    seen.add(current);
    const person = byId.get(current);
    if (person?.parent1ID !== undefined) queue.push(person.parent1ID);
    if (person?.parent2ID !== undefined) queue.push(person.parent2ID);
  }
  if (child.parent1ID === undefined) {
    child.parent1ID = parentId;
    return true;
  }
  if (child.parent2ID === undefined) {
    child.parent2ID = parentId;
    return true;
  }
  return false; // Both parent slots are taken by someone else.
}

export function applyRelationship(
  tree: FamilyTree,
  fromId: string,
  toId: string,
  kind: RelationKind
): boolean {
  if (kind === 'Spouse') return applySpouseLink(tree, fromId, toId);
  if (kind === 'Parent') return applyParentLink(tree, toId, fromId);
  return applyParentLink(tree, fromId, toId); // 'Child': fromId is the child of toId
}

export function clearRelationship(
  tree: FamilyTree,
  fromId: string,
  toId: string,
  kind: RelationKind
): boolean {
  let changed = false;
  const a = tree.people.find((p) => p.id === fromId);
  const b = tree.people.find((p) => p.id === toId);
  if (kind === 'Spouse') {
    if (a?.spouseID === toId) {
      delete a.spouseID;
      changed = true;
    }
    if (b?.spouseID === fromId) {
      delete b.spouseID;
      changed = true;
    }
    return changed;
  }
  // Parent: fromId is the parent of toId. Child: fromId is the child of toId.
  const child = kind === 'Parent' ? b : a;
  const parentId = kind === 'Parent' ? fromId : toId;
  if (child) {
    if (child.parent1ID === parentId) {
      delete child.parent1ID;
      changed = true;
    }
    if (child.parent2ID === parentId) {
      delete child.parent2ID;
      changed = true;
    }
  }
  return changed;
}

export async function setRelationship(
  fromId: string,
  toId: string,
  kind: RelationKind,
  treeId = DEFAULT_TREE_ID,
  filePath = XML_PATH
): Promise<FamilyTree | null> {
  const data = await readXML(filePath);
  const tree = resolveTree(data, treeId);
  if (!applyRelationship(tree, fromId, toId, kind)) return null;
  await writeXML(data, filePath);
  return tree;
}

export async function deleteRelationship(
  fromId: string,
  toId: string,
  kind: RelationKind,
  treeId = DEFAULT_TREE_ID,
  filePath = XML_PATH
): Promise<{ tree: FamilyTree; deleted: boolean }> {
  const data = await readXML(filePath);
  const tree = resolveTree(data, treeId);
  const deleted = clearRelationship(tree, fromId, toId, kind);
  if (deleted) {
    await writeXML(data, filePath);
  }
  return { tree, deleted };
}

// ============================================================================
// Collaborator change proposals (PendingChange flow). Stored on the tree in
// Ohana.xml as <pendingChanges><change .../>, exactly per the schema.
// A change is addressed by its index in that list.
// ============================================================================

export async function submitChange(
  change: PendingChangeInput,
  treeId: string | number,
  filePath = XML_PATH
): Promise<PendingChangeView | null> {
  const data = await readXML(filePath);
  const tree = resolveTree(data, String(treeId));
  tree.pendingChanges ??= [];
  const fields = pickFields((change.data ?? {}) as Record<string, unknown>);
  // An explicitly empty field is a proposal to CLEAR that field (e.g. a
  // collaborator suggesting a relationship be removed). pickFields drops
  // empty values, so re-add them here — without the key, approval could
  // not tell "clear this" from "leave it alone".
  for (const field of PERSON_FIELD_ORDER) {
    if (
      change.data !== undefined &&
      field in (change.data as Record<string, unknown>) &&
      (change.data as Record<string, unknown>)[field] === ''
    ) {
      (fields as Record<string, string>)[field] = '';
    }
  }
  const personId =
    change.personId === undefined ? undefined : String(change.personId);
  const pendingChange: PendingChange = {
    type: change.type,
    ...(personId !== undefined && personId !== '' ? { personId } : {}),
    ...fields,
  };
  tree.pendingChanges.push(pendingChange);
  await writeXML(data, filePath);
  return { ...pendingChange, id: String(tree.pendingChanges.length - 1) };
}

export async function getPendingChanges(
  treeId: string | number,
  filePath = XML_PATH
): Promise<PendingChangeView[] | null> {
  const data = await readXML(filePath);
  const tree = findTree(data, treeId);
  return tree ? (tree.pendingChanges ?? []).map((c, i) => ({ ...c, id: String(i) })) : null;
}

export type ApprovalResult =
  | { status: 'approved'; person?: Person }
  | { status: 'not_found' };

export async function approveChange(
  changeId: string | number,
  treeId: string | number,
  filePath = XML_PATH
): Promise<ApprovalResult> {
  const data = await readXML(filePath);
  const tree = findTree(data, treeId);
  const index = Number(changeId);
  const change = tree?.pendingChanges?.[index];
  if (!tree || !change || !Number.isInteger(index) || index < 0) {
    return { status: 'not_found' };
  }

  if (change.type === 'add') {
    const id = nextPersonId(tree);
    const person: Person = { id, ...pickFields(change as unknown as Record<string, unknown>) };
    tree.people.push(person);
    tree.pendingChanges = tree.pendingChanges!.filter((_, i) => i !== index);
    await writeXML(data, filePath);
    return { status: 'approved', person };
  }

  const person = tree.people.find((item) => item.id === change.personId);
  if (!person) {
    return { status: 'not_found' };
  }

  if (change.type === 'edit') {
    const fields = pickFields(change as unknown as Record<string, unknown>);
    for (const field of PERSON_FIELD_ORDER) {
      if (field in change) {
        const value = asString((change as unknown as Record<string, unknown>)[field]);
        if (value === '') delete person[field];
      }
    }
    Object.assign(person, fields);
    // A spouse link is always mutual: if the link changed, clear the old
    // spouse's back-link and point the new spouse back here.
    if ('spouseID' in change) {
      for (const other of tree.people) {
        if (other.id !== person.id && other.spouseID === person.id && other.id !== person.spouseID) {
          delete other.spouseID;
        }
      }
      if (person.spouseID !== undefined) {
        const spouse = tree.people.find((p) => p.id === person.spouseID);
        if (spouse) spouse.spouseID = person.id;
      }
    }
  } else {
    // removePerson clears every reference to the person and drops their
    // pending edits — including this delete change itself — then writes.
    await removePerson(person.id, String(treeId), filePath);
    return { status: 'approved' };
  }

  tree.pendingChanges = tree.pendingChanges!.filter((_, i) => i !== index);
  await writeXML(data, filePath);
  return { status: 'approved', person };
}

export async function rejectChange(
  changeId: string | number,
  treeId: string | number,
  filePath = XML_PATH
): Promise<boolean> {
  const data = await readXML(filePath);
  const tree = findTree(data, treeId);
  const index = Number(changeId);
  if (!tree?.pendingChanges || !Number.isInteger(index) || index < 0 || index >= tree.pendingChanges.length) {
    return false;
  }
  tree.pendingChanges = tree.pendingChanges.filter((_, i) => i !== index);
  await writeXML(data, filePath);
  return true;
}
