import type { Method, MethodMap, Response, ServerEvent, SessionMessage } from "../../shared/protocol";
import { fileUrl } from "../../shared/protocol";
import { type Backend, BackendError } from "./types";

export class WsBackend implements Backend {
  private ws: WebSocket | null = null;
  /** つなぐたびにサーバーから受け取る（起動し直すと図解のポートが変わる） */
  private session = { token: "", previewPort: 0 };
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: never) => void; reject: (e: Error) => void }>();
  private events = new Set<(ev: ServerEvent) => void>();
  private statuses = new Set<(c: boolean) => void>();
  private opened: Promise<void> | null = null;
  private retry = 0;

  constructor() {
    this.connect();
  }

  private connect(): void {
    const ws = new WebSocket(`ws://${location.host}/ws`);
    this.ws = ws;
    let settled = false;
    let rejectOpen: (e: Error) => void = () => {};
    this.opened = new Promise<void>((resolve, reject) => {
      rejectOpen = reject;
      ws.onmessage = (m) => {
        const msg = JSON.parse(String(m.data)) as Response | ServerEvent | SessionMessage;
        if ("event" in msg) {
          if (msg.event !== "session") return this.events.forEach((cb) => cb(msg));
          this.session = { token: msg.token, previewPort: msg.previewPort };
          this.retry = 0;
          this.statuses.forEach((cb) => cb(true));
          settled = true;
          return resolve();
        }
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        if ("error" in msg) p.reject(new BackendError(msg.error.code, msg.error.message));
        else p.resolve(msg.result as never);
      };
    });
    ws.onclose = () => {
      this.statuses.forEach((cb) => cb(false));
      if (!settled) {
        settled = true;
        rejectOpen(new BackendError("disconnected", "接続が切れました"));
      }
      for (const p of this.pending.values()) p.reject(new BackendError("disconnected", "接続が切れました"));
      this.pending.clear();
      setTimeout(() => this.connect(), Math.min(5000, 500 * 2 ** this.retry++));
    };
  }

  async call<M extends Method>(method: M, params: MethodMap[M]["params"]): Promise<MethodMap[M]["result"]> {
    await this.opened;
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) throw new BackendError("disconnected", "接続が切れました");
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: never) => void, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }

  onEvent(cb: (ev: ServerEvent) => void): () => void {
    this.events.add(cb);
    return () => this.events.delete(cb);
  }
  onStatus(cb: (connected: boolean) => void): () => void {
    this.statuses.add(cb);
    return () => this.statuses.delete(cb);
  }
  fileUrl(path: string): string {
    return fileUrl(path, this.session.token);
  }
  previewBase(dir: string): string {
    const enc = dir.split("/").map(encodeURIComponent).join("/");
    return `http://${location.hostname}:${this.session.previewPort}/p/${this.session.token}${enc}${enc.endsWith("/") ? "" : "/"}`;
  }
}
