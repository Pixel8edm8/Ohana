import { API_BASE_URL } from "../api";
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
  const response = await fetch(`${API_BASE_URL}/api/trees/${encodeURIComponent(treeId)}/changes`, {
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
  const response = await fetch(`${API_BASE_URL}/api/trees/${encodeURIComponent(treeId)}/changes`, {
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
