import type { NodeProps } from "@xyflow/react";
import type { LabelFlowNode } from "../layout";

export function GroupLabel({ data }: NodeProps<LabelFlowNode>) {
  return <div className="group-label">{data.text}</div>;
}
