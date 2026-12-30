import { useCallback, useState, type ReactNode } from "react";
import { Keyboard } from "lucide-react";
import { keyLabel, type RecordedKeys } from "@/entities/keybinding";
import type { KeybindingSearch } from "@/features/settings/lib/keybindingFilter";
import SCheckbox from "@/features/settings/ui/kit/SCheckbox";
import SInput from "@/features/settings/ui/kit/SInput";
import { KeySearchField } from "@/features/settings/ui/keybindings-tab/KeySearchField";
import type { Platform } from "@/shared/lib/platform";
import Button from "@/shared/ui/Button/Button";

function searchTextOf(search: KeybindingSearch, platform: Platform): string {
  if (search.kind === "text") return search.text;
  return search.recorded.kind === "keys" ? keyLabel(search.recorded.sequence, platform) : "";
}

type Props = {
  search: KeybindingSearch;
  onSearch: (search: KeybindingSearch) => void;
  changedOnly: boolean;
  onChangedOnly: (changedOnly: boolean) => void;
  /** キーで検索する入力欄を、キーの操作で閉じた時点で呼び出す */
  onKeySearchEnd: () => void;
  disabled: boolean;
  platform: Platform;
  /** 右端に表示するボタン */
  children: ReactNode;
};

export function KeybindingTools({
  search,
  onSearch,
  changedOnly,
  onChangedOnly,
  onKeySearchEnd,
  disabled,
  platform,
  children,
}: Props) {
  const [keySearching, setKeySearching] = useState(false);

  const handleRecorded = useCallback(
    (recorded: RecordedKeys) => onSearch({ kind: "key", recorded }),
    [onSearch],
  );
  const endKeySearch = () => {
    setKeySearching(false);
    onKeySearchEnd();
  };

  return (
    <div className="kbTab__tools">
      {keySearching ? (
        <KeySearchField platform={platform} onRecorded={handleRecorded} onEnd={endKeySearch} />
      ) : (
        <SInput
          type="search"
          aria-label="操作の名前かキーで検索"
          data-search-field
          placeholder="操作の名前かキーで検索"
          value={searchTextOf(search, platform)}
          disabled={disabled}
          onChange={(e) => onSearch({ kind: "text", text: e.target.value })}
        />
      )}
      <Button
        size="sm"
        aria-pressed={keySearching}
        disabled={disabled}
        onClick={() => setKeySearching((on) => !on)}
      >
        <Keyboard size={14} aria-hidden="true" />
        キーで検索
      </Button>
      <SCheckbox
        checked={changedOnly}
        disabled={disabled}
        onChange={(e) => onChangedOnly(e.target.checked)}
      >
        変更したものだけ
      </SCheckbox>
      <div className="kbTab__fileActions">{children}</div>
    </div>
  );
}
