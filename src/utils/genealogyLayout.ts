import ELK, { type ElkExtendedEdge, type ElkNode } from 'elkjs/lib/elk.bundled.js';
import type { Edge, Node } from '@xyflow/react';
import type {
  GenealogyLinkCategory,
  GenealogySymbolSpec,
  Member,
  Relationship,
} from '../types/family';

export const NODE_WIDTH = 215;
export const NODE_HEIGHT = 88;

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
}

/**
 * Builds the tree's lines straight from the ID links on the people — the
 * only relationships the schema stores. A spouse link is two people pointing
 * spouseID at each other (one horizontal peer edge); a parent link is a
 * child pointing parent1ID/parent2ID at the parent (one vertical descent
 * edge). Links to people who are not in the tree are ignored.
 */
export function buildCanonicalGenealogyEdges(members: Member[]): Edge<GenealogyEdgeData>[] {
  const validMemberIds = new Set(members.map((m) => m.id));
  const seenKeys = new Set<string>();
  const edges: Edge<GenealogyEdgeData>[] = [];

  const pushEdge = (
    source: string,
    target: string,
    category: GenealogyLinkCategory,
    relationship: Relationship,
  ) => {
    const spec = GENEALOGY_SYMBOLS[category];
    const dedupeKey = spec.isHorizontalPeer
      ? `peer:${[source, target].sort().join('--')}:${category}`
      : `desc:${source}->${target}:${category}`;
    if (seenKeys.has(dedupeKey)) return;
    seenKeys.add(dedupeKey);
    edges.push({
      id: `edge-${dedupeKey}`,
      source,
      target,
      type: 'genealogy',
      sourceHandle: spec.isHorizontalPeer ? 'right' : 'bottom',
      targetHandle: spec.isHorizontalPeer ? 'left' : 'top',
      data: { relationship, category, spec },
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
    for (const parentId of [member.parent1ID, member.parent2ID]) {
      if (parentId !== undefined && validMemberIds.has(parentId) && parentId !== member.id) {
        pushEdge(parentId, member.id, 'parent-child', {
          id: `rel-${parentId}-${member.id}-Parent`,
          fromId: parentId,
          toId: member.id,
          kind: 'Parent',
          type: 'Parent',
        });
      }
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

  // De-overlap each row.
  const byGeneration = new Map<number, Node<FamilyMemberNodeData>[]>();
  for (const node of nodes) {
    const gen = node.data.generation;
    const list = byGeneration.get(gen) ?? [];
    list.push(node);
    byGeneration.set(gen, list);
  }
  for (const list of byGeneration.values()) {
    list.sort((a, b) => a.position.x - b.position.x);
    for (let i = 1; i < list.length; i++) {
      const minX = list[i - 1].position.x + NODE_WIDTH + 52;
      if (list[i].position.x < minX) list[i].position.x = minX;
    }
  }

  return { nodes, edges };
}
