import { useCallback, useState } from "react";
import type { CursorPath } from "@/entities/kifu/model/cursor";

/** 一覧に重ねて表示している、分岐メニュー、指し手の操作のメニュー、コメントの付箋のどれか1つ。 */
export type OpenFace =
  | { kind: "fork"; te: number; anchorEl: HTMLButtonElement }
  | { kind: "move"; te: number; at: { x: number; y: number } }
  | { kind: "comment"; cursor: CursorPath; anchorEl: HTMLButtonElement };

type MenuFace = Extract<OpenFace, { te: number }>;

/** 開いている1つを保持する。1つを開くと他は閉じる。`boardSeq` が変わった場合も閉じる。 */
export function useOpenFace(boardSeq: number) {
  const [opened, setOpened] = useState<{ face: OpenFace; boardSeq: number } | null>(null);

  const openFace = useCallback((face: OpenFace) => setOpened({ face, boardSeq }), [boardSeq]);

  const toggleMenu = useCallback(
    (face: MenuFace) =>
      setOpened((prev) => {
        const isOpen =
          prev?.boardSeq === boardSeq && prev.face.kind === face.kind && prev.face.te === face.te;
        return isOpen ? null : { face, boardSeq };
      }),
    [boardSeq],
  );

  const closeFace = useCallback(
    (...kinds: OpenFace["kind"][]) =>
      setOpened((prev) => (prev && kinds.includes(prev.face.kind) ? null : prev)),
    [],
  );

  return {
    face: opened?.boardSeq === boardSeq ? opened.face : null,
    openFace,
    toggleMenu,
    closeFace,
  };
}
