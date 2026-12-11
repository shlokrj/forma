import { BaseEdge, getBezierPath, type EdgeProps } from "@xyflow/react";
import type { ArchEdge as ArchEdgeType } from "../archGraph";

/** A relation arrow. Its line style says what kind of relation it is (see the legend). */
export function ArchEdge(props: EdgeProps<ArchEdgeType>) {
  const { sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, markerEnd, data } =
    props;
  const [path] = getBezierPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
  });
  return (
    <g
      className={`rel rel-${data?.relation.type ?? "depends_on"}`}
      style={data?.step ? ({ "--step": data.step } as React.CSSProperties) : undefined}
    >
      <path className="edge-highlighter" d={path} fill="none" />
      <BaseEdge path={path} markerEnd={markerEnd} className="edge-ink" interactionWidth={12} />
    </g>
  );
}
