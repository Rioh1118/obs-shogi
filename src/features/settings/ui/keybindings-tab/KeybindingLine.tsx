import { Lock, Plus } from "lucide-react";
import { keyLabel, type CommandRow, type FixedRow, type Keybinding } from "@/entities/keybinding";
import Button from "@/shared/ui/Button/Button";
import { Key } from "@/shared/ui/key/Key";
import SettingsBadge from "@/features/settings/ui/kit/SettingsBadge";
import type { Platform } from "@/shared/lib/platform";

function LockedKey({ label }: { label: string }) {
  return (
    <span className="kbTab__locked">
      <Lock size={12} role="img" aria-label="固定のキー" />
      <Key>{label}</Key>
    </span>
  );
}

type LineProps = {
  row: CommandRow;
  editable: boolean;
  platform: Platform;
  onChange: (from: Keybinding["sequence"]) => void;
  onAdd: () => void;
  onReset: () => void;
};

export function CommandLine({ row, editable, platform, onChange, onAdd, onReset }: LineProps) {
  return (
    <div className="kbTab__row" data-command={row.command}>
      <span className="kbTab__name">
        {row.name}
        {row.changed && <SettingsBadge>変更済み</SettingsBadge>}
      </span>
      <span className="kbTab__keys">
        {row.keys.map((binding) => {
          const label = keyLabel(binding.sequence, platform);
          return (
            <Button
              key={label}
              size="sm"
              motion={false}
              className="kbTab__keyButton"
              title={`キーを変更（${label}）`}
              aria-label={`「${row.name}」の ${label} を変更`}
              disabled={!editable}
              onClick={() => onChange(binding.sequence)}
            >
              <Key>{label}</Key>
            </Button>
          );
        })}
        {row.locked.map((k) => (
          <LockedKey key={k.label} label={k.label} />
        ))}
        {row.keys.length === 0 && row.locked.length === 0 && (
          <span className="kbTab__none">割り当てなし</span>
        )}
      </span>
      <span className="kbTab__actions">
        {row.changed && (
          <Button
            size="sm"
            aria-label={`「${row.name}」を初期値に戻す`}
            disabled={!editable}
            onClick={onReset}
          >
            初期値に戻す
          </Button>
        )}
        <Button
          size="sm"
          aria-label={`「${row.name}」にキーを追加`}
          disabled={!editable}
          onClick={onAdd}
        >
          <Plus size={14} aria-hidden="true" />
          キーを追加
        </Button>
      </span>
    </div>
  );
}

export function FixedLine({ row }: { row: FixedRow }) {
  return (
    <div className="kbTab__row">
      <span className="kbTab__name">{row.name}</span>
      <span className="kbTab__keys">
        {row.keysText ? (
          <span className="kbTab__keysText">{row.keysText}</span>
        ) : (
          row.keys.map((k) => <LockedKey key={k.label} label={k.label} />)
        )}
      </span>
      <span />
    </div>
  );
}
