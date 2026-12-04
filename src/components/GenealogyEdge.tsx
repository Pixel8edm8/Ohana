import React from 'react';
import {
  BaseEdge,
  EdgeLabelRenderer,
  getSmoothStepPath,
  getStraightPath,
  Position,
  useReactFlow,
  type EdgeProps,
} from '@xyflow/react';
import type { GenealogyLinkCategory } from '../types/family';
import { NODE_HEIGHT, NODE_WIDTH, type GenealogyEdgeData } from '../utils/genealogyLayout';

export const GenealogySymbolGlyph: React.FC<{
  category: GenealogyLinkCategory;
  label: string;
}> = ({ category, label }) => {
  switch (category) {
    case 'spouse':
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" aria-label={label} role="img">
          <line x1="5" y1="9" x2="19" y2="9" stroke="#1e293b" strokeWidth="2.2" strokeLinecap="round" />
          <line x1="5" y1="15" x2="19" y2="15" stroke="#1e293b" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      );

    case 'parent-child':
    default:
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" aria-label={label} role="img">
          <line x1="12" y1="4" x2="12" y2="18" stroke="#1e293b" strokeWidth="2.2" strokeLinecap="round" />
          <polyline
            points="8,14 12,19 16,14"
            fill="none"
            stroke="#1e293b"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
  }
};

export const GenealogyEdge: React.FC<EdgeProps> = ({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
  selected,
}) => {
  const edgeData = data as GenealogyEdgeData | undefined;
  const spec = edgeData?.spec;
  const isHorizontal = Boolean(spec?.isHorizontalPeer);
  const { getNode } = useReactFlow();

  // A couple edge stands for both parents' links: instead of ending at
  // one parent's card, the line ends at the middle of the spouse bar —
  // one descent line per child, not two plus the bar. sourceX is the
  // first parent's bottom-centre x and sourceY its bottom edge, so the
  // bar's midpoint is the average of the two parents' centre x at the
  // parents' vertical centre. Nodes never move after layout, so reading
  // the second parent's position here is stable. Missing node: fall back
  // to the plain parent line.
  let edgePath: string;
  let labelX: number;
  let labelY: number;
  const secondParentId = edgeData?.secondParentId;
  const secondParent = secondParentId ? getNode(secondParentId) : undefined;
  if (!isHorizontal && secondParent) {
    const secondCentreX = secondParent.position.x + NODE_WIDTH / 2;
    const midX = (sourceX + secondCentreX) / 2;
    const midY = sourceY - NODE_HEIGHT / 2;
    [edgePath, labelX, labelY] = getSmoothStepPath({
      sourceX: targetX,
      sourceY: targetY,
      sourcePosition: targetPosition,
      targetX: midX,
      targetY: midY,
      targetPosition: Position.Bottom,
      borderRadius: 6,
    });
  } else {
    [edgePath, labelX, labelY] = isHorizontal
      ? getStraightPath({ sourceX, sourceY, targetX, targetY })
      : getSmoothStepPath({
          sourceX,
          sourceY,
          sourcePosition,
          targetX,
          targetY,
          targetPosition,
          borderRadius: 6,
        });
  }

  const category = spec?.category ?? 'parent-child';
  const label = spec?.label ?? 'Parent / Child';

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        interactionWidth={20}
        style={{
          stroke: selected ? '#2563eb' : '#475569',
          strokeWidth: selected ? 2.5 : 1.8,
          strokeDasharray: spec?.strokeDasharray,
        }}
      />

      <EdgeLabelRenderer>
        <div
          data-testid={`genealogy-edge-badge-${category}`}
          title={`${label} (Right-click to edit or delete)`}
          className="nodrag nopan"
          onContextMenu={(event) => {
            event.preventDefault();
            event.stopPropagation();
            const customEvent = new CustomEvent('ohana:edge-context-menu', {
              detail: {
                edgeId: id,
                clientX: event.clientX,
                clientY: event.clientY,
              },
            });
            window.dispatchEvent(customEvent);
          }}
          style={{
            position: 'absolute',
            transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
            pointerEvents: 'all',
            zIndex: 5,
            width: '28px',
            height: '28px',
            borderRadius: '9999px',
            backgroundColor: '#ffffff',
            border: selected ? '1.5px solid #2563eb' : '1.5px solid #cbd5e1',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: '0 1px 3px rgba(15, 23, 42, 0.15)',
            cursor: 'context-menu',
          }}
        >
          <GenealogySymbolGlyph category={category} label={label} />
        </div>
      </EdgeLabelRenderer>
    </>
  );
};
