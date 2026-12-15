import { create } from "zustand";
import type { Settings } from "../../shared/protocol";
import { backend } from "../backend";
import { BackendError } from "../backend/types";
import { DEFAULT_SETTINGS } from "../lib/settings-ops";
import { useUi } from "./ui";

export * from "../lib/settings-ops";

interface SettingsState {
  s: Settings;
  loaded: boolean;
  error: string | null;
  load(): Promise<boolean>;
  update(fn: (s: Settings) => Settings): void;
}

let timer: ReturnType<typeof setTimeout> | null = null;

export const useSettings = create<SettingsState>()((set, get) => ({
  s: DEFAULT_SETTINGS,
  loaded: false,
  error: null,
  async load() {
    try {
      const s = await backend.call("settings.get", {});
      set({ s, loaded: true, error: null });
      return true;
    } catch (e) {
      const message = e instanceof BackendError ? e.message : "設定を読み込めませんでした";
      set({ error: message });
      useUi.getState().say(`設定を読み込めませんでした（保存しません）: ${message}`);
      return false;
    }
  },
  /** 画面にはすぐ反映し、読み込み済みなら保存は少しまとめてから行う。 */
  update(fn) {
    set({ s: fn(get().s) });
    if (!get().loaded) return;
    timer ??= setTimeout(() => {
      timer = null;
      void backend.call("settings.set", { settings: get().s }).catch(() => {
        useUi.getState().say("設定を保存できませんでした");
      });
    }, 300);
  },
}));
