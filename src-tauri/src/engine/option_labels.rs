//! エンジンのオプションの、画面に表示する日本語の名前と区分。名前の対応の表を隠蔽する。
//!
//! 名前は、やねうら王の wiki の「思考エンジンオプション」の説明に合わせている
//! （<https://github.com/yaneurao/YaneuraOu/wiki/思考エンジンオプション>）。

use super::wire::{OptionGroup, UsiOptionDef};

const LABELS: &[(&str, &str, Option<OptionGroup>)] = &[
    ("Threads", "スレッド数", None),
    ("USI_Hash", "ハッシュ（MB）", None),
    ("MultiPV", "候補手の数", None),
    ("NumaPolicy", "CPU のスレッド割り当て", None),
    ("USI_Ponder", "相手の手番でも考える", None),
    ("Stochastic_Ponder", "確率的ポンダー", None),
    ("DepthLimit", "探索の深さの上限", None),
    ("NodesLimit", "探索ノード数の上限", None),
    ("DebugLogFile", "デバッグログの書き出し先", None),
    ("DrawValueBlack", "引き分けの評価値（先手）", None),
    ("DrawValueWhite", "引き分けの評価値（後手）", None),
    ("MaxMovesToDraw", "引き分けにする手数", None),
    ("EnteringKingRule", "入玉ルール", None),
    ("GenerateAllLegalMoves", "すべての合法手を生成する", None),
    ("PvInterval", "読み筋を出す間隔（ms）", None),
    ("ConsiderationMode", "検討モード", None),
    ("OutputFailLHPV", "fail low/high の読み筋も出す", None),
    ("FV_SCALE", "評価値のスケール（NNUE）", None),
    ("EvalDir", "評価関数のフォルダ", None),
    ("EvalFile", "評価関数のファイル", None),
    ("ResignValue", "投了する評価値", None),
    ("NetworkDelay", "通信の遅延（ms）", None),
    ("NetworkDelay2", "秒読みの最大遅延（ms）", None),
    ("MinimumThinkingTime", "最小思考時間（ms）", None),
    ("SlowMover", "序盤重視率（%）", None),
    ("RoundUpToFullSecond", "秒のぎりぎりまで考える", None),
    ("USI_OwnBook", "定跡を使う", Some(OptionGroup::Book)),
    ("BookFile", "定跡ファイル", Some(OptionGroup::Book)),
    ("BookDir", "定跡のフォルダ", Some(OptionGroup::Book)),
    ("BookMoves", "定跡を使う手数", Some(OptionGroup::Book)),
    (
        "BookIgnoreRate",
        "定跡を無視する確率（%）",
        Some(OptionGroup::Book),
    ),
    (
        "BookOnTheFly",
        "定跡をメモリに読み込まない",
        Some(OptionGroup::Book),
    ),
    (
        "BookEvalDiff",
        "定跡手の評価値の許容差",
        Some(OptionGroup::Book),
    ),
    (
        "BookEvalBlackLimit",
        "定跡手の評価値の下限（先手）",
        Some(OptionGroup::Book),
    ),
    (
        "BookEvalWhiteLimit",
        "定跡手の評価値の下限（後手）",
        Some(OptionGroup::Book),
    ),
    (
        "BookDepthLimit",
        "定跡手の深さの下限",
        Some(OptionGroup::Book),
    ),
    (
        "NarrowBook",
        "実現確率の低い定跡手を除く",
        Some(OptionGroup::Book),
    ),
    (
        "ConsiderBookMoveCount",
        "採択回数に比例して定跡手を選ぶ",
        Some(OptionGroup::Book),
    ),
    (
        "BookPvMoves",
        "定跡の読み筋の表示手数",
        Some(OptionGroup::Book),
    ),
    (
        "IgnoreBookPly",
        "定跡の手数の情報を無視する",
        Some(OptionGroup::Book),
    ),
    (
        "FlippedBook",
        "先後を反転した局面も定跡で引く",
        Some(OptionGroup::Book),
    ),
];

/// 表にある名前の定義に、画面の名前（`label`）と区分（`group`）を設定する。
pub fn add_label(def: &mut UsiOptionDef) {
    if let Some((_, label, group)) = LABELS.iter().find(|(name, ..)| *name == def.name) {
        def.label = Some((*label).to_string());
        def.group = *group;
    }
}

#[cfg(test)]
mod tests {
    use std::collections::HashSet;

    use super::*;
    use crate::engine::options::tests::{declared, one, V900};

    fn labeled(line: &str) -> UsiOptionDef {
        let mut def = UsiOptionDef::from(&one(line));
        add_label(&mut def);
        def
    }

    #[test]
    fn every_option_of_the_standard_engine_has_a_label() {
        let options = declared(V900);
        assert!(options.len() >= 30, "見本を読めていない: {}", options.len());
        for option in &options {
            let mut def = UsiOptionDef::from(option);
            add_label(&mut def);
            assert!(def.label.is_some(), "日本語の名前がない: {}", def.name);
        }
    }

    #[test]
    fn a_name_outside_the_table_has_no_label_and_no_group() {
        let def = labeled("option name EvalPawnValue type spin default 90 min 1 max 1000");
        assert_eq!((def.label, def.group), (None, None));
    }

    #[test]
    fn book_settings_are_grouped_as_book() {
        for name in [
            "BookMoves",
            "NarrowBook",
            "FlippedBook",
            "ConsiderBookMoveCount",
        ] {
            let def = labeled(&format!("option name {name} type check default false"));
            assert_eq!(def.group, Some(OptionGroup::Book), "{name}");
        }
        let threads = labeled("option name Threads type spin default 4 min 1 max 8");
        assert_eq!(threads.label.as_deref(), Some("スレッド数"));
        assert_eq!(threads.group, None);
    }

    #[test]
    fn each_name_appears_once() {
        let names: HashSet<_> = LABELS.iter().map(|(name, ..)| name).collect();
        assert_eq!(names.len(), LABELS.len());
    }
}
