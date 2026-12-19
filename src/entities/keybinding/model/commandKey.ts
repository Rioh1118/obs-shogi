import { useMemo } from "react";
import { keyLabel } from "@/entities/keybinding/lib/keyLabel";
import type { CommandId } from "@/entities/keybinding/model/commands";
import {
  defaultKeybindingsFor,
  type Keybinding,
} from "@/entities/keybinding/model/defaultKeybindings";
import { useResolvedKeybindings } from "@/entities/keybinding/model/keybindingsStore";
import { type Platform, currentPlatform } from "@/shared/lib/platform";

/** その操作のキーの並びの1つ目を、画面に出す形で返す。割り当てが無ければ `null` */
function commandKeyLabel(
  bindings: readonly Keybinding[],
  command: CommandId,
  platform: Platform,
): string | null {
  const first = bindings.find((binding) => binding.command === command);
  return first ? keyLabel(first.sequence, platform) : null;
}

/**
 * ボタンの説明に出すキー（仕様の「画面に出す形」）。ファイルを読む前は既定の割り当てで答える。
 * 読む前はキーを受けないが、説明はポインタを置いてしばらくしてから出るので、その間に読み終える
 */
export function useCommandKey(command: CommandId): string | null {
  const resolved = useResolvedKeybindings();
  return useMemo(() => {
    const platform = currentPlatform();
    return commandKeyLabel(
      resolved?.bindings ?? defaultKeybindingsFor(platform),
      command,
      platform,
    );
  }, [resolved, command]);
}

/** ボタンの説明の形「文言（キー）」。キーが無ければ文言だけ */
export function withKey(text: string, key: string | null): string {
  return key ? `${text}（${key}）` : text;
}
