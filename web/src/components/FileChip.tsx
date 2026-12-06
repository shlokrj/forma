import { Handle, Position, type NodeProps } from "@xyflow/react";
import { memo } from "react";
import type { FileNode, MissingNode } from "../api";
import type { FileFlowNode } from "../layout";

function FileChipImpl({ data: raw }: NodeProps<FileFlowNode>) {
  const data = raw as FileNode | MissingNode;
  const missing = data.type === "missing";
  const label = data.type === "missing" ? (data.path ?? data.url) : data.path;
  return (
    <div className={missing ? "file-node is-missing" : "file-node"} title={label}>
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <span className="file-kind">
        {missing ? "Missing" : data.type === "file" && data.isDir ? "Folder" : "File"}
      </span>
      <span className="file-path">{label}</span>
      <Handle type="source" position={Position.Right} isConnectable={false} />
    </div>
  );
}

export const FileChip = memo(FileChipImpl);
