import { useState } from "react";
import type { FormEvent } from "react";
import type { Person, PersonChanges } from "../types/suggestionTypes";
import {
  submitDeletePersonSuggestion,
  submitNewPersonSuggestion,
  submitPersonSuggestion,
} from "../services/suggestionService";
// The dialog is a fixed overlay; without this import the backdrop/dialog
// classes never apply and the form renders unstyled inside the tree canvas.
import "../styles/suggestions.css";

interface Props {
  person: Person | null;
  treeId: string;
  onClose: () => void;
  // 'edit' suggests corrections to the selected person; 'add' suggests a
  // whole new person (used from the shared-link collaborator view);
  // 'delete' suggests removing the selected person.
  mode?: "edit" | "add" | "delete";
}

interface SuggestionFormProps {
  person: Person | null;
  treeId: string;
  onClose: () => void;
  mode: "edit" | "add";
}

type EditableField =
  | "firstName"
  | "middleName"
  | "lastName"
  | "suffix"
  | "birthDate"
  | "deathDate"
  | "bio"
  | "pronouns";

export default function PersonSuggestionFeature({ person, treeId, onClose, mode = "edit" }: Props) {
  const [showForm, setShowForm] = useState(mode === "add");
  const [showDelete, setShowDelete] = useState(mode === "delete");
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteMessage, setDeleteMessage] = useState("");
  const [submitted, setSubmitted] = useState(false);

  if (mode === "add") {
    return <SuggestionForm person={null} treeId={treeId} onClose={onClose} mode="add" />;
  }

  if (!person) return null;

  function close() {
    setShowForm(false);
    onClose();
  }

  async function handleDeleteSubmit() {
    setDeleteMessage("");
    try {
      setDeleteLoading(true);
      await submitDeletePersonSuggestion(treeId, person!.id);
      setSubmitted(true);
    } catch (error) {
      setDeleteMessage(error instanceof Error ? error.message : "Could not submit suggestion.");
    } finally {
      setDeleteLoading(false);
    }
  }

  if (submitted) {
    return (
      <div className="suggestion-backdrop" onMouseDown={onClose}>
        <section className="suggestion-dialog" role="dialog" aria-modal="true"
          onMouseDown={(event) => event.stopPropagation()}>
          <h2>Suggestion submitted</h2>
          <p>Your suggestion has been sent to the tree administrator for review.</p>
          <div className="suggestion-actions">
            <button type="button" onClick={onClose}>Close</button>
          </div>
        </section>
      </div>
    );
  }

  if (showDelete) {
    return (
      <div className="suggestion-backdrop" onMouseDown={close}>
        <section className="suggestion-dialog" role="dialog" aria-modal="true"
          aria-labelledby="suggestion-delete-title" onMouseDown={(event) => event.stopPropagation()}>
          <h2 id="suggestion-delete-title">Suggest removing {person.firstName} {person.lastName}?</h2>
          <p>
            This suggests the person be removed from the tree, along with
            their relationship links. Nothing is removed until the tree
            administrator approves it.
          </p>
          {deleteMessage && <p className="suggestion-error" role="alert">{deleteMessage}</p>}
          <div className="suggestion-actions">
            <button type="button" className="suggestion-secondary" onClick={close}>Cancel</button>
            <button type="button" disabled={deleteLoading} onClick={() => void handleDeleteSubmit()}>
              {deleteLoading ? "Submitting..." : "Submit removal suggestion"}
            </button>
          </div>
        </section>
      </div>
    );
  }

  if (!showForm) {
    return (
      <div className="suggestion-backdrop" onMouseDown={close}>
        <section className="suggestion-dialog" role="dialog" aria-modal="true"
          aria-labelledby="suggestion-question" onMouseDown={(event) => event.stopPropagation()}>
          <h2 id="suggestion-question">Would you like to suggest changes?</h2>
          <p>
            You selected {person.firstName} {person.lastName}. You can suggest
            corrections to this person&apos;s information for the tree administrator
            to review.
          </p>
          <div className="suggestion-actions">
            <button type="button" className="suggestion-secondary" onClick={close}>No</button>
            <button type="button" onClick={() => setShowForm(true)}>Yes, continue</button>
          </div>
          <div className="suggestion-actions" style={{ marginTop: 8 }}>
            <button type="button" className="suggestion-secondary" onClick={() => setShowDelete(true)}>
              Suggest removal instead
            </button>
          </div>
        </section>
      </div>
    );
  }

  return <SuggestionForm person={person} treeId={treeId} onClose={close} mode="edit" />;
}

