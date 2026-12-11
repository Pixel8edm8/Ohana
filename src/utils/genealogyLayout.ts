import ELK, { type ElkExtendedEdge, type ElkNode } from 'elkjs/lib/elk.bundled.js';
import type { Edge, Node } from '@xyflow/react';
import type {
  GenealogyLinkCategory,
  GenealogySymbolSpec,
  Member,
  Relationship,
} from '../types/family';

export const NODE_WIDTH = 215;
// A card holds a name row, a lifespan row, an icon row, and — while it is
// being edited or proposed — a "Suggested …" badge. 88px was shorter than
// that stack, so an edited card grew past its slot and overlapped the row
// below. 112px fits the tallest card.
export const NODE_HEIGHT = 112;

/**
 * Genealogical link symbols for Parent/Child and Spouse only. Ward and
 * Guardian were erroneous roles — the schema has no place for them.
 */
export const GENEALOGY_SYMBOLS: Record<GenealogyLinkCategory, GenealogySymbolSpec> = {
  'parent-child': {
    category: 'parent-child',
    label: 'Parent / Child',
    symbolNotation: '│',
    description: 'Solid vertical descent line between parent and child',
  },
  spouse: {
    category: 'spouse',
    label: 'Spouse',
    symbolNotation: '=',
    description: 'Double horizontal bar (=) connecting spouses in the same generation',
    isHorizontalPeer: true,
  },
};

export interface FamilyMemberNodeData extends Record<string, unknown> {
  member: Member;
  generation: number;
}

export interface GenealogyEdgeData extends Record<string, unknown> {
  relationship: Relationship;
  category: GenealogyLinkCategory;
  spec: GenealogySymbolSpec;
  // Two spouses who share a child get ONE descent line instead of two
  // plus the spouse bar: `relationship` is the first parent's link and
  // this is the second parent's id. The line ends at the middle of the
  // spouse bar (see GenealogyEdge), and the menu on it acts on both
  // links — deleting it removes the child from both parents.
  secondParentId?: string;
}

/**
 * Builds the tree's lines straight from the ID links on the people — the
 * only relationships the schema stores. A spouse link is two people pointing
 * spouseID at each other (one horizontal peer edge); a parent link is a
 * child pointing parent1ID/parent2ID at the parent (one vertical descent
 * edge). Links to people who are not in the tree are ignored.
 *
 * One descent line per child, not one per parent: when a child's two
 * parents are spouses of each other, the child gets a single line ending
 * at the middle of the spouse bar (a couple edge) instead of two lines
 * plus the spouse bar — three lines for one family. The stored links are
 * untouched; only the drawing collapses. Parents who are not spouses
 * still get one line each.
 */
export function buildCanonicalGenealogyEdges(members: Member[]): Edge<GenealogyEdgeData>[] {
  const validMemberIds = new Set(members.map((m) => m.id));
  const byId = new Map(members.map((m) => [m.id, m]));
  const seenKeys = new Set<string>();
  const edges: Edge<GenealogyEdgeData>[] = [];

  // The spouse bar exists when either partner points at the other, so
  // that is also the test for "these two parents are a couple".
  const areSpouses = (aId: string, bId: string): boolean => {
    const a = byId.get(aId);
    const b = byId.get(bId);
    return a?.spouseID === bId || b?.spouseID === aId;
  };

  const pushEdge = (
    source: string,
    target: string,
    category: GenealogyLinkCategory,
    relationship: Relationship,
    extraData: Partial<GenealogyEdgeData> = {},
    dedupeKeyOverride?: string,
  ) => {
    const spec = GENEALOGY_SYMBOLS[category];
    const dedupeKey = dedupeKeyOverride ?? (spec.isHorizontalPeer
      ? `peer:${[source, target].sort().join('--')}:${category}`
      : `desc:${source}->${target}:${category}`);
    if (seenKeys.has(dedupeKey)) return;
    seenKeys.add(dedupeKey);
    edges.push({
      id: `edge-${dedupeKey}`,
      source,
      target,
      type: 'genealogy',
      sourceHandle: spec.isHorizontalPeer ? 'right' : 'bottom',
      targetHandle: spec.isHorizontalPeer ? 'left' : 'top',
      data: { relationship, category, spec, ...extraData },
    });
  };

  for (const member of members) {
    if (member.spouseID !== undefined && validMemberIds.has(member.spouseID) && member.spouseID !== member.id) {
      pushEdge(member.id, member.spouseID, 'spouse', {
        id: `rel-${member.id}-${member.spouseID}-Spouse`,
        fromId: member.id,
        toId: member.spouseID,
        kind: 'Spouse',
        type: 'Spouse',
      });
    }
  }

  for (const member of members) {
    const parents = [member.parent1ID, member.parent2ID].filter(
      (id): id is string => id !== undefined && validMemberIds.has(id) && id !== member.id,
    );
    if (parents.length === 2 && areSpouses(parents[0], parents[1])) {
      const [first, second] = [...parents].sort();
      pushEdge(first, member.id, 'parent-child', {
        id: `rel-${first}-${member.id}-Parent`,
        fromId: first,
        toId: member.id,
        kind: 'Parent',
        type: 'Parent',
      }, { secondParentId: second }, `desc:couple:${first}|${second}->${member.id}:parent-child`);
      continue;
    }
    for (const parentId of parents) {
      pushEdge(parentId, member.id, 'parent-child', {
        id: `rel-${parentId}-${member.id}-Parent`,
        fromId: parentId,
        toId: member.id,
        kind: 'Parent',
        type: 'Parent',
      });
    }
  }

  return edges;
}

