import type { CodeIndex } from "../code/types.js";
import type { ProjectModel } from "../model/types.js";
import type { ScannedDoc } from "../scan.js";
import { entityLocator, extractClaims } from "./claims.js";
import { checkPaths, checkValues, checkWork } from "./code.js";
import { docConflicts } from "./docs.js";
import type { Verification } from "./types.js";

export * from "./types.js";
export { extractClaims, quantitiesIn, formatQuantity } from "./claims.js";
export { docConflicts, sameSubject } from "./docs.js";
export { checkPaths, checkValues, checkWork, pathsIn } from "./code.js";
export { concepts, stem, words } from "./text.js";

/** Check what the docs say against each other and against the code. */
export function verify(docs: ScannedDoc[], model: ProjectModel, code: CodeIndex): Verification {
  const claims = extractClaims(docs, model);
  const paths = checkPaths(docs, code, entityLocator(model));
  // A line that names its files is checked by them, not by its words.
  const byPath = new Set(paths.map((f) => `${f.claim.anchor.path}:${f.claim.anchor.startLine}`));
  const findings = [
    ...docConflicts(claims),
    ...checkValues(claims, code),
    ...paths,
    ...checkWork(model, code, byPath),
  ];
  return { findings, checked: claims.length };
}
