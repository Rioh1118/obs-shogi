import { describe, expect, it } from "vitest";
import type { FileTreeNode } from "@/entities/file-tree/model/types";
import { collectDirs } from "@/entities/file-tree/lib/collectDirs";

function dir(path: string, children: FileTreeNode[] = []): FileTreeNode {
  return {
    id: path,
    name: path.split(/[/\\]/).pop()!,
    path,
    isDirectory: true,
    children,
  };
}

const labels = (tree: FileTreeNode) => collectDirs(tree, tree.path).map((o) => o.label);

describe("collectDirs", () => {
  it("ルートを区切りの1字で、その下をルートからの相対で出す", () => {
    const tree = dir("/ws", [dir("/ws/研究", [dir("/ws/研究/2024")]), dir("/ws/対局")]);

    expect(labels(tree)).toEqual(["/", "/研究", "/研究/2024", "/対局"]);
  });

  it("Windows のパスでは、ルートも `\\` で出す。`/` と `\\` を混ぜない", () => {
    const tree = dir("C:\\ws", [dir("C:\\ws\\研究", [dir("C:\\ws\\研究\\2024")])]);

    expect(labels(tree)).toEqual(["\\", "\\研究", "\\研究\\2024"]);
  });

  it("ネットワークの共有（UNC）のルートも `\\` で出す", () => {
    const tree = dir("\\\\server\\share", [dir("\\\\server\\share\\研究")]);

    expect(labels(tree)).toEqual(["\\", "\\研究"]);
  });

  it("値は絶対パスのまま返す", () => {
    const tree = dir("C:\\ws", [dir("C:\\ws\\研究")]);

    expect(collectDirs(tree, tree.path).map((o) => o.value)).toEqual(["C:\\ws", "C:\\ws\\研究"]);
  });
});