/**
 * Assigns each member a zero-based generation tier (`0` = eldest) so
 * children sit below their parents, while spouses align horizontally.
 */
export function computeGenerations(
  members: Member[],
  edges: Edge<GenealogyEdgeData>[]
): Map<string, number> {
  const generations = new Map<string, number>();
  members.forEach((m) => generations.set(m.id, 0));

  const descentEdges = edges.filter((e) => !e.data?.spec.isHorizontalPeer);
  const peerEdges = edges.filter((e) => e.data?.spec.isHorizontalPeer);

  for (let pass = 0; pass < members.length; pass++) {
    let changed = false;

    for (const edge of descentEdges) {
      const seniorGen = generations.get(edge.source) ?? 0;
      const dependentGen = generations.get(edge.target) ?? 0;
      if (dependentGen <= seniorGen) {
        generations.set(edge.target, seniorGen + 1);
        changed = true;
      }
    }

    for (const edge of peerEdges) {
      const aGen = generations.get(edge.source) ?? 0;
      const bGen = generations.get(edge.target) ?? 0;
      const alignedGen = Math.max(aGen, bGen);
      if (aGen !== alignedGen || bGen !== alignedGen) {
        generations.set(edge.source, alignedGen);
        generations.set(edge.target, alignedGen);
        changed = true;
      }
    }

    if (!changed) break;
  }

  return generations;
}

const elk = new ELK();

/**
 * Computes hierarchical family-tree coordinates using ELKjs layered top-down routing.
 * Edges come from the person ID links; nodes are positioned by the layout and
 * locked in place by the view (nodesDraggable={false} in FamilyTreeView).
 */
