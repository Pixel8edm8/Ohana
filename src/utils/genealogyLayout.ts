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
 * Official genealogical symbols (NGS / BCG standard notation) mapped to Ohana relationship categories.
 * Shared between `GenealogyEdge` (mid-link badge) and `GenealogyLegend` (bottom-right key).
 */
export const GENEALOGY_SYMBOLS: Record<GenealogyLinkCategory, GenealogySymbolSpec> = {
  'biological-descent': {
    category: 'biological-descent',
    label: 'Biological Parent / Child',
    symbolNotation: '│',
    description: 'Solid vertical descent line between biological parent and child',
  },
  'adoptive-descent': {
    category: 'adoptive-descent',
    label: 'Adoptive Parent / Child',
    symbolNotation: '[ ]',
    description: 'Dashed line with square brackets [ ] denoting legal adoption',
    strokeDasharray: '6 4',
  },
  'foster-descent': {
    category: 'foster-descent',
    label: 'Foster Parent / Child',
    symbolNotation: '( )',
    description: 'Dotted line with parentheses ( ) denoting foster care or guardianship',
    strokeDasharray: '2 4',
  },
  'step-descent': {
    category: 'step-descent',
    label: 'Step-Parent / Step-Child',
    symbolNotation: '◇',
    description: 'Dashed line with diamond ◇ denoting step-parentage',
    strokeDasharray: '4 3',
  },
  marriage: {
    category: 'marriage',
    label: 'Spouse / Marriage',
    symbolNotation: '=',
    description: 'Double horizontal bar (=) denoting marriage or spouse partnership',
    isHorizontalPeer: true,
  },
  divorced: {
    category: 'divorced',
    label: 'Divorced / Former Spouse',
    symbolNotation: '≠',
    description: 'Slashed double bar (≠) denoting divorce or separation',
    strokeDasharray: '5 3',
    isHorizontalPeer: true,
  },
  'in-law': {
    category: 'in-law',
    label: 'In-Law / Extended Tie',
    symbolNotation: '⚭',
    description: 'Interlocked rings (⚭) denoting affinity / in-law family tie',
    strokeDasharray: '4 2',
    isHorizontalPeer: true,
  },
  sibling: {
    category: 'sibling',
    label: 'Sibling',
    symbolNotation: '↔',
    description: 'Horizontal double arrow (↔) connecting siblings in the same generation',
    strokeDasharray: '3 3',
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
 * Maps a `Relationship` record (`kind` + `type` + optional `notes`) to a standardized
 * genealogical symbol category.
 */
export function classifyRelationship(rel: Relationship): GenealogyLinkCategory {
  const kind = rel.kind.trim().toLowerCase();
  const relType = rel.type.trim().toLowerCase();
  const notes = (rel.notes ?? '').trim().toLowerCase();

  if (relType === 'in-law' || notes.includes('in-law')) {
    return 'in-law';
  }

  if (kind === 'spouse') {
    if (relType.includes('divorc') || relType.includes('separat') || notes.includes('divorc')) {
      return 'divorced';
    }
    return 'marriage';
  }

  if (kind === 'sibling') {
    return 'sibling';
  }

  // Vertical lineage (`Parent` or `Child`)
  if (relType.includes('adopt')) return 'adoptive-descent';
  if (relType.includes('foster')) return 'foster-descent';
  if (relType.includes('step')) return 'step-descent';

  return 'biological-descent';
}

/**
 * Deduplicates bidirectional Ohana `Relationship` rows (`fromId` <-> `toId`) into
 * canonical React Flow edges:
 * - `Parent` / `Child` links always orient top-to-bottom (`parent -> child`)
 * - `Spouse` / `Sibling` / `In-law` links orient left-to-right on the same tier
 */
export function buildCanonicalGenealogyEdges(
  members: Member[],
  relationships: Relationship[]
): Edge<GenealogyEdgeData>[] {
  const validMemberIds = new Set(members.map((m) => m.id));
  const seenKeys = new Set<string>();
  const edges: Edge<GenealogyEdgeData>[] = [];

  for (const rel of relationships) {
    if (!validMemberIds.has(rel.fromId) || !validMemberIds.has(rel.toId) || rel.fromId === rel.toId) {
      continue;
    }

    const kind = rel.kind.trim().toLowerCase();
    const category = classifyRelationship(rel);
    const spec = GENEALOGY_SYMBOLS[category];

    // Normalize direction so vertical descent edges always flow FROM parent TO child
    const isChildToParent = kind === 'child';
    const source = isChildToParent ? rel.toId : rel.fromId;
    const target = isChildToParent ? rel.fromId : rel.toId;

    // Peer links use sorted IDs so reciprocal spouse/sibling records collapse into one edge
    const dedupeKey = spec.isHorizontalPeer
      ? `peer:${[source, target].sort().join('--')}:${category}`
      : `desc:${source}->${target}:${category}`;

    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    edges.push({
      id: `edge-${dedupeKey}`,
      source,
      target,
      type: 'genealogy',
      sourceHandle: spec.isHorizontalPeer ? 'right' : 'bottom',
      targetHandle: spec.isHorizontalPeer ? 'left' : 'top',
      data: {
        relationship: rel,
        category,
        spec,
      },
    });
  }

  return edges;
}

/**
 * Assigns each member a zero-based generation tier (`0` = eldest ancestors) so
 * descendants appear below ancestors and spouses/siblings align horizontally.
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
      const parentGen = generations.get(edge.source) ?? 0;
      const childGen = generations.get(edge.target) ?? 0;
      if (childGen <= parentGen) {
        generations.set(edge.target, parentGen + 1);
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
 */
export async function layoutFamilyTree(
  members: Member[],
  relationships: Relationship[]
): Promise<{
  nodes: Node<FamilyMemberNodeData>[];
  edges: Edge<GenealogyEdgeData>[];
}> {
  const edges = buildCanonicalGenealogyEdges(members, relationships);
  const generations = computeGenerations(members, edges);

  const elkNodes: ElkNode[] = members.map((member) => ({
    id: member.id,
    width: NODE_WIDTH,
    height: NODE_HEIGHT,
    layoutOptions: {
      'elk.layered.layering.layerChoiceConstraint': String(generations.get(member.id) ?? 0),
    },
  }));

  // Route only top-down parent->child links through ELK hierarchy so horizontal spouse links stay flat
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

  const nodes: Node<FamilyMemberNodeData>[] = members.map((member) => {
    const coords = posById.get(member.id);
    return {
      id: member.id,
      type: 'familyMember',
      position: {
        x: coords?.x ?? 0,
        y: coords?.y ?? 0,
      },
      data: {
        member,
        generation: generations.get(member.id) ?? 0,
      },
    };
  });

  return { nodes, edges };
}