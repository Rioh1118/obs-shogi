//! 索引を作成できなかった手について、画面に表示する文を隠蔽する。

use thiserror::Error;

use crate::search::index::index_builder::ApplyError;
use crate::search::types::CursorLite;

/// 指せない手があるので、処理を終了した手順。`Display` の文を、画面に表示する。
#[derive(Debug, Clone)]
pub struct BuildWarn {
    /// 指せない手の位置。`tesuu` は、その手の手数である。`tesuu` 手目より前の局面は、索引に追加している
    pub cursor: CursorLite,
    /// 指せない理由。英語の内部の文なので、画面に表示しないで、ログに出力する
    pub message: String,
}

impl std::fmt::Display for BuildWarn {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let where_ = match self.cursor.fork_pointers.last() {
            None => "本譜の".to_owned(),
            Some(fork) => format!("{}手目から分かれた変化{}の", fork.te, fork.fork_index + 1),
        };
        write!(
            f,
            "{where_}{}手目に、その局面では指せない手があります。\
             この手順はそこで打ち切られるので、より先の局面は検索に出ません。\
             棋譜を開いてその手を確認してください。直して保存すれば索引に入り直します",
            self.cursor.tesuu
        )
    }
}
/// 棋譜の索引を作成できなかった理由。`Display` の文を、画面に表示する。
///
/// `BuildPolicy::Strict` の場合だけ返す。`BuildPolicy::Loose` の場合は、`BuildWarn` を返す。
#[derive(Debug, Error)]
pub enum BuildError {
    #[error(
        "{}手目に、その局面では指せない手があります。\
         このファイルの局面は検索に出ません。\
         棋譜を開いてその手を確認してください（内部の理由: {source}）",
        cursor.tesuu
    )]
    Apply {
        cursor: CursorLite,
        #[source]
        source: ApplyError,
    },
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::search::types::ForkPointer;

    #[test]
    fn the_warning_names_the_move_that_could_not_be_played() {
        let warn = BuildWarn {
            cursor: CursorLite {
                tesuu: 30,
                fork_pointers: vec![],
            },
            message: "no piece of the side to move on the source square".to_owned(),
        };
        let message = warn.to_string();

        assert!(
            message.contains("30手目"),
            "指せなかった手そのものを言っていない: {message}"
        );
        assert!(
            message.contains("本譜"),
            "どの手順かを言っていない: {message}"
        );
        assert!(
            !message.contains("side to move"),
            "内部の理由が画面に出る: {message}"
        );
        assert!(
            message.contains("ください"),
            "次に何をすればよいかが無い: {message}"
        );
    }

    #[test]
    fn the_warning_names_the_innermost_variation() {
        let warn = BuildWarn {
            cursor: CursorLite {
                tesuu: 25,
                fork_pointers: vec![
                    ForkPointer {
                        te: 10,
                        fork_index: 0,
                    },
                    ForkPointer {
                        te: 20,
                        fork_index: 1,
                    },
                ],
            },
            message: "no piece of the side to move on the source square".to_owned(),
        };
        let message = warn.to_string();

        assert!(
            message.contains("20手目から分かれた変化2"),
            "一番内側の分岐点を言っていない: {message}"
        );
        assert!(
            !message.contains("10手目"),
            "外側の分岐点で利用者を別の場所へ送っている: {message}"
        );
        assert!(
            message.contains("25手目"),
            "指せなかった手を言っていない: {message}"
        );
    }
}
