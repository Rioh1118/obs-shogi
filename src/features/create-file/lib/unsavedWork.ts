type UnsavedWork = {
  /** 盤の局面を変更しているかどうか */
  position: boolean;
  /** 棋譜のテキストを貼り付けているかどうか */
  text: boolean;
};

/** モーダルを閉じると失われる入力の名前を返す。失われる入力がない場合は `null` を返す。 */
export function unsavedWorkName({ position, text }: UnsavedWork): string | null {
  if (position && text) return "組んだ局面と貼った棋譜";
  if (text) return "貼った棋譜";
  if (position) return "組んだ局面";
  return null;
}
