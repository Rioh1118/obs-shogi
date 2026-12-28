//! エンジンのオプションの、画面に表示する日本語の名前と区分。名前の対応の表を隠蔽する。
//!
//! 名前は、やねうら王の wiki の「思考エンジンオプション」の説明に合わせている
//! （<https://github.com/yaneurao/YaneuraOu/wiki/思考エンジンオプション>）。

use crate::engine::types::{OptionGroup, UsiOptionDef};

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

/// 画面の名前（`label`）と区分（`group`）を設定した定義を返す。対応の表にない名前の定義は、変更しないで
/// 返す。
pub fn labeled(mut def: UsiOptionDef) -> UsiOptionDef {
    if let Some((_, label, group)) = LABELS.iter().find(|(name, _, _)| *name == def.name) {
        def.label = Some((*label).to_string());
        def.group = *group;
    }
    def
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine::types::EngineOption;
    use crate::engine::types::UsiOptionKind;
    use oxshogi_usi::OptionDefinition;

    const V900: &str = include_str!("../../tests/fixtures/usi/yaneuraou-v900.usi.txt");

    fn def(name: &str) -> UsiOptionDef {
        UsiOptionDef {
            name: name.to_string(),
            kind: UsiOptionKind::Button,
            label: None,
            group: None,
            sent_with_book: None,
        }
    }

    #[test]
    fn every_option_the_standard_engine_declares_has_a_label() {
        let option_lines: Vec<&str> = V900.lines().filter(|l| l.starts_with("option ")).collect();
        assert!(
            option_lines.len() >= 30,
            "申告が少ない: {}",
            option_lines.len()
        );
        let missing: Vec<String> = option_lines
            .iter()
            .map(|line| line.parse::<OptionDefinition>().expect("option 行を解ける"))
            .map(|definition| labeled(UsiOptionDef::from(&EngineOption::from(definition))))
            .filter(|d| d.label.is_none())
            .map(|d| d.name)
            .collect();
        assert!(missing.is_empty(), "辞書に無い: {missing:?}");
    }

    #[test]
    fn a_name_not_in_the_dictionary_keeps_no_label() {
        let labeled_def = labeled(def("EvalShareMode"));
        assert_eq!(labeled_def.label, None);
        assert_eq!(labeled_def.group, None);
    }

    #[test]
    fn book_settings_are_grouped_as_book() {
        for name in [
            "BookMoves",
            "NarrowBook",
            "FlippedBook",
            "ConsiderBookMoveCount",
        ] {
            assert_eq!(labeled(def(name)).group, Some(OptionGroup::Book), "{name}");
        }
        assert_eq!(labeled(def("Threads")).group, None);
    }

    #[test]
    fn each_name_appears_once() {
        let mut names: Vec<&str> = LABELS.iter().map(|(n, _, _)| *n).collect();
        names.sort_unstable();
        let before = names.len();
        names.dedup();
        assert_eq!(before, names.len(), "辞書に同じ名前が2回ある");
    }
}
