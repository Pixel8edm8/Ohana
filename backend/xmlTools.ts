import { access, readFile, writeFile } from "node:fs/promises";
import { XMLParser, type X2jOptions } from "fast-xml-parser";
import XMLBuilder from "fast-xml-builder";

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
  reason?: string;
}

export interface FamilyTree {
  "@_id": string;
  "@_adminUserId": string;
  person?: PersonRecord[];
  pendingChanges?: PendingChange[];
}

interface ParsedFamilies {
  families?: {
    tree?: FamilyTree[];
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
  attributeNamePrefix: "@_",
  parseTagValue: false,
  isArray: (_name, jpath) =>
    typeof jpath === "string" &&
    (jpath === "families.tree" ||
      jpath === "families.tree.person" ||
      jpath === "families.tree.pendingChanges.change"),
};

const builderOptions = {
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  format: true,
  suppressBooleanAttributes: false,
};

const rootAttributes = {
  "@_xmlns:xsi": "http://www.w3.org/2001/XMLSchema-instance",
  "@_xsi:noNamespaceSchemaLocation": "OhanaXSD.xsd",
};

const parser = new XMLParser(parserOptions);
const builder = new XMLBuilder(builderOptions);

//---------------------------------------------------------------------------------------
function getNextId(items: Array<{ "@_id": string }>): string {
  const maxId = items.reduce((max, item) => {
    const parsed = Number.parseInt(item["@_id"], 10);
    return Number.isNaN(parsed) ? max : Math.max(max, parsed);
  }, 0);
  return String(maxId + 1);
}
//---------------------------------------------------------------------------------------

function getTree(trees: FamilyTree[], treeID: string | number): FamilyTree | undefined {
  return trees.find((tree) => tree["@_id"] === String(treeID));
}

function getChangeFields(change: PendingChange): PersonFields {
  const {
    "@_id": _id,
    "@_type": _type,
    "@_authorId": _authorId,
    "@_personId": _personId,
    reason: _reason,
    ...fields
  } = change;
  return fields;
}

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
    ...(change.reason ? { reason: change.reason } : {}),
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

  const pendingChanges = targetTree.pendingChanges ?? [];

  if (change["@_type"] === "add") {
    targetTree.person ??= [];
    const person: PersonRecord = {
      ...getChangeFields(change),
      "@_id": getNextId(targetTree.person),
    };
    targetTree.person.push(person);
    targetTree.pendingChanges = pendingChanges.filter(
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

  targetTree.pendingChanges = pendingChanges.filter(
    (item) => item["@_personId"] !== change["@_personId"]
  );
  await writeXML(trees);
  return { status: "approved", ...(change["@_type"] === "edit" ? { person } : {}) };
}

export async function rejectChange(
  changeID: string | number,
  treeID: string | number
): Promise<boolean> {
  const trees = await readXML();
  const targetTree = getTree(trees, treeID);

  if (!targetTree?.pendingChanges) {
    return false;
  }

  const initialLength = targetTree.pendingChanges.length;
  targetTree.pendingChanges = targetTree.pendingChanges.filter(
    (change) => change["@_id"] !== String(changeID)
  );

  if (targetTree.pendingChanges.length === initialLength) {
    return false;
  }

  await writeXML(trees);
  return true;
}

export async function isAdmin(
  treeID: string | number,
  userId: string
): Promise<boolean> {
  const trees = await readXML();
  const targetTree = getTree(trees, treeID);
  return targetTree?.["@_adminUserId"] === userId;
}