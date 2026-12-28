import type { DirInfo } from "@/shared/api/wire.gen";

/**
 * `<engine_root>/engines` の状態。
 *
 * - `unknown`: 読み取りの結果がない
 * - `missing`: 項目がない
 * - `dir`: フォルダ、またはフォルダを指すシンボリックリンクである
 * - `other`: フォルダではない項目がある。リンク先のないシンボリックリンクも含む
 */
export type EnginesDir = "unknown" | "missing" | "dir" | "other";

export function classifyEnginesDir(info: DirInfo | null | undefined): EnginesDir {
  if (!info) return "unknown";
  if (!info.exists) return "missing";
  return info.kind === "dir" ? "dir" : "other";
}

export function canRevealEnginesDir(dir: EnginesDir): boolean {
  switch (dir) {
    case "dir":
    case "other":
      return true;
    case "missing":
    case "unknown":
      return false;
  }
}

export function canCreateEnginesDir(dir: EnginesDir): boolean {
  switch (dir) {
    case "missing":
      return true;
    case "dir":
    case "other":
    case "unknown":
      return false;
  }
}

export function canListEnginesDir(dir: EnginesDir): boolean {
  switch (dir) {
    case "dir":
      return true;
    case "missing":
    case "other":
    case "unknown":
      return false;
  }
}
