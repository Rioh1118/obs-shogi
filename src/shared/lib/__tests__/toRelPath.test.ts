import { describe, expect, test } from "vitest";
import { toRelPath } from "@/shared/lib/path";

describe("toRelPath", () => {
  test("ワークスペースからの相対のパスにする", () => {
    expect(toRelPath("/ws/研究/a.kif", "/ws")).toBe("研究/a.kif");
  });

  test("Windows のパスも、区切りを全部 `/` にしてから相対にする", () => {
    expect(toRelPath("C:\\ws\\研究\\定跡\\a.kif", "C:\\ws")).toBe("研究/定跡/a.kif");
    expect(toRelPath("C:\\ws\\研究\\a.kif", "C:\\ws\\")).toBe("研究/a.kif");
  });

  test("区切りが混ざっていても相対にする", () => {
    expect(toRelPath("C:/ws\\研究/a.kif", "C:\\ws")).toBe("研究/a.kif");
  });

  test("ワークスペースの外とワークスペースが無いときは、区切りを `/` にしたパスを返す", () => {
    expect(toRelPath("D:\\other\\a.kif", "C:\\ws")).toBe("D:/other/a.kif");
    expect(toRelPath("C:\\ws\\a.kif", null)).toBe("C:/ws/a.kif");
  });
});
