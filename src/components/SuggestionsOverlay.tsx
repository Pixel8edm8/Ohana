import React from 'react';
import { X } from 'lucide-react';
import type { Member, PendingChange } from '../types/family';
import { describeChangeDiff } from '../utils/suggestionDiff';

// Set-asides are keyed by content, not by their index in <pendingChanges>:
// approving or denying one suggestion shifts every later index, so an
// index key would point at a different suggestion afterwards.
export function changeKey(change: PendingChange): string {
  const fields = [
    change.firstName ?? '',
    change.middleName ?? '',
    change.lastName ?? '',
    change.suffix ?? '',
    change.birthDate ?? '',
    change.deathDate ?? '',
    change.spouseID ?? '',
    change.parent1ID ?? '',
    change.parent2ID ?? '',
    change.bio ?? '',
    change.pronouns ?? '',
  ];
  return [change.type, change.personId ?? '', ...fields].join('|');
}

export interface SuggestionsOverlayProps {
  /** Set-aside suggestions that are still pending. */
  changes: PendingChange[];
  members: Member[];
  onDecide: (change: PendingChange, decision: 'approve' | 'reject') => void;
  /** Take a suggestion off the set-aside list (it stays pending on the tree). */
  onRemove: (change: PendingChange) => void;
  onClose: () => void;
  /** Heading shown above the list (defaults to the set-aside wording). */
  title?: string;
}

// Full-screen overlay over the whole editor, dedicated to the suggestions
// the owner set aside for later. Deciding here approves/denies exactly as
// the menu on the tree does.
export const SuggestionsOverlay: React.FC<SuggestionsOverlayProps> = ({
  changes,
  members,
  onDecide,
  onRemove,
  onClose,
  title = 'Suggestions set aside',
}) => {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Suggestions set aside for later"
      data-testid="suggestions-overlay"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 50,
        backgroundColor: 'rgba(15, 23, 42, 0.55)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
      }}
    >
      <div
        onClick={(event) => event.stopPropagation()}
        style={{
          backgroundColor: '#ffffff',
          borderRadius: 12,
          width: '100%',
          maxWidth: 640,
          maxHeight: '80vh',
          overflow: 'auto',
          padding: 24,
          boxShadow: '0 12px 40px rgba(15, 23, 42, 0.35)',
          color: '#0f172a',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 20 }}>{title}</h2>
            <p style={{ margin: '6px 0 0', fontSize: 13, color: '#64748b' }}>
              These are still waiting for a decision. Approve or deny them here, or take one off this list to leave it on the tree for later.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 4, color: '#64748b' }}
          >
            <X size={20} />
          </button>
        </div>

        {changes.length === 0 ? (
          <p style={{ marginTop: 20, fontSize: 14, color: '#64748b' }}>Nothing set aside.</p>
        ) : (
          <ul style={{ listStyle: 'none', margin: '20px 0 0', padding: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
            {changes.map((change) => {
              const { title, rows } = describeChangeDiff(change, members);
              const isRemoval = change.type === 'delete';
              return (
                <li
                  key={changeKey(change)}
                  style={{
                    border: `2px solid ${isRemoval ? '#dc2626' : '#16a34a'}`,
                    backgroundColor: isRemoval ? '#fef2f2' : '#f0fdf4',
                    borderRadius: 8,
                    padding: '12px 14px',
                  }}
                >
                  <div style={{ fontSize: 14, fontWeight: 700 }}>{title}</div>
                  {rows.length > 0 && (
                    <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 2 }}>
                      {rows.map((row) => (
                        <div key={row.label} style={{ fontSize: 12.5, color: '#334155' }}>
                          <span style={{ color: '#64748b' }}>{row.label}: </span>
                          <span>{row.from}</span>
                          <span style={{ color: '#64748b' }}> → </span>
                          <span style={{ fontWeight: 600 }}>{row.to}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                    <button
                      type="button"
                      onClick={() => onDecide(change, 'approve')}
                      style={{
                        padding: '7px 14px',
                        backgroundColor: '#15803d',
                        border: '1px solid #15803d',
                        borderRadius: 8,
                        color: '#ffffff',
                        fontSize: 13,
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => onDecide(change, 'reject')}
                      style={{
                        padding: '7px 14px',
                        backgroundColor: '#ffffff',
                        border: '1px solid #dc2626',
                        borderRadius: 8,
                        color: '#b91c1c',
                        fontSize: 13,
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      Deny
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemove(change)}
                      style={{
                        padding: '7px 14px',
                        background: 'none',
                        border: 'none',
                        borderRadius: 8,
                        color: '#64748b',
                        fontSize: 13,
                        cursor: 'pointer',
                      }}
                    >
                      Remove from this list
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
};

export default SuggestionsOverlay;
