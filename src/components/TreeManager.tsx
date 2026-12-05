import { useEffect, useState } from 'react';
import { addTree, claimTree, deleteTree, fetchTrees, type TreeSummary } from '../api';
import type { GoogleProfile } from '../auth';
import NotLoggedIn from './NotLoggedIn';

// The tree manager: every tree on the backend, the caller's own first.
// One admin can own many trees — this is where they see them all, open
// one, delete one, or start another. Trees owned by someone else open
// read-only in the collaborator view. Legacy trees nobody has claimed yet
// show up under "Unclaimed trees" with a Claim button.
export interface TreeManagerProps {
  onOpen: (treeId: string) => void;
  /** Signed-in profile, when the parent knows it — shown, never invented. */
  profile?: GoogleProfile | null;
}

export function TreeManager({ onOpen, profile }: TreeManagerProps) {
  const [trees, setTrees] = useState<TreeSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState('');
  // Listing trees needs a sign-in; a 401 means the token is gone, so the
  // sign-in page renders instead of an error state.
  const [authRequired, setAuthRequired] = useState(false);

  async function load() {
    setLoading(true);
    setError('');
    try {
      setTrees(await fetchTrees());
    } catch (err) {
      if (err instanceof Error && /401/.test(err.message)) {
        setAuthRequired(true);
      } else {
        setError(err instanceof Error ? err.message : 'Could not list trees.');
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function handleCreate() {
    setCreating(true);
    try {
      const tree = await addTree();
      onOpen(String(tree.id));
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Could not create a tree.');
    } finally {
      setCreating(false);
    }
  }

  async function handleClaim(tree: TreeSummary) {
    try {
      await claimTree(tree.id);
      await load();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Could not claim the tree.');
    }
  }

  async function handleDelete(tree: TreeSummary) {
    const confirmed = window.confirm(
      `Delete this tree (${tree.memberCount} ${tree.memberCount === 1 ? 'member' : 'members'})? This cannot be undone.`,
    );
    if (!confirmed) return;
    try {
      await deleteTree(tree.id);
      await load();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Could not delete the tree.');
    }
  }

  const mine = trees.filter((t) => t.isOwner);
  const unclaimed = trees.filter((t) => !t.isOwner && !t.claimed);
  const others = trees.filter((t) => !t.isOwner && t.claimed);

  if (authRequired) {
    return (
      <NotLoggedIn
        onSignedIn={() => {
          setAuthRequired(false);
          void load();
        }}
      />
    );
  }

  return (
    <section data-testid="tree-manager">
      {profile && (
        <p style={{ fontSize: 13, color: '#64748b', margin: '0 0 12px' }}>
          Signed in as {profile.name ?? profile.email ?? 'you'}
        </p>
      )}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 16 }}>
        <h2 style={{ margin: 0 }}>Your trees</h2>
        <button
          type="button"
          onClick={() => void handleCreate()}
          disabled={creating}
          style={{
            padding: '9px 18px',
            backgroundColor: '#0f766e',
            border: '1px solid #0f766e',
            borderRadius: 8,
            color: '#ffffff',
            fontSize: 14,
            fontWeight: 600,
            cursor: creating ? 'not-allowed' : 'pointer',
          }}
        >
          {creating ? 'Creating…' : 'Create a new tree'}
        </button>
      </div>

      {notice && (
        <div role="alert" style={{ marginBottom: 12, color: '#b91c1c', fontSize: 13 }}>
          {notice} <button type="button" onClick={() => setNotice('')}>Dismiss</button>
        </div>
      )}

      {loading ? (
        <p>Loading trees…</p>
      ) : error ? (
        <div role="alert">
          <p>{error}</p>
          <button type="button" onClick={() => void load()}>Retry</button>
        </div>
      ) : trees.length === 0 ? (
        <p>You don&apos;t have any trees yet. Create your first one above.</p>
      ) : (
        <>
          <h3 style={{ fontSize: 14, color: '#64748b', margin: '0 0 8px' }}>My trees</h3>
          {mine.length === 0 ? (
            <p style={{ fontSize: 13, color: '#64748b' }}>None yet — the trees below belong to other people.</p>
          ) : (
            <ul style={{ listStyle: 'none', margin: '0 0 20px', padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
              {mine.map((tree) => (
                <li
                  key={tree.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 12,
                    border: '1px solid #e2e8f0',
                    borderRadius: 8,
                    padding: '12px 14px',
                    backgroundColor: '#ffffff',
                  }}
                >
                  <div>
                    <strong style={{ fontSize: 14 }}>Tree {tree.id}</strong>
                    <div style={{ fontSize: 12.5, color: '#64748b' }}>
                      {tree.memberCount} {tree.memberCount === 1 ? 'member' : 'members'}
                      {tree.pendingCount > 0 && ` · ${tree.pendingCount} suggestion${tree.pendingCount === 1 ? '' : 's'} waiting`}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      onClick={() => onOpen(tree.id)}
                      style={{
                        padding: '7px 14px',
                        backgroundColor: '#0f766e',
                        border: '1px solid #0f766e',
                        borderRadius: 8,
                        color: '#ffffff',
                        fontSize: 13,
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      Open
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(tree)}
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
                      Delete
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {unclaimed.length > 0 && (
            <>
              <h3 style={{ fontSize: 14, color: '#64748b', margin: '0 0 8px' }}>Unclaimed trees</h3>
              <p style={{ fontSize: 13, color: '#64748b', margin: '0 0 8px' }}>
                These trees were created before sign-in existed, so nobody owns them yet. Claim one to administer it.
              </p>
              <ul style={{ listStyle: 'none', margin: '0 0 20px', padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
                {unclaimed.map((tree) => (
                  <li
                    key={tree.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 12,
                      border: '1px solid #e2e8f0',
                      borderRadius: 8,
                      padding: '12px 14px',
                      backgroundColor: '#fffbeb',
                    }}
                  >
                    <div>
                      <strong style={{ fontSize: 14 }}>Tree {tree.id}</strong>
                      <div style={{ fontSize: 12.5, color: '#64748b' }}>
                        {tree.memberCount} {tree.memberCount === 1 ? 'member' : 'members'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleClaim(tree)}
                      style={{
                        padding: '7px 14px',
                        backgroundColor: '#0f766e',
                        border: '1px solid #0f766e',
                        borderRadius: 8,
                        color: '#ffffff',
                        fontSize: 13,
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      Claim
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}

          {others.length > 0 && (
            <>
              <h3 style={{ fontSize: 14, color: '#64748b', margin: '0 0 8px' }}>Other trees</h3>
              <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
                {others.map((tree) => (
                  <li
                    key={tree.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 12,
                      border: '1px solid #e2e8f0',
                      borderRadius: 8,
                      padding: '12px 14px',
                      backgroundColor: '#f8fafc',
                    }}
                  >
                    <div>
                      <strong style={{ fontSize: 14 }}>Tree {tree.id}</strong>
                      <div style={{ fontSize: 12.5, color: '#64748b' }}>
                        {tree.memberCount} {tree.memberCount === 1 ? 'member' : 'members'}
                      </div>
                    </div>
                    <a
                      href={`${import.meta.env?.BASE_URL}tree/${tree.id}`}
                      style={{ fontSize: 13, fontWeight: 600, color: '#0f766e' }}
                    >
                      Open (view only)
                    </a>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </section>
  );
}

export default TreeManager;
