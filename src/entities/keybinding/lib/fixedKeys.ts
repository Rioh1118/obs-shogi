import type { KeybindingScope } from "@/entities/keybinding/model/commands";
import {
  keyStrokeId,
  parseKeySequence,
  type KeyStroke,
} from "@/entities/keybinding/lib/keySequence";

type InformingFixedKeys = {
  place: string;
  scopes: readonly KeybindingScope[];
  actions: Readonly<Record<string, string>>;
};

const WORKSPACE_AND_APP: readonly KeybindingScope[] = ["workspace", "app"];
const APP: readonly KeybindingScope[] = ["app"];

const INFORMING_FIXED_KEYS: readonly InformingFixedKeys[] = [
  {
    place: "局面の編集の課題局面のパネル",
    scopes: APP,
    actions: {
      down: "プレビューする局面を変える",
      up: "プレビューする局面を変える",
      enter: "選ぶ",
    },
  },
  {
    place: "棋譜の一覧",
    scopes: WORKSPACE_AND_APP,
    actions: {
      up: "前の手",
      down: "次の手",
      "[ContextMenu]": "いまの手の行の操作を開く",
      "shift+f10": "いまの手の行の操作を開く",
    },
  },
  {
    place: "ドックのタブ列",
    scopes: WORKSPACE_AND_APP,
    actions: { left: "タブを切り替える", right: "タブを切り替える" },
  },
  {
    place: "サイドバーの境界",
    scopes: WORKSPACE_AND_APP,
    actions: { left: "サイドバーの幅を変える", right: "サイドバーの幅を変える" },
  },
  {
    place: "ドックの境界",
    scopes: WORKSPACE_AND_APP,
    actions: { up: "ドックの高さを変える", down: "ドックの高さを変える" },
  },
  {
    place: "課題局面の状態の欄",
    scopes: ["studyPositionSave"],
    actions: { left: "状態を選ぶ", right: "状態を選ぶ", up: "状態を選ぶ", down: "状態を選ぶ" },
  },
  {
    place: "設定のプリセットの表",
    scopes: APP,
    actions: {
      up: "前後の行に移動する",
      down: "前後の行に移動する",
      home: "最初の行に移動する",
      end: "最後の行に移動する",
      enter: "適用する",
      space: "適用する",
    },
  },
];

export function fixedStroke(text: string): KeyStroke {
  const sequence = parseKeySequence(text, "macos");
  if (sequence?.kind !== "strokes") throw new Error(`固定のキー「${text}」を読めない`);
  return sequence.strokes[0];
}

export function informingFixedKey(
  stroke: KeyStroke,
  scope: KeybindingScope,
): { place: string; action: string } | null {
  const id = keyStrokeId(stroke);
  for (const { place, scopes, actions } of INFORMING_FIXED_KEYS) {
    if (!scopes.includes(scope)) continue;
    const hit = Object.entries(actions).find(([text]) => keyStrokeId(fixedStroke(text)) === id);
    if (hit) return { place, action: hit[1] };
  }
  return null;
}
