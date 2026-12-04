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

/**
 * Renders an official genealogical SVG glyph for a given link category.
 * Exported standalone so both `GenealogyEdge` and `GenealogyLegend` share identical icons,
 * and unit tests can render each glyph directly.
 */
export const GenealogySymbolGlyph: React.FC<{
  category: GenealogyLinkCategory;
  label: string;
}> = ({ category, label }) => {
  switch (category) {
    case 'marriage':
      // Official double horizontal bar (=) for marriage / spouse
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" aria-label={label} role="img">
          <line x1="5" y1="9" x2="19" y2="9" stroke="#1e293b" strokeWidth="2.2" strokeLinecap="round" />
          <line x1="5" y1="15" x2="19" y2="15" stroke="#1e293b" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      );

    case 'divorced':
      // Official slashed double bar (≠) for divorce / separation
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" aria-label={label} role="img">
          <line x1="5" y1="9" x2="19" y2="9" stroke="#b91c1c" strokeWidth="2" strokeLinecap="round" />
          <line x1="5" y1="15" x2="19" y2="15" stroke="#b91c1c" strokeWidth="2" strokeLinecap="round" />
          <line x1="8" y1="19" x2="16" y2="5" stroke="#b91c1c" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );

    case 'in-law':
      // Interlocked rings (⚭) for affinity / in-law connections
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" aria-label={label} role="img">
          <circle cx="9.5" cy="12" r="4.5" fill="none" stroke="#0f766e" strokeWidth="1.9" />
          <circle cx="14.5" cy="12" r="4.5" fill="none" stroke="#0f766e" strokeWidth="1.9" />
        </svg>
      );

    case 'adoptive-descent':
      // Official square brackets [ ] denoting legal adoption
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" aria-label={label} role="img">
          <path d="M9 5H6v14h3" fill="none" stroke="#4338ca" strokeWidth="2" strokeLinecap="round" />
          <path d="M15 5h3v14h-3" fill="none" stroke="#4338ca" strokeWidth="2" strokeLinecap="round" />
          <text x="12" y="15" textAnchor="middle" fontSize="9" fontWeight="700" fill="#4338ca">
            A
          </text>
        </svg>
      );

    case 'foster-descent':
      // Official parentheses ( ) denoting foster care / guardianship
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" aria-label={label} role="img">
          <path d="M9 5c-2.5 3.5-2.5 10.5 0 14" fill="none" stroke="#0369a1" strokeWidth="2" strokeLinecap="round" />
          <path d="M15 5c2.5 3.5 2.5 10.5 0 14" fill="none" stroke="#0369a1" strokeWidth="2" strokeLinecap="round" />
          <text x="12" y="15" textAnchor="middle" fontSize="9" fontWeight="700" fill="#0369a1">
            F
          </text>
        </svg>
      );

    case 'step-descent':
      // Diamond symbol (◇) denoting step-parentage
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" aria-label={label} role="img">
          <polygon points="12,4 20,12 12,20 4,12" fill="none" stroke="#b45309" strokeWidth="2" />
        </svg>
      );

    case 'sibling':
      // Horizontal double arrow (↔) denoting same-generation siblings
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" aria-label={label} role="img">
          <line x1="5" y1="12" x2="19" y2="12" stroke="#475569" strokeWidth="2" />
          <polyline points="8,9 5,12 8,15" fill="none" stroke="#475569" strokeWidth="2" />
          <polyline points="16,9 19,12 16,15" fill="none" stroke="#475569" strokeWidth="2" />
        </svg>
      );

    case 'biological-descent':
    default:
      // Solid downward descent symbol for biological lineage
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

/**
 * Custom React Flow edge rendering genealogical connector lines with a centered
 * official symbol badge positioned between the two connected members.
 */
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

  const category = spec?.category ?? 'biological-descent';
  const label = spec?.label ?? 'Biological Parent / Child';
  const tooltip = edgeData?.relationship.notes
    ? `${label} — ${edgeData.relationship.notes}`
    : label;

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        style={{
          stroke: selected ? '#2563eb' : '#475569',
          strokeWidth: selected ? 2.5 : 1.8,
          strokeDasharray: spec?.strokeDasharray,
        }}
      />

      <EdgeLabelRenderer>
        <div
          data-testid={`genealogy-edge-badge-${category}`}
          title={tooltip}
          className="nodrag nopan"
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
          }}
        >
          <GenealogySymbolGlyph category={category} label={label} />
        </div>
      </EdgeLabelRenderer>
    </>
  );
};