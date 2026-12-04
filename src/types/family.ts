export type RelationKind = 'Parent' | 'Child' | 'Sibling' | 'Spouse' | (string & {});

export type RelationType =
  | 'Biological'
  | 'Adoptive'
  | 'Step'
  | 'Foster'
  | 'In-law'
  | (string & {});

export interface Member {
  id: string;
  firstName: string;
  lastName: string;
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
 * Authenticated Google user profile returned by `/api/auth/google` and `/api/auth/me`.
 */
export interface AuthUser {
  sub: string;
  email: string;
  name: string;
  picture?: string;
}

export type GenealogyLinkCategory =
  | 'biological-descent'
  | 'adoptive-descent'
  | 'foster-descent'
  | 'step-descent'
  | 'marriage'
  | 'divorced'
  | 'in-law'
  | 'sibling';

export interface GenealogySymbolSpec {
  category: GenealogyLinkCategory;
  label: string;
  symbolNotation: string;
  description: string;
  strokeDasharray?: string;
  isHorizontalPeer?: boolean;
}