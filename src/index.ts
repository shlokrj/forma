export const VERSION = "0.0.0";

export * from "./ingest/index.js";
export * from "./parse/types.js";
export { parseMarkdown, parseMarkdownAst, resolveLink } from "./parse/markdown.js";
export { scan, type ScanResult, type ScanOptions, type BrokenLink } from "./scan.js";
export { formatScan, type FormatOptions } from "./format.js";
export * from "./idea/index.js";
export * from "./model/types.js";
export { buildProjectModel } from "./model/resolve.js";
export { extractDoc } from "./model/extract.js";
export * from "./code/index.js";
export * from "./verify/index.js";
