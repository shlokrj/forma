import type { SourceAnchor } from "../parse/types.js";

/** A value with its dimension, normalized: seconds for time, bytes for size. */
export interface Quantity {
  value: number;
  dim: "time" | "count" | "size" | "percent";
  /** As written: "24 hours", "**7 days**" → "7 days". */
  raw: string;
  /** For counts of something: what is counted, stemmed ("attempt", "member"). */
  noun?: string;
}

/** A statement in a doc that something measures a given amount. */
export interface Claim {
  id: string;
  /** What the amount is of, as written: "Session expiry", or the sentence. */
  subject: string;
  /** The full line, for display. */
  text: string;
  quantity: Quantity;
  /** Folded concepts of the subject, used to match claims to each other and to code. */
  concepts: string[];
  anchor: SourceAnchor;
  /** The most specific entity whose source contains the claim. */
  entityId?: string;
  /** When the subject is a setting's own name (`SESSION_LIFETIME`, `session.lifetime`). */
  key?: string;
  /** The feature folder the doc is in, if any: each folder describes its own feature. */
  scope?: string;
  /** Claims from one table share a group: each row is about something else. */
  group?: string;
}

export type VerifyStatus = "verified" | "partial" | "missing" | "contradicted" | "stale";

export interface Evidence {
  kind: "symbol" | "route" | "config" | "file" | "doc";
  /** What it is: `SESSION_TTL_SECONDS = 7 * 24 * 60 * 60`, "Session expiry: 24 hours". */
  label: string;
  anchor: SourceAnchor;
}

/** One checked doc statement and what the check found. */
export interface Finding {
  id: string;
  /** What was checked against what. */
  kind: "value-vs-docs" | "value-vs-code" | "work-vs-code" | "path";
  status: VerifyStatus;
  /** The doc statement that was checked. */
  claim: { text: string; anchor: SourceAnchor; entityId?: string };
  evidence: Evidence[];
  /** One plain sentence saying what was found. */
  message: string;
  /** 0–1. How sure the match between the statement and the evidence is. */
  confidence: number;
}

export interface Verification {
  findings: Finding[];
  /** How many doc statements had something to check against. */
  checked: number;
  /**
   * Requirements and tasks marked done (or with no checkbox) whose words were checked against the
   * code and matched no file. Not alerts (decision 008), but gap analysis lists them.
   */
  unmatched: string[];
}
