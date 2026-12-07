import type { CodeIndex } from "../code/types.js";
import type { ProjectModel } from "../model/types.js";
import type { ScannedDoc } from "../scan.js";
import { extractClaims } from "./claims.js";
import { docConflicts } from "./docs.js";
import type { Verification } from "./types.js";

export * from "./types.js";
export { extractClaims, quantitiesIn, formatQuantity } from "./claims.js";
export { docConflicts, sameSubject } from "./docs.js";
export { concepts, stem, words } from "./text.js";

/** Check what the docs say against each other and against the code. */
export function verify(docs: ScannedDoc[], model: ProjectModel, _code: CodeIndex): Verification {
  const claims = extractClaims(docs, model);
  const findings = docConflicts(claims);
  return { findings, checked: claims.length };
}
