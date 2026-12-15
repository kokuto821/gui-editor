import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BackendError } from "../src/web/backend/types";
import { DEFAULT_SETTINGS, useSettings } from "../src/web/stores/settings";
import { useUi } from "../src/web/stores/ui";

interface Pending {
  method: string;
  params: Record<string, unknown>;
  resolve(v: unknown): void;
  reject(e: unknown): void;
}
const calls: Pending[] = vi.hoisted(() => []);
vi.mock("../src/web/backend", () => ({
  backend: {
    call: (method: string, params: Record<string, unknown>) =>
      new Promise((resolve, reject) => calls.push({ method, params, resolve, reject })),
  },
}));

const flush = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  calls.length = 0;
  useSettings.setState({ s: DEFAULT_SETTINGS, loaded: false, error: null });
  useUi.setState({ toast: null });
});
afterEach(async () => {
  await vi.runOnlyPendingTimersAsync();
  vi.useRealTimers();
});

describe("settings store", () => {
  it("読み込みに失敗したときは通知し、その後の更新で設定を上書き保存しない", async () => {
    const p = useSettings.getState().load();
    calls[0]!.reject(new BackendError("bad_request", "設定ファイルが壊れています"));
    expect(await p).toBe(false);
    expect(useSettings.getState().loaded).toBe(false);
    expect(useSettings.getState().error).toBe("設定ファイルが壊れています");
    expect(useUi.getState().toast).toContain("設定を読み込めませんでした");

    useSettings.getState().update((s) => ({ ...s, favoriteProjects: ["/tmp/only-new"] }));
    await vi.advanceTimersByTimeAsync(300);
    expect(calls.filter((c) => c.method === "settings.set")).toEqual([]);
  });

  it("再読み込みに成功したらエラーを消し、その後の更新を保存する", async () => {
    const p1 = useSettings.getState().load();
    calls[0]!.reject(new BackendError("disconnected", "接続が切れました"));
    expect(await p1).toBe(false);

    const p2 = useSettings.getState().load();
    calls[1]!.resolve({ ...DEFAULT_SETTINGS, favoriteProjects: ["/tmp/kept"] });
    await flush();
    expect(await p2).toBe(true);
    expect(useSettings.getState().loaded).toBe(true);
    expect(useSettings.getState().error).toBeNull();

    useSettings.getState().update((s) => ({ ...s, favoriteProjects: [...s.favoriteProjects, "/tmp/added"] }));
    await vi.advanceTimersByTimeAsync(300);
    const sets = calls.filter((c) => c.method === "settings.set");
    expect(sets).toHaveLength(1);
    expect(sets[0]!.params).toEqual({
      settings: { ...DEFAULT_SETTINGS, favoriteProjects: ["/tmp/kept", "/tmp/added"] },
    });
    sets[0]!.resolve({});
    await flush();
  });

  it("保存に失敗したときは通知する", async () => {
    const p = useSettings.getState().load();
    calls[0]!.resolve(DEFAULT_SETTINGS);
    expect(await p).toBe(true);

    useSettings.getState().update((s) => ({ ...s, favoriteProjects: ["/tmp/a"] }));
    await vi.advanceTimersByTimeAsync(300);
    const setCall = calls.find((c) => c.method === "settings.set");
    expect(setCall).toBeDefined();
    setCall!.reject(new BackendError("forbidden", "権限がありません"));
    await flush();
    expect(useUi.getState().toast).toBe("設定を保存できませんでした");
  });
});
