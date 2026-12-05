import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  addPerson,
  approveChange,
  assertValidOhanaXml,
  deleteRelationship,
  deriveRelationships,
  getPendingChanges,
  importOhanaXml,
  readXML,
  rejectChange,
  removePerson,
  setRelationship,
  submitChange,
  validateOhanaXml,
  validateSerializedXml,
  writeXML,
  type OhanaXML,
} from '../../backend/xmlTools';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const XSD_PATH = path.join(REPO_ROOT, 'backend', 'OhanaXSD.xsd');
const CHECKED_IN_XML = path.join(REPO_ROOT, 'backend', 'Ohana.xml');

// Real XSD validation via lxml, when the machine has it. The TS validator
// runs everywhere; the lxml check cross-verifies it against the actual
// Ohana.xsd schema, which is the authority.
function hasLxml(): boolean {
  const probe = spawnSync('python3', ['-c', 'import lxml.etree'], { encoding: 'utf-8' });
  return probe.status === 0;
}

const LXML_AVAILABLE = hasLxml();

function validateWithLxml(xmlPath: string): string[] {
  const script = [
    'import sys',
    'from lxml import etree',
    'schema = etree.XMLSchema(etree.parse(sys.argv[2]))',
    'doc = etree.parse(sys.argv[1])',
    'try:',
    '    schema.assertValid(doc)',
    '    print("OK")',
    'except etree.DocumentInvalid as e:',
    '    print(str(e.error_log))',
    '    sys.exit(1)',
  ].join('\n');
  const result = spawnSync('python3', ['-c', script, xmlPath, XSD_PATH], { encoding: 'utf-8' });
  if (result.status !== 0) return [result.stdout.trim() || result.stderr.trim() || 'lxml validation failed'];
  return [];
}

let tmpDir: string;
let xmlPath: string;

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ohana-xsd-test-'));
  xmlPath = path.join(tmpDir, 'Ohana.xml');
});

afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('readXML is defined', () => {
  expect(typeof readXML).toBe('function');
});

test('a full tree writes schema-valid XML (TS validator + real XSD)', async () => {
  // Build a family through the public API: two parents, their child, and a spouse.
  await addPerson({ firstName: 'Alice', lastName: 'Smith', birthDate: '1970-01-01', bio: 'Matriarch', pronouns: 'she/her' }, '1', xmlPath);
  await addPerson({ firstName: 'Bob', lastName: 'Smith', birthDate: '1968-05-05' }, '1', xmlPath);
  await addPerson({ firstName: 'Carol', lastName: 'Smith', middleName: 'Ann', suffix: 'Jr.', birthDate: '1995-03-03' }, '1', xmlPath);
  await addPerson({ firstName: 'Dan', lastName: 'Smith', birthDate: '1994-07-07' }, '1', xmlPath);
  // Alice(1) + Bob(2) are Carol(3)'s parents; Dan(4) is Carol's spouse.
  expect(await setRelationship('1', '3', 'Parent', '1', xmlPath)).not.toBeNull();
  expect(await setRelationship('2', '3', 'Parent', '1', xmlPath)).not.toBeNull();
  expect(await setRelationship('3', '4', 'Spouse', '1', xmlPath)).not.toBeNull();
  // A pending edit and a pending add.
  await submitChange({ type: 'edit', personId: '3', data: { lastName: 'Jones' } }, '1', xmlPath);
  await submitChange({ type: 'add', data: { firstName: 'Eve', lastName: 'Smith' } }, '1', xmlPath);

  const data = await readXML(xmlPath);
  expect(validateOhanaXml(data)).toEqual([]);

  const serialized = fs.readFileSync(xmlPath, 'utf-8');
  expect(validateSerializedXml(serialized)).toEqual([]);
  expect(serialized).toContain('<spouseID>3</spouseID>');
  expect(serialized).toContain('<parent1ID>1</parent1ID>');
  expect(serialized).toContain('<parent2ID>2</parent2ID>');
  expect(serialized).toContain('<pronouns>she/her</pronouns>');
  expect(serialized).not.toContain('<relationship');
  expect(serialized).not.toContain('<suggestion');
  expect(serialized).not.toContain('Ward');
  expect(serialized).not.toContain('Guardian');

  if (LXML_AVAILABLE) {
    expect(validateWithLxml(xmlPath)).toEqual([]);
  }
});

test('the checked-in Ohana.xml validates against Ohana.xsd', () => {
  expect(fs.existsSync(CHECKED_IN_XML)).toBe(true);
  const data = fs.readFileSync(CHECKED_IN_XML, 'utf-8');
  expect(validateSerializedXml(data)).toEqual([]);
  if (LXML_AVAILABLE) {
    expect(validateWithLxml(CHECKED_IN_XML)).toEqual([]);
  }
});

