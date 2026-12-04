import ELK, { type ElkExtendedEdge, type ElkNode } from 'elkjs/lib/elk.bundled.js';
import type { Edge, Node } from '@xyflow/react';
import type {
  GenealogyLinkCategory,
  GenealogySymbolSpec,
  Member,
  Relationship,
  RelationKind,
} from '../types/family';

export const NODE_WIDTH = 215;
export const NODE_HEIGHT = 88;

export const ALLOWED_RELATION_KINDS: readonly RelationKind[] = [
  'Parent',
  'Child',
  'Ward',
  'Guardian',
  'Spouse',
] as const;

export function isAllowedRelationKind(value: unknown): value is RelationKind {
  return (
    typeof value === 'string' &&
    ALLOWED_RELATION_KINDS.some((allowed) => allowed.toLowerCase() === value.trim().toLowerCase())
  );
}

export function normalizeRelationKind(value: string): RelationKind | null {
  const match = ALLOWED_RELATION_KINDS.find(
    (allowed) => allowed.toLowerCase() === value.trim().toLowerCase()
  );
  return match ?? null;
}

/**
 * Genealogical link symbols for Parent/Child, Guardian/Ward, and Spouse only.
 */
export const GENEALOGY_SYMBOLS: Record<GenealogyLinkCategory, GenealogySymbolSpec> = {
  'parent-child': {
    category: 'parent-child',
    label: 'Parent / Child',
    symbolNotation: '│',
    description: 'Solid vertical descent line between parent and child',
  },
  'guardian-ward': {
    category: 'guardian-ward',
    label: 'Guardian / Ward',
    symbolNotation: '[G]',
    description: 'Dashed vertical line with guardian badge [G] between guardian and ward',
    strokeDasharray: '5 3',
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
 * Maps a `Relationship` (`Parent`, `Child`, `Guardian`, `Ward`, or `Spouse`) to its link category.
 */
export function classifyRelationship(rel: Relationship): GenealogyLinkCategory | null {
  const kind = normalizeRelationKind(rel.kind);
  if (!kind) return null;

  if (kind === 'Spouse') {
    return 'spouse';
  }
  if (kind === 'Guardian' || kind === 'Ward') {
    return 'guardian-ward';
  }
  return 'parent-child';
}

/**
 * Deduplicates reciprocal Ohana `Relationship` records (`Parent`/`Child`, `Guardian`/`Ward`, `Spouse`)
 * into canonical React Flow edges. Any non-allowed relation kind is ignored.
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

    const normalizedKind = normalizeRelationKind(rel.kind);
    const category = classifyRelationship(rel);
    if (!normalizedKind || !category) {
      continue;
    }

    const spec = GENEALOGY_SYMBOLS[category];

    // Orient vertical links from senior role (`Parent` / `Guardian`) to dependent role (`Child` / `Ward`)
    const isDependentToSenior = normalizedKind === 'Child' || normalizedKind === 'Ward';
    const source = isDependentToSenior ? rel.toId : rel.fromId;
    const target = isDependentToSenior ? rel.fromId : rel.toId;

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
        relationship: { ...rel, kind: normalizedKind },
        category,
        spec,
      },
    });
  }

  return edges;
}

/**
 * Assigns each member a zero-based generation tier (`0` = eldest) so children and wards
 * sit below their parents and guardians, while spouses align horizontally.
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