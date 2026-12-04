import React, { useEffect, useMemo, useState } from 'react';
import {
  Background,
  Controls,
  Handle,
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

import { fetchFamilyDatabaseData } from '../api';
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
  /** Triggered when a user drags a connection handle between two member nodes */
  onConnectMembers?: (connection: Connection) => void;
  /** Triggered when a user clicks a member node */
  onSelectMember?: (member: Member) => void;
}

export const FamilyTreeView: React.FC<FamilyTreeViewProps> = ({
  members: propMembers,
  relationships: propRelationships,
  onConnectMembers,
  onSelectMember,
}) => {
  const [nodes, setNodes, onNodesChange] = useNodesState<Node<FamilyMemberNodeData>>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge<GenealogyEdgeData>>([]);
  const [error, setError] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState<number>(0);

  // Tracks which input snapshot has finished laying out so `loading` can be derived without
  // calling `setState` synchronously inside `useEffect`.
  const datasetVersion = useMemo(
    () => ({ propMembers, propRelationships, retryToken }),
    [propMembers, propRelationships, retryToken]
  );
  const [settledVersion, setSettledVersion] = useState<typeof datasetVersion | null>(null);
  const loading = settledVersion !== datasetVersion;

  useEffect(() => {
    let cancelled = false;

    const loadAndLayout = async () => {
      try {
        const dataset =
          propMembers !== undefined && propRelationships !== undefined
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
  }, [datasetVersion, propMembers, propRelationships, setEdges, setNodes]);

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
    <div
      data-testid="family-tree-container"
      style={{
        width: '100%',
        height: 'calc(100vh - 80px)',
        minHeight: '520px',
        position: 'relative',
      }}
    >
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={(connection) => onConnectMembers?.(connection)}
        onNodeClick={(_, node) => {
          const member = (node.data as FamilyMemberNodeData | undefined)?.member;
          if (member && onSelectMember) {
            onSelectMember(member);
          }
        }}
        fitView
        fitViewOptions={{ padding: 0.2 }}
        proOptions={{ hideAttribution: true }}
      >
        <Background gap={20} color="#e2e8f0" />
        <Controls position="bottom-left" />
        <GenealogyLegend activeCategories={activeCategories} />
      </ReactFlow>
    </div>
  );
};

export default FamilyTreeView;