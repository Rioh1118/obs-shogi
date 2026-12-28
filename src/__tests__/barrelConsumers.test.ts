import { describe, expect, test } from "vitest";
import { namedExports, unconsumed } from "@/__tests__/barrelConsumers";

describe("barrel の公開名", () => {
  test("公開名を拾えている", () => {
    expect(namedExports().length).toBeGreaterThan(20);
  });

  const BASELINE = 1;

  test("barrel の公開 API が、呼び出し元の無いまま増えていない", () => {
    const dead = unconsumed(namedExports()).map(({ slice, name }) => `${slice}: ${name}`);

    expect(
      dead.length,
      [
        `呼び出し元の無い公開名が ${dead.length} 件（基準 ${BASELINE}）。`,
        "公開 API が広がるほど、内側で自由に動かせる範囲が狭まる。",
        "外から使う日に、使う場所と一緒に足すこと。減らしたときは基準も下げること。",
        ...dead,
      ].join("\n"),
    ).toBeLessThanOrEqual(BASELINE);
  });
});

describe("unconsumed", () => {
  const EXPORTS = [{ slice: "src/entities/game", name: "useGame" }];

  test("外から使われていれば返さない", () => {
    const sources = [{ name: "src/widgets/board/ui/Board.tsx", body: "useGame();" }];
    expect(unconsumed(EXPORTS, sources)).toEqual([]);
  });

  test("スライスの中だけで使われているなら返す", () => {
    const sources = [{ name: "src/entities/game/model/provider.tsx", body: "useGame();" }];
    expect(unconsumed(EXPORTS, sources)).toEqual(EXPORTS);
  });

  test("どこにも無ければ返す", () => {
    expect(unconsumed(EXPORTS, [{ name: "src/app/App.tsx", body: "nothing();" }])).toEqual(EXPORTS);
  });

  test("接尾辞を足した綴りでは使用と見なさない", () => {
    const exports = [{ slice: "src/entities/file-tree", name: "FsError" }];
    const sources = [{ name: "src/app/App.tsx", body: "<FsErrorView />" }];
    expect(unconsumed(exports, sources)).toEqual(exports);
  });
});
