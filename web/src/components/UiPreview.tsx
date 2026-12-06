import type { DesignToken, Entity } from "../api";
import { sketchOf, themeFrom, type UiElement } from "../uiSpec";
import { cx } from "./DocMapView";
import { SourceLink } from "./SourceLink";

interface Props {
  entity: Entity;
  tokens: DesignToken[];
  onSource: (path: string, line: number) => void;
}

const PLACEHOLDER: Record<string, string> = {
  email: "name@example.com",
  password: "••••••••",
  search: "Search",
  number: "0",
  text: "",
};

/** A sketch of a UI component, drawn from the lines that describe it. */
export function UiPreview({ entity, tokens, onSource }: Props) {
  const sketch = sketchOf(entity);
  if (!sketch.drawable) return null;
  const theme = themeFrom(tokens);
  const drawn = sketch.elements.filter((e) => e.kind !== "note");
  const notes = sketch.elements.filter((e) => e.kind === "note");
  const isForm = drawn.some((e) => e.kind === "input" || e.kind === "select");
  const file = entity.sources[0]?.anchor.path.split("/").pop();
  const describe = drawn.map(describeElement).join(", ");

  return (
    <figure className="uipv">
      <div
        className={cx("uipv-frame", isForm && "is-form")}
        role="img"
        aria-label={`Sketch of ${entity.name}: ${describe}`}
        style={
          {
            "--pv-primary": theme.primary,
            "--pv-radius": theme.radius,
            "--pv-font": theme.font ? `${theme.font}, var(--sans)` : undefined,
          } as React.CSSProperties
        }
      >
        {drawn.map((el, i) => (
          <Sketch
            key={i}
            el={el}
            onClick={el.anchor ? () => onSource(el.anchor!.path, el.anchor!.startLine) : undefined}
          />
        ))}
      </div>
      <figcaption className="uipv-caption">
        {sketch.from === "lines"
          ? `Sketched from ${drawn.length} ${drawn.length === 1 ? "line" : "lines"} in ${file}.`
          : `Sketched from its name and description in ${file}.`}
        {theme.used.length > 0 && (
          <span className="uipv-tokens">
            {" "}
            Uses{" "}
            {theme.used.map((t, i) => (
              <span key={t.name}>
                {i > 0 && ", "}
                <button
                  type="button"
                  className="inline-link uipv-token"
                  onClick={() => onSource(t.anchor.path, t.anchor.startLine)}
                  title={`Open ${t.anchor.path} at line ${t.anchor.startLine}`}
                >
                  {/^#|rgb|hsl|oklch/i.test(t.value) && (
                    <span className="uipv-swatch" style={{ background: t.value }} />
                  )}
                  {t.name}
                </button>
              </span>
            ))}
            .
          </span>
        )}
      </figcaption>
      {notes.length > 0 && (
        <ul className="uipv-notes">
          {notes.map((n, i) => (
            <li key={i}>
              {n.text} {n.anchor && <SourceLink anchor={n.anchor} onOpen={onSource} />}
            </li>
          ))}
        </ul>
      )}
    </figure>
  );
}

function describeElement(el: UiElement): string {
  switch (el.kind) {
    case "heading":
      return `heading "${el.label}"`;
    case "input":
      return `${el.label} field`;
    case "button":
      return `${el.variant} button "${el.label}"`;
    case "link":
      return `link "${el.label}"`;
    case "tabs":
      return `tabs ${el.labels.join(", ")}`;
    case "note":
      return el.text;
    default:
      return `${el.kind} "${el.label}"`;
  }
}

function Sketch({ el, onClick }: { el: UiElement; onClick?: () => void }) {
  const where = el.anchor ? `${el.anchor.path}:${el.anchor.startLine}` : undefined;
  const props = { onClick, title: where && `${el.text} (${where})` };
  switch (el.kind) {
    case "heading":
      return (
        <div className="pv-heading" {...props}>
          {el.label}
        </div>
      );
    case "text":
      return (
        <p className="pv-text" {...props}>
          {el.label}
        </p>
      );
    case "input":
    case "select":
    case "textarea":
      return (
        <div className="pv-field" {...props}>
          <span className="pv-label">{el.label}</span>
          <span className={`pv-box pv-${el.kind}`}>
            {el.kind === "input" && PLACEHOLDER[el.input]}
            {el.kind === "select" && "Choose…"}
          </span>
        </div>
      );
    case "checkbox":
      return (
        <div className="pv-check" {...props}>
          <span className="pv-checkbox" />
          {el.label}
        </div>
      );
    case "toggle":
      return (
        <div className="pv-check" {...props}>
          <span className="pv-toggle" />
          {el.label}
        </div>
      );
    case "button":
      return (
        <div className={`pv-button pv-${el.variant}`} {...props}>
          {el.label}
        </div>
      );
    case "link":
      return (
        <div className="pv-link" {...props}>
          {el.label}
        </div>
      );
    case "image":
      return (
        <div className="pv-image" {...props}>
          {el.label}
        </div>
      );
    case "tabs":
      return (
        <div className="pv-tabs" {...props}>
          {el.labels.map((l, i) => (
            <span key={i} className={cx(i === 0 && "is-on")}>
              {l}
            </span>
          ))}
        </div>
      );
    case "note":
      return null;
  }
}
