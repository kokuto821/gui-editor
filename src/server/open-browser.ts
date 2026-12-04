import { spawn } from "node:child_process";
import fs from "node:fs";

export function isWsl(): boolean {
  if (process.platform !== "linux") return false;
  try {
    return /microsoft/i.test(fs.readFileSync("/proc/version", "utf8"));
  } catch {
    return false;
  }
}

function run(cmd: string, args: string[]): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const child = spawn(cmd, args, { detached: true, stdio: "ignore" });
      child.once("error", () => resolve(false));
      child.once("spawn", () => {
        child.unref();
        resolve(true);
      });
    } catch {
      resolve(false);
    }
  });
}

/** 画面を、既定のブラウザの普通のタブで開く。WSL なら Windows 側の既定のブラウザで開く。開けなければ false。 */
export async function openBrowser(url: string): Promise<boolean> {
  const custom = process.env.CGUI_BROWSER;
  if (custom) return run(custom, [url]);
  if (isWsl()) return (await run("wslview", [url])) || (await run("cmd.exe", ["/c", "start", "", url]));
  if (process.platform === "darwin") return run("open", [url]);
  return run("xdg-open", [url]);
}
