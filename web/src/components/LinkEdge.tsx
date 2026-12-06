import { BaseEdge, EdgeLabelRenderer, getBezierPath, type EdgeProps } from "@xyflow/react";
import type { FlowEdge } from "../layout";

export function LinkEdge(props: EdgeProps<FlowEdge>) {
  const { sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, markerEnd, data } =
    props;
  const [path, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
  });
  const count = data?.links.length ?? 1;
  return (
    <>
      <path className="edge-highlighter" d={path} fill="none" />
      <BaseEdge path={path} markerEnd={markerEnd} className="edge-ink" interactionWidth={12} />
      {count > 1 && (
        <EdgeLabelRenderer>
          <div
            className="edge-count"
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
            title={`${count} links`}
          >
            {count}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
