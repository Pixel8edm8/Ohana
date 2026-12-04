// The suggestion form edits the same fields the schema stores for a
// person. Living status is derived (no deathDate = living), not stored.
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
}
export type PersonChanges = Partial<Omit<Person, "id">>;
export interface PersonSuggestion {
  id: string;
  treeId: string;
  personId: string;
  proposedChanges: PersonChanges;
  status: "pending" | "approved" | "denied";
}