export async function layoutFamilyTree(members: Member[]): Promise<{
  nodes: Node<FamilyMemberNodeData>[];
  edges: Edge<GenealogyEdgeData>[];
}> {
  const edges = buildCanonicalGenealogyEdges(members);
  const generations = computeGenerations(members, edges);

  const elkNodes: ElkNode[] = members.map((member) => ({
    id: member.id,
    width: NODE_WIDTH,
    height: NODE_HEIGHT,
    layoutOptions: {
      'elk.layered.layering.layerChoiceConstraint': String(generations.get(member.id) ?? 0),
    },
  }));

  // Only descent edges go to ELK: a spouse edge in a DOWN layout would be
  // layered vertically, putting one partner above the other. Spouses are
  // placed by the post-process below, from their shared generation.
  const elkEdges: ElkExtendedEdge[] = edges
    .filter((edge) => !edge.data?.spec.isHorizontalPeer)
    .map((edge) => ({
      id: edge.id,
      sources: [edge.source],
      targets: [edge.target],
    }));

  const laidOutGraph = await elk.layout({
    id: 'ohana-family-tree',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': 'DOWN',
      'elk.edgeRouting': 'ORTHOGONAL',
      'elk.spacing.nodeNode': '52',
      'elk.layered.spacing.nodeNodeBetweenLayers': '100',
      'elk.layered.nodePlacement.strategy': 'BRANDES_KOEPF',
    },
    children: elkNodes,
    edges: elkEdges,
  });

  const posById = new Map<string, ElkNode>();
  for (const child of laidOutGraph.children ?? []) {
    posById.set(child.id, child);
  }

  // ELK ignores the layer constraint for nodes with no descent edges (a
  // spouse with no other links lands on the wrong row), so snap every
  // node's row to its generation: a generation's row is the y ELK gave its
  // descent-connected members, and a generation with none of those is
  // spaced one layer pitch from the nearest anchored generation. Then sweep
  // each row left to right so the snap never stacks two cards on top of
  // each other (e.g. a spouse landing on their partner's x).
  const layerPitch = NODE_HEIGHT + 100;
  const connectedIds = new Set(elkEdges.flatMap((e) => [...e.sources, ...e.targets]));
  const anchorY = new Map<number, number>();
  for (const member of members) {
    if (!connectedIds.has(member.id)) continue;
    const gen = generations.get(member.id) ?? 0;
    const y = posById.get(member.id)?.y ?? 0;
    const current = anchorY.get(gen);
    if (current === undefined || y < current) anchorY.set(gen, y);
  }
  const anchoredGens = [...anchorY.keys()].sort((a, b) => a - b);
  const rowY = (gen: number): number => {
    if (anchorY.has(gen)) return anchorY.get(gen)!;
    const below = anchoredGens.filter((g) => g < gen).pop();
    if (below !== undefined) return anchorY.get(below)! + (gen - below) * layerPitch;
    const above = anchoredGens.find((g) => g > gen);
    if (above !== undefined) return anchorY.get(above)! - (above - gen) * layerPitch;
    return gen * layerPitch;
  };

  const nodes: Node<FamilyMemberNodeData>[] = members.map((member) => {
    const coords = posById.get(member.id);
    return {
      id: member.id,
      type: 'familyMember',
      position: {
        x: coords?.x ?? 0,
        y: rowY(generations.get(member.id) ?? 0),
      },
      data: {
        member,
        generation: generations.get(member.id) ?? 0,
      },
    };
  });

  // De-overlap each row, then centre children under their parents.
  const byId = new Map(members.map((m) => [m.id, m]));
  const byGeneration = new Map<number, Node<FamilyMemberNodeData>[]>();
  for (const node of nodes) {
    const gen = node.data.generation;
    const list = byGeneration.get(gen) ?? [];
    list.push(node);
    byGeneration.set(gen, list);
  }

  // Children with two parents sit exactly midway between them — as a
  // sibling group, not one on top of the other: the group's centre is the
  // midpoint of the parents' centres, siblings spaced one gap apart.
  // (The schema stores at most two parents per child.)
  const centeredIds = new Set<string>();
  function centerSiblingGroups(): void {
    const groups = new Map<string, Node<FamilyMemberNodeData>[]>();
    for (const node of nodes) {
      const member = byId.get(node.id);
      if (!member) continue;
      const parents = [member.parent1ID, member.parent2ID].filter(
        (id): id is string => !!id && byId.has(id),
      );
      if (parents.length < 2) continue;
      const key = [...parents].sort().join('|');
      const group = groups.get(key) ?? [];
      group.push(node);
      groups.set(key, group);
    }
    for (const [key, group] of groups) {
      const parentIds = key.split('|');
      const centers = parentIds.map((pid) => {
        const parent = nodes.find((n) => n.id === pid);
        return (parent?.position.x ?? 0) + NODE_WIDTH / 2;
      });
      const midpoint = (Math.min(...centers) + Math.max(...centers)) / 2;
      const totalWidth = group.length * NODE_WIDTH + (group.length - 1) * 52;
      let x = midpoint - totalWidth / 2;
      group.sort((a, b) => a.position.x - b.position.x);
      for (const child of group) {
        child.position.x = x;
        centeredIds.add(child.id);
        x += NODE_WIDTH + 52;
      }
    }
  }

  // Sweep each row left to right so no two cards share x-space. A centred
  // child keeps its midpoint: the sweep makes room by shifting its left
  // neighbours left instead of pushing the child right (nudging the child
  // is the last resort, when the row start leaves no room).
  function sweepRows(): void {
    for (const list of byGeneration.values()) {
      list.sort((a, b) => a.position.x - b.position.x);
      for (let i = 1; i < list.length; i++) {
        const minX = list[i - 1].position.x + NODE_WIDTH + 52;
        if (list[i].position.x >= minX) continue;
        if (centeredIds.has(list[i].id)) {
          let shift = minX - list[i].position.x;
          for (let j = i - 1; j >= 0 && shift > 0; j--) {
            if (centeredIds.has(list[j].id)) break;
            const prevMinX = j > 0 ? list[j - 1].position.x + NODE_WIDTH + 52 : -Infinity;
            const move = Math.min(shift, list[j].position.x - prevMinX);
            if (move <= 0) break;
            list[j].position.x -= move;
            shift -= move;
          }
          if (shift > 0) list[i].position.x += shift;
        } else {
          list[i].position.x = minX;
        }
      }
    }
  }

  // Centre, sweep, and repeat until the positions settle: centring can
  // stack a child on a neighbour, and sweeping can pull a child off its
  // midpoint, so the two passes take turns.
  centerSiblingGroups();
  for (let pass = 0; pass < 3; pass++) sweepRows();
  centerSiblingGroups();
  sweepRows();

  return { nodes, edges };
}
