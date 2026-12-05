import { describeChangeDiff } from '../../src/utils/suggestionDiff';
import type { Member, PendingChange } from '../../src/types/family';

const dad: Member = { id: '1', firstName: 'Dad', lastName: 'D' };
const mom: Member = { id: '2', firstName: 'Mom', lastName: 'M', spouseID: '1' };
const kid: Member = { id: '3', firstName: 'Kid', lastName: 'D', parent1ID: '1' };
const members = [dad, mom, kid];

test('an edit diff shows old → new for each proposed field', () => {
  const change: PendingChange = { id: '0', type: 'edit', personId: '3', lastName: 'Smith', pronouns: 'they/them' };
  const diff = describeChangeDiff(change, members);
  expect(diff.title).toBe('Edit Kid D');
  expect(diff.rows).toEqual([
    { label: 'Last name', from: 'D', to: 'Smith' },
    { label: 'Pronouns', from: '—', to: 'they/them' },
  ]);
});

test('clearing a field reads as (cleared), and a link proposal resolves to a name', () => {
  const change: PendingChange = { id: '0', type: 'edit', personId: '3', bio: '', parent2ID: '2' };
  const diff = describeChangeDiff(change, members);
  expect(diff.rows).toEqual([
    { label: 'Parent 2', from: '—', to: 'Mom M' },
    { label: 'Notes', from: '—', to: '(cleared)' },
  ]);
});

test('an add diff lists the proposed fields from —', () => {
  const change: PendingChange = { id: '0', type: 'add', firstName: 'New', lastName: 'Kid', parent1ID: '1' };
  const diff = describeChangeDiff(change, members);
  expect(diff.title).toBe('Add New Kid');
  expect(diff.rows).toEqual([
    { label: 'First name', from: '—', to: 'New' },
    { label: 'Last name', from: '—', to: 'Kid' },
    { label: 'Parent 1', from: '—', to: 'Dad D' },
  ]);
});

test('a delete diff names the person and says Removed', () => {
  const change: PendingChange = { id: '0', type: 'delete', personId: '3' };
  const diff = describeChangeDiff(change, members);
  expect(diff.title).toBe('Remove Kid D');
  expect(diff.rows).toEqual([{ label: 'Person', from: 'Kid D', to: 'Removed' }]);
});
