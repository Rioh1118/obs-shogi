//! 1ファイルを読んで索引の材料にする。**この手順の持ち主はここだけ。**
//!
//! 呼び出し側は2つある。全件構築（`build.rs`）と差分更新（`project_manager.rs`）で、
//! どちらも `spawn_blocking` の中からこれを呼ぶ。**警告を出すかどうか、
//! 何を出すか、どう束ねるかの判断はここにしか無い。**
//!
//! **判断の持ち主はここ1つ。** 呼び出し側（全件構築と差分更新）で違うのは
//! 「どこへ流すか」だけで、「何を流すか」は同じ。分けると、片方だけを直した日に
//! 同じ棋譜について違う警告が出る。

use std::sync::Arc;

use crate::search::index::index_builder::{build_index_for_jkf, BuildPolicy};
use crate::search::message::{for_screen, ScreenMessage};
use crate::search::read::fs_scan::FileRecord;
use crate::search::read::kifu_reader::read_to_jkf;
use crate::search::read::outcome::{KifuReadError, ReadOutcome};
use crate::search::store::bucket::{bucketize_entries, empty_buckets, BucketEntries};
use crate::search::store::node_table::NodeTable;
use crate::search::types::{FileId, Gen};

/// 棋譜を同時に何本まで読むか。全件構築も差分更新もこの数で読む。
pub fn concurrency() -> usize {
    std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4)
        .clamp(2, 8)
}

/// 1ファイルぶんの索引の材料。
///
/// **局面が1つも無いこともある**（読めたが入れる局面が無い棋譜）。
/// そのときも項目としては登録する — `file_table` の `gen` が上がらないと
/// **前の世代のセグメントが索引に残る**。
pub struct FileBuild {
    pub by_bucket: BucketEntries,
    pub node_table: Arc<NodeTable>,
    /// 利用者に出す文言。空なら何も出さない。
    ///
    /// 読み手の警告（読めたが一部を採れなかった）と、索引を組む側の警告
    /// （指せない手）が混ざる。**呼び出し側はこれを区別しない** — どちらも
    /// 同じ `EVT_INDEX_WARN` に載り、利用者にとっては同じ「この棋譜のここが変」。
    ///
    /// **受け取るのは刈り終えた文言。** 読み手の側は `read_path_inner` が、
    /// 索引を組む側は下の `for_screen` が通す。刈るのは組んだ場所で1回だけ。
    pub warns: Vec<ScreenMessage>,
    /// **索引を組めたか。** 真は「局面が入った」ではない——本当に空の棋譜も真。
    ///
    /// `Ok` で返ったことと、局面が入ったことは別。読めたが入れる局面が無い
    /// 棋譜（途中で切れた CSA など）も `Ok` で返るので、`Ok`/`Err` で数えると
    /// **局面を1つも持たない棋譜が「索引済み」に数えられる**。
    ///
    /// 決め方は2つ。**局面が入ったか**（`Indexable` のマッチアーム）と、
    /// **空なのが正しい姿か**（`NothingToIndex` の `looks_intentional`）。
    ///
    /// **本当に空の棋譜と割る。** このアプリが新規作成した棋譜は指し手が0手で
    /// 局面も入らないが、失われたものは無い。それを「入れられなかった」に
    /// 数えると、**棋譜を1つ作るたびにワークスペースが黄色くなる**。
    pub indexed: bool,
}

impl FileBuild {
    /// 局面を持たない項目。**登録はするが検索には出ない。**
    ///
    /// **空になった理由は読み手が決める。** ここで `warns` の有無から導くと、
    /// 読み手は今どの形式でも警告を積まないので、必ず「本当に空」になる
    /// ——0バイトや空白だけの `.kif` を「本当に空」に数えないため。
    ///
    /// **中身があるのに局面0件で終わった回は割れない。** 読み残しはクレートが
    /// 断るので、ここへ来るのはヘッダだけ読めた記録（ヘッダの途中で切れた KIF
    /// など）で、**真に落ちる**——局面が入っていないのに緑になる。**TODO(#501)**
    fn empty(warns: Vec<ScreenMessage>, looks_intentional: bool) -> Self {
        Self {
            by_bucket: empty_buckets(),
            node_table: Arc::new(NodeTable::empty()),
            indexed: looks_intentional,
            warns,
        }
    }
}

