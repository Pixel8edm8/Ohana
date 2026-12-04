import {
  buildCanonicalGenealogyEdges,
  computeGenerations,
  GENEALOGY_SYMBOLS,
  layoutFamilyTree,
  NODE_HEIGHT,
  NODE_WIDTH,
} from '../../src/utils/genealogyLayout';
import type { Member } from '../../src/types/family';

const alice: Member = { id: '1', firstName: 'Alice', lastName: 'A', birthDate: '1970-01-01' };
const bob: Member = { id: '2', firstName: 'Bob', lastName: 'B', spouseID: '1' };
const carol: Member = { id: '3', firstName: 'Carol', lastName: 'C', parent1ID: '1', parent2ID: '2' };
const dan: Member = { id: '4', firstName: 'Dan', lastName: 'D', spouseID: '3' };

test('only Parent/Child and Spouse link categories exist', () => {
  expect(Object.keys(GENEALOGY_SYMBOLS).sort()).toEqual(['parent-child', 'spouse']);
});

test('edges are drawn from the person ID links, not from records', () => {
  const edges = buildCanonicalGenealogyEdges([alice, bob, carol, dan]);
  // Two spouses with a child get one descent line for the couple, not
  // two plus the spouse bar; the two spouse pairs are one peer edge each,
  // even though both partners point at each other.
  expect(edges).toHaveLength(3);
  const descent = edges.filter((e) => e.data?.category === 'parent-child');
  expect(descent).toHaveLength(1);
  expect(descent.map((e) => `${e.source}->${e.target}`).sort()).toEqual(['1->3']);
  const peer = edges.filter((e) => e.data?.category === 'spouse');
  expect(peer).toHaveLength(2);
  expect(peer.map((e) => [e.source, e.target].sort().join('-')).sort()).toEqual(['1-2', '3-4']);
  // Each edge carries the link it came from, so the view can delete it —
  // a couple line carries both parents' links.
  expect(descent[0].data?.relationship).toMatchObject({ kind: 'Parent', fromId: '1', toId: '3' });
  expect(descent[0].data?.secondParentId).toBe('2');
});

test('a child of two parents who are not spouses keeps one line per parent', () => {
  const dad: Member = { id: '1', firstName: 'Dad', lastName: 'D' };
  const mom: Member = { id: '2', firstName: 'Mom', lastName: 'M' };
  const kid: Member = { id: '3', firstName: 'Kid', lastName: 'D', parent1ID: '1', parent2ID: '2' };
  const edges = buildCanonicalGenealogyEdges([dad, mom, kid]);
  const descent = edges.filter((e) => e.data?.category === 'parent-child');
  expect(descent.map((e) => `${e.source}->${e.target}`).sort()).toEqual(['1->3', '2->3']);
  expect(descent.every((e) => e.data?.secondParentId === undefined)).toBe(true);
});

test('two parents with many children draw one descent line per child', () => {
  const dad: Member = { id: '1', firstName: 'Dad', lastName: 'D' };
  const mom: Member = { id: '2', firstName: 'Mom', lastName: 'M', spouseID: '1' };
  const kids: Member[] = ['3', '4', '5'].map((id) => ({
    id,
    firstName: `Kid${id}`,
    lastName: 'D',
    parent1ID: '1',
    parent2ID: '2',
  }));
  const edges = buildCanonicalGenealogyEdges([dad, mom, ...kids]);
  // One spouse bar plus one line per child — not two per child plus the bar.
  expect(edges).toHaveLength(4);
  const descent = edges.filter((e) => e.data?.category === 'parent-child');
  expect(descent).toHaveLength(3);
  expect(descent.every((e) => e.data?.secondParentId === '2')).toBe(true);
});

test('links to people who are not in the tree are ignored', () => {
  const orphan: Member = { id: '9', firstName: 'Orphan', parent1ID: '999', spouseID: '888' };
  expect(buildCanonicalGenealogyEdges([orphan])).toEqual([]);
});

test('generations pin parents above children and spouses on one layer', () => {
  const edges = buildCanonicalGenealogyEdges([alice, bob, carol, dan]);
  const generations = computeGenerations([alice, bob, carol, dan], edges);
  expect(generations.get('1')).toBe(0);
  expect(generations.get('2')).toBe(0);
  expect(generations.get('3')).toBe(1);
  expect(generations.get('4')).toBe(1);
});

test('children with two parents sit centred under them, as a sibling group', async () => {
  const dad: Member = { id: '1', firstName: 'Dad', lastName: 'D' };
  const mom: Member = { id: '2', firstName: 'Mom', lastName: 'M', spouseID: '1' };
  const kids: Member[] = ['3', '4', '5'].map((id) => ({
    id,
    firstName: `Kid${id}`,
    lastName: 'D',
    parent1ID: '1',
    parent2ID: '2',
  }));
  const { nodes } = await layoutFamilyTree([dad, mom, ...kids]);
  const pos = new Map(nodes.map((n) => [n.id, n.position]));
  const parentsMid = ((pos.get('1')!.x + NODE_WIDTH / 2) + (pos.get('2')!.x + NODE_WIDTH / 2)) / 2;
  const kidsXs = kids.map((k) => pos.get(k.id)!.x);
  const groupCentre = (Math.min(...kidsXs) + Math.max(...kidsXs) + NODE_WIDTH) / 2;
  expect(Math.abs(groupCentre - parentsMid)).toBeLessThan(1);
});

test('no two cards in a row overlap, even with two crowded families', async () => {
  const family = (base: number): Member[] => [
    { id: `${base}`, firstName: 'Dad', lastName: 'D' },
    { id: `${base + 1}`, firstName: 'Mom', lastName: 'M', spouseID: `${base}` },
    ...[2, 3, 4].map((n) => ({
      id: `${base + n}`,
      firstName: `Kid${n}`,
      lastName: 'D',
      parent1ID: `${base}`,
      parent2ID: `${base + 1}`,
    })),
  ];
  const members = [...family(1), ...family(10)];
  const { nodes } = await layoutFamilyTree(members);
  const byRow = new Map<number, { x: number; y: number }[]>();
  for (const n of nodes) {
    const row = byRow.get(n.data.generation) ?? [];
    row.push(n.position);
    byRow.set(n.data.generation, row);
  }
  for (const row of byRow.values()) {
    const xs = row.map((p) => p.x).sort((a, b) => a - b);
    for (let i = 1; i < xs.length; i++) {
      expect(xs[i] - xs[i - 1]).toBeGreaterThanOrEqual(NODE_WIDTH);
    }
    const ys = row.map((p) => p.y);
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(NODE_HEIGHT);
  }
});

test('the layout puts parents above children and is deterministic', async () => {
  const members = [alice, bob, carol, dan];
  const first = await layoutFamilyTree(members);
  const second = await layoutFamilyTree(members);

  const pos = new Map(first.nodes.map((n) => [n.id, n.position]));
  expect(pos.get('1')!.y).toBeLessThan(pos.get('3')!.y);
  expect(pos.get('2')!.y).toBeLessThan(pos.get('3')!.y);
  // Spouses share a generation, so they sit on the same layer.
  expect(Math.abs(pos.get('3')!.y - pos.get('4')!.y)).toBeLessThanOrEqual(NODE_HEIGHT);
  expect(first.nodes).toEqual(second.nodes);
  expect(first.edges).toEqual(second.edges);
});
