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

import { deleteRelationshipFromDatabase, fetchFamilyDatabaseData } from '../api';
import { GenealogyEdge } from '../components/GenealogyEdge';
import { GenealogyLegend } from '../components/GenealogyLegend';
import type { Member, Relationship } from '../types/family';
import {
  layoutFamilyTree,
  NODE_HEIGHT,
  NODE_WIDTH,
  type FamilyMemberNodeData,
  type GenealogyEdgeData,
} from '../utils/genealogyLayout';
import { PersonSuggestionFeature } from '../personSuggestionUI';
import type { Person as SuggestionPerson } from '../personSuggestionUI/types/suggestionTypes';

/** Converts a tree Member into the shape the suggestion dialog expects. */
function toSuggestionPerson(member: Member): SuggestionPerson {
  return {
    id: member.id,
    firstName: member.firstName,
    lastName: member.lastName,
    preferredName: member.preferredName,
    pronouns: member.pronouns,
    birthDate: member.birthDate,
    deathDate: member.deathDate,
    isLiving: member.isLiving,
    notes: member.notes,
  };
}

/**
 * Renders a person card within the hierarchical family tree.
 * Top/bottom handles connect parents to children; left/right handles connect spouses and siblings.
 */
export const FamilyMemberNode: React.FC<NodeProps> = ({ data, selected }) => {
  const { member, generation } = data as FamilyMemberNodeData;
  const displayName = member.preferredName
    ? `${member.firstName} "${member.preferredName}" ${member.lastName}`.trim()
    : `${member.firstName} ${member.lastName}`.trim();

  const lifespan =
    member.birthDate || member.deathDate
      ? `${member.birthDate ?? '?'} – ${member.isLiving ? 'Present' : (member.deathDate ?? '?')}`
      : member.isLiving
        ? 'Living'
        : 'Deceased';

  return (
    <div
      data-testid={`family-node-${member.id}`}
      style={{
        width: `${NODE_WIDTH}px`,
        minHeight: `${NODE_HEIGHT}px`,
        padding: '10px 12px',
        borderRadius: '8px',
        backgroundColor: member.isLiving ? '#f8fafc' : '#f1f5f9',
        border: selected
          ? '2.5px solid #2563eb'
          : member.isLiving
            ? '2px solid #0f766e'
            : '2px dashed #64748b',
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
          {displayName} {!member.isLiving && <span aria-label="Deceased">†</span>}
        </strong>
        <span style={{ fontSize: '10.5px', color: '#64748b', flexShrink: 0 }}>
          Gen {generation + 1}
        </span>
      </div>

      {member.pronouns && (
        <div style={{ fontSize: '11px', color: '#475569' }}>({member.pronouns})</div>
      )}

      <div style={{ fontSize: '11px', color: '#334155' }}>{lifespan}</div>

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
  /** Optional pre-supplied relationships array matching `Relationship[]` (`fromId`, `toId`, `kind`, `type`) */
  relationships?: Relationship[];
  /** Backend tree id. When given, the tree is always fetched from the database (props are ignored). */
  treeId?: string;
  /** Bump to force a refetch from the database (e.g. after the parent saved a change). */
  refreshToken?: number;
  /** Triggered when a user drags a connection handle between two member nodes */
  onConnectMembers?: (connection: Connection) => void;
  /** Triggered when a user clicks a member node */
  onSelectMember?: (member: Member) => void;
}

interface EdgeContextMenu {
  x: number;
  y: number;
  edgeId: string;
  label: string;
}

export const FamilyTreeView: React.FC<FamilyTreeViewProps> = ({
  members: propMembers,
  relationships: propRelationships,
  treeId,
  refreshToken,
  onConnectMembers,
  onSelectMember,
}) => {
  const [nodes, setNodes, onNodesChange] = useNodesState<Node<FamilyMemberNodeData>>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge<GenealogyEdgeData>>([]);
  const [error, setError] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState<number>(0);
  const [selectedPerson, setSelectedPerson] = useState<SuggestionPerson | null>(null);
  const [treeLink, setTreeLink] = useState<string | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);
  const [contextMenu, setContextMenu] = useState<EdgeContextMenu | null>(null);

  // Tracks which input snapshot has finished laying out so `loading` can be derived without
  // calling `setState` synchronously inside `useEffect`.
  const datasetVersion = useMemo(
    () => ({ propMembers, propRelationships, retryToken, treeId, refreshToken }),
    [propMembers, propRelationships, retryToken, treeId, refreshToken]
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
            : propMembers !== undefined && propRelationships !== undefined
              ? { members: propMembers, relationships: propRelationships }
              : await fetchFamilyDatabaseData();

        const layout = await layoutFamilyTree(dataset.members, dataset.relationships);

        if (!cancelled) {
          setNodes(layout.nodes);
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
  }, [datasetVersion, propMembers, propRelationships, setEdges, setNodes, treeId]);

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
      ? `${relationship.kind}: ${from ? `${from.firstName} ${from.lastName}` : relationship.fromId} → ${to ? `${to.firstName} ${to.lastName}` : relationship.toId}`
      : 'Relationship';
    setContextMenu({ x: event.clientX, y: event.clientY, edgeId: edge.id, label });
  }

  async function handleDeleteRelationship() {
    if (!contextMenu) return;
    const edge = edges.find((e) => e.id === contextMenu.edgeId);
    const relationshipId = (edge?.data as GenealogyEdgeData | undefined)?.relationship?.id;
    setContextMenu(null);
    if (!relationshipId) return;
    try {
      await deleteRelationshipFromDatabase(relationshipId, treeId);
      // Reload from the database (also drops the reciprocal link server-side).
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
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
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

      <div style={{ width: '100%', height: 600, border: '1px solid #e2e8f0', borderRadius: 12, overflow: 'hidden', position: 'relative' }}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={handleConnect}
          onEdgeContextMenu={handleEdgeContextMenu}
          onPaneClick={() => setContextMenu(null)}
          onNodeClick={(_, node) => {
            setSelectedPerson(toSuggestionPerson(node.data.member));
            onSelectMember?.(node.data.member);
          }}
          connectionMode={ConnectionMode.Loose}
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

        {selectedPerson && treeId && (
          <PersonSuggestionFeature
            person={selectedPerson}
            treeId={treeId}
            onClose={() => setSelectedPerson(null)}
          />
        )}
      </div>
    </div>
  );
};

export default FamilyTreeView;