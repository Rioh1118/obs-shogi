import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";

import { loadUpdaterState, saveUpdaterState } from "@/entities/updater/api/updaterState";
import { pendingWork } from "@/shared/lib/pendingWork";
import { currentPlatform } from "@/shared/lib/platform";
import { UpdaterContext } from "@/entities/updater/model/context";
import type { ManualCheckResult, UpdaterStatus } from "@/entities/updater/model/types";
import type { UpdaterState } from "@/shared/api/wire.gen";

/**
 * `tauri-plugin-updater`（2.14.1）の `Updater::check` は、`timeout` を省略すると、リクエストに
 * 時間の上限を設定しない（`src/updater.rs`）。
 */
const CHECK_TIMEOUT_MS = 30_000;

type CheckOrigin = "boot" | "manual";

function closeQuietly(update: Update) {
  void update.close().catch(() => {});
}

function leaveChecking(status: UpdaterStatus): UpdaterStatus {
  return status.phase === "checking" ? { phase: "idle" } : status;
}

/**
 * アプリの更新の状態を保持して、{@link useUpdater} に提供する。マウントした時点で `updater.json` を
 * 読み込み、更新を1回確認する。
 */
export function UpdaterProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<UpdaterStatus>({ phase: "idle" });
  const [persisted, setPersisted] = useState<UpdaterState | null>(null);
  const [manualCheck, setManualCheck] = useState<ManualCheckResult | null>(null);
  const [isChecking, setIsChecking] = useState(false);

  const updateRef = useRef<Update | null>(null);

  const installStartedRef = useRef(false);
  const applyStartedRef = useRef(false);
  const toldToWaitUpToRef = useRef(0);

  const checkingRef = useRef(false);

  const bootStartedRef = useRef(false);

  const persistedRef = useRef<UpdaterState | null>(null);

  const holdForUnsavedWork = useCallback((): boolean => {
    const { writes, unsavedInputs } = pendingWork();
    if (writes.length === 0 && unsavedInputs.length === 0) return false;
    toldToWaitUpToRef.current = Math.max(toldToWaitUpToRef.current, ...writes);
    setStatus({ phase: "awaitingExit", unsavedInputs, writing: writes.length > 0 });
    return true;
  }, []);

  const closeUpdate = useCallback(() => {
    const previous = updateRef.current;
    updateRef.current = null;
    if (previous) closeQuietly(previous);
  }, []);

  const persist = useCallback(async (patch: Partial<UpdaterState>) => {
    const next: UpdaterState = {
      skippedVersion: null,
      lastCheckedMs: null,
      ...persistedRef.current,
      ...patch,
    };
    persistedRef.current = next;
    setPersisted(next);
    try {
      await saveUpdaterState(next);
    } catch (e) {
      console.error("[updater] updater.json を書けなかった", e);
    }
  }, []);

  const runCheck = useCallback(
    async (origin: CheckOrigin) => {
      if (checkingRef.current || installStartedRef.current) return;
      checkingRef.current = true;
      setIsChecking(true);
      if (origin === "manual") setManualCheck(null);
      setStatus((s) => (s.phase === "idle" ? { phase: "checking" } : s));

      const answer = (result: ManualCheckResult) => {
        if (origin === "manual") setManualCheck(result);
      };

      try {
        const update = await check({ timeout: CHECK_TIMEOUT_MS });

        await persist({ lastCheckedMs: Date.now() });

        const skipped = persistedRef.current?.skippedVersion ?? null;

        if (!update) {
          setStatus(leaveChecking);
          answer({ kind: "upToDate" });
          return;
        }

        if (installStartedRef.current) {
          closeQuietly(update);
          answer({ kind: "found", version: update.version });
          return;
        }

        if (update.version === skipped) {
          closeQuietly(update);
          setStatus(leaveChecking);
          answer({ kind: "foundButSkipped", version: update.version });
          return;
        }

        closeUpdate();
        updateRef.current = update;
        setStatus({ phase: "available", version: update.version });
        answer({ kind: "found", version: update.version });
      } catch (e) {
        console.error("[updater] 更新の確認に失敗した", e);
        setStatus(leaveChecking);
        answer({ kind: "failed" });
      } finally {
        checkingRef.current = false;
        setIsChecking(false);
      }
    },
    [closeUpdate, persist],
  );

  const downloadAndInstall = useCallback(async () => {
    if (installStartedRef.current) return;
    const update = updateRef.current;
    if (!update) return;
    installStartedRef.current = true;

    setStatus({ phase: "downloading", progress: 0 });

    let downloaded = 0;
    let total = 0;
    let downloadFinished = false;
    const onWindows = currentPlatform() === "windows";

    const onEvent: Parameters<Update["download"]>[0] = (event) => {
      switch (event.event) {
        case "Started":
          total = event.data.contentLength ?? 0;
          break;
        case "Progress":
          downloaded += event.data.chunkLength;
          setStatus({
            phase: "downloading",
            progress: total > 0 ? Math.round((downloaded / total) * 100) : 0,
          });
          break;
        case "Finished":
          // `tauri-plugin-updater`（2.14.1）は、`Finished` を署名の検証より前に送る（`src/updater.rs` の
          // `Update::download`）
          downloadFinished = true;
          if (!onWindows) setStatus({ phase: "installing" });
          break;
      }
    };

    try {
      if (onWindows) {
        await update.download(onEvent);
        downloadFinished = true;
        if (holdForUnsavedWork()) return;
        setStatus({ phase: "installing" });
        // Windows では、`tauri-plugin-updater`（2.14.1）の `install` が、インストーラを起動した後に
        // `std::process::exit(0)` でアプリを終了する（`src/updater.rs`）
        await update.install();
      } else {
        await update.downloadAndInstall(onEvent);
      }
      setStatus({ phase: "ready" });
    } catch (e) {
      installStartedRef.current = false;
      const detail = e instanceof Error ? e.message : String(e);
      console.error("[updater] 更新の適用に失敗した", e);
      setStatus({
        phase: "error",
        failure: { stage: downloadFinished ? "install" : "download", detail },
      });
    }
  }, [holdForUnsavedWork]);

  const exitAndInstall = useCallback(async () => {
    if (applyStartedRef.current) return;
    const update = updateRef.current;
    if (!update) return;
    if (pendingWork().writes.some((id) => id > toldToWaitUpToRef.current)) {
      holdForUnsavedWork();
      return;
    }
    applyStartedRef.current = true;
    setStatus({ phase: "installing" });
    try {
      await update.install();
      setStatus({ phase: "ready" });
    } catch (e) {
      applyStartedRef.current = false;
      installStartedRef.current = false;
      const detail = e instanceof Error ? e.message : String(e);
      console.error("[updater] 更新の適用に失敗した", e);
      setStatus({ phase: "error", failure: { stage: "install", detail } });
    }
  }, [holdForUnsavedWork]);

  const restart = useCallback(async () => {
    await relaunch();
  }, []);

  const dismiss = useCallback(() => {
    setStatus({ phase: "idle" });
  }, []);

  const skipCurrentVersion = useCallback(async () => {
    if (status.phase !== "available") return;
    closeUpdate();
    setStatus({ phase: "idle" });
    await persist({ skippedVersion: status.version });
  }, [closeUpdate, persist, status]);

  const unskip = useCallback(async () => {
    await persist({ skippedVersion: null });
    setManualCheck(null);
  }, [persist]);

  const checkNow = useCallback(async () => {
    await runCheck("manual");
  }, [runCheck]);

  useEffect(() => {
    if (bootStartedRef.current) return;
    bootStartedRef.current = true;

    void (async () => {
      let state: UpdaterState = { skippedVersion: null, lastCheckedMs: null };
      try {
        state = await loadUpdaterState();
      } catch (e) {
        console.error("[updater] updater.json を読めなかった", e);
      }
      persistedRef.current = state;
      setPersisted(state);
      await runCheck("boot");
    })();
  }, [runCheck]);

  const value = useMemo(
    () => ({
      status,
      persisted,
      manualCheck,
      isChecking,
      downloadAndInstall,
      exitAndInstall,
      restart,
      dismiss,
      skipCurrentVersion,
      unskip,
      checkNow,
    }),
    [
      status,
      persisted,
      manualCheck,
      isChecking,
      downloadAndInstall,
      exitAndInstall,
      restart,
      dismiss,
      skipCurrentVersion,
      unskip,
      checkNow,
    ],
  );

  return <UpdaterContext.Provider value={value}>{children}</UpdaterContext.Provider>;
}
