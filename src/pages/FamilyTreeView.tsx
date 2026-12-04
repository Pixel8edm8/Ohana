import React, { useEffect, useMemo, useState } from 'react';
import {
  Background,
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

import { deleteRelationshipFromDatabase, fetchFamilyDatabaseData } from '../api';
import { GenealogyEdge } from '../components/GenealogyEdge';
import { GenealogyLegend } from '../components/GenealogyLegend';
import { isLivingMember, type Member, type PendingChange, type Relationship } from '../types/family';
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
  const { member, generation } = data as FamilyMemberNodeData;
  const pending = (data as FamilyMemberNodeData & { pending?: PendingNodeInfo }).pending;
  const flags = (data as FamilyMemberNodeData & { flags?: { isParent: boolean; isSpouse: boolean } }).flags;
  const living = isLivingMember(member);
  const pronoun = pronounIcon(member.pronouns);
  const hasIcons = pronoun !== null || !!member.pronouns || !!flags?.isSpouse || !!flags?.isParent;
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
      }}
    >
      <Handle type="target" position={Position.Top} id="top" />
      <Handle type="target" position={Position.Left} id="left" />
      <Handle type="source" position={Position.Right} id="right" />

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '6px' }}>
        <strong style={{ fontSize: '13.5px', lineHeight: 1.2 }}>
          {displayName} {!living && <span aria-label="Deceased">†</span>}
        </strong>
        <span style={{ fontSize: '10.5px', color: '#64748b', flexShrink: 0 }}>
          Gen {generation + 1}
        </span>
      </div>

      <div style={{ fontSize: '11px', color: '#334155' }}>{lifespan}</div>
      {hasIcons && (
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '11px', color: '#475569' }}>
          {pronoun
            ? <FontAwesomeIcon icon={pronoun} title={`Pronouns: ${member.pronouns}`} />
            : member.pronouns
              ? <span style={{ fontSize: '11px' }}>{member.pronouns}</span>
              : null}
          {flags?.isSpouse && <FontAwesomeIcon icon={faHeart} title="Married" />}
          {flags?.isParent && <FontAwesomeIcon icon={faChild} title="Parent" />}
        </div>
      )}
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
  /** Show the "Suggest a new person" button (collaborator view, not the owner's editor). */
  showSuggestAdd?: boolean;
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
  showSuggestAdd,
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
  const [reviewMenu, setReviewMenu] = useState<ReviewMenu | null>(null);

  // Tracks which input snapshot has finished laying out so `loading` can be derived without
  // calling `setState` synchronously inside `useEffect`.
  const datasetVersion = useMemo(
    () => ({ propMembers, retryToken, treeId, refreshToken, pendingChanges }),
    [propMembers, retryToken, treeId, refreshToken, pendingChanges]
  );
  const [settledVersion, setSettledVersion] = useState<typeof datasetVersion | null>(null);
  const loading = settledVersion !== datasetVersion;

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
        const { members: displayMembers, pendingById } = applyPendingChanges(dataset.members, pendingChanges ?? []);
        // Characteristic flags come from the saved members only (a proposed
        // child does not make someone a parent until it is approved).
        const flagsById = new Map<string, { isParent: boolean; isSpouse: boolean }>();
        for (const m of dataset.members) {
          flagsById.set(m.id, { isParent: false, isSpouse: m.spouseID !== undefined && m.spouseID !== '' });
        }
        for (const m of dataset.members) {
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

        if (!cancelled) {
          setNodes(nodesWithPending);
          setEdges(layout.edges);
          setError(null);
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

  // The edge badge's right-click dispatches a window event (see
  // GenealogyEdge); without a listener here, right-clicking a badge did
  // nothing. Open the same delete menu the edge line opens.
  useEffect(() => {
    const handleBadgeContextMenu = (event: Event) => {
      const detail = (event as CustomEvent<{ edgeId: string; clientX: number; clientY: number }>).detail;
      const edge = edges.find((e) => e.id === detail.edgeId);
      if (!edge) return;
      const data = edge.data as GenealogyEdgeData | undefined;
      const relationship = data?.relationship;
      const from = nodes.find((n) => n.data.member.id === relationship?.fromId)?.data.member;
      const to = nodes.find((n) => n.data.member.id === relationship?.toId)?.data.member;
      const label = relationship
        ? `${relationship.kind}: ${from ? `${from.firstName ?? ''} ${from.lastName ?? ''}`.trim() : relationship.fromId} → ${to ? `${to.firstName ?? ''} ${to.lastName ?? ''}`.trim() : relationship.toId}`
        : 'Relationship';
      setContextMenu({ x: detail.clientX, y: detail.clientY, edgeId: edge.id, label });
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
    const data = edge.data as GenealogyEdgeData | undefined;
    const relationship = data?.relationship;
    const from = nodes.find((n) => n.data.member.id === relationship?.fromId)?.data.member;
    const to = nodes.find((n) => n.data.member.id === relationship?.toId)?.data.member;
    const label = relationship
      ? `${relationship.kind}: ${from ? `${from.firstName ?? ''} ${from.lastName ?? ''}`.trim() : relationship.fromId} → ${to ? `${to.firstName ?? ''} ${to.lastName ?? ''}`.trim() : relationship.toId}`
      : 'Relationship';
    setContextMenu({ x: event.clientX, y: event.clientY, edgeId: edge.id, label });
  }

  async function handleDeleteRelationship() {
    if (!contextMenu) return;
    const edge = edges.find((e) => e.id === contextMenu.edgeId);
    const relationship = (edge?.data as GenealogyEdgeData | undefined)?.relationship;
    setContextMenu(null);
    if (!relationship) return;
    try {
      // Deleting a link clears the ID field(s) it came from (spouseID, or
      // the child's parent1ID/parent2ID) — the derived records go with it.
      await deleteRelationshipFromDatabase(
        { fromId: relationship.fromId, toId: relationship.toId, kind: relationship.kind },
        treeId,
      );
      setRetryToken((count) => count + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete the relationship.');
    }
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

      <div style={{ width: '100%', height: 'calc(100vh - 220px)', minHeight: 600, border: '1px solid #e2e8f0', borderRadius: 12, overflow: 'hidden', position: 'relative' }}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={handleConnect}
          onEdgeContextMenu={handleEdgeContextMenu}
          onPaneClick={() => { setContextMenu(null); setReviewMenu(null); }}
          onNodeClick={(event, node) => {
            const pending = (node.data as FamilyMemberNodeData & { pending?: PendingNodeInfo }).pending;
            if (pending) {
              // A proposed node opens the review menu, not the editor and
              // not the suggestion dialog.
              const change = pendingChanges?.find((c) => c.id === pending.changeId);
              if (change) {
                const name = displayNameOf(node.data.member);
                const label =
                  pending.type === 'add'
                    ? `Suggested new person: ${name}`
                    : pending.type === 'edit'
                      ? `Suggested edit to ${name}`
                      : `Suggested removal of ${name}`;
                setReviewMenu({ x: event.clientX, y: event.clientY, change, label });
              }
              return;
            }
            // In the owner's view a click never opens the collaborator
            // suggestion dialog — it hands the person to the editor, which
            // pre-fills the relation.
            if (isOwner) {
              onSelectMember?.(node.data.member);
              return;
            }
            setSelectedPerson(toSuggestionPerson(node.data.member));
            onSelectMember?.(node.data.member);
          }}
          connectionMode={ConnectionMode.Loose}
          // Nodes are locked into their layout slots; dragging a handle
          // still connects two people (see onConnect above).
          nodesDraggable={false}
          fitView
          fitViewOptions={{ padding: 0.2 }}
        >
          <Background gap={16} color="#e2e8f0" />
          <Controls />
          <MiniMap zoomable pannable />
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
            <button
              type="button"
              data-testid="delete-relation-button"
              onClick={() => void handleDeleteRelationship()}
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
              Delete relationship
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
              minWidth: 220,
            }}
          >
            <div style={{ fontSize: 12, color: '#475569', padding: '4px 8px' }}>
              {reviewMenu.label}
            </div>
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
          </div>
        )}
      </div>

      {/* The suggestion dialog is a fixed overlay — it lives outside the
          overflow-hidden tree container, or it renders clipped inside it. */}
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
