import type { Member, PendingChange } from '../types/family';

// One place that turns a pending suggestion into "what changes, from what
// to what", so the review menu and the set-aside overlay show the same
// diff. ID links resolve to names; an empty proposal clears the field;
// a missing old value reads as "—".
export interface ChangeDiffRow {
  label: string;
  from: string;
  to: string;
}

export interface ChangeDiff {
  title: string;
  rows: ChangeDiffRow[];
}

const FIELD_LABELS: Record<string, string> = {
  firstName: 'First name',
  middleName: 'Middle name',
  lastName: 'Last name',
  suffix: 'Suffix',
  birthDate: 'Born',
  deathDate: 'Died',
  spouseID: 'Spouse',
  parent1ID: 'Parent 1',
  parent2ID: 'Parent 2',
  bio: 'Notes',
  pronouns: 'Pronouns',
};

const FIELD_ORDER = [
  'firstName',
  'middleName',
  'lastName',
  'suffix',
  'birthDate',
  'deathDate',
  'spouseID',
  'parent1ID',
  'parent2ID',
  'bio',
  'pronouns',
] as const;

function memberName(member: Member | undefined, fallback: string): string {
  if (!member) return fallback;
  const name = `${member.firstName ?? ''} ${member.middleName ?? ''} ${member.lastName ?? ''}`.replace(/\s+/g, ' ').trim();
  return name || fallback;
}

function displayValue(field: string, value: string | undefined, members: Member[]): string {
  if (value === undefined) return '—';
  if (value === '') return '(cleared)';
  if (field === 'spouseID' || field === 'parent1ID' || field === 'parent2ID') {
    return memberName(
      members.find((m) => m.id === value),
      `Person ${value}`,
    );
  }
  return value;
}

export function describeChangeDiff(change: PendingChange, members: Member[]): ChangeDiff {
  const target = change.personId ? members.find((m) => m.id === change.personId) : undefined;
  const proposedName = [change.firstName, change.middleName, change.lastName].filter(Boolean).join(' ');

  if (change.type === 'delete') {
    return {
      title: `Remove ${memberName(target, `person ${change.personId ?? ''}`)}`,
      rows: [
        {
          label: 'Person',
          from: memberName(target, `person ${change.personId ?? ''}`),
          to: 'Removed',
        },
      ],
    };
  }

  if (change.type === 'add') {
    const rows: ChangeDiffRow[] = [];
    for (const field of FIELD_ORDER) {
      const value = change[field];
      if (value === undefined || value === '') continue;
      rows.push({ label: FIELD_LABELS[field], from: '—', to: displayValue(field, value, members) });
    }
    return { title: `Add ${proposedName || 'a new person'}`, rows };
  }

  // Edit: only the fields the suggestion actually proposes, old → new.
  const rows: ChangeDiffRow[] = [];
  for (const field of FIELD_ORDER) {
    const proposed = change[field];
    if (proposed === undefined) continue;
    const saved = target?.[field as keyof Member] as string | undefined;
    if (proposed === saved) continue;
    rows.push({
      label: FIELD_LABELS[field],
      from: displayValue(field, saved, members),
      to: displayValue(field, proposed, members),
    });
  }
  return { title: `Edit ${memberName(target, `person ${change.personId ?? ''}`)}`, rows };
}
