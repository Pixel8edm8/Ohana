import { readFile, writeFile } from "node:fs/promises";
import { XMLParser, type X2jOptions } from "fast-xml-parser";
import XMLBuilder from "fast-xml-builder";

export interface PersonRecord {
  "@_id": string;
  [key: string]: unknown;
}

export interface FamilyTree {
  "@_id": string;
  person?: PersonRecord[];
}

interface ParsedFamilies {
  families?: {
    tree?: FamilyTree[];
  };
}

const file = new URL("Ohana.xml", import.meta?.url);

const parserOptions: X2jOptions = {
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  parseTagValue: false,
  isArray: (_name, jpath) =>
    typeof jpath === "string" &&
    (jpath === "families.tree" || jpath === "families.tree.person"),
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

function getNextId(items: Array<{ "@_id": string }>): string {
  const maxId = items.reduce((max, item) => {
    const parsed = Number.parseInt(item["@_id"], 10);
    return Number.isNaN(parsed) ? max : Math.max(max, parsed);
  }, 0);
  return String(maxId + 1);
}

export async function readXML(): Promise<FamilyTree[]> {
  const xmlContent = await readFile(file, "utf8");
  const parsed = parser.parse(xmlContent) as ParsedFamilies;
  return parsed.families?.tree ?? [];
}

export async function writeXML(trees: FamilyTree[]): Promise<void> {
  const builtXml = builder.build({
    families: { ...rootAttributes, tree: trees },
  });
  await writeFile(file, builtXml, "utf8");
}

export async function addTree(): Promise<FamilyTree> {
  const trees = await readXML();
  const newTree: FamilyTree = { "@_id": getNextId(trees) };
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
  personData: Omit<PersonRecord, "@_id">,
  treeID: string | number = "1"
): Promise<PersonRecord | null> {
  const trees = await readXML();
  const targetTree = trees.find((tree) => tree["@_id"] === String(treeID));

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
  changes: Partial<Omit<PersonRecord, "@_id">>,
  treeID: string | number = "1"
): Promise<PersonRecord | null> {
  const trees = await readXML();
  const targetTree = trees.find((tree) => tree["@_id"] === String(treeID));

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
  treeID: string | number = "1"
): Promise<boolean> {
  const trees = await readXML();
  const targetTree = trees.find((tree) => tree["@_id"] === String(treeID));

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

  await writeXML(trees);
  return true;
}

export interface FamilyTree {
  "@_id": string;
  "@_adminToken"?: string;
  person?: PersonRecord[];
}

export async function isAdmin(
  treeID: string | number,
  adminToken: string
): Promise<boolean> {
  const arrayOfTrees = await readXML();
  const targetTree = arrayOfTrees.find(
    (tree) => tree["@_id"] === String(treeID)
  );

  if (!targetTree || !targetTree["@_adminToken"]) {
    return false;
  }

  return targetTree["@_adminToken"] === String(adminToken);
}