test('writeXML refuses invalid data instead of writing it', async () => {
  const badId: OhanaXML = {
    families: { tree: [{ id: '1', adminUserId: 'placeholder-user', people: [{ id: 'not-a-number', firstName: 'X' }] }] },
  };
  await expect(writeXML(badId, xmlPath)).rejects.toThrow(/not a positive integer/);
  expect(fs.existsSync(xmlPath)).toBe(false);

  const noAdmin: OhanaXML = {
    families: { tree: [{ id: '1', adminUserId: '', people: [] }] },
  };
  await expect(writeXML(noAdmin, xmlPath)).rejects.toThrow(/adminUserId/);

  // Pronouns are a real schema field now (added for the node icons); a
  // field that is still not in the XSD must be refused.
  const withPronouns = {
    families: { tree: [{ id: '1', adminUserId: 'placeholder-user', people: [{ id: '1', pronouns: 'they/them' }] }] },
  } as unknown as OhanaXML;
  await writeXML(withPronouns, xmlPath);
  expect(fs.readFileSync(xmlPath, 'utf-8')).toContain('<pronouns>they/them</pronouns>');

  const extraField = {
    families: { tree: [{ id: '1', adminUserId: 'placeholder-user', people: [{ id: '1', hobby: 'chess' }] }] },
  } as unknown as OhanaXML;
  await expect(writeXML(extraField, xmlPath)).rejects.toThrow(/not in Ohana.xsd/);

  const badLink: OhanaXML = {
    families: { tree: [{ id: '1', adminUserId: 'placeholder-user', people: [{ id: '1', spouseID: 'abc' }] }] },
  };
  expect(validateOhanaXml(badLink).length).toBeGreaterThan(0);
  expect(() => assertValidOhanaXml(badLink)).toThrow();
});

test('relationships are ID links: set, derive, clear, and delete-cascades', async () => {
  await addPerson({ firstName: 'Alice', lastName: 'A' }, '1', xmlPath);
  await addPerson({ firstName: 'Bob', lastName: 'B' }, '1', xmlPath);
  await addPerson({ firstName: 'Carol', lastName: 'C' }, '1', xmlPath);
  await setRelationship('1', '3', 'Parent', '1', xmlPath);
  await setRelationship('2', '3', 'Parent', '1', xmlPath);
  await setRelationship('1', '2', 'Spouse', '1', xmlPath);

  let data = await readXML(xmlPath);
  let tree = data.families.tree[0];
  expect(tree.people.find((p) => p.id === '3')).toMatchObject({ parent1ID: '1', parent2ID: '2' });
  expect(tree.people.find((p) => p.id === '1')).toMatchObject({ spouseID: '2' });
  expect(tree.people.find((p) => p.id === '2')).toMatchObject({ spouseID: '1' });

  // The derived view has both directions of every link.
  const derived = deriveRelationships(tree);
  expect(derived).toContainEqual(expect.objectContaining({ fromId: '1', toId: '3', kind: 'Parent' }));
  expect(derived).toContainEqual(expect.objectContaining({ fromId: '3', toId: '1', kind: 'Child' }));
  expect(derived).toContainEqual(expect.objectContaining({ fromId: '1', toId: '2', kind: 'Spouse' }));

  // A parent link that would make someone their own ancestor is refused:
  // Carol's parents are Alice and Bob, so Carol cannot be Alice's parent.
  expect(await setRelationship('3', '1', 'Parent', '1', xmlPath)).toBeNull();

  // Clearing one parent link leaves the other parent in place.
  const { deleted } = await deleteRelationship('1', '3', 'Parent', '1', xmlPath);
  expect(deleted).toBe(true);
  data = await readXML(xmlPath);
  tree = data.families.tree[0];
  expect(tree.people.find((p) => p.id === '3')).toMatchObject({ parent2ID: '2' });
  expect(tree.people.find((p) => p.id === '3')?.parent1ID).toBeUndefined();

  // A third parent does not fit: both parent slots are taken by someone else.
  await addPerson({ firstName: 'Dan', lastName: 'D' }, '1', xmlPath);
  await setRelationship('4', '3', 'Parent', '1', xmlPath);
  expect(await setRelationship('1', '3', 'Parent', '1', xmlPath)).toBeNull();

  // Deleting a person clears every link pointing at them.
  const { removed } = await removePerson('2', '1', xmlPath);
  expect(removed).toBe(true);
  data = await readXML(xmlPath);
  tree = data.families.tree[0];
  expect(tree.people.find((p) => p.id === '1')?.spouseID).toBeUndefined();
  expect(tree.people.find((p) => p.id === '3')?.parent2ID).toBeUndefined();
});

