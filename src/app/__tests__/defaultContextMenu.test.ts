// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { blockDefaultContextMenu } from "@/app/defaultContextMenu";

/** `html` の中の `#at` を右クリックしたとき、WebView の既定のメニューが止まったか */
function blockedAt(html: string): boolean {
  document.body.innerHTML = html;
  const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
  document.getElementById("at")!.dispatchEvent(event);
  return event.defaultPrevented;
}

let stop: () => void = () => {};

beforeEach(() => {
  stop = blockDefaultContextMenu(window);
});

afterEach(() => {
  stop();
  document.body.innerHTML = "";
});

describe("blockDefaultContextMenu", () => {
  // Windows と Linux の既定のメニューには「最新の情報に更新」・Reload があり、押すと開いている棋譜が閉じる
  test.each([
    ["ただの要素", '<div id="at">盤</div>'],
    ["ボタン", '<button id="at">設定</button>'],
    ["チェックボックス", '<input id="at" type="checkbox" />'],
    ["編集できない contenteditable", '<div contenteditable="false"><p id="at">本文</p></div>'],
  ])("%s の上では既定のメニューを出さない", (_, html) => {
    expect(blockedAt(html)).toBe(true);
  });

  test.each([
    ["type の無い input", '<input id="at" />'],
    ["文字の input", '<input id="at" type="text" />'],
    ["数値の input", '<input id="at" type="number" />'],
    ["textarea", '<textarea id="at"></textarea>'],
    ["contenteditable の中", '<div contenteditable="true"><p id="at">本文</p></div>'],
  ])("文字の欄（%s）では、コピーと貼り付けのために既定のメニューを残す", (_, html) => {
    expect(blockedAt(html)).toBe(false);
  });

  test("要素ごとの右クリックの受け手には、今までどおり届く", () => {
    document.body.innerHTML = '<div id="at">行</div>';
    let received = false;
    document.getElementById("at")!.addEventListener("contextmenu", () => {
      received = true;
    });

    document
      .getElementById("at")!
      .dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));

    expect(received).toBe(true);
  });

  test("外したら止めない", () => {
    stop();
    stop = () => {};

    expect(blockedAt('<div id="at">盤</div>')).toBe(false);
  });
});
