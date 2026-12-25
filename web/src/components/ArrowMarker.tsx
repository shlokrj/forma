/**
 * The one arrowhead of the maps Forma draws itself (a project's overview, an idea's parts): small,
 * notched, the same size whatever the line's width, with its tip at the end of the line.
 */
export function ArrowMarker({ id }: { id: string }) {
  return (
    <marker
      id={id}
      viewBox="0 0 10 10"
      refX="9.5"
      refY="5"
      markerWidth="9"
      markerHeight="9"
      markerUnits="userSpaceOnUse"
      orient="auto"
    >
      <path d="M1,1.5 L9.5,5 L1,8.5 L3,5 z" className="arrow-tip" />
    </marker>
  );
}
