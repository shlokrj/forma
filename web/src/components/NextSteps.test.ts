import { describe, expect, it } from "vitest";
import { ownLine } from "./NextSteps";

const at = { path: "specs/tasks.md", startLine: 90, endLine: 90 };

describe("next steps", () => {
  it("doesn't repeat a finding's own place, which the card shows underneath", () => {
    expect(ownLine("specs/tasks.md:90 is ticked as done, but a.php does not exist.", at)).toBe(
      "This line is ticked as done, but a.php does not exist.",
    );
    expect(ownLine("Two docs disagree.", at)).toBe("Two docs disagree.");
  });
});
