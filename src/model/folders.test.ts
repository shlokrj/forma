import { describe, expect, it } from "vitest";
import { featureFolder, folderName, isTemplate, titleSubject } from "./folders.js";

describe("featureFolder", () => {
  it("recognizes spec-kit folders and each doc's role", () => {
    expect(featureFolder("specs/085-groups/spec.md")).toEqual({
      dir: "specs/085-groups",
      name: "Groups",
      role: "spec",
    });
    expect(featureFolder("specs/085-groups/tasks.md")?.role).toBe("tasks");
    expect(featureFolder("specs/085-groups/plan.md")?.role).toBe("plan");
    expect(featureFolder("specs/085-groups/research.md")?.role).toBe("other");
    expect(featureFolder("specs/085-groups/contracts/api.md")).toMatchObject({
      dir: "specs/085-groups",
      role: "other",
    });
  });

  it("recognizes kiro folders, including nested ones", () => {
    expect(featureFolder("app/.kiro/specs/user-auth/requirements.md")).toEqual({
      dir: "app/.kiro/specs/user-auth",
      name: "User auth",
      role: "spec",
    });
  });

  it("ignores loose spec files and templates", () => {
    expect(featureFolder("specs/auth.md")).toBeNull();
    expect(featureFolder("docs/spec.md")).toBeNull();
    expect(featureFolder("specs/templates/spec.md")).toBeNull();
    // A feature about templates is still a feature.
    expect(featureFolder("specs/051-basic-animal-template/tasks.md")?.name).toBe(
      "Basic animal template",
    );
  });
});

describe("names", () => {
  it("turns folder names into feature names", () => {
    expect(folderName("002-webauthn-auth")).toBe("Webauthn auth");
    expect(folderName("checkout_flow")).toBe("Checkout flow");
  });

  it("takes the subject out of doc titles", () => {
    expect(titleSubject("Feature Specification: Groups")).toBe("Groups");
    expect(titleSubject("Implementation Plan: Groups")).toBe("Groups");
    expect(titleSubject("Tasks — Password reset")).toBe("Password reset");
    expect(titleSubject("Feature Specification: [FEATURE NAME]")).toBeNull();
    expect(titleSubject("Groups")).toBeNull();
  });

  it("spots templates", () => {
    expect(isTemplate(".specify/templates/spec-template.md")).toBe(true);
    expect(isTemplate("docs/adr-template.md")).toBe(true);
    expect(isTemplate("docs/templates.md")).toBe(false);
    expect(isTemplate("specs/085-groups/spec.md")).toBe(false);
  });
});
