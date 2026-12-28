import { describe, expect, test } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { SRC } from "@/__tests__/walk";
import * as cursorModule from "@/entities/kifu/model/cursor";
import * as branchModule from "@/entities/kifu/model/branch";
import * as handicapModule from "@/entities/kifu/model/handicap";
import * as jkfModule from "@/entities/kifu/model/jkf";
import * as kifuModule from "@/entities/kifu/model/kifu";
import * as advanceWithPlanModule from "@/entities/kifu/lib/advanceWithPlan";
import * as branchEditModule from "@/entities/kifu/lib/branchEdit";
import * as buildPlayerModule from "@/entities/kifu/lib/buildPlayer";
import * as cloneJkfModule from "@/entities/kifu/lib/cloneJkf";
import * as commentModule from "@/entities/kifu/lib/comment";
import * as completeJkfMovesModule from "@/entities/kifu/lib/completeJkfMoves";
import * as cursorOnReplacedKifuModule from "@/entities/kifu/lib/cursorOnReplacedKifu";
import * as createInitialJKFDataModule from "@/entities/kifu/lib/createInitialJKFData";
import * as eqMoveModule from "@/entities/kifu/lib/eqMove";
import * as kifuHeaderFieldsModule from "@/entities/kifu/lib/kifuHeaderFields";
import * as kifuOverviewModule from "@/entities/kifu/lib/kifuOverview";
import * as kifuPlayerModule from "@/entities/kifu/lib/kifuPlayer";
import * as leafTesuuModule from "@/entities/kifu/lib/leafTesuu";
import * as movelessKifuModule from "@/entities/kifu/lib/movelessKifu";
import * as playerCursorModule from "@/entities/kifu/lib/playerCursor";
import * as playerNamesModule from "@/entities/kifu/lib/playerNames";
import * as readableMoveModule from "@/entities/kifu/lib/readableMove";
import * as resolveLineModule from "@/entities/kifu/lib/resolveLine";
import * as sanitizeJkfModule from "@/entities/kifu/lib/sanitizeJkf";
import * as applyMoveWithBranchModule from "@/entities/kifu/lib/applyMoveWithBranch";

const KIFU = join(SRC, "entities/kifu");

type Target = { name: string; module: unknown; test: string };

const MODEL: Target[] = [
  { name: "cursor.ts", module: cursorModule, test: "cursor.test.ts" },
  { name: "branch.ts", module: branchModule, test: "branch.test.ts" },
  { name: "handicap.ts", module: handicapModule, test: "handicap.test.ts" },
  { name: "jkf.ts", module: jkfModule, test: "jkf.test.ts" },
  { name: "kifu.ts", module: kifuModule, test: "kifu.test.ts" },
];

const LIB: Target[] = [
  { name: "advanceWithPlan.ts", module: advanceWithPlanModule, test: "advanceWithPlan.test.ts" },
  {
    name: "applyMoveWithBranch.ts",
    module: applyMoveWithBranchModule,
    test: "applyMoveWithBranch.test.ts",
  },
  { name: "branchEdit.ts", module: branchEditModule, test: "branchEdit.test.ts" },
  { name: "buildPlayer.ts", module: buildPlayerModule, test: "buildPlayer.test.ts" },
  { name: "cloneJkf.ts", module: cloneJkfModule, test: "cloneJkf.test.ts" },
  { name: "comment.ts", module: commentModule, test: "comment.test.ts" },
  {
    name: "cursorOnReplacedKifu.ts",
    module: cursorOnReplacedKifuModule,
    test: "cursorOnReplacedKifu.test.ts",
  },
  {
    name: "createInitialJKFData.ts",
    module: createInitialJKFDataModule,
    test: "createInitialJKFData.test.ts",
  },
  {
    name: "completeJkfMoves.ts",
    module: completeJkfMovesModule,
    test: "completeJkfMoves.test.ts",
  },
  { name: "eqMove.ts", module: eqMoveModule, test: "eqMove.test.ts" },
  {
    name: "kifuHeaderFields.ts",
    module: kifuHeaderFieldsModule,
    test: "kifuHeaderFields.test.ts",
  },
  { name: "kifuOverview.ts", module: kifuOverviewModule, test: "kifuOverview.test.ts" },
  { name: "kifuPlayer.ts", module: kifuPlayerModule, test: "kifuPlayer.test.ts" },
  { name: "leafTesuu.ts", module: leafTesuuModule, test: "leafTesuu.test.ts" },
  { name: "movelessKifu.ts", module: movelessKifuModule, test: "movelessKifu.test.ts" },
  { name: "playerCursor.ts", module: playerCursorModule, test: "playerCursor.test.ts" },
  { name: "playerNames.ts", module: playerNamesModule, test: "playerNames.test.ts" },
  { name: "readableMove.ts", module: readableMoveModule, test: "readableMove.test.ts" },
  { name: "resolveLine.ts", module: resolveLineModule, test: "resolveLine.test.ts" },
  { name: "sanitizeJkf.ts", module: sanitizeJkfModule, test: "sanitizeJkf.test.ts" },
];

const TARGETS = [...MODEL, ...LIB];

const DIRS = [
  { dir: "model", targets: MODEL },
  { dir: "lib", targets: LIB },
];

const exportedFunctions = (mod: Record<string, unknown>) =>
  Object.entries(mod)
    .filter(([, v]) => typeof v === "function")
    .map(([k]) => k)
    .sort();

describe.each(DIRS)("$dir の範囲", ({ dir, targets }) => {
  test("全ファイルを対象にしている", () => {
    const files = readdirSync(join(KIFU, dir))
      .filter((n) => n.endsWith(".ts"))
      .sort();

    expect(targets.map((t) => t.name).sort()).toEqual(files);
  });
});

describe("検査の範囲", () => {
  test("関数の export を拾えている", () => {
    const total = TARGETS.reduce(
      (n, t) => n + exportedFunctions(t.module as Record<string, unknown>).length,
      0,
    );
    expect(total).toBeGreaterThan(5);
  });
});

describe.each(TARGETS)("$name の関数 export", ({ name, module, test: testFile }) => {
  const testDir = MODEL.some((t) => t.name === name) ? "model/__tests__" : "lib/__tests__";
  const names = exportedFunctions(module as Record<string, unknown>);

  test("すべてに describe がある", () => {
    if (names.length === 0) return;

    const body = readFileSync(join(KIFU, testDir, testFile), "utf8");
    const missing = names.filter((n) => !body.includes(`describe("${n}"`));

    expect(missing).toEqual([]);
  });
});
