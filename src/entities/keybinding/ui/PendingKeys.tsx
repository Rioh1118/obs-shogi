import { Key } from "@/shared/ui/key/Key";
import { usePendingKeys } from "@/entities/keybinding/model/pendingKeys";
import "@/entities/keybinding/ui/PendingKeys.scss";

/**
 * 連続して入力するキーの次のキーを待っている間だけ、入力したキーを表示する。アプリの全体で
 * 1つだけ配置する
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
