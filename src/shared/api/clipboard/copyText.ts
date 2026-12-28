/** 文字列をクリップボードに書き込む。空白だけの文字列は書き込まない。書き込めなかった場合は reject する。 */
export async function copyText(text: string): Promise<void> {
  if (!text.trim()) return;

  try {
    await navigator.clipboard.writeText(text);
    return;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "true");
    ta.style.position = "fixed";
    ta.style.left = "-9999px";
    document.body.appendChild(ta);
    try {
      ta.select();
      if (!document.execCommand("copy")) throw new Error("クリップボードへ写せませんでした");
    } finally {
      document.body.removeChild(ta);
    }
  }
}
