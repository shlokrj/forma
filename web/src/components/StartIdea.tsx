import { useEffect, useId, useRef, useState } from "react";
import { MAX_IDEA } from "../../../src/idea/types";
import { useAgentStatus } from "../agentStatus";
import {
  draftName,
  draftNote,
  keepUnsent,
  loadDrafts,
  newDraft,
  removeDraft,
  saveDraft,
  signature,
  unsentIdea,
  type IdeaDraft,
} from "../ideaDraft";
import { ideaHash } from "../route";
import { useShaping } from "../shaping";
import { useStored } from "../stored";
import { Busy } from "./Busy";
import { Dialog } from "./Dialog";
import { isRepo } from "./OpenProject";
import { StartBox, StartList } from "./StartBox";

const EXAMPLES: { label: string; text: string }[] = [
  {
    label: "Chores for roommates",
    text: "A phone app for roommates to split chores. People can add a chore, swap turns with someone and see who is behind. It reminds whoever is next.",
  },
  {
    label: "Birds in a recording",
    text: "A web app for birdwatchers. They upload a recording from a walk, an AI model names the birds in it, and it keeps a list of what they heard, where and when.",
  },
];

const PLACEHOLDER = "An app for… People can… It should never…";

/** Enough to go on. */
const enoughWords = (text: string) => text.trim().split(/\s+/).length >= 3;

/** How much room is left, once that matters; until then, who reads it. */
function useHint(text: string, say: string) {
  const status = useAgentStatus();
  const left = MAX_IDEA - text.length;
  if (left < 500) return `${left.toLocaleString()} characters left`;
  return status?.ready ? `${say} ${status.provider} reads it.` : say;
}

interface FormProps {
  /** A link to a repo was put in its place: that is a project to open. */
  onLink: (link: string) => void;
  /** It has form, and its page is about to show. */
  onStarted?: () => void;
}

/** Write an idea and it is given form in the same box, then opened. The ones before are under it. */
export function IdeaForm({
  onLink,
  onStarted,
  id,
  rows,
  onAll,
  current,
}: FormProps & {
  /** The field's, for what puts the cursor in it. */
  id?: string;
  /** List exactly this many lines, so the box they are in is always the same height. */
  rows?: number;
  /** Where all of them are, when there are more than that. */
  onAll?: () => void;
  /** The idea on the page now. */
  current?: string;
}) {
  const own = useId();
  const [text, setText] = useState(unsentIdea);
  /** One written down before there was anything to show for it, taken up again. */
  const begun = useRef<string | null>(null);
  const all = useStored(loadDrafts);
  const ideas = all.slice(0, rows ?? all.length);
  const field = useRef<HTMLTextAreaElement & HTMLInputElement>(null);
  const { busy, error, run, stop } = useShaping();
  const write = (next: string) => {
    // A link to a repo is a project: it goes on the other side, ready to open.
    if (isRepo(next)) return onLink(next.trim());
    setText(next);
    keepUnsent(next);
  };
  const start = async () => {
    const form = await run(text, []);
    if (!form) return;
    const draft = { ...newDraft(text), form, shapedFrom: signature(text, []) };
    if (begun.current) removeDraft(begun.current);
    saveDraft(draft);
    keepUnsent("");
    location.hash = ideaHash(draft.id);
    onStarted?.();
  };
  const take = (words: string, from: string | null) => {
    write(words);
    begun.current = from;
    field.current?.focus();
  };
  const open = (d: IdeaDraft) => {
    if (d.id === current) return () => onStarted?.();
    return d.form ? ideaHash(d.id) : () => take(d.text, d.id);
  };
  return (
    <StartBox
      id={id ?? own}
      label="Your idea"
      lines
      value={text}
      maxLength={MAX_IDEA}
      onChange={write}
      onSubmit={() => void start()}
      placeholder={PLACEHOLDER}
      field={field}
      hint={useHint(text, "A sentence or two is enough.")}
      error={error}
      action="Give it form"
      ready={enoughWords(text)}
      busy={busy && <Busy title="Giving your idea form" note={text} onStop={stop} />}
    >
      <StartList
        title={ideas.length ? "Your ideas" : "Or try one"}
        {...(onAll && all.length > ideas.length && { all: { count: all.length, go: onAll } })}
        items={[
          ...ideas.map((d) => ({
            key: d.id,
            name: draftName(d),
            note: d.id === current ? "Open now" : draftNote(d),
            here: d.id === current,
            go: open(d),
            ...(!rows && {
              drop: { word: "Delete", sure: "Delete it", go: () => removeDraft(d.id) },
            }),
          })),
          ...EXAMPLES.slice(0, rows ? rows - ideas.length : ideas.length ? 0 : 2).map((e) => ({
            key: e.label,
            name: e.label,
            note: "An example",
            go: () => take(e.text, null),
          })),
        ]}
      />
    </StartBox>
  );
}

/** "New idea", and every idea kept, from anywhere but the home page's own box. */
export function IdeaDialog({
  open,
  onClose,
  onLink,
  current,
}: {
  open: boolean;
  onClose: () => void;
  onLink: (link: string) => void;
  current?: string;
}) {
  return (
    <Dialog open={open} onClose={onClose} title="Start an idea">
      <IdeaForm onStarted={onClose} onLink={onLink} {...(current !== undefined && { current })} />
    </Dialog>
  );
}

/** The words an idea was given form from, to change and give form again. */
export function EditWords({
  open,
  text,
  onShape,
  onClose,
  busy,
  onStop,
  error,
}: {
  open: boolean;
  text: string;
  onShape: (text: string) => void;
  onClose: () => void;
  busy: boolean;
  onStop: () => void;
  error: string | null;
}) {
  return (
    <Dialog
      open={open}
      onClose={() => {
        onStop();
        onClose();
      }}
      title="Edit the idea"
    >
      <Words {...{ text, onShape, busy, onStop, error }} />
    </Dialog>
  );
}

function Words({
  text: was,
  onShape,
  busy,
  onStop,
  error,
}: {
  text: string;
  onShape: (text: string) => void;
  busy: boolean;
  onStop: () => void;
  error: string | null;
}) {
  const id = useId();
  const [text, setText] = useState(was);
  const field = useRef<HTMLTextAreaElement & HTMLInputElement>(null);
  // The cursor goes after what is there, not before it.
  useEffect(() => {
    const el = field.current;
    el?.setSelectionRange(el.value.length, el.value.length);
  }, []);
  return (
    <StartBox
      id={id}
      label="Your idea"
      lines
      value={text}
      maxLength={MAX_IDEA}
      onChange={setText}
      onSubmit={() => onShape(text)}
      placeholder={PLACEHOLDER}
      field={field}
      hint={useHint(text, "Your changes and answers are kept.")}
      error={error}
      action="Give it form"
      ready={enoughWords(text)}
      busy={busy && <Busy title="Giving your idea form again" note={text} onStop={onStop} />}
    />
  );
}
