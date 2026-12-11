import type { CodeIndex } from "../code/types.js";
import type { ProjectModel } from "../model/types.js";
import type { ScannedDoc } from "../scan.js";
import { entityLocator, extractClaims } from "./claims.js";
import { checkPaths, checkValues, checkWork, type RepoFacts } from "./code.js";
import { docConflicts } from "./docs.js";
import type { Finding, Verification } from "./types.js";

export * from "./types.js";
export { extractClaims, quantitiesIn, formatQuantity } from "./claims.js";
export { docConflicts, sameSubject } from "./docs.js";
export { checkPaths, checkValues, checkWork, pathsIn, type RepoFacts } from "./code.js";
export { concepts, stem, words } from "./text.js";

/** Check what the docs say against each other and against the code. */
export function verify(
  docs: ScannedDoc[],
  model: ProjectModel,
  code: CodeIndex,
  repo: RepoFacts = {},
): Verification {
  const claims = extractClaims(docs, model);
  const paths = checkPaths(docs, code, entityLocator(model), repo);
  // A line that names its files is checked by them, not by its words.
  const byPath = new Set(paths.map((f) => `${f.claim.anchor.path}:${f.claim.anchor.startLine}`));
  const unmatched: string[] = [];
  const findings = [
    ...docConflicts(claims),
    ...checkValues(claims, code),
    ...paths,
    ...checkWork(model, code, byPath, unmatched),
  ];
  return { findings: findings.map(clipText), checked: claims.length, unmatched };
}

/** Findings quote their lines for display; the doc itself has the rest. */
const clip = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;

const clipText = (f: Finding): Finding => ({
  ...f,
  claim: { ...f.claim, text: clip(f.claim.text, 240) },
  evidence: f.evidence.map((e) => ({ ...e, label: clip(e.label, 160) })),
});
