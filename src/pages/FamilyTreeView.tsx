import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ConnectionMode,
  Controls,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  useEdgesState,
  useNodesState,
  type Connection,
  type Edge,
  type EdgeTypes,
  type Node,
  type NodeProps,
  type NodeTypes,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';

import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faChild, faGenderless, faHeart, faMars, faVenus, type IconDefinition } from '@fortawesome/free-solid-svg-icons';

import { addRelationshipToTree, deleteRelationshipFromDatabase, fetchFamilyDatabaseData, fetchPendingChanges } from '../api';
import { submitDeleteLinkSuggestion, submitLinkSuggestion } from '../services/suggestionService';
import { describeChangeDiff, type ChangeDiff } from '../utils/suggestionDiff';
import { GenealogyEdge } from '../components/GenealogyEdge';
import { GenealogyLegend } from '../components/GenealogyLegend';
import { isLivingMember, type Member, type PendingChange, type Relationship, type RelationKind } from '../types/family';
import {
  layoutFamilyTree,
  NODE_HEIGHT,
  NODE_WIDTH,
  type FamilyMemberNodeData,
  type GenealogyEdgeData,
} from '../utils/genealogyLayout';
import { PersonSuggestionFeature } from '..';
import type { Person as SuggestionPerson } from '../types/suggestionTypes';

/** Converts a tree Member into the shape the suggestion dialog expects. */
function toSuggestionPerson(member: Member): SuggestionPerson {
  return {
    id: member.id,
    firstName: member.firstName,
    middleName: member.middleName,
    lastName: member.lastName,
    suffix: member.suffix,
    birthDate: member.birthDate,
    deathDate: member.deathDate,
    bio: member.bio,
    pronouns: member.pronouns,
  };
}

// Common pronoun sets map to their usual symbols (he/him -> Mars, she/her
// -> Venus, they/them -> genderless); anything else is shown as text.
// Matching is case-insensitive and ignores extra spaces.
export function pronounIcon(pronouns?: string): IconDefinition | null {
  const p = (pronouns ?? '').trim().toLowerCase().replace(/\s+/g, '');
  if (p === 'he/him' || p === 'he/they' || p === 'he/him/his') return faMars;
  if (p === 'she/her' || p === 'she/they' || p === 'she/her/hers') return faVenus;
  if (p === 'they/them' || p === 'they/he' || p === 'they/she' || p === 'they/them/theirs') return faGenderless;
  return null;
}

/** Marks a node that is only a proposal, not a saved person yet. Attached
 * to the node's data after layout; the card renders green (proposed
 * add/edit) or red (proposed removal). */
export interface PendingNodeInfo {
  changeId: string;
  type: 'add' | 'edit' | 'delete';
}

/**
 * Renders a person card within the hierarchical family tree.
 * Top/bottom handles connect parents to children; left/right handles connect spouses and siblings.
 */
