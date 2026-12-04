import {
  buildCanonicalGenealogyEdges,
  computeGenerations,
  GENEALOGY_SYMBOLS,
  layoutFamilyTree,
  NODE_HEIGHT,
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
  // Two parent links are two descent edges; the two spouse pairs are one
  // peer edge each, even though both partners point at each other.
  expect(edges).toHaveLength(4);
  const descent = edges.filter((e) => e.data?.category === 'parent-child');
  expect(descent.map((e) => `${e.source}->${e.target}`).sort()).toEqual(['1->3', '2->3']);
  const peer = edges.filter((e) => e.data?.category === 'spouse');
  expect(peer).toHaveLength(2);
  expect(peer.map((e) => [e.source, e.target].sort().join('-')).sort()).toEqual(['1-2', '3-4']);
  // Each edge carries the link it came from, so the view can delete it.
  expect(descent[0].data?.relationship).toMatchObject({ kind: 'Parent', fromId: '1', toId: '3' });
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
