import { useEffect, useId, useRef, useState } from "react";
import { addedKey, keyed, withEdit, type IdeaEdits } from "../../../src/idea/edits";
import type { IdeaForm } from "../api";
import { useLinger } from "./Presence";

/** What is being changed: the idea's name, or one feature or part, by key. No key adds one. */
export type Editing = { kind: "name" } | { kind: "feature" | "part"; key: string | null };

const WORDS = {
  name: { title: "Name your idea", name: "Name", hint: "", max: 60 },
  feature: {
    title: "feature",
    name: "What people can do",
    hint: "Swap turns with someone",
    max: 60,
  },
  part: { title: "part", name: "Name", hint: "Notifier", max: 40 },
};

/** Changes one thing about an idea by hand. A dialog, so the page under it holds still. */
export function EditIdea({
  editing,
  form,
  edits,
  onEdits,
  onClose,
}: {
  editing: Editing | null;
  /** The form as Forma read it, without the edits. */
  form: IdeaForm;
  edits: IdeaEdits;
  onEdits: (edits: IdeaEdits) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const open = editing !== null;
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  // Its words stay while it fades away.
  const last = useRef(editing);
  if (editing) last.current = editing;
  const shown = useLinger(open) ? last.current : null;
  const save = (next: IdeaEdits) => {
    onEdits(next);
    onClose();
  };
  return (
    <dialog
      ref={ref}
      className="open-dialog edit-idea"
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      aria-labelledby="edit-idea-title"
    >
      {shown && (
        <Fields
          key={JSON.stringify(shown)}
          editing={shown}
          form={form}
          edits={edits}
          onSave={save}
          onClose={onClose}
        />
      )}
    </dialog>
  );
}

function Fields({
  editing,
  form,
  edits: now,
  onSave,
  onClose,
}: {
  editing: Editing;
  form: IdeaForm;
  edits: IdeaEdits;
  onSave: (edits: IdeaEdits) => void;
  onClose: () => void;
}) {
  const id = useId();
  // As they were on opening: what is saved must not change the words while the dialog fades.
  const [edits] = useState(now);
  const words = WORDS[editing.kind];
  const parts = keyed(form.parts, edits.parts);
  const features = keyed(form.features, edits.features);
  const key = editing.kind === "name" ? null : editing.key;
  const part = editing.kind === "part" ? parts.find((p) => p.key === key)?.item : undefined;
  const feature =
    editing.kind === "feature" ? features.find((f) => f.key === key)?.item : undefined;

  const [name, setName] = useState(
    editing.kind === "name" ? (edits.name ?? form.name ?? "") : ((part ?? feature)?.name ?? ""),
  );
  const [what, setWhat] = useState((part ?? feature)?.what ?? "");
  const [uses, setUses] = useState<string[]>(part?.uses ?? []);

  const trimmed = name.trim();
  const others = (editing.kind === "part" ? parts : editing.kind === "feature" ? features : [])
    .filter((o) => o.key !== key)
    .map((o) => o.item.name.toLowerCase());
  const taken = others.includes(trimmed.toLowerCase());
  const ok = editing.kind === "name" || (trimmed !== "" && !taken);

  const save = () => {
    if (!ok) return;
    if (editing.kind === "name") return onSave({ ...edits, name: trimmed });
    const item = { name: trimmed, what: what.trim() };
    if (editing.kind === "feature")
      return onSave({
        ...edits,
        features: withEdit(edits.features, key ?? addedKey(edits.features), item),
      });
    onSave({
      ...edits,
      parts: withEdit(edits.parts, key ?? addedKey(edits.parts), { ...item, uses }),
    });
  };
  const drop = () => {
    if (editing.kind === "feature")
      onSave({ ...edits, features: withEdit(edits.features, key!, null) });
    if (editing.kind === "part") onSave({ ...edits, parts: withEdit(edits.parts, key!, null) });
  };

  const rest = parts.filter((p) => p.key !== key);
  return (
    <form
      className="open-dialog-body"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <header>
        <h2 id="edit-idea-title">
          {editing.kind === "name"
            ? words.title
            : key === null
              ? `Add a ${words.title}`
              : `Change this ${words.title}`}
        </h2>
        <button type="button" className="panel-close" onClick={onClose} aria-label="Close">
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
            <path
              d="M4 4l8 8M12 4l-8 8"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
        </button>
      </header>
      <label htmlFor={`${id}-name`}>{words.name}</label>
      <input
        id={`${id}-name`}
        value={name}
        maxLength={words.max}
        placeholder={words.hint}
        onChange={(e) => setName(e.target.value)}
        aria-invalid={taken}
        aria-describedby={`${id}-taken`}
        autoComplete="off"
        autoFocus
      />
      {editing.kind !== "name" && (
        <>
          {/* Its line is always kept, so the fields never move. */}
          <p className="edit-idea-taken" id={`${id}-taken`} aria-live="polite">
            {taken ? `There is already one called ${trimmed}.` : ""}
          </p>
          <label htmlFor={`${id}-what`}>
            {editing.kind === "part" ? "Its job" : "More about it"}
          </label>
          <textarea
            id={`${id}-what`}
            value={what}
            maxLength={200}
            rows={3}
            onChange={(e) => setWhat(e.target.value)}
          />
        </>
      )}
      {editing.kind === "part" && rest.length > 0 && (
        <fieldset>
          <legend>What it uses</legend>
          <div>
            {rest.map((p) => (
              <button
                key={p.key}
                type="button"
                className="idea-chip"
                aria-pressed={uses.includes(p.key)}
                onClick={() =>
                  setUses((u) => (u.includes(p.key) ? u.filter((x) => x !== p.key) : [...u, p.key]))
                }
              >
                {p.item.name}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      <footer>
        {key !== null && (
          <button type="button" className="link-btn" onClick={drop}>
            Drop this {words.title}
          </button>
        )}
        <button type="submit" className="btn btn-ink" disabled={!ok}>
          {editing.kind !== "name" && key === null ? `Add ${words.title}` : "Save"}
        </button>
      </footer>
    </form>
  );
}
