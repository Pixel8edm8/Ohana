/** @jest-environment jsdom */
import { render, screen } from '@testing-library/react';
import { TreeManager } from '../../src/components/TreeManager';

const TREES = [
  { id: '111', memberCount: 2, pendingCount: 1, isOwner: true, claimed: true },
  { id: '222', memberCount: 0, pendingCount: 0, isOwner: false, claimed: false },
  { id: '333', memberCount: 1, pendingCount: 0, isOwner: false, claimed: true, adminName: 'Bob' },
];

describe('TreeManager', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    global.fetch = (async () => ({
      ok: true,
      status: 200,
      json: async () => TREES,
    })) as unknown as typeof fetch;
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  test('lists my trees, unclaimed trees with a Claim action, and other trees view-only', async () => {
    const opened: string[] = [];
    render(
      <TreeManager
        onOpen={(id) => {
          opened.push(id);
        }}
        profile={{ sub: 'alice-sub', name: 'Alice', email: 'alice@example.com' }}
      />,
    );

    expect(await screen.findByText('My trees')).toBeTruthy();
    expect(screen.getByText('Tree 111')).toBeTruthy();
    expect(screen.getByText('Unclaimed trees')).toBeTruthy();
    expect(screen.getByText('Tree 222')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Claim' })).toBeTruthy();
    expect(screen.getByText('Other trees')).toBeTruthy();
    expect(screen.getByText('Tree 333')).toBeTruthy();
    expect(screen.getByText('Open (view only)')).toBeTruthy();
    // The owner is shown by name, never as a placeholder.
    expect(screen.getByText(/Signed in as Alice/)).toBeTruthy();
    expect(document.body.textContent).not.toContain('placeholder-user');
  });
});
