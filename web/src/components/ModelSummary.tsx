import type { Entity } from "../api";

/** The model that read an entity into the map, from its source's evidence (decision 019). */
export function readerOf(e: Entity): string | null {
  for (const s of e.sources) {
    const m = s.evidence.match(/^read as .+ by (.+)$/);
    if (m) return m[1]!;
  }
  return null;
}

/**
 * What a model said an entity is, in one sentence. It is the model's words, not the docs', so it
 * says whose they are.
 */
export function ModelSummary({ entity, className }: { entity: Entity; className?: string }) {
  const summary = entity.attrs.summary;
  const by = readerOf(entity);
  if (!summary || !by) return null;
  return (
    <p className={className ? `model-summary ${className}` : "model-summary"}>
      {summary} <span className="model-summary-by">In {by}’s words</span>
    </p>
  );
}