function SuggestionForm({ person, treeId, onClose, mode }: SuggestionFormProps) {
  const isAdd = mode === "add";
  const [form, setForm] = useState({
    firstName: person?.firstName ?? "",
    middleName: person?.middleName ?? "",
    lastName: person?.lastName ?? "",
    suffix: person?.suffix ?? "",
    birthDate: person?.birthDate ?? "",
    deathDate: person?.deathDate ?? "",
    isLiving: !person?.deathDate,
    bio: person?.bio ?? "",
    pronouns: person?.pronouns ?? "",
  });
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [submitted, setSubmitted] = useState(false);

  function updateField(field: EditableField | "isLiving", value: string | boolean) {
    setForm((previous) => ({ ...previous, [field]: value }));
  }

  function collectChanges(): PersonChanges {
    const changes: PersonChanges = {};
    const textFields: EditableField[] = ["firstName", "middleName", "lastName", "suffix", "birthDate", "bio", "pronouns"];
    for (const field of textFields) {
      const original = person?.[field] ?? "";
      if (form[field] !== original) {
        // An empty string clears the field; it survives JSON, unlike undefined.
        changes[field] = form[field];
      }
    }
    // Living is derived from deathDate, not stored: clearing a death date
    // is expressed as an empty deathDate, which the backend omits on save.
    const originalDeath = person?.deathDate ?? "";
    if (form.isLiving) {
      if (originalDeath !== "") changes.deathDate = "";
    } else if (form.deathDate !== originalDeath) {
      changes.deathDate = form.deathDate;
    }
    return changes;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");

    if (isAdd) {
      const proposed: PersonChanges = {};
      for (const field of ["firstName", "middleName", "lastName", "suffix", "birthDate", "bio", "pronouns"] as EditableField[]) {
        if (form[field] !== "") proposed[field] = form[field];
      }
      if (!form.isLiving && form.deathDate !== "") proposed.deathDate = form.deathDate;
      if (!proposed.firstName || !proposed.lastName) {
        setMessage("A first name and a last name are required.");
        return;
      }
      try {
        setLoading(true);
        await submitNewPersonSuggestion(treeId, proposed);
        setSubmitted(true);
      } catch (error) {
        setMessage(error instanceof Error ? error.message : "Could not submit suggestion.");
      } finally {
        setLoading(false);
      }
      return;
    }

    if (!person) return;
    const changes = collectChanges();
    if (Object.keys(changes).length === 0) {
      setMessage("No changes have been made.");
      return;
    }

    try {
      setLoading(true);
      await submitPersonSuggestion(treeId, person.id, changes);
      setSubmitted(true);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not submit suggestion.");
    } finally {
      setLoading(false);
    }
  }

  if (submitted) {
    return (
      <div className="suggestion-backdrop" onMouseDown={onClose}>
        <section className="suggestion-dialog" role="dialog" aria-modal="true"
          onMouseDown={(event) => event.stopPropagation()}>
          <h2>Suggestion submitted</h2>
          <p>Your suggestion has been sent to the tree administrator for review.</p>
          <div className="suggestion-actions">
            <button type="button" onClick={onClose}>Close</button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="suggestion-backdrop" onMouseDown={onClose}>
      <section className="suggestion-dialog suggestion-form-dialog" role="dialog"
        aria-modal="true" aria-labelledby="suggestion-form-title"
        onMouseDown={(event) => event.stopPropagation()}>
        <button className="suggestion-close" type="button" onClick={onClose}
          aria-label="Close">×</button>
        <h2 id="suggestion-form-title">{isAdd ? "Suggest a new person" : "Suggest changes"}</h2>
        <p>
          {isAdd
            ? "Suggest a person to add to this tree. Admin approval required."
            : `Suggest edits to ${person?.firstName} ${person?.lastName}'s information. Admin approval required.`}
        </p>

        <form onSubmit={handleSubmit}>
          <div className="suggestion-grid">
            <label>First name
              <input value={form.firstName} required
                onChange={(e) => updateField("firstName", e.target.value)} />
            </label>
            <label>Middle name
              <input value={form.middleName}
                onChange={(e) => updateField("middleName", e.target.value)} />
            </label>
            <label>Last name
              <input value={form.lastName} required
                onChange={(e) => updateField("lastName", e.target.value)} />
            </label>
            <label>Suffix
              <input value={form.suffix}
                onChange={(e) => updateField("suffix", e.target.value)} />
            </label>
            <label>Pronouns
              <input value={form.pronouns} placeholder="he/him, she/her, they/them"
                onChange={(e) => updateField("pronouns", e.target.value)} />
            </label>
            <label>Birth date
              <input type="date" value={form.birthDate}
                onChange={(e) => updateField("birthDate", e.target.value)} />
            </label>
            <label>Death date
              <input type="date" value={form.deathDate} disabled={form.isLiving}
                onChange={(e) => updateField("deathDate", e.target.value)} />
            </label>
            <label className="suggestion-living">
              <input type="checkbox" checked={form.isLiving}
                onChange={(e) => updateField("isLiving", e.target.checked)} />
              Living
            </label>
            <label className="suggestion-wide">Additional information
              <textarea rows={3} value={form.bio}
                onChange={(e) => updateField("bio", e.target.value)} />
            </label>
          </div>

          <p className="suggestion-notice">
            Your suggestion will be updated after admin approval.
          </p>
          {message && <p className="suggestion-error" role="alert">{message}</p>}
          <div className="suggestion-actions">
            <button type="button" className="suggestion-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" disabled={loading}>
              {loading ? "Submitting..." : "Submit suggestion"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
