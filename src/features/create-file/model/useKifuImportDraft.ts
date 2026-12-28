import { useMemo, useState } from "react";
import { readKifuText, type KifuReadResult } from "@/entities/kifu/api/parse";
import { kifuFileName, type KifuFormat } from "@/entities/kifu/model/kifu";

type KifuImportDraft = {
  rawContent: string;
  setRawContent: (value: string) => void;
  fileName: string;
  setFileName: (value: string) => void;
  format: KifuFormat;
  setFormat: (value: KifuFormat) => void;

  /** 構文解析の結果。貼り付けたテキストが空の場合は `null` */
  read: KifuReadResult | null;
  fullFileName: string;
  /** 棋譜のテキストが貼り付けられているかどうか。ファイル名と形式の変更は含まない */
  isDirty: boolean;
};

export function useKifuImportDraft(): KifuImportDraft {
  const [rawContent, setRawContent] = useState("");
  const [fileName, setFileName] = useState("");
  const [format, setFormat] = useState<KifuFormat>("kif");

  const read = useMemo(() => (rawContent.trim() ? readKifuText(rawContent) : null), [rawContent]);

  const fullFileName = useMemo(() => kifuFileName(fileName, format), [fileName, format]);

  return {
    rawContent,
    setRawContent,
    fileName,
    setFileName,
    format,
    setFormat,
    read,
    fullFileName,
    isDirty: rawContent.trim() !== "",
  };
}
