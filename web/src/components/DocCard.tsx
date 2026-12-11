import { Handle, Position, type NodeProps } from "@xyflow/react";
import { memo } from "react";
import { KIND_SWATCH, kindLabel, swatchVars } from "../kinds";
import type { DocFlowNode } from "../layout";

export type DocCardData = DocFlowNode["data"] & { onOpen?: (id: string) => void };

function DocCardImpl({ id, data }: NodeProps<DocFlowNode>) {
  const d = data as DocCardData;
  const { total, done } = d.tasks;
  return (
    <div className="doc-node" style={swatchVars(KIND_SWATCH[d.kind])}>
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <span className="doc-tab">{kindLabel(d.kind)}</span>
      <button
        type="button"
        className="doc-card"
        onClick={() => d.onOpen?.(id)}
        aria-label={`${d.title}, ${kindLabel(d.kind)}, ${d.path}`}
        title={d.title}
      >
        <span className="doc-title">
          <span className="doc-title-text">{d.title}</span>
        </span>
        <span className="doc-path">{d.path}</span>
        <span className="doc-meta">
          <span>{d.lineCount.toLocaleString()} lines</span>
          {total > 0 && (
            <span className="doc-tasks" title={`${done} of ${total} tasks done`}>
              <span className="doc-tasks-bar" aria-hidden="true">
                <span style={{ width: `${(done / total) * 100}%` }} />
              </span>
              {done}/{total} tasks
            </span>
          )}
        </span>
      </button>
      <Handle type="source" position={Position.Right} isConnectable={false} />
    </div>
  );
}

export const DocCard = memo(DocCardImpl);
