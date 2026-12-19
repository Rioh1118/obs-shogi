import type { FileTreeNode } from "@/entities/file-tree/model/types";
import { isSameOrDescendantPath } from "@/entities/file-tree/lib/path";
import { absoluteDir, relativeDirs } from "@/entities/file-tree/lib/relativeDir";

/** OS のフォルダ選択が返したパスが、ワークスペースのどこにあたるか */
export type PickedFolder =
  /** ツリーの行に当たった。値はワークスペースからの相対パス */
  | { kind: "inside"; dir: string }
  /** ワークスペースの外 */
  | { kind: "outside" }
  /** ワークスペースの下にあるが、ツリーに出ない（OS が使うフォルダ、読めない、上限を超えた、自分を指すリンク） */
  | { kind: "hidden" };

/**
 * OS のフォルダ選択が返したパスを、読み直したツリーの行と照らす。
 *
 * 書き込みの可否を Rust に聞かず、ツリーに出る行だけを当たりにする。ツリーはワークスペースの外へ出るリンクを
 * 落としているので、当たった行は書き手の `validate_under_root` も通る。
 * macOS は名前を NFD で返すことがあるので、両方を NFC にそろえてから比べる。大小は区別する。
 */
export function placePickedFolder(tree: FileTreeNode, picked: string): PickedFolder {
  const target = trimEnd(picked.normalize("NFC"));
  const dir = relativeDirs(tree).find(
    (candidate) => trimEnd(absoluteDir(tree.path, candidate).normalize("NFC")) === target,
  );
  if (dir !== undefined) return { kind: "inside", dir };
  return isSameOrDescendantPath(target, tree.path.normalize("NFC"))
    ? { kind: "hidden" }
    : { kind: "outside" };
}

/** 末尾の区切りを落とす。ドライブそのもの（`C:\`）と `/` は残す */
function trimEnd(path: string): string {
  if (path === "/" || /^[A-Za-z]:[\\/]$/.test(path)) return path;
  return path.replace(/[\\/]+$/, "");
}
