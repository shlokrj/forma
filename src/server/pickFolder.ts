/**
 * The system's own folder dialog, opened by the server: a page in the browser cannot learn a
 * folder's path, but the server runs on the same computer and can ask the system for one.
 */
import { execFile } from "node:child_process";

const PROMPT = "Choose a project folder for Forma";

/** What runs a dialog on each system. Resolves to the path, or null when nothing was chosen. */
type Runner = (cmd: string, args: string[]) => Promise<{ code: number; stdout: string }>;

const run: Runner = (cmd, args) =>
  new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: 10 * 60_000 }, (err, stdout) => {
      if (err && (err as NodeJS.ErrnoException).code === "ENOENT") return reject(err);
      resolve({ code: err ? ((err as { code?: number }).code ?? 1) : 0, stdout: String(stdout) });
    });
  });

export class NoPicker extends Error {}

export async function pickFolder(
  platform: NodeJS.Platform = process.platform,
  runner: Runner = run,
): Promise<string | null> {
  const chosen = (r: { code: number; stdout: string }) => {
    const p = r.stdout.trim();
    return r.code === 0 && p ? p.replace(/(.)\/$/, "$1") : null;
  };
  if (platform === "darwin") {
    // `activate` brings the dialog in front of the browser.
    return chosen(
      await runner("osascript", [
        "-e",
        "activate",
        "-e",
        `POSIX path of (choose folder with prompt "${PROMPT}")`,
      ]),
    );
  }
  if (platform === "win32") {
    const script = [
      "Add-Type -AssemblyName System.Windows.Forms",
      "$d = New-Object System.Windows.Forms.FolderBrowserDialog",
      `$d.Description = '${PROMPT}'`,
      "$d.ShowNewFolderButton = $false",
      "if ($d.ShowDialog() -eq 'OK') { $d.SelectedPath }",
    ].join("; ");
    return chosen(await runner("powershell.exe", ["-NoProfile", "-STA", "-Command", script]));
  }
  for (const [cmd, args] of [
    ["zenity", ["--file-selection", "--directory", `--title=${PROMPT}`]],
    ["kdialog", ["--getexistingdirectory", ".", "--title", PROMPT]],
  ] as const) {
    try {
      return chosen(await runner(cmd, [...args]));
    } catch {
      // Not installed: try the next.
    }
  }
  throw new NoPicker("This computer has no folder dialog Forma can open. Type the folder's path.");
}
