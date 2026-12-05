import React, { useState } from 'react';
import { Panel } from '@xyflow/react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faChild, faGenderless, faHeart, faMars, faVenus } from '@fortawesome/free-solid-svg-icons';
import type { GenealogyLinkCategory } from '../types/family';
import { GENEALOGY_SYMBOLS } from '../utils/genealogyLayout';
import { GenealogySymbolGlyph } from './GenealogyEdge';

export interface GenealogyLegendProps {
  /** Optional list of active link categories present in the loaded tree; shows all official symbols if empty */
  activeCategories?: GenealogyLinkCategory[];
}

/**
 * Bottom-right genealogical legend scaled proportionally to the tree canvas (`clamp`).
 */
export const GenealogyLegend: React.FC<GenealogyLegendProps> = ({ activeCategories }) => {
  const [collapsed, setCollapsed] = useState(false);

  const displayedSpecs =
    activeCategories && activeCategories.length > 0
      ? activeCategories.map((cat) => GENEALOGY_SYMBOLS[cat])
      : Object.values(GENEALOGY_SYMBOLS);

  return (
    <Panel position="bottom-right" style={{ margin: '12px' }}>
      <aside
        aria-label="Family tree legend"
        data-testid="genealogy-legend"
        style={{
          width: collapsed ? 'auto' : 'clamp(220px, 21vw, 295px)',
          maxHeight: '45vh',
          overflowY: 'auto',
          backgroundColor: 'rgba(255, 255, 255, 0.96)',
          backdropFilter: 'blur(6px)',
          border: '1px solid #cbd5e1',
          borderRadius: '10px',
          boxShadow: '0 4px 14px rgba(15, 23, 42, 0.12)',
          padding: collapsed ? '8px 12px' : '12px 14px',
          color: '#0f172a',
          fontSize: 'clamp(11.5px, 0.85vw, 13px)',
          lineHeight: 1.35,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            marginBottom: collapsed ? 0 : '8px',
            paddingBottom: collapsed ? 0 : '6px',
            borderBottom: collapsed ? 'none' : '1px solid #e2e8f0',
          }}
        >
          <strong style={{ fontSize: '0.96em' }}>Genealogy Legend</strong>
          <button
            type="button"
            data-testid="genealogy-legend-toggle"
            aria-expanded={!collapsed}
            onClick={() => setCollapsed((prev) => !prev)}
            style={{
              background: 'none',
              border: '1px solid #cbd5e1',
              borderRadius: '6px',
              padding: '2px 7px',
              fontSize: '0.82em',
              cursor: 'pointer',
              color: '#334155',
            }}
          >
            {collapsed ? 'Show' : 'Hide'}
          </button>
        </div>

        {!collapsed && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <section aria-label="Member status indicators">
              <div
                style={{
                  fontSize: '0.78em',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  color: '#475569',
                  marginBottom: '5px',
                }}
              >
                Member Cards
              </div>
              <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: '5px' }}>
                <li style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span
                    aria-hidden="true"
                    style={{
                      width: '14px',
                      height: '14px',
                      borderRadius: '4px',
                      backgroundColor: '#f8fafc',
                      border: '2px solid #0f766e',
                      flexShrink: 0,
                    }}
                  />
                  <span>Living Member</span>
                </li>
                <li style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span
                    aria-hidden="true"
                    style={{
                      width: '14px',
                      height: '14px',
                      borderRadius: '4px',
                      backgroundColor: '#f1f5f9',
                      border: '2px dashed #64748b',
                      flexShrink: 0,
                    }}
                  />
                  <span>Deceased Member (†)</span>
                </li>
              </ul>
            </section>

            <section aria-label="Card icons">
              <div
                style={{
                  fontSize: '0.78em',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  color: '#475569',
                  marginBottom: '5px',
                }}
              >
                Card Icons
              </div>
              <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: '5px' }}>
                {[
                  { icon: faMars, label: 'he/him' },
                  { icon: faVenus, label: 'she/her' },
                  { icon: faGenderless, label: 'they/them' },
                  { icon: faHeart, label: 'Married' },
                  { icon: faChild, label: 'Parent' },
                ].map(({ icon, label }) => (
                  <li key={label} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span
                      style={{
                        width: '26px',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                        color: '#475569',
                      }}
                    >
                      <FontAwesomeIcon icon={icon} />
                    </span>
                    <span>{label}</span>
                  </li>
                ))}
              </ul>
            </section>

            <section aria-label="Relationship link symbols">
              <div
                style={{
                  fontSize: '0.78em',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  color: '#475569',
                  marginBottom: '5px',
                }}
              >
                Link Symbols
              </div>
              <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: '6px' }}>
                {displayedSpecs.map((spec) => (
                  <li
                    key={spec.category}
                    data-testid={`legend-item-${spec.category}`}
                    title={spec.description}
                    style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
                  >
                    <span
                      style={{
                        width: '26px',
                        height: '26px',
                        borderRadius: '9999px',
                        border: '1px solid #cbd5e1',
                        backgroundColor: '#ffffff',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <GenealogySymbolGlyph category={spec.category} label={spec.label} />
                    </span>
                    <div>
                      <div style={{ fontWeight: 600 }}>{spec.label}</div>
                      <div style={{ fontSize: '0.82em', color: '#475569' }}>
                        Notation: <code>{spec.symbolNotation}</code>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        )}
      </aside>
    </Panel>
  );
};