import React from 'react';
import {
  BaseEdge,
  EdgeLabelRenderer,
  getSmoothStepPath,
  getStraightPath,
  type EdgeProps,
} from '@xyflow/react';
import type { GenealogyLinkCategory } from '../types/family';
import type { GenealogyEdgeData } from '../utils/genealogyLayout';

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

    case 'guardian-ward':
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" aria-label={label} role="img">
          <path d="M9 5H6v14h3" fill="none" stroke="#0369a1" strokeWidth="2" strokeLinecap="round" />
          <path d="M15 5h3v14h-3" fill="none" stroke="#0369a1" strokeWidth="2" strokeLinecap="round" />
          <text x="12" y="15" textAnchor="middle" fontSize="9" fontWeight="700" fill="#0369a1">
            G
          </text>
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

  const [edgePath, labelX, labelY] = isHorizontal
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
          title={`${label} (Right-click to delete)`}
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