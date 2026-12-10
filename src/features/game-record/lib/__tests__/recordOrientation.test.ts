import { describe, expect, test } from "vitest";
import { recordStartPov } from "../recordOrientation";

/** AC-P21 */
describe("recordStartPov", () => {
  const RECORD = "/ws/対局/20261211_100000 vs.kif";

  test("人対エンジンで人が後手なら、記録先を開いたときに後手を手前にする", () => {
    expect(recordStartPov(RECORD, RECORD, ["white"])).toBe("gote");
  });

  test("人が先手、人対人、エンジン同士は向きを決めない", () => {
    expect(recordStartPov(RECORD, RECORD, ["black"])).toBeUndefined();
    expect(recordStartPov(RECORD, RECORD, ["black", "white"])).toBeUndefined();
    expect(recordStartPov(RECORD, RECORD, [])).toBeUndefined();
  });

  test("記録先でない棋譜、対局していないときは決めない", () => {
    expect(recordStartPov("/ws/other.kif", RECORD, ["white"])).toBeUndefined();
    expect(recordStartPov(RECORD, null, ["white"])).toBeUndefined();
    expect(recordStartPov(RECORD, RECORD, null)).toBeUndefined();
  });
});
