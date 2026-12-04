import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import { type RunningServer, startServer } from "../src/server/server";

// 画面のファイル（ビルドで src/server/web にできる）は、ここでは配らない
vi.mock("sirv", () => ({ default: () => (_req: unknown, _res: unknown, next: () => void) => next() }));

const TOKEN = "cd".repeat(24);
let tmp: string, svg: string, server: RunningServer;

/** ブラウザと同じく Origin を付けてつなぐ。最初に届いたメッセージか、断られたときの HTTP の状態を返す */
function connect(origin: string): Promise<{ first: unknown } | { status: number }> {
  const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws`, { origin });
  return new Promise((resolve, reject) => {
    ws.once("message", (raw) => {
      resolve({ first: JSON.parse(raw.toString()) });
      ws.close();
    });
    ws.once("unexpected-response", (_req, res) => resolve({ status: res.statusCode ?? 0 }));
    ws.once("error", reject);
  });
}

beforeAll(async () => {
  tmp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "cgui-session-")));
  svg = path.join(tmp, "a.svg");
  await fs.writeFile(svg, "<svg xmlns='http://www.w3.org/2000/svg'/>");
  server = await startServer({ port: 0, token: TOKEN });
});
afterAll(async () => {
  await server?.close();
  await fs.rm(tmp, { recursive: true, force: true });
});

describe("画面との接続（トークンは WebSocket で渡す）", () => {
  it("トークンなしでつながり、最初にトークンと図解のポートを受け取る", async () => {
    const r = await connect(`http://127.0.0.1:${server.port}`);
    expect(r).toEqual({ first: { event: "session", token: TOKEN, previewPort: expect.any(Number) } });
    // 受け取ったポートとトークンで、図解のサーバーからファイルを読める
    const { previewPort } = (r as { first: { previewPort: number } }).first;
    const res = await fetch(`http://127.0.0.1:${previewPort}/p/${TOKEN}${svg}`);
    expect(res.status).toBe(200);
  });
  it("ほかのサイトの Origin からは、つながらない", async () => {
    expect(await connect("http://evil.example")).toEqual({ status: 403 });
  });
  it("/file は、トークンがなければ 403 で断り、あれば画像を返す", async () => {
    const url = `http://127.0.0.1:${server.port}/file?path=${encodeURIComponent(svg)}`;
    expect((await fetch(url)).status).toBe(403);
    expect((await fetch(`${url}&t=${TOKEN}`)).status).toBe(200);
  });
});
