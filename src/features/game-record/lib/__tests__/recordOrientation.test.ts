import { describe, expect, test } from "vitest";
import { recordStartPov } from "@/features/game-record/lib/recordOrientation";

/** AC-P21 */
describe("recordStartPov", () => {
  const RECORD = "/ws/対局/20261211_100000 vs.kif";

  test("人対エンジンで人が後手なら、記録先を開いたときに後手を手前にする", () => {
    expect(recordStartPov(RECORD, RECORD, ["white"])).toBe("gote");
  });

  test("人対エンジンで人が先手なら、既定の向き（先手が手前）にする", () => {
    expect(recordStartPov(RECORD, RECORD, ["black"])).toBeUndefined();
  });

  test("人対人とエンジン同士は、始める前の向きのまま", () => {
    expect(recordStartPov(RECORD, RECORD, ["black", "white"])).toBe("keep");
    expect(recordStartPov(RECORD, RECORD, [])).toBe("keep");
  });

  test("記録先でない棋譜、対局していないときは決めない", () => {
    expect(recordStartPov("/ws/other.kif", RECORD, ["white"])).toBeUndefined();
    expect(recordStartPov(RECORD, null, ["white"])).toBeUndefined();
    expect(recordStartPov(RECORD, RECORD, null)).toBeUndefined();
  });
});
