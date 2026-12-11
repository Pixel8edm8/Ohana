// The stored model is exactly Ohana.xsd: a person carries their links as
// ID fields (spouseID, parent1ID, parent2ID). Children are derived, never
// stored. Only Parent, Child, and Spouse exist — Ward and Guardian were
// erroneous roles with no home in the schema and are gone.
export type RelationKind = 'Parent' | 'Child' | 'Spouse';

export type RelationType = RelationKind;

export interface Member {
  id: string; // xs:positiveInteger
  firstName?: string;
  middleName?: string;
  lastName?: string;
  suffix?: string;
  birthDate?: string;
  deathDate?: string;
  spouseID?: string; // xs:positiveInteger
  parent1ID?: string; // xs:positiveInteger
  parent2ID?: string; // xs:positiveInteger
  bio?: string;
  pronouns?: string;
}

// A relationship is DERIVED from the ID links above — the backend builds it
// from the people on every read. `id` is synthetic (`rel-<from>-<to>-<kind>`).
export interface Relationship {
  id: string;
  fromId: string;
  toId: string;
  kind: RelationKind;
  type: RelationType;
}

// A pending change proposal (a <change> in the tree's <pendingChanges>).
// `id` is the change's index in that list, as a string; `personId` is the
// person it targets (absent for an add). The remaining fields are the
// proposed person values, in schema order.
export interface PendingChange extends Omit<Partial<Member>, 'id'> {
  id: string;
  type: 'add' | 'edit' | 'delete';
  personId?: string;
}

// Living status is derived, never stored: a person is living while they
// have no deathDate.
export function isLivingMember(member: Pick<Member, 'deathDate'>): boolean {
  return member.deathDate === undefined || member.deathDate === '';
}

export type GenealogyLinkCategory = 'parent-child' | 'spouse';

export interface GenealogySymbolSpec {
  category: GenealogyLinkCategory;
  label: string;
  symbolNotation: string;
  description: string;
  strokeDasharray?: string;
  isHorizontalPeer?: boolean;
}
