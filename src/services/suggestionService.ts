import { API_BASE_URL, apiFetch } from "../api";
import { authHeaders } from "../auth";
import type { PersonChanges } from "../types/suggestionTypes";

// One API host for the whole app — see src/api.ts. A suggestion is a
// <change> in the tree's <pendingChanges> (Ohana.xsd); the backend stores
// only the change type, the person id, and the proposed field values, so
// there is no reason or author to send.
export async function submitPersonSuggestion(
  treeId: string,
  personId: string,
  proposedChanges: PersonChanges,
): Promise<unknown> {
  const response = await apiFetch(`${API_BASE_URL}/api/trees/${encodeURIComponent(treeId)}/changes`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify({
      type: "edit",
      personId,
      data: proposedChanges,
    }),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(detail || "Could not submit suggestion.");
  }

  return response.json().catch(() => ({}));
}

export async function submitNewPersonSuggestion(
  treeId: string,
  proposedPerson: PersonChanges,
): Promise<unknown> {
  const response = await apiFetch(`${API_BASE_URL}/api/trees/${encodeURIComponent(treeId)}/changes`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify({
      type: "add",
      data: proposedPerson,
    }),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(detail || "Could not submit suggestion.");
  }

  return response.json().catch(() => ({}));
}

// A collaborator proposes removing a person: a 'delete' change on them.
// Nothing is removed until the owner approves it.
export async function submitDeletePersonSuggestion(
  treeId: string,
  personId: string,
): Promise<unknown> {
  const response = await apiFetch(`${API_BASE_URL}/api/trees/${encodeURIComponent(treeId)}/changes`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify({
      type: "delete",
      personId,
    }),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(detail || "Could not submit suggestion.");
  }

  return response.json().catch(() => ({}));
}

// A collaborator proposes a relationship between two people. A link is an
// ID field on one of them, so this becomes one 'edit' suggestion on that
// person: Parent sets the child's parent1ID/parent2ID, Child the same
// from the other side, Spouse sets spouseID. The review menu shows it as
// a from → to change.
export async function submitLinkSuggestion(
  treeId: string,
  fromId: string,
  toId: string,
  kind: 'Parent' | 'Child' | 'Spouse',
  members: Array<{ id: string; parent1ID?: string; parent2ID?: string; spouseID?: string }>,
): Promise<unknown> {
  const byId = new Map(members.map((m) => [m.id, m]));
  let personId: string;
  let data: PersonChanges;
  if (kind === 'Parent') {
    // fromId is the parent of toId: the link lives on the child.
    const child = byId.get(toId);
    if (!child) throw new Error('That person is not in this tree.');
    if (!child.parent1ID) {
      personId = toId;
      data = { parent1ID: fromId };
    } else if (!child.parent2ID) {
      personId = toId;
      data = { parent2ID: fromId };
    } else {
      throw new Error('That person already has two parents.');
    }
  } else if (kind === 'Child') {
    // fromId is the child of toId: the link lives on fromId.
    const child = byId.get(fromId);
    if (!child) throw new Error('That person is not in this tree.');
    if (!child.parent1ID) {
      personId = fromId;
      data = { parent1ID: toId };
    } else if (!child.parent2ID) {
      personId = fromId;
      data = { parent2ID: toId };
    } else {
      throw new Error('That person already has two parents.');
    }
  } else {
    personId = fromId;
    data = { spouseID: toId };
  }
  return submitPersonSuggestion(treeId, personId, data);
}
