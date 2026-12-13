import { Handle, Position, type NodeProps } from "@xyflow/react";
import { memo } from "react";
import type { Entity } from "../api";
import type { ArchFlowNode } from "../archGraph";
import { isFromCode, kindOfEntity, swatchVars } from "../kinds";
import { codeSummary } from "../codeModel";
import { displayName } from "../model";

export type EntityNodeData = ArchFlowNode["data"] & { onOpen?: (id: string) => void };

/** One line under the name: what kind of evidence the entity has. */
export function entitySummary(e: Entity): string {
  if (isFromCode(e)) return codeSummary(e);
  if (e.type === "decision") {
    const status = e.attrs.status ? e.attrs.status[0]!.toUpperCase() + e.attrs.status.slice(1) : "";
    const parts = [status, e.attrs.date].filter(Boolean);
    return parts.length ? parts.join(" on ") : "No status";
  }
  if (e.progress) return `${e.progress.done} of ${e.progress.total} done`;
  const notes = e.items.length + e.facts.length;
  if (notes) return `${notes} ${notes === 1 ? "detail" : "details"}`;
  const files = new Set(e.sources.map((s) => s.anchor.path.split("/").pop()));
  return [...files].join(", ");
}

function EntityNodeImpl({ id, data }: NodeProps<ArchFlowNode>) {
  const d = data as EntityNodeData;
  const e = d.entity;
  const kind = kindOfEntity(e);
  return (
    <div className="arch-node" style={swatchVars(kind.swatch)}>
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <span className="doc-tab">{kind.label}</span>
      <button
        type="button"
        className="arch-card"
        onClick={() => d.onOpen?.(id)}
        aria-label={`${displayName(e)}, ${kind.label}`}
        title={`Double-click to ${e.type === "feature" ? "open it" : "see it up close"}`}
      >
        <span className="doc-title">
          <span className="doc-title-text">{displayName(e)}</span>
        </span>
        <span className="arch-meta">{entitySummary(e)}</span>
      </button>
      <Handle type="source" position={Position.Right} isConnectable={false} />
    </div>
  );
}

export const EntityNode = memo(EntityNodeImpl);
