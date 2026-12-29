import { useEffect, useMemo, useState } from "react";
import { readKifuText } from "@/entities/kifu/api/parse";

/**
 * 貼り付けた棋譜のテキストと、構文解析の結果を返す。`read` は、テキストが空の場合は `null` である。
 *
 * 読み取れなかった場合は、開発者に向けた原因をコンソールに出力する。
 */
export function useKifuText() {
  const [text, setText] = useState("");
  const read = useMemo(() => (text.trim() ? readKifuText(text) : null), [text]);

  useEffect(() => {
    if (read && !read.readable && read.cause) {
      console.error("[create-file] 貼られた棋譜を読めなかった", read.cause);
    }
  }, [read]);

  return { text, setText, read };
}