export const FamilyMemberNode: React.FC<NodeProps> = ({ data, selected }) => {
  const { member } = data as FamilyMemberNodeData;
  const pending = (data as FamilyMemberNodeData & { pending?: PendingNodeInfo }).pending;
  const flags = (data as FamilyMemberNodeData & { flags?: { isParent: boolean; isSpouse: boolean } }).flags;
  const living = isLivingMember(member);
  const pronoun = pronounIcon(member.pronouns);
  const displayName = `${member.firstName ?? ''} ${member.middleName ?? ''} ${member.lastName ?? ''} ${member.suffix ?? ''}`.replace(/\s+/g, ' ').trim();

  const lifespan =
    member.birthDate || member.deathDate
      ? `${member.birthDate ?? '?'} – ${living ? 'Present' : (member.deathDate ?? '?')}`
      : living
        ? 'Living'
        : 'Deceased';

  // A proposed node reads like a regular node, but green when something is
  // being suggested and red when someone is proposed for removal.
  const border = pending
    ? pending.type === 'delete'
      ? '2.5px solid #dc2626'
      : '2.5px solid #16a34a'
    : selected
      ? '2.5px solid #2563eb'
      : living
        ? '2px solid #0f766e'
        : '2px dashed #64748b';
  const background = pending
    ? pending.type === 'delete'
      ? '#fef2f2'
      : '#f0fdf4'
    : living
      ? '#f8fafc'
      : '#f1f5f9';

  return (
    <div
      data-testid={`family-node-${member.id}`}
      style={{
        width: `${NODE_WIDTH}px`,
        minHeight: `${NODE_HEIGHT}px`,
        padding: '10px 12px',
        borderRadius: '8px',
        backgroundColor: background,
        border,
        boxShadow: '0 2px 6px rgba(15, 23, 42, 0.08)',
        color: '#0f172a',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        gap: '3px',
        position: 'relative',
        zIndex: 1,
      }}
    >
      <Handle type="target" position={Position.Top} id="top" />
      <Handle type="target" position={Position.Left} id="left" />
      <Handle type="source" position={Position.Right} id="right" />

      <div
        title={displayName}
        style={{ fontSize: '13.5px', lineHeight: 1.2, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
      >
        {displayName} {!living && <span aria-label="Deceased">†</span>}
      </div>

      <div style={{ fontSize: '11px', color: '#334155' }}>{lifespan}</div>
      {/* The icon row is always rendered at a fixed height, even with no
          icons: a card that grows a row when it is edited would outgrow
          its layout slot and overlap the row below. The icons sit above
          the link lines (the card renders above the edge layer) and never
          wrap onto each other. */}
      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', minHeight: '15px', flexWrap: 'nowrap', overflow: 'hidden', position: 'relative', zIndex: 2, fontSize: '11px', color: '#475569' }}>
        {pronoun
          ? <FontAwesomeIcon icon={pronoun} title={`Pronouns: ${member.pronouns}`} />
          : member.pronouns
            ? <span style={{ fontSize: '11px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{member.pronouns}</span>
            : null}
        {flags?.isSpouse && <FontAwesomeIcon icon={faHeart} title="Married" />}
        {flags?.isParent && <FontAwesomeIcon icon={faChild} title="Parent" />}
      </div>
      {pending && (
        <div style={{ fontSize: '10.5px', fontWeight: 700, color: pending.type === 'delete' ? '#b91c1c' : '#15803d' }}>
          Suggested {pending.type === 'delete' ? 'removal' : pending.type === 'add' ? 'new person' : 'edit'}
        </div>
      )}

      <Handle type="source" position={Position.Bottom} id="bottom" />
    </div>
  );
};

const nodeTypes: NodeTypes = {
  familyMember: FamilyMemberNode,
};

const edgeTypes: EdgeTypes = {
  genealogy: GenealogyEdge,
};

export interface FamilyTreeViewProps {
  /** Optional pre-supplied members array; when omitted, `FamilyTreeView` fetches from the database */
  members?: Member[];
  /** Backend tree id. When given, the tree is always fetched from the database (props are ignored). */
  treeId?: string;
  /** Bump to force a refetch from the database (e.g. after the parent saved a change). */
  refreshToken?: number;
  /** Triggered when a user drags a connection handle between two member nodes */
  onConnectMembers?: (connection: Connection) => void;
  /** Triggered when a user clicks a member node */
  onSelectMember?: (member: Member) => void;
  /** Admin node click: opens the edit form for the person (never the suggestion dialog). */
  onEditMember?: (member: Member) => void;
  /** Admin right-click on empty canvas: opens the add-person form. */
  onPaneAdd?: () => void;
  /** Show the "Suggest a new person" button (collaborator view, not the owner's editor). */
  showSuggestAdd?: boolean;
  /** Show the "Suggest a link" button: collaborators pick two people and propose a relationship between them. */
  showSuggestLink?: boolean;
  /** True when the signed-in caller owns this tree: node clicks hand the person to the editor instead of opening the suggestion dialog, and pending changes get review controls. */
  isOwner?: boolean;
  /** Pending suggestions, when the parent fetched them (owner view). */
  pendingChanges?: PendingChange[];
  /** Owner's decision on a pending suggestion: approve/deny acts now, 'set-aside' parks it in the review overlay. */
  onReviewChange?: (change: PendingChange, decision: 'approve' | 'reject' | 'set-aside') => void;
}

interface EdgeContextMenu {
  x: number;
  y: number;
  edgeId: string;
  label: string;
}

interface ReviewMenu {
  x: number;
  y: number;
  change: PendingChange;
  label: string;
  diff: ChangeDiff;
}

interface PaneMenu {
  x: number;
  y: number;
}

// Right-click on a person card: link them to someone ("make child of",
// "parent of", "spouse of") or open the editor — the fast way to add a
// link without dragging a handle or opening the connect form.
interface NodeContextMenu {
  x: number;
  y: number;
  member: Member;
}

// The node menu's "make … of" choice, waiting for the other person to be
// picked: `anchor` is the right-clicked person, `mode` is what the anchor
// becomes relative to the picked target.
interface LinkTargetPicker {
  x: number;
  y: number;
  anchor: Member;
  mode: 'child' | 'parent' | 'spouse';
}

// Editing a link the admin already made: a single link edits as
// from/kind/to; a couple edge (two parents, one line) edits as its two
// parents plus the child, so the line keeps standing for both links.
interface EditLinkState {
  edgeId: string;
  isCouple: boolean;
  fromId: string;
  toId: string;
  kind: RelationKind;
  secondParentId: string;
}

const inverseKind: Record<RelationKind, RelationKind> = {
  Parent: 'Child',
  Child: 'Parent',
  Spouse: 'Spouse',
};

// Replacing every node object on each refresh makes React Flow re-render
// (and briefly blank) the whole canvas — the flashing after an approve or
// deny. A node or edge that did not move or change keeps its old object,
// so only the cards that actually changed re-render.
function sameNode(a: Node<FamilyMemberNodeData>, b: Node<FamilyMemberNodeData>): boolean {
  return (
    a.id === b.id &&
    a.position.x === b.position.x &&
    a.position.y === b.position.y &&
    JSON.stringify(a.data) === JSON.stringify(b.data)
  );
}

function mergeNodes(prev: Node<FamilyMemberNodeData>[], next: Node<FamilyMemberNodeData>[]): Node<FamilyMemberNodeData>[] {
  if (prev.length === next.length && prev.every((p, i) => sameNode(p, next[i]))) return prev;
  return next.map((n) => prev.find((p) => sameNode(p, n)) ?? n);
}

function sameEdge(a: Edge<GenealogyEdgeData>, b: Edge<GenealogyEdgeData>): boolean {
  return (
    a.id === b.id &&
    a.source === b.source &&
    a.target === b.target &&
    JSON.stringify(a.data) === JSON.stringify(b.data)
  );
}

function mergeEdges(prev: Edge<GenealogyEdgeData>[], next: Edge<GenealogyEdgeData>[]): Edge<GenealogyEdgeData>[] {
  if (prev.length === next.length && prev.every((p, i) => sameEdge(p, next[i]))) return prev;
  return next.map((e) => prev.find((p) => sameEdge(p, e)) ?? e);
}

// The layout step shared by the first load and the silent poll: fold the
// pending suggestions into ghost/overlaid nodes, lay out, and attach the
// pending markers and the saved-only characteristic flags.
async function buildLayout(savedMembers: Member[], changes: PendingChange[]): Promise<{
  nodes: Node<FamilyMemberNodeData>[];
  edges: Edge<GenealogyEdgeData>[];
}> {
  const { members: displayMembers, pendingById } = applyPendingChanges(savedMembers, changes);
  const flagsById = new Map<string, { isParent: boolean; isSpouse: boolean }>();
  for (const m of savedMembers) {
    flagsById.set(m.id, { isParent: false, isSpouse: m.spouseID !== undefined && m.spouseID !== '' });
  }
  for (const m of savedMembers) {
    for (const parentId of [m.parent1ID, m.parent2ID]) {
      if (parentId) {
        const flags = flagsById.get(parentId);
        if (flags) flags.isParent = true;
      }
    }
  }
  const layout = await layoutFamilyTree(displayMembers);
  const nodesWithPending = layout.nodes.map((node) => {
    const pending = pendingById.get(node.id);
    const flags = flagsById.get(node.id);
    if (!pending && !flags) return node;
    return { ...node, data: { ...node.data, ...(pending ? { pending } : {}), ...(flags ? { flags } : {}) } };
  });
  return { nodes: nodesWithPending, edges: layout.edges };
}

function displayNameOf(member: Member): string {
  return `${member.firstName ?? ''} ${member.middleName ?? ''} ${member.lastName ?? ''} ${member.suffix ?? ''}`.replace(/\s+/g, ' ').trim() || `Person ${member.id}`;
}

// Only the fields a suggestion can propose, in schema order. `undefined`
// means "not proposed" — the saved value stays; an empty string means
// "clear this field".
const CHANGE_FIELDS = ['firstName', 'middleName', 'lastName', 'suffix', 'birthDate', 'deathDate', 'spouseID', 'parent1ID', 'parent2ID', 'bio', 'pronouns'] as const;

function changeFieldValues(change: PendingChange): Partial<Member> {
  const values: Partial<Member> = {};
  for (const field of CHANGE_FIELDS) {
    const value = change[field];
    if (value !== undefined) values[field] = value as string;
  }
  return values;
}

// Folds pending changes into the members the layout sees, so a proposal is
// drawn in its slot like a regular node: an 'add' becomes a ghost person
// linked by its proposed parent/spouse ids, an 'edit' overlays its values
// on the saved person, a 'delete' just marks its target. Nothing here is
// saved — the XML only changes when the owner approves.
function applyPendingChanges(members: Member[], changes: PendingChange[]): {
  members: Member[];
  pendingById: Map<string, PendingNodeInfo>;
} {
  const display = [...members];
  const pendingById = new Map<string, PendingNodeInfo>();
  for (const change of changes) {
    if (change.type === 'add') {
      const ghostId = `pending-${change.id}`;
      display.push({ id: ghostId, ...changeFieldValues(change) });
      pendingById.set(ghostId, { changeId: change.id, type: 'add' });
    } else if (change.type === 'edit' && change.personId) {
      const idx = display.findIndex((m) => m.id === change.personId);
      if (idx !== -1) {
        display[idx] = { ...display[idx], ...changeFieldValues(change) };
        pendingById.set(change.personId, { changeId: change.id, type: 'edit' });
      }
    } else if (change.type === 'delete' && change.personId) {
      pendingById.set(change.personId, { changeId: change.id, type: 'delete' });
    }
  }
  return { members: display, pendingById };
}

export const FamilyTreeView: React.FC<FamilyTreeViewProps> = ({
  members: propMembers,
  treeId,
  refreshToken,
  onConnectMembers,
  onSelectMember,
  onEditMember,
  onPaneAdd,
  showSuggestAdd,
  showSuggestLink,
  isOwner,
  pendingChanges,
  onReviewChange,
}) => {
  const [nodes, setNodes, onNodesChange] = useNodesState<Node<FamilyMemberNodeData>>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge<GenealogyEdgeData>>([]);
  const [error, setError] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState<number>(0);
  const [selectedPerson, setSelectedPerson] = useState<SuggestionPerson | null>(null);
  const [suggestAddOpen, setSuggestAddOpen] = useState(false);
  const [treeLink, setTreeLink] = useState<string | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);
  const [contextMenu, setContextMenu] = useState<EdgeContextMenu | null>(null);
  const [nodeMenu, setNodeMenu] = useState<NodeContextMenu | null>(null);
  const [targetPicker, setTargetPicker] = useState<LinkTargetPicker | null>(null);
  const [editLink, setEditLink] = useState<EditLinkState | null>(null);
  const [editError, setEditError] = useState('');
  const [reviewMenu, setReviewMenu] = useState<ReviewMenu | null>(null);
  const [paneMenu, setPaneMenu] = useState<PaneMenu | null>(null);
  // Suggestions live here, not only in the parent's props: the poll below
  // refreshes them every few seconds, so a collaborator's new suggestion
  // appears on the owner's tree without a reload.
  const [livePendingChanges, setLivePendingChanges] = useState<PendingChange[]>(pendingChanges ?? []);
  // Saved members from the last load (ghosts excluded) — the link
  // suggestion and the change diffs resolve names against these.
  const [loadedMembers, setLoadedMembers] = useState<Member[]>([]);
  // Only the very first load shows the "Loading…" screen. Later refreshes
  // (a poll tick, an approve/deny) merge into the live canvas instead of
  // unmounting it — that remount was the flashing.
  const [hasLoaded, setHasLoaded] = useState(false);
  // Collaborator link suggestion: pick two people, then a relationship.
  const [linkMode, setLinkMode] = useState(false);
  const [linkFrom, setLinkFrom] = useState<Member | null>(null);
  const [linkKind, setLinkKind] = useState<RelationKind | ''>('');
  const [linkTarget, setLinkTarget] = useState<Member | null>(null);
  const [linkMessage, setLinkMessage] = useState('');
  const [linkSubmitting, setLinkSubmitting] = useState(false);
  const pollingRef = useRef(false);

  // Keep the live list in step with the parent's props (an approve/deny
  // in the editor re-reads them), but only when the content actually
  // changed — a new array identity every poll tick must not re-trigger
  // the load effect below.
  useEffect(() => {
    setLivePendingChanges((prev) =>
      JSON.stringify(prev) === JSON.stringify(pendingChanges ?? []) ? prev : (pendingChanges ?? []),
    );
  }, [pendingChanges]);

  // Tracks which input snapshot has finished laying out so `loading` can be derived without
  // calling `setState` synchronously inside `useEffect`.
  const datasetVersion = useMemo(
    () => ({ propMembers, retryToken, treeId, refreshToken, livePendingChanges }),
    [propMembers, retryToken, treeId, refreshToken, livePendingChanges]
  );
  const [settledVersion, setSettledVersion] = useState<typeof datasetVersion | null>(null);
  const loading = !hasLoaded && settledVersion !== datasetVersion;

  useEffect(() => {
    let cancelled = false;

    const loadAndLayout = async () => {
      try {
        // A treeId means the database is the source of truth: always fetch it.
        // Props are only a fallback for callers without a tree (tests, previews).
        const dataset =
          treeId !== undefined
            ? await fetchFamilyDatabaseData(treeId)
            : propMembers !== undefined
              ? { members: propMembers }
              : await fetchFamilyDatabaseData();

        // Lines are drawn from the person ID links; nodes come out of the
        // layout locked in their slots (see nodesDraggable below). Pending
        // suggestions ride along as ghost/overlaid nodes (see
        // applyPendingChanges) so the owner reviews them in place.
        const layout = await buildLayout(dataset.members, livePendingChanges);

        if (!cancelled) {
          setNodes((prev) => mergeNodes(prev, layout.nodes));
          setEdges((prev) => mergeEdges(prev, layout.edges));
          setLoadedMembers(dataset.members);
          setError(null);
          setHasLoaded(true);
          setSettledVersion(datasetVersion);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load family tree from database.');
          setSettledVersion(datasetVersion);
        }
      }
    };

    void loadAndLayout();

    return () => {
      cancelled = true;
    };
  }, [datasetVersion, propMembers, setEdges, setNodes, treeId]);

  // Realtime suggestions: every few seconds, re-read the tree and its
  // pending changes and merge them into the live canvas. A poll failure is
  // silent (the next tick retries) — it must never blank the tree or show
  // an error over a canvas that is already up.
  useEffect(() => {
    if (!treeId) return () => {};
    const tick = async () => {
      if (pollingRef.current) return;
      pollingRef.current = true;
      try {
        const [dataset, changes] = await Promise.all([
          fetchFamilyDatabaseData(treeId),
          fetchPendingChanges(treeId),
        ]);
        const layout = await buildLayout(dataset.members, changes);
        setNodes((prev) => mergeNodes(prev, layout.nodes));
        setEdges((prev) => mergeEdges(prev, layout.edges));
        setLoadedMembers(dataset.members);
        setLivePendingChanges((prev) =>
          JSON.stringify(prev) === JSON.stringify(changes) ? prev : changes,
        );
      } catch {
        // Next tick retries.
      } finally {
        pollingRef.current = false;
      }
    };
    const interval = window.setInterval(() => void tick(), 5000);
    return () => window.clearInterval(interval);
  }, [treeId, setEdges, setNodes]);

  // The stored links one drawn edge stands for: one, or two when the
  // edge is a couple line (both parents' links to the same child).
  function edgeLinks(edge: Edge): Relationship[] {
    const relationship = (edge.data as GenealogyEdgeData | undefined)?.relationship;
    if (!relationship) return [];
    const secondParentId = (edge.data as GenealogyEdgeData | undefined)?.secondParentId;
    if (!secondParentId) return [relationship];
    return [
      relationship,
      { id: `rel-${secondParentId}-${relationship.toId}-Parent`, fromId: secondParentId, toId: relationship.toId, kind: 'Parent', type: 'Parent' },
    ];
  }

  // Every stored link currently drawn, for the duplicate check.
  function allLinks(excludeEdgeId?: string): Relationship[] {
    return edges.filter((e) => e.id !== excludeEdgeId).flatMap(edgeLinks);
  }

  function linkExists(fromId: string, toId: string, kind: RelationKind, excludeEdgeId?: string): boolean {
    return allLinks(excludeEdgeId).some(
      (r) =>
        (r.fromId === fromId && r.toId === toId && r.kind === kind) ||
        (r.fromId === toId && r.toId === fromId && r.kind === inverseKind[kind]),
    );
  }

  function edgeLabel(edge: Edge): string {
    const relationship = (edge.data as GenealogyEdgeData | undefined)?.relationship;
    if (!relationship) return 'Relationship';
    const nameOf = (id: string) => {
      const m = nodes.find((n) => n.data.member.id === id)?.data.member;
      return m ? displayNameOf(m) : id;
    };
    const secondParentId = (edge.data as GenealogyEdgeData | undefined)?.secondParentId;
    if (secondParentId) {
      return `Parent: ${nameOf(relationship.fromId)} & ${nameOf(secondParentId)} → ${nameOf(relationship.toId)}`;
    }
    return `${relationship.kind}: ${nameOf(relationship.fromId)} → ${nameOf(relationship.toId)}`;
  }

  // The edge badge's right-click dispatches a window event (see
  // GenealogyEdge); without a listener here, right-clicking a badge did
  // nothing. Open the same menu the edge line opens.
  useEffect(() => {
    const handleBadgeContextMenu = (event: Event) => {
      const detail = (event as CustomEvent<{ edgeId: string; clientX: number; clientY: number }>).detail;
      const edge = edges.find((e) => e.id === detail.edgeId);
      if (!edge) return;
      setContextMenu({ x: detail.clientX, y: detail.clientY, edgeId: edge.id, label: edgeLabel(edge) });
    };
    window.addEventListener('ohana:edge-context-menu', handleBadgeContextMenu);
    return () => window.removeEventListener('ohana:edge-context-menu', handleBadgeContextMenu);
  }, [edges, nodes]);

  // Extract distinct relationship categories present in the active tree for the legend
  const activeCategories = useMemo(() => {
    const present = new Set<GenealogyEdgeData['category']>();
    for (const edge of edges) {
      if (edge.data?.category) {
        present.add(edge.data.category);
      }
    }
    return Array.from(present);
  }, [edges]);

  function handleConnect(connection: Connection) {
    onConnectMembers?.(connection);
  }

  function handleCreateLink() {
    if (!treeId) return;
    const link = `${window.location.origin}${import.meta.env.BASE_URL}tree/${treeId}`;
    setTreeLink(link);
    if (navigator.clipboard) {
      void navigator.clipboard.writeText(link).then(
        () => setLinkCopied(true),
        () => setLinkCopied(false),
      );
    }
  }

  function handleEdgeContextMenu(event: React.MouseEvent, edge: Edge) {
    event.preventDefault();
    setContextMenu({ x: event.clientX, y: event.clientY, edgeId: edge.id, label: edgeLabel(edge) });
  }

  async function handleDeleteRelationship() {
    if (!contextMenu) return;
    const edge = edges.find((e) => e.id === contextMenu.edgeId);
    const links = edge ? edgeLinks(edge) : [];
    setContextMenu(null);
    if (links.length === 0) return;
    try {
      // A couple line stands for both parents' links: deleting it
      // removes the child from both parents, or it would leave a hidden
      // link behind with no line to delete it by.
      for (const link of links) {
        await deleteRelationshipFromDatabase(
          { fromId: link.fromId, toId: link.toId, kind: link.kind },
          treeId,
        );
      }
      setRetryToken((count) => count + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete the relationship.');
    }
  }

  function openEditLink() {
    if (!contextMenu) return;
    const edge = edges.find((e) => e.id === contextMenu.edgeId);
    const relationship = (edge?.data as GenealogyEdgeData | undefined)?.relationship;
    setContextMenu(null);
    if (!edge || !relationship) return;
    const secondParentId = (edge.data as GenealogyEdgeData | undefined)?.secondParentId;
    setEditError('');
    setEditLink(
      secondParentId
        ? { edgeId: edge.id, isCouple: true, fromId: relationship.fromId, toId: relationship.toId, kind: 'Parent', secondParentId }
        : { edgeId: edge.id, isCouple: false, fromId: relationship.fromId, toId: relationship.toId, kind: relationship.kind, secondParentId: '' },
    );
  }

  // An edit is delete-then-add: there is no update endpoint for a link,
  // and a stored link is just the ID field on a person. The duplicate
  // and parent-slot checks run first, so a rejected save never leaves
  // the old link deleted with nothing in its place.
  async function handleSaveEditLink() {
    if (!treeId || !editLink) return;
    const oldEdge = edges.find((e) => e.id === editLink.edgeId);
    const oldLinks = oldEdge ? edgeLinks(oldEdge) : [];
    const newLinks: Relationship[] = editLink.isCouple
      ? [
          { id: '', fromId: editLink.fromId, toId: editLink.toId, kind: 'Parent', type: 'Parent' },
          ...(editLink.secondParentId
            ? [{ id: '', fromId: editLink.secondParentId, toId: editLink.toId, kind: 'Parent', type: 'Parent' } as Relationship]
            : []),
        ]
      : [{ id: '', fromId: editLink.fromId, toId: editLink.toId, kind: editLink.kind, type: editLink.kind }];
    if (!editLink.fromId || !editLink.toId || editLink.fromId === editLink.toId) {
      setEditError('Pick two different people for the relationship.');
      return;
    }
    if (editLink.isCouple && editLink.secondParentId === editLink.fromId) {
      setEditError('Pick two different parents.');
      return;
    }
    const same = (a: Relationship, b: Relationship) => a.fromId === b.fromId && a.toId === b.toId && a.kind === b.kind;
    if (oldLinks.length === newLinks.length && oldLinks.every((o) => newLinks.some((n) => same(o, n)))) {
      setEditLink(null);
      return;
    }
    for (const link of newLinks) {
      if (linkExists(link.fromId, link.toId, link.kind, editLink.edgeId)) {
        setEditError('That relationship already exists.');
        return;
      }
      // The server refuses a third parent after the delete, so check
      // the slots now: both taken by parents this edit is not removing.
      if (link.kind === 'Parent') {
        const child = loadedMembers.find((m) => m.id === link.toId);
        const taken = [child?.parent1ID, child?.parent2ID].filter(
          (id) => id && id !== link.fromId && !oldLinks.some((o) => o.kind === 'Parent' && o.toId === link.toId && o.fromId === id),
        );
        if (taken.length >= 2) {
          setEditError(`${child ? displayNameOf(child) : `Person ${link.toId}`} already has two parents.`);
          return;
        }
      }
    }
    try {
      for (const link of oldLinks) {
        await deleteRelationshipFromDatabase({ fromId: link.fromId, toId: link.toId, kind: link.kind }, treeId);
      }
      for (const link of newLinks) {
        await addRelationshipToTree(treeId, { fromId: link.fromId, toId: link.toId, kind: link.kind });
      }
      setEditLink(null);
      setRetryToken((count) => count + 1);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Could not save the relationship.');
    }
  }

  // A collaborator never deletes a relationship directly: removing a link
  // goes to the owner as a suggestion (an 'edit' change clearing the ID
  // field the link lives on), exactly like suggesting a new link.
  async function handleSuggestDeleteRelationship() {
    if (!contextMenu || !treeId) return;
    const edge = edges.find((e) => e.id === contextMenu.edgeId);
    const links = edge ? edgeLinks(edge) : [];
    setContextMenu(null);
    if (links.length === 0) return;
    try {
      for (const link of links) {
        await submitDeleteLinkSuggestion(treeId, link.fromId, link.toId, link.kind, loadedMembers);
      }
      setLinkMessage('Link removal suggested for admin review.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not suggest removing the relationship.');
    }
  }

  function handleNodeContextMenu(event: React.MouseEvent, node: Node<FamilyMemberNodeData>) {
    event.preventDefault();
    const pending = (node.data as FamilyMemberNodeData & { pending?: PendingNodeInfo }).pending;
    if (pending) return; // A proposed person is not saved yet — nothing to link.
    setContextMenu(null);
    setReviewMenu(null);
    setPaneMenu(null);
    setNodeMenu({ x: event.clientX, y: event.clientY, member: node.data.member });
  }

  // The node menu's "make … of" choice, waiting for the other person to
  // be picked: the anchor is the right-clicked person, the mode is what
  // the anchor becomes relative to the picked target.
  function handlePickLinkTarget(target: Member) {
    if (!treeId || !targetPicker) return;
    const anchor = targetPicker.anchor;
    const link: Relationship =
      targetPicker.mode === 'child'
        ? { id: '', fromId: target.id, toId: anchor.id, kind: 'Parent', type: 'Parent' }
        : targetPicker.mode === 'parent'
          ? { id: '', fromId: anchor.id, toId: target.id, kind: 'Parent', type: 'Parent' }
          : { id: '', fromId: anchor.id, toId: target.id, kind: 'Spouse', type: 'Spouse' };
    setTargetPicker(null);
    if (linkExists(link.fromId, link.toId, link.kind)) {
      setLinkMessage('That relationship already exists.');
      return;
    }
    void (async () => {
      try {
        if (isOwner) {
          await addRelationshipToTree(treeId, { fromId: link.fromId, toId: link.toId, kind: link.kind });
          setLinkMessage(`Connected ${displayNameOf(anchor)} and ${displayNameOf(target)}.`);
        } else {
          await submitLinkSuggestion(treeId, link.fromId, link.toId, link.kind, loadedMembers);
          setLinkMessage('Link suggestion submitted for admin review.');
        }
        setRetryToken((count) => count + 1);
      } catch (err) {
        setLinkMessage(err instanceof Error ? err.message : 'Could not save the relationship.');
      }
    })();
  }

  // Collaborator link suggestion: two picked people plus a kind becomes one
  // 'edit' suggestion on the person whose ID field the link lives on (a
  // parent link sets the child's parent1ID/parent2ID, a spouse link sets
  // spouseID) — the review menu then shows it as a from → to change.
  async function handleSubmitLinkSuggestion() {
    if (!treeId || !linkFrom || !linkTarget || !linkKind) return;
    setLinkSubmitting(true);
    setLinkMessage('');
    try {
      await submitLinkSuggestion(treeId, linkFrom.id, linkTarget.id, linkKind, loadedMembers);
      setLinkMessage('Link suggestion submitted for admin review.');
      setLinkMode(false);
      setLinkFrom(null);
      setLinkTarget(null);
      setLinkKind('');
    } catch (err) {
      setLinkMessage(err instanceof Error ? err.message : 'Could not submit the link suggestion.');
    } finally {
      setLinkSubmitting(false);
    }
  }

  function handlePaneContextMenu(event: React.MouseEvent) {
    event.preventDefault();
    setContextMenu(null);
    setReviewMenu(null);
    setNodeMenu(null);
    setPaneMenu({ x: event.clientX, y: event.clientY });
  }

  if (loading) {
    return (
      <div role="status" data-testid="family-tree-loading" style={{ padding: '24px' }}>
        Loading family tree from database...
      </div>
    );
  }

  if (error) {
    return (
      <div role="alert" data-testid="family-tree-error" style={{ padding: '24px', color: '#b91c1c' }}>
        <p>{error}</p>
        <button type="button" onClick={() => setRetryToken((count) => count + 1)}>
          Retry
        </button>
      </div>
    );
  }

  return (
    <div style={{ width: '100%' }}>
      {/* The tree looks different depending on who is looking at it. The
          admin's view edits the tree directly; a collaborator's view only
          ever suggests — every change they make waits for the owner to
          review it. The banner says which side of that line you are on. */}
      <div
        role="note"
        data-testid={isOwner ? 'admin-view-banner' : 'collaborator-view-banner'}
        style={{
          marginBottom: 12,
          padding: '10px 14px',
          borderRadius: 8,
          fontSize: 13,
          backgroundColor: isOwner ? '#f0fdf4' : '#eff6ff',
          border: `1px solid ${isOwner ? '#bbf7d0' : '#bfdbfe'}`,
          color: isOwner ? '#166534' : '#1e40af',
        }}
      >
        {isOwner
          ? 'Admin view — changes you make here apply immediately.'
          : 'Collaborator view — your changes are suggestions for the tree’s owner to review.'}
      </div>
      <div style={{ marginBottom: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          {showSuggestAdd && treeId && (
            <button
              type="button"
              onClick={() => setSuggestAddOpen(true)}
              title="Suggest a person to add to this tree"
              style={{
                padding: '9px 18px',
                backgroundColor: '#0f766e',
                border: '1px solid #0f766e',
                borderRadius: 8,
                color: '#ffffff',
                fontSize: 14,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Suggest a new person
            </button>
          )}
          {showSuggestLink && treeId && (
            <button
              type="button"
              onClick={() => {
                setLinkMode((v) => !v);
                setLinkFrom(null);
                setLinkTarget(null);
                setLinkKind('');
                setLinkMessage('');
              }}
              title="Suggest a relationship between two people"
              style={{
                padding: '9px 18px',
                backgroundColor: linkMode ? '#0f766e' : '#ffffff',
                border: '1px solid #0f766e',
                borderRadius: 8,
                color: linkMode ? '#ffffff' : '#0f766e',
                fontSize: 14,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {linkMode ? 'Cancel link suggestion' : 'Suggest a link'}
            </button>
          )}
          <button
            type="button"
            onClick={handleCreateLink}
            disabled={!treeId}
            title={treeId ? 'Copy a share link for this tree' : 'Save the tree first to share it'}
            style={{
              padding: '9px 18px',
              backgroundColor: '#ffffff',
              border: '1px solid #cbd5e1',
              borderRadius: 8,
              color: '#334155',
              fontSize: 14,
              fontWeight: 600,
              cursor: treeId ? 'pointer' : 'not-allowed',
            }}
          >
            {linkCopied ? 'Copied!' : 'Create Link'}
          </button>
        </div>

        {linkMode && (
          <div style={{ marginTop: 10, fontSize: 13, color: '#0f766e', fontWeight: 600 }}>
            {!linkFrom
              ? 'Link suggestion: click the first person.'
              : !linkTarget
                ? `Link suggestion: ${displayNameOf(linkFrom)} selected — now click the second person.`
                : 'Link suggestion: pick the relationship below.'}
          </div>
        )}
        {linkMessage && (
          <div style={{ marginTop: 10, fontSize: 13, color: '#334155' }}>{linkMessage}</div>
        )}
        {linkMode && linkFrom && linkTarget && (
          <div style={{ marginTop: 10, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ fontSize: 13 }}>
              {displayNameOf(linkFrom)} is the
            </span>
            <select
              value={linkKind}
              onChange={(e) => setLinkKind(e.target.value as RelationKind | '')}
              style={{ padding: '7px 10px', border: '1px solid #cbd5e1', borderRadius: 8, fontSize: 13 }}
            >
              <option value="">Select relationship</option>
              <option value="Parent">Parent</option>
              <option value="Child">Child</option>
              <option value="Spouse">Spouse</option>
            </select>
            <span style={{ fontSize: 13 }}>of {displayNameOf(linkTarget)}</span>
            <button
              type="button"
              disabled={!linkKind || linkSubmitting}
              onClick={() => void handleSubmitLinkSuggestion()}
              style={{
                padding: '7px 14px',
                backgroundColor: '#0f766e',
                border: '1px solid #0f766e',
                borderRadius: 8,
                color: '#ffffff',
                fontSize: 13,
                fontWeight: 600,
                cursor: linkKind && !linkSubmitting ? 'pointer' : 'not-allowed',
              }}
            >
              {linkSubmitting ? 'Submitting…' : 'Submit link suggestion'}
            </button>
          </div>
        )}

        {treeLink && (
          <div style={{ marginTop: 10 }}>
            <input
              type="text"
              value={treeLink}
              readOnly
              onClick={(event) => event.currentTarget.select()}
              style={{
                width: '100%',
                padding: 10,
                border: '1px solid #cbd5e1',
                borderRadius: 8,
                fontSize: 13,
              }}
            />

            <small style={{ color: '#64748b' }}>
              {linkCopied
                ? 'Link copied to clipboard!'
                : 'Select and copy the link above.'}
            </small>
          </div>
        )}
      </div>

      <div style={{ width: '100%', height: 'calc(100vh - 220px)', minHeight: 600, border: '1px solid #e2e8f0', borderRadius: 12, overflow: 'hidden', position: 'relative', backgroundColor: '#000000' }}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={handleConnect}
          onEdgeContextMenu={handleEdgeContextMenu}
          onNodeContextMenu={handleNodeContextMenu}
          onPaneClick={() => { setContextMenu(null); setReviewMenu(null); setPaneMenu(null); setNodeMenu(null); }}
          onPaneContextMenu={handlePaneContextMenu}
          onNodeClick={(event, node) => {
            const pending = (node.data as FamilyMemberNodeData & { pending?: PendingNodeInfo }).pending;
            if (pending) {
              // A proposed node opens the review menu with the from → to
              // diff — for the owner with Approve/Deny, for everyone else
              // read-only. Never the editor, never the suggestion dialog.
              const change = livePendingChanges.find((c) => c.id === pending.changeId);
              if (change) {
                const diff = describeChangeDiff(change, loadedMembers);
                setReviewMenu({ x: event.clientX, y: event.clientY, change, label: diff.title, diff });
              }
              return;
            }
            if (linkMode) {
              // Collaborator link suggestion: first click picks the first
              // person, the second click picks the other end of the link.
              const member = node.data.member;
              if (!linkFrom) {
                setLinkFrom(member);
              } else if (member.id !== linkFrom.id) {
                setLinkTarget(member);
              }
              return;
            }
            // An administrator's click opens the edit form for that
            // person — never the collaborator suggestion box. (Dragging a
            // handle still pre-fills a relation; see onConnect above.)
            if (isOwner) {
              if (onEditMember) onEditMember(node.data.member);
              else onSelectMember?.(node.data.member);
              return;
            }
            setSelectedPerson(toSuggestionPerson(node.data.member));
            onSelectMember?.(node.data.member);
          }}
          connectionMode={ConnectionMode.Loose}
          // Nodes are locked into their layout slots; dragging a handle
          // still connects two people (see onConnect above).
          nodesDraggable={false}
          style={{ backgroundColor: '#000000' }}
          fitView
          fitViewOptions={{ padding: 0.2 }}
        >
          <Controls />
          <MiniMap
            zoomable
            pannable
            bgColor="#0f172a"
            maskColor="rgba(0, 0, 0, 0.65)"
            nodeColor={(node) => {
              const pending = (node.data as FamilyMemberNodeData & { pending?: PendingNodeInfo }).pending;
              if (pending) return pending.type === 'delete' ? '#dc2626' : '#16a34a';
              return isLivingMember(node.data.member) ? '#0f766e' : '#64748b';
            }}
          />
          <GenealogyLegend activeCategories={activeCategories} />
        </ReactFlow>

        {contextMenu && (
          <div
            role="menu"
            data-testid="relation-context-menu"
            style={{
              position: 'fixed',
              left: contextMenu.x,
              top: contextMenu.y,
              zIndex: 10,
              backgroundColor: '#ffffff',
              border: '1px solid #cbd5e1',
              borderRadius: 8,
              boxShadow: '0 4px 14px rgba(15, 23, 42, 0.15)',
              padding: 6,
              minWidth: 220,
            }}
          >
            <div style={{ fontSize: 12, color: '#475569', padding: '4px 8px' }}>
              {contextMenu.label}
            </div>
            {isOwner && (
              <button
                type="button"
                data-testid="edit-relation-button"
                onClick={() => openEditLink()}
                style={{
                  display: 'block',
                  width: '100%',
                  textAlign: 'left',
                  background: 'none',
                  border: 'none',
                  padding: '8px',
                  fontSize: 13,
                  color: '#0f172a',
                  fontWeight: 600,
                  cursor: 'pointer',
                  borderRadius: 6,
                }}
              >
                Edit relationship
              </button>
            )}
            <button
              type="button"
              data-testid={isOwner ? 'delete-relation-button' : 'suggest-delete-relation-button'}
              onClick={() => void (isOwner ? handleDeleteRelationship() : handleSuggestDeleteRelationship())}
              style={{
                display: 'block',
                width: '100%',
                textAlign: 'left',
                background: 'none',
                border: 'none',
                padding: '8px',
                fontSize: 13,
                color: '#b91c1c',
                cursor: 'pointer',
                borderRadius: 6,
              }}
            >
              {isOwner ? 'Delete relationship' : 'Suggest removing this relationship'}
            </button>
          </div>
        )}

        {nodeMenu && (
          <div
            role="menu"
            data-testid="node-context-menu"
            style={{
              position: 'fixed',
              left: nodeMenu.x,
              top: nodeMenu.y,
              zIndex: 10,
              backgroundColor: '#ffffff',
              border: '1px solid #cbd5e1',
              borderRadius: 8,
              boxShadow: '0 4px 14px rgba(15, 23, 42, 0.15)',
              padding: 6,
              minWidth: 220,
            }}
          >
            <div style={{ fontSize: 12, color: '#475569', padding: '4px 8px' }}>
              {displayNameOf(nodeMenu.member)}
            </div>
            {(['child', 'parent', 'spouse'] as const).map((mode) => {
              const label = isOwner
                ? mode === 'child' ? 'Make child of…' : mode === 'parent' ? 'Make parent of…' : 'Make spouse of…'
                : mode === 'child' ? 'Suggest as child of…' : mode === 'parent' ? 'Suggest as parent of…' : 'Suggest as spouse of…';
              return (
                <button
                  key={mode}
                  type="button"
                  data-testid={`node-make-${mode}-button`}
                  onClick={() => {
                    setNodeMenu(null);
                    setTargetPicker({ x: nodeMenu.x, y: nodeMenu.y, anchor: nodeMenu.member, mode });
                  }}
                  style={{
                    display: 'block',
                    width: '100%',
                    textAlign: 'left',
                    background: 'none',
                    border: 'none',
                    padding: '8px',
                    fontSize: 13,
                    color: '#0f172a',
                    cursor: 'pointer',
                    borderRadius: 6,
                  }}
                >
                  {label}
                </button>
              );
            })}
            {isOwner && (
              <button
                type="button"
                data-testid="node-edit-person-button"
                onClick={() => {
                  const member = nodeMenu.member;
                  setNodeMenu(null);
                  if (onEditMember) onEditMember(member);
                  else onSelectMember?.(member);
                }}
                style={{
                  display: 'block',
                  width: '100%',
                  textAlign: 'left',
                  background: 'none',
                  border: 'none',
                  padding: '8px',
                  fontSize: 13,
                  color: '#0f172a',
                  cursor: 'pointer',
                  borderRadius: 6,
                }}
              >
                Edit person
              </button>
            )}
          </div>
        )}

        {targetPicker && (
          <div
            role="menu"
            data-testid="link-target-picker"
            style={{
              position: 'fixed',
              left: targetPicker.x,
              top: targetPicker.y,
              zIndex: 10,
              backgroundColor: '#ffffff',
              border: '1px solid #cbd5e1',
              borderRadius: 8,
              boxShadow: '0 4px 14px rgba(15, 23, 42, 0.15)',
              padding: 6,
              minWidth: 240,
              maxHeight: 320,
              overflowY: 'auto',
            }}
          >
            <div style={{ fontSize: 12, color: '#475569', padding: '4px 8px' }}>
              {displayNameOf(targetPicker.anchor)} is the{' '}
              {targetPicker.mode === 'child' ? 'child' : targetPicker.mode === 'parent' ? 'parent' : 'spouse'}{' '}
              of…
            </div>
            {loadedMembers
              .filter((m) => m.id !== targetPicker.anchor.id)
              .map((member) => {
                const link: Relationship =
                  targetPicker.mode === 'child'
                    ? { id: '', fromId: member.id, toId: targetPicker.anchor.id, kind: 'Parent', type: 'Parent' }
                    : targetPicker.mode === 'parent'
                      ? { id: '', fromId: targetPicker.anchor.id, toId: member.id, kind: 'Parent', type: 'Parent' }
                      : { id: '', fromId: targetPicker.anchor.id, toId: member.id, kind: 'Spouse', type: 'Spouse' };
                const exists = linkExists(link.fromId, link.toId, link.kind);
                return (
                  <button
                    key={member.id}
                    type="button"
                    disabled={exists}
                    onClick={() => handlePickLinkTarget(member)}
                    style={{
                      display: 'block',
                      width: '100%',
                      textAlign: 'left',
                      background: 'none',
                      border: 'none',
                      padding: '8px',
                      fontSize: 13,
                      color: exists ? '#94a3b8' : '#0f172a',
                      cursor: exists ? 'not-allowed' : 'pointer',
                      borderRadius: 6,
                    }}
                  >
                    {displayNameOf(member)}{exists ? ' (already linked)' : ''}
                  </button>
                );
              })}
            <button
              type="button"
              onClick={() => setTargetPicker(null)}
              style={{
                display: 'block',
                width: '100%',
                textAlign: 'left',
                background: 'none',
                border: 'none',
                padding: '8px',
                fontSize: 13,
                color: '#64748b',
                cursor: 'pointer',
                borderRadius: 6,
              }}
            >
              Cancel
            </button>
          </div>
        )}

        {reviewMenu && (
          <div
            role="menu"
            data-testid="suggestion-review-menu"
            style={{
              position: 'fixed',
              left: reviewMenu.x,
              top: reviewMenu.y,
              zIndex: 10,
              backgroundColor: '#ffffff',
              border: '1px solid #cbd5e1',
              borderRadius: 8,
              boxShadow: '0 4px 14px rgba(15, 23, 42, 0.15)',
              padding: 6,
              minWidth: 260,
              maxWidth: 340,
            }}
          >
            <div style={{ fontSize: 13, fontWeight: 700, color: '#0f172a', padding: '4px 8px' }}>
              {reviewMenu.label}
            </div>
            {/* What is changing, from what to what — the same diff the
                set-aside overlay shows. */}
            {reviewMenu.diff.rows.length > 0 && (
              <div style={{ padding: '2px 8px 6px', display: 'flex', flexDirection: 'column', gap: 2 }}>
                {reviewMenu.diff.rows.map((row) => (
                  <div key={row.label} style={{ fontSize: 12, color: '#334155' }}>
                    <span style={{ color: '#64748b' }}>{row.label}: </span>
                    <span>{row.from}</span>
                    <span style={{ color: '#64748b' }}> → </span>
                    <span style={{ fontWeight: 600 }}>{row.to}</span>
                  </div>
                ))}
              </div>
            )}
            {onReviewChange ? (
              <>
                <button
                  type="button"
                  data-testid="approve-suggestion-button"
                  onClick={() => { onReviewChange?.(reviewMenu.change, 'approve'); setReviewMenu(null); }}
                  style={{
                    display: 'block',
                    width: '100%',
                    textAlign: 'left',
                    background: 'none',
                    border: 'none',
                    padding: '8px',
                    fontSize: 13,
                    color: '#15803d',
                    fontWeight: 600,
                    cursor: 'pointer',
                    borderRadius: 6,
                  }}
                >
                  Approve
                </button>
                <button
                  type="button"
                  data-testid="deny-suggestion-button"
                  onClick={() => { onReviewChange?.(reviewMenu.change, 'reject'); setReviewMenu(null); }}
                  style={{
                    display: 'block',
                    width: '100%',
                    textAlign: 'left',
                    background: 'none',
                    border: 'none',
                    padding: '8px',
                    fontSize: 13,
                    color: '#b91c1c',
                    fontWeight: 600,
                    cursor: 'pointer',
                    borderRadius: 6,
                  }}
                >
                  Deny
                </button>
                <button
                  type="button"
                  data-testid="set-aside-suggestion-button"
                  onClick={() => { onReviewChange?.(reviewMenu.change, 'set-aside'); setReviewMenu(null); }}
                  style={{
                    display: 'block',
                    width: '100%',
                    textAlign: 'left',
                    background: 'none',
                    border: 'none',
                    padding: '8px',
                    fontSize: 13,
                    color: '#334155',
                    cursor: 'pointer',
                    borderRadius: 6,
                  }}
                >
                  Set aside for later
                </button>
              </>
            ) : (
              <div style={{ fontSize: 12, color: '#64748b', padding: '4px 8px' }}>
                Waiting for the tree administrator to review.
              </div>
            )}
          </div>
        )}

        {paneMenu && (
          <div
            role="menu"
            data-testid="pane-context-menu"
            style={{
              position: 'fixed',
              left: paneMenu.x,
              top: paneMenu.y,
              zIndex: 10,
              backgroundColor: '#ffffff',
              border: '1px solid #cbd5e1',
              borderRadius: 8,
              boxShadow: '0 4px 14px rgba(15, 23, 42, 0.15)',
              padding: 6,
              minWidth: 200,
            }}
          >
            <button
              type="button"
              data-testid="pane-add-person-button"
              onClick={() => {
                setPaneMenu(null);
                if (isOwner) onPaneAdd?.();
                else setSuggestAddOpen(true);
              }}
              style={{
                display: 'block',
                width: '100%',
                textAlign: 'left',
                background: 'none',
                border: 'none',
                padding: '8px',
                fontSize: 13,
                color: '#0f172a',
                fontWeight: 600,
                cursor: 'pointer',
                borderRadius: 6,
              }}
            >
              {isOwner ? 'Add a person here' : 'Suggest a person here'}
            </button>
          </div>
        )}
      </div>

      {/* The suggestion dialog is a fixed overlay — it lives outside the
          overflow-hidden tree container, or it renders clipped inside it. */}
      {editLink && (
        <div
          role="dialog"
          aria-label="Edit relationship"
          data-testid="edit-link-dialog"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 20,
            backgroundColor: 'rgba(15, 23, 42, 0.35)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
          onClick={() => setEditLink(null)}
        >
          <div
            style={{
              backgroundColor: '#ffffff',
              borderRadius: 12,
              boxShadow: '0 8px 30px rgba(15, 23, 42, 0.25)',
              padding: 16,
              minWidth: 320,
              maxWidth: '90vw',
            }}
            onClick={(event) => event.stopPropagation()}
          >
            <div style={{ fontSize: 15, fontWeight: 700, color: '#0f172a', marginBottom: 4 }}>
              Edit relationship
            </div>
            {editLink.isCouple && (
              <div style={{ fontSize: 12, color: '#64748b', marginBottom: 8 }}>
                This line is the couple&apos;s shared link to their child — changing a parent here changes both links.
              </div>
            )}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 8 }}>
              {editLink.isCouple ? (
                <>
                  <label style={{ fontSize: 13, color: '#334155', display: 'flex', flexDirection: 'column', gap: 4 }}>
                    Parent 1
                    <select
                      value={editLink.fromId}
                      onChange={(e) => setEditLink({ ...editLink, fromId: e.target.value })}
                      style={{ padding: '7px 10px', border: '1px solid #cbd5e1', borderRadius: 8, fontSize: 13 }}
                    >
                      {loadedMembers.map((m) => (
                        <option key={m.id} value={m.id}>{displayNameOf(m)}</option>
                      ))}
                    </select>
                  </label>
                  <label style={{ fontSize: 13, color: '#334155', display: 'flex', flexDirection: 'column', gap: 4 }}>
                    Parent 2
                    <select
                      value={editLink.secondParentId}
                      onChange={(e) => setEditLink({ ...editLink, secondParentId: e.target.value })}
                      style={{ padding: '7px 10px', border: '1px solid #cbd5e1', borderRadius: 8, fontSize: 13 }}
                    >
                      <option value="">(no second parent)</option>
                      {loadedMembers.map((m) => (
                        <option key={m.id} value={m.id}>{displayNameOf(m)}</option>
                      ))}
                    </select>
                  </label>
                  <label style={{ fontSize: 13, color: '#334155', display: 'flex', flexDirection: 'column', gap: 4 }}>
                    Child
                    <select
                      value={editLink.toId}
                      onChange={(e) => setEditLink({ ...editLink, toId: e.target.value })}
                      style={{ padding: '7px 10px', border: '1px solid #cbd5e1', borderRadius: 8, fontSize: 13 }}
                    >
                      {loadedMembers.map((m) => (
                        <option key={m.id} value={m.id}>{displayNameOf(m)}</option>
                      ))}
                    </select>
                  </label>
                </>
              ) : (
                <>
                  <label style={{ fontSize: 13, color: '#334155', display: 'flex', flexDirection: 'column', gap: 4 }}>
                    From
                    <select
                      value={editLink.fromId}
                      onChange={(e) => setEditLink({ ...editLink, fromId: e.target.value })}
                      style={{ padding: '7px 10px', border: '1px solid #cbd5e1', borderRadius: 8, fontSize: 13 }}
                    >
                      {loadedMembers.map((m) => (
                        <option key={m.id} value={m.id}>{displayNameOf(m)}</option>
                      ))}
                    </select>
                  </label>
                  <label style={{ fontSize: 13, color: '#334155', display: 'flex', flexDirection: 'column', gap: 4 }}>
                    Relationship
                    <select
                      value={editLink.kind}
                      onChange={(e) => setEditLink({ ...editLink, kind: e.target.value as RelationKind })}
                      style={{ padding: '7px 10px', border: '1px solid #cbd5e1', borderRadius: 8, fontSize: 13 }}
                    >
                      <option value="Parent">Parent</option>
                      <option value="Child">Child</option>
                      <option value="Spouse">Spouse</option>
                    </select>
                  </label>
                  <label style={{ fontSize: 13, color: '#334155', display: 'flex', flexDirection: 'column', gap: 4 }}>
                    To
                    <select
                      value={editLink.toId}
                      onChange={(e) => setEditLink({ ...editLink, toId: e.target.value })}
                      style={{ padding: '7px 10px', border: '1px solid #cbd5e1', borderRadius: 8, fontSize: 13 }}
                    >
                      {loadedMembers.map((m) => (
                        <option key={m.id} value={m.id}>{displayNameOf(m)}</option>
                      ))}
                    </select>
                  </label>
                </>
              )}
            </div>
            {editError && (
              <div role="alert" style={{ marginTop: 10, fontSize: 13, color: '#b91c1c' }}>{editError}</div>
            )}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 14 }}>
              <button
                type="button"
                onClick={() => setEditLink(null)}
                style={{ padding: '8px 16px', backgroundColor: '#ffffff', border: '1px solid #cbd5e1', borderRadius: 8, fontSize: 13, fontWeight: 600, color: '#334155', cursor: 'pointer' }}
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="save-edit-link-button"
                onClick={() => void handleSaveEditLink()}
                style={{ padding: '8px 16px', backgroundColor: '#0f766e', border: '1px solid #0f766e', borderRadius: 8, fontSize: 13, fontWeight: 600, color: '#ffffff', cursor: 'pointer' }}
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}
      {selectedPerson && treeId && (
        <PersonSuggestionFeature
          person={selectedPerson}
          treeId={treeId}
          onClose={() => setSelectedPerson(null)}
        />
      )}
      {suggestAddOpen && treeId && (
        <PersonSuggestionFeature
          person={null}
          treeId={treeId}
          mode="add"
          onClose={() => setSuggestAddOpen(false)}
        />
      )}
    </div>
  );
};

export default FamilyTreeView;
