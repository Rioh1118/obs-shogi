import { parseKifuStringToJKF } from "@/entities/kifu/api/parse";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { describeFsError, readText } from "@/entities/file-tree";

export const MAX_CACHED_BYTES = 24_000_000;

const BYTES_PER_SOURCE_CHAR = 12;

export type LoadedKifu = { jkf: JKFData; sourceChars: number };

type Entry = {
  value: Promise<LoadedKifu>;
  bytes: number;
  settled: boolean;
};

async function loadKifu(absPath: string): Promise<LoadedKifu> {
  const res = await readText(absPath);
  if (!res.success)
    throw new Error(`棋譜を読み込めませんでした（${describeFsError(res.error.code)}）`);

  const text = res.data;
  return { jkf: parseKifuStringToJKF(text).jkf, sourceChars: text.length };
}

/** 続きの手を表示するために読み込んだ棋譜のキャッシュ。合計が上限を超えた場合は、使用した時点が古い棋譜から破棄する。 */
export class KifuCache {
  private entries = new Map<string, Entry>();
  private bytes = 0;
  private readonly maxBytes: number;

  constructor(maxBytes: number = MAX_CACHED_BYTES) {
    this.maxBytes = maxBytes;
  }

  has(absPath: string): boolean {
    return this.entries.has(absPath);
  }

  /**
   * 棋譜を読み込む。同じパスの読み込みが実行中の場合は、同じ `Promise` を返す。
   *
   * 失敗した場合は、画面に表示できる `message` の例外で拒否して、キャッシュに保持しない。
   * 呼び出し側は、返した `jkf` を変更しない。キャッシュと同じオブジェクトであるためである。
   */
  load(absPath: string): Promise<LoadedKifu> {
    const hit = this.entries.get(absPath);
    if (hit) {
      this.entries.delete(absPath);
      this.entries.set(absPath, hit);
      return hit.value;
    }

    const entry: Entry = { value: loadKifu(absPath), bytes: 0, settled: false };
    this.entries.set(absPath, entry);

    entry.value.then(
      (loaded) => {
        if (this.entries.get(absPath) !== entry) return;
        entry.bytes = loaded.sourceChars * BYTES_PER_SOURCE_CHAR;
        entry.settled = true;
        this.bytes += entry.bytes;
        this.evict();
      },
      () => {
        if (this.entries.get(absPath) === entry) this.entries.delete(absPath);
      },
    );

    return entry.value;
  }

  private evict() {
    if (this.bytes <= this.maxBytes) return;

    const settled = [...this.entries].filter(([, entry]) => entry.settled);

    for (const [absPath, entry] of settled.slice(0, -1)) {
      if (this.bytes <= this.maxBytes) return;
      this.entries.delete(absPath);
      this.bytes -= entry.bytes;
    }
  }
}