/// 1ファイルを読んで索引の材料にする。
///
/// **ブロッキング。** ファイルを読んで全分岐を歩くので、呼び出し側は
/// `spawn_blocking` の中から呼ぶこと。
///
/// # Errors
///
/// 読めなかったときと、**読めたが開始局面を組み立てられなかったとき**
/// （`BuildPolicy::Loose` でも `BuildError::Initial` は返る。根拠は `build_report` の doc）。
/// 文言はそのまま利用者の画面に出る
/// （呼び出し側が `EVT_INDEX_WARN` に流す）ので、内部の識別子を混ぜないこと。
///
/// **「読めたが入れる局面が無い」は `Err` ではない。** 空の [`FileBuild`] を返す。
/// それを失敗として扱うと、このアプリの新規作成で対局者名を入れずに作った棋譜に
/// 「読めません」と告げることになる。
pub fn build_file_index(
    rec: &FileRecord,
    file_id: FileId,
    gen: Gen,
) -> Result<FileBuild, ScreenMessage> {
    // **ここで刈り直さない。** `read/` は組んだ場所で刈り終えていて、
    // 上限の外で一文を足してある。もう一度通すとその一文が落ちる
    let outcome = read_to_jkf(rec).map_err(|KifuReadError::ParseFailed(m)| m)?;

    let (jkf, warns) = match outcome {
        ReadOutcome::Indexable { jkf, warns } => (jkf, warns),
        ReadOutcome::NothingToIndex {
            warns,
            looks_intentional,
        } => return Ok(FileBuild::empty(warns, looks_intentional)),
    };

    let built =
        build_index_for_jkf(file_id, gen, &jkf, BuildPolicy::Loose).map_err(|e| for_screen(&e))?;

    let warns = warns
        .into_iter()
        .chain(built.warns.into_iter().map(|w| {
            // 内部の理由は画面に出さない。追えるようログへ残す
            log::warn!(
                "[index] {}: {:?}: {}",
                rec.path.display(),
                w.cursor,
                w.message
            );
            for_screen(&w)
        }))
        .collect();

    // **`Ok` だから真、にしない。** 局面が1つも出なければ検索に出ないので、
    // 数え方は空のマッチアームと同じ「入ったか」で決める。
    //
    // **いまこの式が偽になる入力は見つかっていない**（初期局面が必ず入るため）。
    // 守りであって、直した不具合ではない——`Ok` を根拠にしたままだと、
    // 初期局面が入らなくなった日に黙って数が合わなくなる
    let indexed = !built.entries.is_empty();

    Ok(FileBuild {
        by_bucket: bucketize_entries(built.entries),
        node_table: built.node_table,
        warns,
        indexed,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::search::message::SCREEN_MESSAGE_LIMIT;
    use crate::search::read::fs_scan::KifuKind;
    use std::fs;
    use test_support::dir::temp_dir;

    fn write_and_build(name: &str, body: &str) -> FileBuild {
        write_and_try_build(name, body).expect("読めるはず")
    }

    fn write_and_try_build(name: &str, body: &str) -> Result<FileBuild, ScreenMessage> {
        let dir = temp_dir("file-build");
        let path = dir.join(name);
        fs::write(&path, body).expect("下ごしらえ");
        let rec = FileRecord {
            path: path.clone(),
            // **形式は名前から取る。** `Csa` を直に書くと、他の形式のマッチアームを
            // 落とす変異が緑で通る——形式ごとに読み手が違うので、
            // 1つの形式だけで試すと他の形式の割り方の穴が見えない
            kind: KifuKind::from_path(&path).expect("拡張子から種別が決まること"),
            size: body.len() as u64,
            mtime_ms: 0,
        };
        let built = build_file_index(&rec, 1, 1);
        fs::remove_dir_all(&dir).ok();
        built
    }

    /// 読めない行がある CSA は、読めなかったとして返す。
    ///
    /// KIF / KI2 と同じく、クレートがその行を名指しして断る。途中までの記録を
    /// `Ok` にすると、局面を1つも持たない棋譜が「索引済み」に数えられうる。
    #[test]
    fn a_csa_with_an_unreadable_line_is_not_built() {
        let message = write_and_try_build(
            "broken.csa",
            "V2.2\nPI\n+\nZZZZ not a kifu line\n+7776FU\n-3334FU\n%TORYO\n",
        )
        .err()
        .expect("読めない行がある棋譜を組んだ");
        assert!(
            message.to_string().contains("ZZZZ"),
            "行を名指ししていない: {message}"
        );
    }

    /// **本当に空の棋譜まで「入れられなかった」に数えないこと。**
    ///
    /// このアプリが新規作成した棋譜は指し手が0手で局面も入らないが、
    /// 失われたものは無い。数えると**棋譜を1つ作るたびにワークスペースが
    /// 黄色くなる**。
    #[test]
    fn a_genuinely_empty_kifu_is_not_a_failure() {
        for (name, body) in [
            ("empty.csa", "V2.2\nPI\n+\n"),
            (
                "appnew.kif",
                "手合割：平手\n\n手数----指手---------消費時間--\n",
            ),
        ] {
            let built = write_and_build(name, body);
            assert!(built.indexed, "本当に空の棋譜を失敗に数えている: {name}");
        }
    }

    /// **中身が無いファイルを「本当に空の棋譜」と読まないこと。**
    ///
    /// 同期の途中で置かれた 0 バイトのプレースホルダや、保存が落ちた残骸が
    /// この形になる。**警告の有無で割ると必ず素通りする**
    /// ——読み手は警告を積まないので、0バイトでも `warns` は空。
    #[test]
    fn a_zero_byte_file_is_not_a_genuinely_empty_kifu() {
        for name in ["empty.kif", "empty.ki2"] {
            let built = write_and_build(name, "");
            assert!(
                !built.indexed,
                "0バイトのファイルを「索引済み」に数えている: {name}"
            );
        }
    }

    /// **空白と BOM しか無いファイルも「本当に空の棋譜」ではない。**
    ///
    /// 大きさ0だけを見ると、改行1つや BOM だけのものが素通りする。
    /// どれも同期の途中や保存の失敗で残る形で、「空なのが正しい姿」ではない。
    #[test]
    fn a_file_with_only_whitespace_or_a_bom_is_not_a_genuinely_empty_kifu() {
        for (name, body) in [
            ("ws.kif", "\n"),
            ("spaces.kif", "   \n\n"),
            ("bom.kif", "\u{feff}"),
            ("bomws.ki2", "\u{feff}\n"),
        ] {
            let built = write_and_build(name, body);
            assert!(
                !built.indexed,
                "中身の無いファイルを「索引済み」に数えている: {name}"
            );
        }
    }

    /// **指し手の途中で切れた CSA を「本当に空」と読まないこと。**
    ///
    /// 切れた行は読めない行で、クレートが名指しして断る。
    #[test]
    fn a_csa_cut_mid_move_is_not_a_genuinely_empty_kifu() {
        let message = write_and_try_build("trunc.csa", "V2.2\nPI\n+\n+7776F")
            .err()
            .expect("切れた棋譜を組んだ");
        assert!(
            message.to_string().contains("+7776F"),
            "切れた行を名指ししていない: {message}"
        );
    }

    /// 局面が入った棋譜は数えること。
    #[test]
    fn a_kifu_with_moves_is_counted() {
        let built = write_and_build(
            "ok.csa",
            "V2.2\nN+Sente\nN-Gote\nPI\n+\n+7776FU\n-3334FU\n%TORYO\n",
        );
        assert!(built.indexed, "指し手のある棋譜を数えていない");
    }

    /// **失うものを言う一文が、画面へ渡る値にも残る。**
    ///
    /// 文言を組むのは `read/diagnosis`、画面へ渡すのはここ。読む段階の assert だけだと
    /// **その間で刈り直しても緑のまま**になる。刈り直すと一文は上限の外なので
    /// 真っ先に落ち、利用者には「読めない行がある」だけが残って、
    /// そのファイルの局面が1件も索引に入らないことが伝わらない。
    #[test]
    fn what_the_file_costs_survives_all_the_way_to_the_warning() {
        let dir = temp_dir("file-build-costs");
        let path = dir.join("long.kif");
        // クレートは読めなかった位置から行末までを引用するので、行を長くすると
        // 本体だけで上限に達する。一文はその外側に足されている
        fs::write(
            &path,
            format!(
                "手合割：平手\n1 {}\n",
                "ん".repeat(SCREEN_MESSAGE_LIMIT * 2)
            ),
        )
        .expect("書き出し");

        let rec = FileRecord {
            path: path.clone(),
            kind: KifuKind::Kif,
            size: 0,
            mtime_ms: 0,
        };
        let Err(message) = build_file_index(&rec, 1, 1) else {
            panic!("読めないはずの題材が読めた");
        };
        let message = message.to_string();

        // **題材が上限に届いたことを先に見る。** 届いていなければ二重刈りを
        // 戻しても緑になり、このテストは何も見ていない
        assert!(
            message.chars().count() > SCREEN_MESSAGE_LIMIT,
            "題材が上限に届いていないので、二重刈りを見ていない: {} 文字",
            message.chars().count()
        );
        assert!(
            message.ends_with("このファイルの局面は検索に出ません"),
            "失うものが画面へ届いていない: {message}"
        );

        fs::remove_dir_all(&dir).ok();
    }
}
