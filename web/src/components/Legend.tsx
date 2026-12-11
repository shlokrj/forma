import type { DocKind } from "../api";
import { KIND_ORDER, KIND_SWATCH, kindLabel, swatchFill } from "../kinds";

interface Props {
  counts: Map<DocKind, number>;
  hidden: ReadonlySet<DocKind>;
  onToggle: (kind: DocKind) => void;
  showFiles: boolean;
  onShowFiles: (value: boolean) => void;
  fileCount: number;
  brokenCount: number;
}

export function Legend({
  counts,
  hidden,
  onToggle,
  showFiles,
  onShowFiles,
  fileCount,
  brokenCount,
}: Props) {
  const kinds = KIND_ORDER.filter((k) => counts.has(k));
  return (
    <aside className="legend" aria-label="Doc kinds">
      <ul className="legend-kinds">
        {kinds.map((kind) => {
          const off = hidden.has(kind);
          return (
            <li key={kind}>
              <button
                type="button"
                className="legend-kind"
                aria-pressed={!off}
                title={off ? `Show ${kindLabel(kind)} docs` : `Hide ${kindLabel(kind)} docs`}
                onClick={() => onToggle(kind)}
              >
                <span
                  className="legend-swatch"
                  style={{ background: swatchFill(KIND_SWATCH[kind]) }}
                />
                <span className="legend-name">{kindLabel(kind)}</span>
                <span className="legend-count">{counts.get(kind)}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="legend-footer">
        {fileCount > 0 && (
          <label className="legend-toggle">
            <input
              type="checkbox"
              checked={showFiles}
              onChange={(e) => onShowFiles(e.target.checked)}
            />
            Show linked files ({fileCount})
          </label>
        )}
        {brokenCount > 0 && (
          <p className="legend-broken">
            {brokenCount} broken {brokenCount === 1 ? "link" : "links"}, shown in red
          </p>
        )}
      </div>
    </aside>
  );
}
