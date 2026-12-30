import { useMemo } from "react";
import type { Evidence, Finding, ScanPayload } from "../api";
import { byDoc, checkGroups, featureOf, isAlert, type CheckGroup } from "../checks";
import type { ModelIndex } from "../model";
import type { Route } from "../route";
import { cx } from "./DocMapView";
import { SourceLink } from "./SourceLink";
import { useMatchCursor, type MatchState, type SearchStep } from "../search";
import { ownLine } from "./NextSteps";
import { useListKeys } from "./Shortcuts";
import { Lines } from "./Lines";
import { EmptyMark } from "./Icon";

interface Props {
  scan: ScanPayload;
  ix: ModelIndex;
  route: Route;
  navigate: (next: Partial<Route>, opts?: { replace?: boolean }) => void;
  query: string;
  step: SearchStep;
  onMatchCount: (m: MatchState | null) => void;
}

/** Docs listed open before the rest fold away. */
const OPEN_DOCS = 6;

export function ChecksView({ scan, ix, route, navigate, query, step, onMatchCount }: Props) {
  const q = query.trim().toLowerCase();
  const all = scan.verification.findings;
  const shown = useMemo(
    () =>
      q
        ? all.filter(
            (f) =>
              f.message.toLowerCase().includes(q) ||
              f.claim.text.toLowerCase().includes(q) ||
              f.claim.anchor.path.toLowerCase().includes(q),
          )
        : all,
    [all, q],
  );
  // The discrepancies by kind, then what was matched to code, last since it needs no fixing.
  const groups = useMemo(() => {
    const matched = matchedGroup(shown);
    return matched ? [...checkGroups(shown), matched] : checkGroups(shown);
  }, [shown]);
  // Enter in the search box opens each group of matching checks in turn.
  const matchList = useMemo(() => (q ? groups.map((g) => g.id) : null), [q, groups]);
  useMatchCursor(
    matchList,
    step,
    (id) => navigate({ entity: id }, { replace: true }),
    onMatchCount,
  );

  const selected = groups.find((g) => g.id === route.entity) ?? groups[0];
  useListKeys(
    groups.map((g) => g.id),
    selected?.id,
    (id) => navigate({ entity: id }, { replace: true }),
  );
  const open = (path: string, line: number) => navigate({ doc: path, line });
  const alerts = all.filter(isAlert).length;

  if (all.length === 0) {
    return (
      <main className="view-empty">
        <EmptyMark name="checks" />
        <h1>Nothing to check yet</h1>
        <p>
          Forma checks values the docs state ("Session expiry: 24 hours") against the code and
          against each other, and files that ticked tasks name against the repo. None of the docs
          state values or name files that could be checked.
        </p>
      </main>
    );
  }

  // Nothing disagrees: one calm page, with the requirements and tasks that were matched to code
  // listed under it, each with the files that match.
  if (alerts === 0 && !q) {
    const matched = matchedGroup(all);
    return (
      <main className="checks-calm">
        <div className="view-empty">
          <EmptyMark name="checks" />
          <h1>Nothing disagrees</h1>
          <p>
            Forma compared the values the docs state and the files they name with each other and
            with the code, and found nothing that disagrees.
          </p>
        </div>
        {matched && <Group group={matched} ix={ix} onOpen={open} heading="h2" />}
      </main>
    );
  }

  return (
    <div className="split">
      <nav className="entity-list" aria-label="Checks">
        <h2>
          {alerts === 0
            ? "No discrepancies"
            : `${alerts} ${alerts === 1 ? "discrepancy" : "discrepancies"}`}
        </h2>
        <ul>
          {groups.map((g) => (
            <li key={g.id}>
              <button
                type="button"
                className={cx(
                  "entity-item",
                  "check-group-item",
                  isAlert(g.findings[0]!) && "is-alert",
                )}
                aria-current={g.id === selected?.id ? "true" : undefined}
                data-list-id={g.id}
                onClick={() => navigate({ entity: g.id })}
                title={g.title}
              >
                <span className="entity-item-name">{g.title}</span>
                <span className="entity-item-meta">{g.findings.length}</span>
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <main className="entity-main" aria-label="Check results">
        {selected ? (
          <Group key={selected.id} group={selected} ix={ix} onOpen={open} />
        ) : q ? (
          <p className="view-empty">No checks match “{query.trim()}”.</p>
        ) : (
          <div className="view-empty">
            <EmptyMark name="checks" />
            <h1>Nothing disagrees</h1>
            <p>
              Forma compared the values the docs state and the files they name with each other and
              with the code, and found nothing that disagrees.
            </p>
          </div>
        )}
      </main>
    </div>
  );
}

/** Requirements and tasks matched to code by their words: not discrepancies, but worth a look. */
function matchedGroup(findings: Finding[]): CheckGroup | null {
  const matched = findings.filter((f) => f.kind === "work-vs-code");
  if (!matched.length) return null;
  const n = matched.length;
  return {
    id: "matched",
    title: "Matched to code",
    note: `${n} ${n === 1 ? "item" : "items"} the docs call done or planned, with the files whose names share their words. A match by words is a hint, not a proof.`,
    findings: matched,
  };
}

function Group({
  group,
  ix,
  onOpen,
  heading: Heading = "h1",
}: {
  group: CheckGroup;
  ix: ModelIndex;
  onOpen: (path: string, line: number) => void;
  heading?: "h1" | "h2";
}) {
  const docs = byDoc(group.findings);
  return (
    <article className="checks">
      <header className="checks-head">
        <Heading>{group.title}</Heading>
        <p>
          <Lines of={group.note.split(/(?<=\.) (?=[A-Z])/)} />
        </p>
      </header>
      {docs.map(([path, findings], i) => {
        const feature = findings
          .map((f) => (f.claim.entityId ? featureOf(ix, f.claim.entityId) : null))
          .find(Boolean);
        const name = feature ? ix.byId.get(feature)?.name : null;
        return (
          <details key={path} className="check-doc" open={i < OPEN_DOCS}>
            <summary>
              <span className="check-doc-path">{path}</span>
              {name && <span className="check-doc-feature">{name}</span>}
              <span className="check-doc-count">{findings.length}</span>
            </summary>
            <ol className="check-list">
              {findings.map((f) => (
                <FindingRow key={f.id} f={f} onOpen={onOpen} />
              ))}
            </ol>
          </details>
        );
      })}
    </article>
  );
}

const SIGN: Partial<Record<Finding["status"], string>> = {
  contradicted: "≠",
  verified: "=",
};

function FindingRow({ f, onOpen }: { f: Finding; onOpen: (path: string, line: number) => void }) {
  return (
    <li className={cx("check", `check-${f.status}`)}>
      <button
        type="button"
        className="check-line"
        onClick={() => onOpen(f.claim.anchor.path, f.claim.anchor.startLine)}
        title={`Open ${f.claim.anchor.path} at line ${f.claim.anchor.startLine}`}
      >
        L{f.claim.anchor.startLine}
      </button>
      <div className="check-body">
        <blockquote className="check-quote">{f.claim.text}</blockquote>
        {f.evidence.length > 0 && (
          <ul className="check-evidence">
            {f.evidence.map((e, i) => (
              <EvidenceLine key={i} e={e} sign={SIGN[f.status]} onOpen={onOpen} />
            ))}
          </ul>
        )}
        <p className="check-msg">{ownLine(f.message, f.claim.anchor)}</p>
      </div>
    </li>
  );
}

function EvidenceLine({
  e,
  sign,
  onOpen,
}: {
  e: Evidence;
  sign?: string;
  onOpen: (path: string, line: number) => void;
}) {
  return (
    <li>
      {sign && (
        <span className="check-sign" aria-hidden="true">
          {sign}
        </span>
      )}
      <code className={cx("check-ev", e.kind === "doc" && "is-doc")}>{e.label}</code>
      <SourceLink anchor={e.anchor} onOpen={onOpen} />
    </li>
  );
}
