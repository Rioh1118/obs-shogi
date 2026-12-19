import { describe, expect, it } from "vitest";
import type { FileTreeNode } from "@/entities/file-tree/model/types";
import { absoluteDir, relativeDirs } from "@/entities/file-tree/lib/relativeDir";

function dir(path: string, children: FileTreeNode[] = []): FileTreeNode {
  return {
    id: path,
    name: path.split(/[/\\]/).pop()!,
    path,
    isDirectory: true,
    children,
  };
}

describe("relativeDirs", () => {
  it("ワークスペース自身は空文字で、その下は木の並びの相対パス", () => {
    const tree = dir("/w", [dir("/w/研究", [dir("/w/研究/角換わり")]), dir("/w/対局")]);
    expect(relativeDirs(tree)).toEqual(["", "研究", "研究/角換わり", "対局"]);
  });

  it("Windows のパスでも区切りは /", () => {
    const tree = dir("C:\\w", [dir("C:\\w\\研究", [dir("C:\\w\\研究\\角換わり")])]);
    expect(relativeDirs(tree)).toEqual(["", "研究", "研究/角換わり"]);
  });
});

describe("absoluteDir", () => {
  it("ワークスペースのパスに足す。空文字はワークスペースのまま", () => {
    expect(absoluteDir("/w", "研究/角換わり")).toBe("/w/研究/角換わり");
    expect(absoluteDir("/w", "")).toBe("/w");
  });

  it("区切りはワークスペースのパスに揃える", () => {
    expect(absoluteDir("C:\\w", "研究/角換わり")).toBe("C:\\w\\研究\\角換わり");
  });
});
