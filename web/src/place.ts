import type { Entity } from "./api";
import { architectureGraph } from "./archGraph";
import { carryPlace, linked, type ModelIndex } from "./model";
import type { View } from "./route";

/**
 * Which entity to select on arriving at a view from another, so you keep your place: the one
 * you had if the new view shows it, else the nearest one it shows. Null for views without a
 * selection, or when nothing near is in the new view.
 */
export function placeIn(ix: ModelIndex, id: string | null, view: View): string | null {
  if (!id || !ix.byId.has(id)) return null;
  const canShow = shownIn(ix, view);
  return canShow ? carryPlace(ix, id, canShow) : null;
}

const cache = new WeakMap<ModelIndex, Set<string>>();

function shownIn(ix: ModelIndex, view: View): ((e: Entity) => boolean) | null {
  switch (view) {
    case "features":
      return (e) => e.type === "feature";
    case "architecture": {
      let ids = cache.get(ix);
      if (!ids) {
        ids = new Set(architectureGraph(ix).entities.map((e) => e.id));
        cache.set(ix, ids);
      }
      const shown = ids;
      return (e) => shown.has(e.id);
    }
    case "timeline":
      return (e) =>
        e.type === "milestone" ||
        e.type === "event" ||
        (e.type === "task" && linked(ix, e.id, ["scheduled_in"], "out").length > 0);
    default:
      return null;
  }
}
