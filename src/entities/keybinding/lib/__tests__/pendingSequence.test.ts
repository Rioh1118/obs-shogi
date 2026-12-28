import { describe, expect, test } from "vitest";
import type { Keybinding } from "@/entities/keybinding/model/defaultKeybindings";
import {
  keyStrokeId,
  parseKeySequence,
  type KeyStroke,
} from "@/entities/keybinding/lib/keySequence";
import { startPending, stepPending, typedStrokes } from "@/entities/keybinding/lib/pendingSequence";

const binding = (command: Keybinding["command"], text: string): Keybinding => ({
  command,
  sequence: parseKeySequence(text, "macos")!,
});

const pressed = (text: string) => {
  const sequence = parseKeySequence(text, "macos");
  if (sequence?.kind !== "strokes") throw new Error(text);
  const id = keyStrokeId(sequence.strokes[0]);
  return (stroke: KeyStroke) => keyStrokeId(stroke) === id;
};

const BINDINGS = [
  binding("fileSearch.open", "space f f"),
  binding("kifu.next", "space g"),
  binding("kifu.previous", "left"),
];

describe("待っていないとき", () => {
  test("始まりのキー: 2打以上の割り当ての1打目なら待つ", () => {
    const pending = startPending(BINDINGS, "workspace", pressed("space"));
    expect(pending?.candidates.map((b) => b.command)).toEqual(["fileSearch.open", "kifu.next"]);
    expect(typedStrokes(pending!)).toHaveLength(1);
  });

  test("1打の割り当てと、どれの始まりでもないキーでは待たない", () => {
    expect(startPending(BINDINGS, "workspace", pressed("left"))).toBeNull();
    expect(startPending(BINDINGS, "workspace", pressed("x"))).toBeNull();
  });
});

describe("続きを待つ間", () => {
  const afterSpace = () => startPending(BINDINGS, "workspace", pressed("space"))!;

  test("続きのキー: 候補を絞って待ち続ける", () => {
    const step = stepPending(afterSpace(), pressed("f"));
    expect(step.kind).toBe("continue");
    if (step.kind !== "continue") return;
    expect(step.pending.candidates.map((b) => b.command)).toEqual(["fileSearch.open"]);
    expect(typedStrokes(step.pending)).toHaveLength(2);
  });

  test("着いたキー: その割り当てで終わる", () => {
    expect(stepPending(afterSpace(), pressed("g"))).toEqual({
      kind: "complete",
      binding: BINDINGS[1],
    });
    const afterF = stepPending(afterSpace(), pressed("f"));
    if (afterF.kind !== "continue") throw new Error("続かない");
    expect(stepPending(afterF.pending, pressed("f"))).toMatchObject({ kind: "complete" });
  });

  test("続きに無いキー: 外れる（初めから受け直すのは受け口）", () => {
    expect(stepPending(afterSpace(), pressed("left"))).toEqual({ kind: "miss" });
    expect(stepPending(afterSpace(), pressed("space"))).toEqual({ kind: "miss" });
  });
});
