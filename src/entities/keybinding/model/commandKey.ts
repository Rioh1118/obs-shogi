import { useMemo } from "react";
import { keyLabel } from "@/entities/keybinding/lib/keyLabel";
import type { CommandId } from "@/entities/keybinding/model/commands";
import {
  defaultKeybindingsFor,
  type Keybinding,
} from "@/entities/keybinding/model/defaultKeybindings";
import { useResolvedKeybindings } from "@/entities/keybinding/model/keybindingsStore";
import { type Platform, currentPlatform } from "@/shared/lib/platform";

function commandKeyLabel(
  bindings: readonly Keybinding[],
  command: CommandId,
  platform: Platform,
): string | null {
  const first = bindings.find((binding) => binding.command === command);
  return first ? keyLabel(first.sequence, platform) : null;
}

/**
 * 操作の1つ目のキーを、画面の表示の形式で返す。割り当てがない場合は `null` を返す。割り当ての
 * ファイルの読み込みが完了するまでは、割り当ての初期値のキーを返す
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

/** `文言（キー）` の形式の文を返す。`key` が `null` の場合は `text` だけを返す */
export function withKey(text: string, key: string | null): string {
  return key ? `${text}（${key}）` : text;
}
