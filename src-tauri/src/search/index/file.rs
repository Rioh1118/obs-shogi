//! 1つの棋譜のファイルを読み取って、索引に追加する局面と、画面に表示する警告を作成する処理。

use crate::search::index::walk::walk;
use crate::search::message::{for_screen, ScreenMessage};
use crate::search::read::{read_kifu, KifuContent};
use crate::search::scan::KifuFile;
use crate::search::store::positions::FilePositions;

/// 1つの棋譜のファイルから作成した、索引に追加する値。
#[derive(Debug, Default)]
pub struct FileIndex {
    pub positions: FilePositions,
    /// `FileEntry::indexed` に設定する値。追加する局面がない場合も `true` になることがある
    pub indexed: bool,
    /// 画面に表示する警告。変換済みなので、`for_screen` にもう一度渡さない
    pub warnings: Vec<ScreenMessage>,
}

impl FileIndex {
    /// 索引を作成できなかった棋譜の値を返す。`reason` は、画面に表示する警告になる。
    pub fn failed(reason: ScreenMessage) -> Self {
        Self {
            warnings: vec![reason],
            ..Self::default()
        }
    }
}

/// 棋譜を読み取って、索引に追加する値を作成する。棋譜として読み取れない場合は、`FileIndex::failed` の値を返す。
///
/// ファイルの読み取りと計算でブロックするので、非同期の処理からは `spawn_blocking` の中で呼び出す。
pub fn index_file(file: &KifuFile) -> FileIndex {
    let record = match read_kifu(file) {
        Ok(KifuContent::Record(record)) => record,
        // TODO(#501): 見出しの途中で内容が失われた棋譜と、指し手がない棋譜を区別する方法を決定する。
        Ok(KifuContent::Nothing { looks_intentional }) => {
            return FileIndex {
                indexed: looks_intentional,
                ..FileIndex::default()
            };
        }
        Err(reason) => return FileIndex::failed(reason),
    };

    let walked = walk(&record);
    for stopped in &walked.stopped {
        log::warn!(
            "[index] {}: {:?}: {}",
            file.path.display(),
            stopped.cursor,
            stopped.reason
        );
    }
    FileIndex {
        positions: walked.positions,
        indexed: true,
        warnings: walked.stopped.iter().map(|s| for_screen(s)).collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::search::message::SCREEN_MESSAGE_LIMIT;
    use std::fs;
    use test_support::dir::temp_dir;

    fn index(name: &str, body: &str) -> FileIndex {
        let dir = temp_dir("index-file");
        let path = dir.join(name);
        fs::write(&path, body).expect("下ごしらえ");
        let index = index_file(&KifuFile::stat(&path).expect("棋譜のファイルでない"));
        fs::remove_dir_all(&dir).ok();
        index
    }

    fn refusal(name: &str, body: &str) -> String {
        let index = index(name, body);
        assert!(
            !index.indexed && index.positions.is_empty(),
            "{name}: 読めない棋譜を索引に入れた"
        );
        assert_eq!(index.warnings.len(), 1, "{name}: {:?}", index.warnings);
        index.warnings[0].to_string()
    }

    #[test]
    fn a_csa_with_an_unplayable_move_is_not_built() {
        let message = refusal("broken.csa", "V2.2\nPI\n+\n+5554FU\n-3334FU\n%TORYO\n");
        assert!(message.contains("5554"), "行を名指ししていない: {message}");
    }

    #[test]
    fn a_genuinely_empty_kifu_is_not_a_failure() {
        for (name, body) in [
            ("empty.csa", "V2.2\nPI\n+\n"),
            (
                "appnew.kif",
                "手合割：平手\n\n手数----指手---------消費時間--\n",
            ),
        ] {
            let built = index(name, body);
            assert!(built.indexed, "本当に空の棋譜を失敗に数えている: {name}");
        }
    }

    #[test]
    fn a_zero_byte_file_is_not_a_genuinely_empty_kifu() {
        for name in ["empty.kif", "empty.ki2"] {
            let built = index(name, "");
            assert!(
                !built.indexed,
                "0バイトのファイルを「索引済み」に数えている: {name}"
            );
        }
    }

    #[test]
    fn a_file_with_only_whitespace_or_a_bom_is_not_a_genuinely_empty_kifu() {
        for (name, body) in [
            ("ws.kif", "\n"),
            ("spaces.kif", "   \n\n"),
            ("bom.kif", "\u{feff}"),
            ("bomws.ki2", "\u{feff}\n"),
        ] {
            let built = index(name, body);
            assert!(
                !built.indexed,
                "中身の無いファイルを「索引済み」に数えている: {name}"
            );
        }
    }

    #[test]
    fn a_csa_cut_mid_move_is_not_a_genuinely_empty_kifu() {
        let message = refusal("trunc.csa", "V2.2\nPI\n+\n+7776F");
        assert!(
            message.contains("+7776F"),
            "切れた行を名指ししていない: {message}"
        );
    }

    #[test]
    fn a_kifu_with_moves_is_counted() {
        let built = index(
            "ok.csa",
            "V2.2\nN+Sente\nN-Gote\nPI\n+\n+7776FU\n-3334FU\n%TORYO\n",
        );
        assert!(built.indexed, "指し手のある棋譜を数えていない");
    }

    #[test]
    fn what_the_file_costs_survives_all_the_way_to_the_warning() {
        let message = refusal(
            "long.kif",
            &format!(
                "手合割：平手\n1 ５五歩(56){}\n",
                "ん".repeat(SCREEN_MESSAGE_LIMIT * 2)
            ),
        );

        assert!(
            message.chars().count() > SCREEN_MESSAGE_LIMIT,
            "題材が上限に届いていないので、二重刈りを見ていない: {} 文字",
            message.chars().count()
        );
        assert!(
            message.ends_with("このファイルの局面は検索に出ません"),
            "失うものが画面へ届いていない: {message}"
        );
    }

    #[test]
    fn an_unplayable_move_leaves_the_rest_indexed_and_warns_once() {
        let index = index(
            "broken.jkf",
            r#"{"header":{},"moves":[{},
                {"move":{"from":{"x":7,"y":7},"to":{"x":7,"y":6},"piece":"FU","color":0}},
                {"move":{"from":{"x":2,"y":7},"to":{"x":2,"y":6},"piece":"FU","color":0}}]}"#,
        );
        assert!(index.indexed);
        assert_eq!(index.positions.len(), 2);
        assert_eq!(index.warnings.len(), 1);
        assert!(index.warnings[0].to_string().contains("本譜の2手目"));
    }
}
