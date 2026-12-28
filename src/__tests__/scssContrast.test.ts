import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { SRC, scssFiles } from "@/__tests__/walk";
import { collectVariables, resolveColor, scanContrast } from "@/__tests__/contrast";

const BASELINE: string[] = [];

const TOKEN_SOURCE = join(SRC, "index.scss");
const DS_TOKEN_SOURCE = join(SRC, "..", "design-system", "dist", "scss", "_tokens.scss");

type Row = { key: string; detail: string };

const MEASURED_COUNT = 459;

const UNMEASURED_COUNT = 38;

const TRANSPARENT_ON_CARD = [
  "shared/ui/Button/Button.scss",
  "shared/ui/Form/TagsInput.scss",
  "shared/ui/Form/NumberField.scss",
  "shared/ui/Form/FolderField.scss",
  // `Spinner` は、ドックの背景（`$surface-dock`）の上にも表示する。ドックの上のコントラスト比は計算しない。
  "shared/ui/Spinner.scss",
  "shared/ui/error-fallback/ErrorFallbackBody.scss",
  "features/create-file/ui/CreateFileModal.scss",
  "features/position-editor/ui/PositionEditor.scss",
];

const SURFACE_UNDER: Record<string, string> = {
  "widgets/game-board/ui/HandHeader.scss": "index.$color-stage",
  "widgets/game-clock/ui/StandClock.scss": "index.$color-stage",
  // 評価値の説明の背景（`$surface-overlay`）が半透明なので、重ねる背景を指定する。
  "widgets/eval-trend/ui/TrendChart.scss": "index.$surface-dock",
};

const MIN_SCSS_FILES = 80;

const rows: Row[] = [];
let scanned = 0;
let measured = 0;
let unmeasured = 0;

beforeAll(() => {
  const vars = collectVariables(
    readFileSync(TOKEN_SOURCE, "utf8"),
    collectVariables(readFileSync(DS_TOKEN_SOURCE, "utf8")),
  );

  for (const file of scssFiles(SRC)) {
    scanned += 1;
    const name = relative(SRC, file).split("\\").join("/");
    let scan;
    try {
      const under = TRANSPARENT_ON_CARD.includes(name)
        ? "index.$color-primary-dark"
        : SURFACE_UNDER[name];
      const surface = under ? (resolveColor(under, vars) ?? undefined) : undefined;
      scan = scanContrast(readFileSync(file, "utf8"), { vars, from: file, surface });
    } catch (error) {
      throw new Error(`${name} を解析できない: ${String(error)}`);
    }

    measured += scan.pairs.length;
    unmeasured += scan.unmeasured;

    for (const f of scan.pairs) {
      if (f.ratio >= f.threshold) continue;
      rows.push({
        key: `${name} | ${f.selector} | ${f.fg} | ${f.bg}`,
        detail: `${name}:${f.line} ${f.ratio.toFixed(2)}:1（基準 ${f.threshold}:1）`,
      });
    }
  }
});

describe("SCSS のコントラスト", () => {
  it("走査が空振りしていない", () => {
    expect(scanned).toBeGreaterThanOrEqual(MIN_SCSS_FILES);
  });

  it("基準を割る対が増えていない", () => {
    const known = new Set(BASELINE);
    const added = rows.filter((r) => !known.has(r.key));

    expect(
      added.map((r) => r.detail),
      [
        "文字とその文字が載る背景のコントラストが基準を割っている。",
        "背景の色を動かすか、文字の色を動かすこと。ホバーや選択中の状態も測ること",
        "（背景だけを差し替えると、その状態でだけ基準を割る）。",
        ...added.map((r) => `${r.detail}\n  ${r.key}`),
      ].join("\n"),
    ).toEqual([]);
  });

  it("測れた対が減っていない", () => {
    expect(
      measured,
      [
        `測れた対が ${MEASURED_COUNT} 件から ${measured} 件になった。`,
        "背景を半透明にすると、その配下は「どの親に載るか」が決まらず測れなくなる。",
        "背景を不透明にするか、scanContrast に surface を渡すこと。",
        `増えたなら MEASURED_COUNT を ${measured} に上げること。`,
      ].join("\n"),
    ).toBe(MEASURED_COUNT);
  });

  it("測れなかった宣言が増えていない", () => {
    expect(
      unmeasured,
      [
        `背景が決まらず測れなかった color の宣言が ${UNMEASURED_COUNT} 件から ${unmeasured} 件になった。`,
        "「測れないから合格」を合格と数えないために置いてある上限。",
        `減らしたなら UNMEASURED_COUNT を ${unmeasured} に下げること。`,
      ].join("\n"),
    ).toBe(UNMEASURED_COUNT);
  });

  it("直した対が BASELINE に残っていない", () => {
    const found = new Set(rows.map((r) => r.key));
    const stale = BASELINE.filter((key) => !found.has(key));

    expect(
      stale,
      [
        "BASELINE に並んでいる対が、もう見つからない。",
        "直したなら、その行を BASELINE から消すこと。",
        "残したままにすると、直したことが検査から見えない。",
        ...stale,
      ].join("\n"),
    ).toEqual([]);
  });
});
