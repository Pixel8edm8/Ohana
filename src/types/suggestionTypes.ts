// The suggestion form edits the same fields the schema stores for a
// person. Living status is derived (no deathDate = living), not stored.
// The ID links (spouseID, parent1ID, parent2ID) are included because a
// link suggestion is an edit that sets one of them.
export interface Person {
  id: string;
  firstName?: string;
  middleName?: string;
  lastName?: string;
  suffix?: string;
  birthDate?: string;
  deathDate?: string;
  bio?: string;
  pronouns?: string;
  spouseID?: string;
  parent1ID?: string;
  parent2ID?: string;
}
export type PersonChanges = Partial<Omit<Person, "id">>;
export interface PersonSuggestion {
  id: string;
  treeId: string;
  personId: string;
  proposedChanges: PersonChanges;
  status: "pending" | "approved" | "denied";
}
