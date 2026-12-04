export type RelationKind = 'Parent' | 'Child' | 'Ward' | 'Guardian' | 'Spouse';

// With the five-kind restriction, a relationship's type is always its kind.
// (The old open-ended type — Biological, Adoptive, Step, Foster, ... — is
// gone; the server overwrites `type` with `kind` on every write.)
export type RelationType = RelationKind;

export interface Member {
  id: string;
  firstName: string;
  middlename?: string;
  lastName: string;
  suffix?: string;
  preferredName?: string;
  pronouns?: string;
  birthDate?: string;
  deathDate?: string;
  isLiving: boolean;
  notes?: string;
}

export interface Relationship {
  id: string;
  fromId: string;
  toId: string;
  kind: RelationKind;
  type: RelationType;
  notes?: string;
}

/**
 * Collaborator suggestion persisted in `Ohana.xml` under `<suggestion>`.
 */
export type SuggestionAction =
  | 'add-member'
  | 'add-relationship'
  | 'edit-member'
  | 'delete-relationship';

export type SuggestionStatus = 'pending' | 'approved' | 'rejected';

export interface TreeSuggestion {
  id: string;
  action: SuggestionAction;
  status: SuggestionStatus;
  submittedBy: string;
  createdAt: string;
  notes?: string;
  member?: Partial<Member>;
  relationship?: Partial<Relationship>;
}

/**
 * Normalized visual categories covering only Parent/Child, Guardian/Ward, and Spouse.
 */
export type GenealogyLinkCategory = 'parent-child' | 'guardian-ward' | 'spouse';

export interface GenealogySymbolSpec {
  category: GenealogyLinkCategory;
  label: string;
  symbolNotation: string;
  description: string;
  strokeDasharray?: string;
  isHorizontalPeer?: boolean;
}