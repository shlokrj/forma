import { describe, expect, it } from "vitest";
import { NoPicker, pickFolder } from "./pickFolder.js";

describe("pickFolder", () => {
  it("asks macOS for a folder and trims the trailing slash", async () => {
    const calls: string[][] = [];
    const path = await pickFolder("darwin", async (cmd, args) => {
      calls.push([cmd, ...args]);
      return { code: 0, stdout: "/Users/me/code/app/\n" };
    });
    expect(path).toBe("/Users/me/code/app");
    expect(calls[0]![0]).toBe("osascript");
    expect(calls[0]!.join(" ")).toContain("choose folder");
  });

  it("returns null when the dialog is cancelled", async () => {
    expect(await pickFolder("darwin", async () => ({ code: 1, stdout: "" }))).toBeNull();
    expect(await pickFolder("win32", async () => ({ code: 0, stdout: "\r\n" }))).toBeNull();
  });

  it("tries zenity, then kdialog, then says there is none", async () => {
    const tried: string[] = [];
    const missing = Object.assign(new Error("not found"), { code: "ENOENT" });
    const kdialog = await pickFolder("linux", async (cmd) => {
      tried.push(cmd);
      if (cmd === "zenity") throw missing;
      return { code: 0, stdout: "/home/me/app\n" };
    });
    expect(tried).toEqual(["zenity", "kdialog"]);
    expect(kdialog).toBe("/home/me/app");
    await expect(
      pickFolder("linux", async () => {
        throw missing;
      }),
    ).rejects.toBeInstanceOf(NoPicker);
  });
});
