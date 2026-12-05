/** @jest-environment jsdom */
import { fetchTrees, updatePersonInTree } from '../../src/api';

describe('api error messages', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
  });

  test('a failed edit surfaces the plain error message, not the raw JSON body', async () => {
    global.fetch = (async () => ({
      ok: false,
      status: 404,
      text: async () => '{"error":"Person not found"}',
    })) as unknown as typeof fetch;

    await expect(updatePersonInTree('1', 'nope', { firstName: 'X' })).rejects.toThrow(
      'Person not found',
    );
    await expect(updatePersonInTree('1', 'nope', { firstName: 'X' })).rejects.not.toThrow(
      '{"error"',
    );
  });

  test('fetchTrees returns the backend summaries', async () => {
    const trees = [{ id: '1', memberCount: 0, pendingCount: 0, isOwner: true, claimed: true }];
    global.fetch = (async () => ({
      ok: true,
      status: 200,
      json: async () => trees,
    })) as unknown as typeof fetch;

    await expect(fetchTrees()).resolves.toEqual(trees);
  });
});
