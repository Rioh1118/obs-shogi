import { Key } from "@/shared/ui/key/Key";
import { usePendingKeys } from "@/entities/keybinding/model/pendingKeys";
import "@/entities/keybinding/ui/PendingKeys.scss";

/**
 * 続けて打つキーの続きを待つ間、ウィンドウの下の中央に、押したキーと「続きを待っています…」を出す
 * （仕様の「続けて打つキー」、AC-K34）。待っていなければ何も描かない。**ページのルートで1回だけ使う。**
 *
 * 押したキーは1打ずつキーの部品で並べる。押せないので、ポインタを通す
 */
export function PendingKeys() {
  const keys = usePendingKeys();
  if (!keys) return null;
  return (
    <div className="pending-keys" role="status">
      {keys.map((key, i) => (
        <Key key={i}>{key}</Key>
      ))}
      <span className="pending-keys__text">続きを待っています…</span>
    </div>
  );
}