test('pending changes round-trip through approve/reject by index', async () => {
  await addPerson({ firstName: 'Alice', lastName: 'A' }, '1', xmlPath);
  const added = await submitChange({ type: 'add', data: { firstName: 'Bob', lastName: 'B' } }, '1', xmlPath);
  expect(added).toMatchObject({ type: 'add', id: '0' });
  const edited = await submitChange({ type: 'edit', personId: '1', data: { lastName: 'Zed' } }, '1', xmlPath);
  expect(edited).toMatchObject({ type: 'edit', id: '1' });

  let changes = await getPendingChanges('1', xmlPath);
  expect(changes?.map((c) => c.id)).toEqual(['0', '1']);

  const approved = await approveChange('1', '1', xmlPath);
  expect(approved.status).toBe('approved');
  expect(approved.person).toMatchObject({ id: '1', lastName: 'Zed' });

  expect(await rejectChange('0', '1', xmlPath)).toBe(true);
  changes = await getPendingChanges('1', xmlPath);
  expect(changes).toEqual([]);

  expect(await approveChange('99', '1', xmlPath)).toEqual({ status: 'not_found' });
  expect(await rejectChange('99', '1', xmlPath)).toBe(false);
});

test('legacy files migrate to the schema model on read', async () => {
  const legacy = `<?xml version="1.0" encoding="UTF-8"?>
<families xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="OhanaXSD.xsd">
  <tree id="1" adminUserId="placeholder-user">
    <person id="a1b2c3d4-0000-4000-8000-000000000001">
      <firstName>Alice</firstName>
      <middlename>Ann</middlename>
      <lastName>Smith</lastName>
      <preferredName>Al</preferredName>
      <pronouns>she/her</pronouns>
      <isLiving>true</isLiving>
      <notes>Matriarch</notes>
    </person>
    <person id="a1b2c3d4-0000-4000-8000-000000000002">
      <firstName>Carol</firstName>
      <lastName>Smith</lastName>
    </person>
    <relationship id="r1" fromId="a1b2c3d4-0000-4000-8000-000000000001" toId="a1b2c3d4-0000-4000-8000-000000000002" kind="Parent" type="Parent"/>
    <relationship id="r2" fromId="a1b2c3d4-0000-4000-8000-000000000001" toId="a1b2c3d4-0000-4000-8000-000000000002" kind="Guardian" type="Guardian"/>
    <pendingChange id="c1" type="edit" authorId="placeholder-user" personId="a1b2c3d4-0000-4000-8000-000000000002">
      <firstName>Caroline</firstName>
    </pendingChange>
  </tree>
</families>`;
  fs.writeFileSync(xmlPath, legacy, 'utf-8');

  const data = await readXML(xmlPath);
  const tree = data.families.tree[0];
  // UUID ids become positive integers, links survive the remap.
  expect(tree.people.map((p) => p.id)).toEqual(['1', '2']);
  expect(tree.people[0]).toMatchObject({ middleName: 'Ann', bio: 'Matriarch', pronouns: 'she/her' });
  expect(tree.people[0]).not.toHaveProperty('preferredName');
  expect(tree.people[0]).not.toHaveProperty('isLiving');
  expect(tree.people[1]).toMatchObject({ parent1ID: '1' });
  // The Guardian record had no home in the schema: dropped.
  expect(JSON.stringify(tree)).not.toContain('Guardian');
  // The branch-form pending change becomes a schema <change>.
  expect(tree.pendingChanges).toEqual([{ type: 'edit', personId: '2', firstName: 'Caroline' }]);

  // The next write is schema-clean.
  await writeXML(data, xmlPath);
  expect(validateOhanaXml(await readXML(xmlPath))).toEqual([]);
  expect(validateSerializedXml(fs.readFileSync(xmlPath, 'utf-8'))).toEqual([]);
  if (LXML_AVAILABLE) {
    expect(validateWithLxml(xmlPath)).toEqual([]);
  }
});

test('import rejects a document that does not follow the schema', async () => {
  const invalid = `<?xml version="1.0" encoding="UTF-8"?>
<families>
  <tree id="1" adminUserId="placeholder-user">
    <person id="not-a-number"><firstName>X</firstName></person>
  </tree>
</families>`;
  await expect(importOhanaXml(invalid, xmlPath)).rejects.toThrow();

  const valid = `<?xml version="1.0" encoding="UTF-8"?>
<families>
  <tree id="7" adminUserId="placeholder-user">
    <person id="1"><firstName>Imported</firstName><lastName>Person</lastName></person>
  </tree>
</families>`;
  const imported = await importOhanaXml(valid, xmlPath);
  expect(imported[0].id).toBe('7');
  expect(validateOhanaXml(await readXML(xmlPath))).toEqual([]);
});
