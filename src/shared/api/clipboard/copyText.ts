/** 空白だけの文字列は写さない。どちらの経路でも写せなかったら reject する */
export async function copyText(text: string): Promise<void> {
  if (!text.trim()) return;

  try {
    await navigator.clipboard.writeText(text);
    return;
  } catch {
    // 権限で拒まれる環境の退路。非推奨だが、選択を写す手段は他に無い
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "true");
    ta.style.position = "fixed";
    ta.style.left = "-9999px";
    document.body.appendChild(ta);
    try {
      ta.select();
      // 写せなくても例外にならず、false を返すだけ
      if (!document.execCommand("copy")) throw new Error("クリップボードへ写せませんでした");
    } finally {
      document.body.removeChild(ta);
    }
  }
}
