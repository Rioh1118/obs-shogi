import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT, SRC, scssFiles } from "@/__tests__/walk";
import { codeOf } from "@/__tests__/sourceText";

const CENTERING = [
  "align-content",
  "justify-content",
  "place-content",
  "align-items",
  "justify-items",
  "place-items",
] as const;

const MIN_SCANNED = 8;

const BASELINE = 0;

interface Offence {
  file: string;
  rule: string;
}

function blocksIn(body: string): string[] {
  const blocks: string[] = [];

  const isSameBox = (selector: string): boolean => {
    const head = selector.trim();
    return /^@(media|supports|container)\b/.test(head) || /^&(?![\w_])/.test(head);
  };

  const walk = (text: string, inherited: string) => {
    let own = "";
    let selector = "";
    let depth = 0;
    let childStart = -1;

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === "{") {
        if (depth === 0) {
          childStart = i;
          selector = own.slice(own.lastIndexOf(";") + 1);
          own = own.slice(0, own.lastIndexOf(";") + 1);
        }
        depth++;
      } else if (ch === "}") {
        depth--;
        if (depth === 0 && childStart >= 0) {
          walk(text.slice(childStart + 1, i), isSameBox(selector) ? `${inherited}\n${own}` : "");
          childStart = -1;
        }
      } else if (depth === 0) {
        own += ch;
      }
    }

    blocks.push(`${inherited}\n${own}`);
  };

  walk(codeOf(body), "");
  return blocks;
}

function unsafeCentering(block: string): string | null {
  for (const property of CENTERING) {
    const found = block.matchAll(new RegExp(`(?:^|[\\s;])${property}\\s*:\\s*([^;{}]+)`, "gm"));

    for (const match of found) {
      const value = match[1];
      if (!/\bcenter\b/.test(value)) continue;
      if (/\bsafe\b/.test(value)) continue;

      return `${property}: ${value.trim()}`;
    }
  }
  return null;
}

function scan(): { scrollers: number; offences: Offence[] } {
  let scrollers = 0;
  const offences: Offence[] = [];

  for (const file of scssFiles(SRC)) {
    const name = relative(REPO_ROOT, file);
    for (const block of blocksIn(readFileSync(file, "utf8"))) {
      if (!/(^|[\s;])overflow(-x|-y)?\s*:\s*(auto|scroll)/m.test(block)) continue;
      scrollers++;

      const rule = unsafeCentering(block);
      if (rule !== null) offences.push({ file: name, rule });
    }
  }

  return { scrollers, offences };
}

describe("スクロールする箱の中央寄せ", () => {
  it("走査がスクロールする箱を見つけている", () => {
    expect(scan().scrollers).toBeGreaterThan(MIN_SCANNED);
  });

  it("`safe` の付かない中央寄せが増えていない", () => {
    const { offences } = scan();
    const listed = offences.map((offence) => `${offence.file}  ${offence.rule}`);

    expect(
      offences.length,
      "スクロールを受け持つ箱が中身を `safe` なしで中央に寄せている。" +
        "あふれる軸に効いているなら、入りきらないぶんは始端側へ出て" +
        "**スクロールでは届かない**。`safe center` にすること" +
        `（理由は \`ErrorFallbackBody.scss\`）。\n${listed.join("\n")}`,
    ).toBe(BASELINE);
  });
});
