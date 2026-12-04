import type { PersonChanges } from "../types/suggestionTypes";

export async function submitPersonSuggestion(
  treeId: string,
  personId: string,
  proposedChanges: PersonChanges,
  reason: string
): Promise<unknown> {
  const response = await fetch(`http://localhost:3000/api/trees/${encodeURIComponent(treeId)}/changes`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      type: "edit",
      personId,
      data: proposedChanges,
      reason,
    }),
  });
if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(detail || "Could not submit suggestion.");
  }

  return response.json().catch(() => ({}));
}
