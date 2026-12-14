//! 棋譜ファイルを1件読んで棋譜の木（oxshogi の `Record`）にする。**どの形式をどう読むかの入口。**

use std::fs;
use std::path::Path;

use encoding_rs::SHIFT_JIS;
use oxshogi::{import_jkf, import_ki2, import_kif, ImportedRecord, Jkf, Record, TextEncoding};

use crate::search::read::csa::parse_csa_portable;
use crate::search::read::diagnosis::{cannot_open, parse_failed, unreadable_record, RecordError};
use crate::search::read::encoding::{encoding_of, read_bytes, read_portable};
use crate::search::read::fs_scan::{FileRecord, KifuKind};
use crate::search::read::outcome::{KifuReadError, ReadOutcome};

/// 走査で見つけたファイルを読む。**索引を作る経路はこちらを呼ぶ。**
///
/// # 形式ごとに手当てが違う
///
/// | 形式 | 文字コードの総当たり | 読み残し | 画面との食い違い |
/// | --- | --- | --- | --- |
/// | KIF / KI2 | する（`read_portable`） | 飛ばす。何も読めなければ断る（[`recognised`]） | — |
/// | CSA | する（`read_portable`） | 同上 | **画面が開けない形を先に断る**（`parse_csa_portable`） |
/// | JKF | しない（JSON なので UTF-8） | — | — |
///
/// 非対称の理由は `parse_csa_portable` の doc にある。
/// 形式を問わない経路（開けない・`SIZE_LIMIT` 超過）は形式で分岐する前にあり、
/// この表の外。
///
/// # 戻り
///
/// 3つある。**どれを返すかで、呼び出し側のすることが変わる。**
///
/// | 戻り | 何が起きたか | 呼び出し側のすること |
/// | --- | --- | --- |
/// | `Ok(`[`ReadOutcome::Indexable`]`)` | 読めた | 局面を索引に入れる。`warns` があれば出す |
/// | `Ok(`[`ReadOutcome::NothingToIndex`]`)` | 読めたが入れる局面が無い | **項目だけ登録する。** `warns` があれば出す |
/// | `Err(`[`KifuReadError::ParseFailed`]`)` | 読めなかった | 文言を警告として出す |
///
/// **項目の登録は3つとも同じ。** 全件構築（`build.rs`）も差分更新
/// （`project_manager.rs`）も項目を登録する —— 登録しないと `file_table` の
/// 世代が上がらず、**前の世代のセグメントが索引に残る**。
/// 下2つでは、その棋譜の局面は検索に出てこない。
///
/// 今の読み手は `warns` を積まない。読み飛ばした行のある棋譜も、読めた行の局面を入れる。
/// `NothingToIndex` を `looks_intentional` で割った表は `docs/state-transitions/search.md`
/// （この関数を主語にしている）。
///
/// [`ReadOutcome::Indexable`]: crate::search::read::outcome::ReadOutcome::Indexable
/// [`ReadOutcome::NothingToIndex`]: crate::search::read::outcome::ReadOutcome::NothingToIndex
/// [`KifuReadError::ParseFailed`]: crate::search::read::outcome::KifuReadError::ParseFailed
pub fn read_to_record(rec: &FileRecord) -> Result<ReadOutcome, KifuReadError> {
    read_path_inner(&rec.path, rec.kind)
}

/// 読めた記録に、索引へ入れる局面が無いか。
///
/// **読み手は中身の無いファイルを「平手の開始局面だけの棋譜」として `Ok` で返す。**
/// そのまま索引に入れると平手の初期局面で検索したときに全部ヒットし、開いても
/// 初期局面しか出ないので「そういう棋譜」と誤解される。だから入れない。
///
/// **これは「壊れている」の判定ではない。** `ReadOutcome::NothingToIndex`
/// の doc のとおり、同じ形になるものにはこのアプリが作った新しい棋譜も含まれる。
///
/// | 欄 | 埋まる例 |
/// | --- | --- |
/// | 指し手 | 木のどこかに1手でもあれば埋まる。特殊な手（`投了`、名前だけの手）は数えない |
/// | 見出し | `先手：` `棋戦：` などが1つでもある |
/// | 開始局面 | 平手でも、駒の無い局面でもない（詰将棋・局面図、平手以外の手合割） |
/// | 開始局面のコメント | `*` のコメントだけの棋譜 |
///
/// **平手の開始局面だけの記録は、何も書かなかったものと区別できない** —
/// `手合割：平手` だけの記録も、平手の局面図だけの記録も同じ木になる。どちらも入れる局面が無いので区別しない。
///
/// **特殊な手を数えないのは、** KIF・KI2 の読み手が、手数で始まる行の語を指し手として読めないと、その語を
/// 名前にした特殊な手にするから。棋譜でないファイルの `1 0 obj` のような行がこの形になり、数えると
/// 平手の開始局面1つの棋譜として索引に入る。特殊な手しか無い記録は、どれも開始局面しか入る局面が無い。
pub(crate) fn says_nothing(record: &Record) -> bool {
    let metadata = record.metadata();
    moves_played(record) == 0
        && metadata.standard_metadata_keys().next().is_none()
        && metadata.custom_metadata_keys().next().is_none()
        && is_hirate_or_empty(record.initial_position())
        && record.first().comment().is_empty()
}

/// 木の全部（変化を含む）で、指し手の数。特殊な手は数えない
pub(crate) fn moves_played(record: &Record) -> usize {
    record
        .iter()
        .filter(|node| matches!(node.recorded_move(), oxshogi::MoveOrSpecialMove::Move(_)))
        .count()
}

/// 平手の開始局面か、駒が1枚も無い局面か。
///
/// 駒の無い局面は、CSA の読み手が盤面の文（`PI`・`P1` など）の無い文字列に置く局面。
/// 誤った文字コードで復号した CSA や、CSA でないファイルがこの形になる。指せる手が無く、
/// 索引に入れても何とも一致しないので、何も書かなかったものと同じに扱う。
fn is_hirate_or_empty(position: &oxshogi::Position) -> bool {
    let nothing_on_the_board = oxshogi::Square::ALL
        .iter()
        .all(|square| position.board().at(*square).is_none());
    let nothing_in_hand = [oxshogi::Color::Black, oxshogi::Color::White]
        .into_iter()
        .all(|color| position.hand(color).counts().iter().all(|(_, n)| *n == 0));
    *position == oxshogi::Position::new() || (nothing_on_the_board && nothing_in_hand)
}

/// 形式の読み手が返した木を、**何か読めたとき**だけ受ける。
///
/// oxshogi の読み手は、どの種類の行とも読めない行を飛ばして `Ok` を返す。誤った文字コードで
/// 復号した文字列も、全部の行を飛ばした「空の棋譜」として `Ok` になる。そのまま受けると、
/// 他の文字コードを試さずに空の棋譜として終わる。**飛ばした行があって何も読めていなければ、
/// 読めなかったことにする**（移行の前の読み手 converter も、何も読めない本文を断っていた）。
///
/// 中身が空白だけのファイルは飛ばす行が無いので、ここでは断らない（`NothingToIndex` になる）。
pub(crate) fn recognised(imported: ImportedRecord) -> Result<Record, RecordError> {
    match imported.skipped_lines.first() {
        Some(first) if says_nothing(&imported.record) => Err(RecordError::NothingRecognised {
            line_number: first.line_number,
            text: first.text.clone(),
        }),
        _ => Ok(imported.record),
    }
}

/// これを超えるファイルは棋譜として読まない。
///
/// **読めないファイルほど高くつく。** 読み通せなかった KIF / KI2 / CSA は、
/// 最初の読みと候補の6つの文字コードで、同じ中身を何度も持つ。
/// 索引作りは `file_build::concurrency()` の本数（2〜16）を並列に読むので、`.kif` に改名した
/// 動画や zip が数本混ざると、その間だけ数 GB 持っていかれる。
///
/// 8 MiB は、609件のコーパスで一番大きい棋譜（分岐の多い研究ファイル・669 KB）の
/// 12 倍。**上限に当たる棋譜が実在するなら、それは上げる理由になる** —
/// 文言がサイズを言うのはそのため。
const SIZE_LIMIT: u64 = 8 * 1024 * 1024;

/// 境界を1箇所に置く。**上限ちょうどは読む。**
///
/// 通し経路のテストで境界を見ようとすると、8 MiB の棋譜を実際に読ませることになり
/// テスト1本で6秒かかる。判断はここだけなので、ここを直に見れば足りる。
fn too_large_to_be_a_kifu(len: u64) -> bool {
    len > SIZE_LIMIT
}

/// **`warns` を捨てる。** 索引を作る経路は [`read_to_record`] を通ること。
///
/// 公開していないのは、**捨ててよい呼び出し側が本番に1つも無い**から。
/// 題材を1本ずつ見るテストのために残してある。
#[cfg(test)]
fn read_path_to_record(path: &Path, kind: KifuKind) -> Result<Record, KifuReadError> {
    match read_path_inner(path, kind)? {
        ReadOutcome::Indexable { record, .. } => Ok(*record),
        // **`Err` に混ぜない。** 混ぜると「読めなかった」と区別が付かなくなり、
        // 題材が空になったテストが「読めない」の assert で緑のまま通る。
        // 空になりうる題材は `read_path_inner` で受けること
        ReadOutcome::NothingToIndex { warns, .. } => panic!(
            "題材に索引へ入れる局面が無い。`read_path_inner` で受けること（warns: {warns:?}）"
        ),
    }
}

/// **中身が無いか。** 空白しか無いファイルを「本当に空の棋譜」から外す。
///
/// 同期の途中で置かれたプレースホルダや、保存が落ちた残骸がこの形になる。
/// 大きさ0だけを見ると、改行1つや BOM だけのものが素通りする——どれも
/// 「空なのが正しい姿」ではない。
///
/// **復号してから見る。** 生バイトの ASCII 空白だけを数えると、全角スペース・
/// NBSP・EUC-JP・ISO-2022-JP・BOM 無しの UTF-16 が全部抜ける
/// （`an_empty_file_is_rejected_but_a_moveless_kifu_is_not` が20形を並べている）。
/// 文字コードが分からないので**候補を総当たりし、どれか1つでも空白だけに
/// 読めたら空**とする——「空に読める読み方がある」なら、その棋譜から
/// 索引に入るものは無い。
///
/// `char::is_whitespace` は全角スペースも NBSP も落とす。BOM は
/// 空白ではないので明示的に外す。
fn is_blank(bytes: &[u8]) -> bool {
    let blank = |s: &str| {
        s.chars()
            .all(|c| c.is_whitespace() || c == '\u{feff}' || c == '\0')
    };
    if blank(&String::from_utf8_lossy(bytes)) {
        return true;
    }
    TextEncoding::CANDIDATES
        .iter()
        .map(|enc| encoding_of(*enc))
        .chain(std::iter::once(SHIFT_JIS))
        .any(|enc| blank(&enc.decode(bytes).0))
}

/// JKF を読む。JSON なので UTF-8 だけを受ける（先頭の BOM は読み飛ばす）。
///
/// 手合割が `OTHER` なのに盤が無い JKF は断る。oxshogi は駒の無い盤で読むが、
/// 画面は開き直せず、移行の前の索引も開始局面を組めずに断っていた（保存の側の `export_kifu` も断る）。
fn read_jkf(bytes: &[u8]) -> Result<Record, RecordError> {
    let bytes = bytes.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(bytes);
    let text = std::str::from_utf8(bytes).map_err(|_| RecordError::JkfNotUtf8)?;
    let jkf: Jkf = serde_json::from_str(text).map_err(RecordError::JkfJson)?;
    if jkf
        .initial
        .as_ref()
        .is_some_and(|initial| initial.preset == "OTHER" && initial.data.is_none())
    {
        return Err(RecordError::JkfNoBoard);
    }
    import_jkf(&jkf).map_err(RecordError::JkfRecord)
}

/// 棋譜ファイルを木に読み、伝えたいことも返す。**読み手の本体。**
///
/// 表とマッチアームごとの義務は [`read_to_record`] の doc にある。
fn read_path_inner(path: &Path, kind: KifuKind) -> Result<ReadOutcome, KifuReadError> {
    // ファイルそのものを開けるかを、形式ごとの分岐より前に1度だけ見る。
    // 通さないと `Permission denied (os error 13)` が生のまま画面に出る
    let file = fs::File::open(path).map_err(cannot_open)?;
    // 大きさは開いた手で見る。`fs::metadata` を別に呼ぶと、
    // 見た対象と読む対象がずれる
    if let Ok(meta) = file.metadata() {
        if too_large_to_be_a_kifu(meta.len()) {
            // **上限値そのものを言う。** 「大きすぎる」だけだと、
            // 上限を上げるべき棋譜が実在したときに報告のしようがない。
            // 切り上げるのは、上限直上のファイルが「上限ちょうど」に見えないため
            return Err(parse_failed(format!(
                "棋譜として読むには大きすぎます（{} MiB。上限は {} MiB）。\
                 棋譜ではないファイルに棋譜の拡張子が付いていないか確認してください",
                meta.len().div_ceil(1024 * 1024),
                SIZE_LIMIT / (1024 * 1024),
            )));
        }
    }
    // 空かどうかの判定が、読んだのと同じバイト列を見る
    let bytes = read_bytes(path)?;
    let record = match kind {
        KifuKind::Kif => read_portable(&bytes, |text| {
            import_kif(text).map_err(RecordError::Kakinoki)
        })?,
        KifuKind::Ki2 => read_portable(&bytes, |text| {
            import_ki2(text).map_err(RecordError::Kakinoki)
        })?,
        KifuKind::Csa => parse_csa_portable(&bytes)?,
        KifuKind::Jkf => read_jkf(&bytes).map_err(|e| parse_failed(unreadable_record(e)))?,
    };

    let warns = Vec::new();

    if says_nothing(&record) {
        // **空なのが正しい姿か**を、ここで決めて運ぶ。呼び出し側が `warns` の
        // 有無から導くと、読み手は警告を積まないので必ず「正しい姿」になる
        let looks_intentional = !is_blank(&bytes);
        return Ok(ReadOutcome::NothingToIndex {
            warns,
            looks_intentional,
        });
    }

    Ok(ReadOutcome::Indexable {
        record: Box::new(record),
        warns,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::search::message::SCREEN_MESSAGE_LIMIT;
    use crate::search::read::csa::viewer_refuses;
    use crate::search::read::encoding::{can_be_named, describe, Evidence, Unparsable};
    use encoding_rs::{Encoding, EUC_JP, ISO_2022_JP, SHIFT_JIS, UTF_16BE, UTF_16LE, UTF_8};
    use oxshogi::{detect_declared_encoding, RecordMetadataKey};
    use test_support::dir::temp_dir;
    use test_support::kifu::{one_move_kif, HANDICAPS};

    /// 最初の読み（`decode_record_bytes`）のほかに総当たりが試す文字コード。
    /// 名前が文言に出てはいけない場面で、どれも出ていないことを見るのに使う
    const OTHER_ENCODINGS: [TextEncoding; 4] = [
        TextEncoding::Utf16Le,
        TextEncoding::Utf16Be,
        TextEncoding::EucJp,
        TextEncoding::Iso2022Jp,
    ];

    /// 移行の前の JKF の `moves` の数に揃えた、本譜の長さ（開始局面を1つ目に数える）
    fn moves_len(record: &Record) -> usize {
        let mut count = 1;
        let mut node = record.first().next();
        while let Some(current) = node {
            count += 1;
            node = current.next();
        }
        count
    }

    /// **索引に入る題材**を、記録と警告の組で受ける。
    ///
    /// 入る局面が無い題材は `read_path_inner` で受けること。ここへ流すと落ちる —
    /// 組で受けられるようにすると、題材が空になったテストが
    /// **警告の assert を素通りして緑のまま**になる。
    fn read_indexable(
        path: &Path,
        kind: KifuKind,
    ) -> Result<(Record, Vec<crate::search::message::ScreenMessage>), KifuReadError> {
        match read_path_inner(path, kind)? {
            ReadOutcome::Indexable { record, warns } => Ok((*record, warns)),
            ReadOutcome::NothingToIndex { warns, .. } => panic!(
                "題材に索引へ入れる局面が無い。`read_path_inner` で受けること（warns: {warns:?}）"
            ),
        }
    }

    /// 読み手が断る指し手の行。2手目の移動元（5六）に駒が無い。
    ///
    /// oxshogi の KIF の読み手は、語彙に無い語（`パス` など）の行は名前だけの特殊な手として読み、断らない。
    /// 断るのは、指し手として読めたのに指せない行。
    const BROKEN_MOVE: &str = "   2 ５五歩(56)";
    /// [`BROKEN_MOVE`] のうち、読み手が引用する部分
    const BROKEN_MOVE_NAMED: &str = "５五歩(56)";

    /// 見出しの値を、決まった語の欄も利用者の語の欄も合わせて並べる
    fn header_values(record: &Record) -> impl Iterator<Item = &str> {
        let metadata = record.metadata();
        metadata
            .standard_metadata_keys()
            .filter_map(|key| metadata.standard_metadata(key))
            .chain(
                metadata
                    .custom_metadata_keys()
                    .filter_map(|key| metadata.custom_metadata(key)),
            )
    }

    fn hirate_kif() -> String {
        one_move_kif("平手")
    }

    /// UTF-8 と Shift_JIS のほかの文字コードの棋譜も読む。
    ///
    /// 移行の前の読み手（converter）は UTF-8 と Shift_JIS しか試さず、索引が総当たりで補っていた。
    /// いまは最初の読み（oxshogi の `decode_record_bytes`）が候補の6つを試すので、ここに挙げた4つも
    /// 最初の読みで読める。画面に開くときと同じ読み方なので、索引だけが読める棋譜にはならない。
    #[test]
    fn encodings_other_than_utf8_and_shift_jis_are_read() {
        let dir = temp_dir("encoding");
        let hirate = hirate_kif();

        for (label, enc) in [
            ("eucjp", EUC_JP),
            ("iso2022", ISO_2022_JP),
            ("utf16le", UTF_16LE),
            ("utf16be", UTF_16BE),
        ] {
            let bytes: Vec<u8> = if enc == UTF_16LE || enc == UTF_16BE {
                // encoding_rs は UTF-16 へ encode できないので自分で組む
                hirate
                    .encode_utf16()
                    .flat_map(|u| {
                        if enc == UTF_16LE {
                            u.to_le_bytes()
                        } else {
                            u.to_be_bytes()
                        }
                    })
                    .collect()
            } else {
                let (cow, _, had_errors) = enc.encode(&hirate);
                assert!(!had_errors, "{label} へ encode できること");
                cow.into_owned()
            };

            let path = dir.join(format!("{label}.kif"));
            fs::write(&path, &bytes).expect("書き出し");

            let record = read_path_to_record(&path, KifuKind::Kif)
                .unwrap_or_else(|e| panic!("{label} が読めない: {e}"));
            assert_eq!(moves_len(&record), 2, "{label} の指し手数");
        }

        fs::remove_dir_all(&dir).ok();
    }

    /// クレートが読めた上で拒んだのなら、その理由をそのまま返す。
    ///
    /// 文字コードの総当たりは、当たらなかったぶんの失敗を積むと**クレートが言った
    /// 具体的な理由を埋めてしまう**。パーサは読み残しのある入力をエラーにするので、
    /// この経路を通る棋譜が実際に出てくる。
    #[test]
    fn a_readable_file_the_parser_rejects_keeps_the_crates_reason() {
        let dir = temp_dir("reason");
        let path = dir.join("unknown-word.kif");
        // 2手目の移動元に駒が無い。文字コードは Shift_JIS で正しい
        let text = format!("{}{BROKEN_MOVE}\n", hirate_kif());
        let (bytes, _, _) = SHIFT_JIS.encode(&text);
        fs::write(&path, &bytes).expect("書き出し");

        let err = read_path_to_record(&path, KifuKind::Kif).expect_err("読めないこと");
        let message = err.to_string();
        assert!(
            message.contains(BROKEN_MOVE_NAMED),
            "読めなかった語を指していない: {message}"
        );
        for enc in OTHER_ENCODINGS {
            assert!(
                !message.to_lowercase().contains(&enc.name().to_lowercase()),
                "総当たりの失敗が理由を埋めている（{}）: {message}",
                enc.name()
            );
        }

        fs::remove_dir_all(&dir).ok();
    }

    /// どの文字コードでも文字として読めなかったときは、試した文字コードを添える。
    ///
    /// クレートが返す `ParseError::Decode` の Display は `decode error` の一語しかない。
    /// そのまま出すと、利用者に「読めません」以外が何も残らない。
    #[test]
    fn a_file_no_encoding_can_decode_lists_what_was_tried() {
        let dir = temp_dir("undecodable");
        let path = dir.join("binary.kif");
        // どの日本語文字コードとしても解釈できず、棋譜としても読めないバイト列
        // 0xFD / 0xFF は Shift_JIS / EUC-JP / UTF-8 のどれでも不正。
        // NUL も BOM もエスケープも含めない（含めると文字コードを名乗ったことになる）
        fs::write(&path, [0xFDu8, 0xFF, 0xFD, 0xFF, 0xFD]).expect("書き出し");

        let err = read_path_to_record(&path, KifuKind::Kif).expect_err("読めないこと");
        let message = err.to_string();
        for enc in OTHER_ENCODINGS {
            assert!(
                message.contains(enc.name()),
                "試した文字コード {} が出ていない: {message}",
                enc.name()
            );
        }
        // **案内が先頭にある。** 引用を先に置くと、`parse_failed` の刈り直しで
        // 案内が丸ごと落ちる（`unreadable_record` の doc の語順の規約）。
        // 長さではなく語順を見るので、引用が短い今日でも変異を捕まえられる
        assert!(
            !message.to_lowercase().starts_with("decode error"),
            "クレートの英語が文頭に出ている: {message}"
        );
        assert!(
            message.contains("棋譜ではないファイルに"),
            "案内が刈られて消えた: {message}"
        );

        fs::remove_dir_all(&dir).ok();
    }

    /// CSA は壊れた値でパニックしない。局面に関わらない値が壊れていても、対局は読む。
    ///
    /// 消費時間の桁あふれは、その行を読み飛ばす（移行の前の読み手は記録ごと断っていた。
    /// oxshogi は読めない行を飛ばす。`docs/MIGRATION.md` の受け入れる違い K8）。
    /// 存在しない日付はヘッダの文字列として書かれたまま残す。
    #[test]
    fn a_csa_with_broken_values_is_read_not_a_panic() {
        let dir = temp_dir("csa");

        let path = dir.join("桁あふれの消費時間.csa");
        fs::write(
            &path,
            "V2.2\nPI\n+\n+7776FU\nT99999999999999999999\n%TORYO\n",
        )
        .expect("書き出し");
        let record =
            read_path_to_record(&path, KifuKind::Csa).expect("消費時間が壊れていても対局は読める");
        assert_eq!(moves_len(&record), 3, "桁あふれの後ろの手を落とした");

        let path = dir.join("存在しない日付.csa");
        fs::write(
            &path,
            "V2.2\n$START_TIME:2004/02/30 10:30:00\nPI\n+\n+7776FU\n%TORYO\n",
        )
        .expect("書き出し");
        let record =
            read_path_to_record(&path, KifuKind::Csa).expect("日付が壊れていても対局は読める");
        assert_eq!(
            record
                .metadata()
                .standard_metadata(RecordMetadataKey::StartDatetime),
            Some("2004/02/30 10:30:00"),
            "書かれた日付を残していない"
        );

        // 壊れていない CSA は読める。上のテストだけだと、CSA を常に失敗させても通る
        let ok_path = dir.join("ok.csa");
        fs::write(&ok_path, "V2.2\nPI\n+\n+7776FU\n%TORYO\n").expect("書き出し");
        let record = read_path_to_record(&ok_path, KifuKind::Csa).expect("正常な CSA が読めること");
        assert_eq!(moves_len(&record), 3, "指し手数");

        fs::remove_dir_all(&dir).ok();
    }

    /// 文字としては読めたのに棋譜として読めなかったなら、その理由を出す。
    ///
    /// EUC-JP の棋譜に読めない行が1つあると、クレートは `decode error` を返す
    /// （クレートは EUC-JP を試さないので、文字にすらできない）。総当たりのほうは
    /// EUC-JP で文字にできているので**何行目が読めないかを知っている**。
    /// クレート側の一語を採ると、利用者は「文字コードを変換しろ」と言われて
    /// そのとおりにし、今度は別の理由で失敗する。
    #[test]
    fn a_file_that_decodes_but_does_not_parse_says_which_line() {
        let dir = temp_dir("decoded-but-unparsable");
        let path = dir.join("eucjp-bad-line.kif");
        // 2手目の移動元に駒が無い。文字コードは EUC-JP
        let text = format!("{}{BROKEN_MOVE}\n", hirate_kif());
        let (bytes, _, had_errors) = EUC_JP.encode(&text);
        assert!(!had_errors, "EUC-JP へ encode できること");
        fs::write(&path, &bytes).expect("書き出し");

        let err = read_path_to_record(&path, KifuKind::Kif).expect_err("読めないこと");
        let message = err.to_string();
        assert!(
            message.contains("EUC-JP"),
            "どの文字コードで読めたかを言っていない: {message}"
        );
        assert!(
            message.contains(BROKEN_MOVE_NAMED),
            "読めなかった語を指していない: {message}"
        );
        assert!(
            !message.contains("UTF-16LE"),
            "試した文字コードを並べて理由を埋めている: {message}"
        );

        fs::remove_dir_all(&dir).ok();
    }

    /// ISO-2022-JP の棋譜は、Shift_JIS として「読めて」しまう。
    ///
    /// 本文が全て 0x80 未満なので、クレートの Shift_JIS 復号は誤りを出さず、
    /// **化けた行を「読めない行」として名指しする**。エスケープを見て
    /// ISO-2022-JP と分かるので、そちらの理由を採る。
    #[test]
    fn an_iso2022jp_file_is_not_explained_by_the_shift_jis_garbage() {
        let dir = temp_dir("iso2022-bad");
        let path = dir.join("bad-line.kif");
        let text = format!("{}{BROKEN_MOVE}\n", hirate_kif());
        let (bytes, _, had_errors) = ISO_2022_JP.encode(&text);
        assert!(!had_errors, "ISO-2022-JP へ encode できること");
        fs::write(&path, &bytes).expect("書き出し");

        let err = read_path_to_record(&path, KifuKind::Kif).expect_err("読めないこと");
        let message = err.to_string();
        assert!(
            message.contains("ISO-2022-JP"),
            "ISO-2022-JP と分かっていない: {message}"
        );
        assert!(
            message.contains(BROKEN_MOVE_NAMED),
            "化けた行のほうを名指ししている: {message}"
        );

        fs::remove_dir_all(&dir).ok();
    }

    /// BOM 付き UTF-16BE を UTF-16LE と取り違えない。
    ///
    /// バイト順を入れ替えた復号は UTF-16 ではまず誤りを出さないので、
    /// 「先に試したほうが勝つ」形にすると常に UTF-16LE を名乗ってしまう。
    /// 名乗るのは BOM を見たときだけにしてある。
    #[test]
    fn a_utf16be_file_is_not_called_utf16le() {
        let dir = temp_dir("utf16be-bad");
        let path = dir.join("bad-line.kif");
        let text = format!("{}{BROKEN_MOVE}\n", hirate_kif());
        // BOM 付き。BOM が無ければ名乗らないので、バイト順を取り違えようが無い
        let mut bytes = vec![0xFEu8, 0xFF];
        bytes.extend(text.encode_utf16().flat_map(u16::to_be_bytes));
        fs::write(&path, &bytes).expect("書き出し");

        let err = read_path_to_record(&path, KifuKind::Kif).expect_err("読めないこと");
        let message = err.to_string();
        assert!(
            message.contains("UTF-16BE"),
            "バイト順を取り違えている: {message}"
        );
        assert!(
            message.contains(BROKEN_MOVE_NAMED),
            "読めなかった語を指していない: {message}"
        );

        fs::remove_dir_all(&dir).ok();
    }

    fn to_utf16(text: &str, little_endian: bool) -> Vec<u8> {
        text.encode_utf16()
            .flat_map(|u| {
                if little_endian {
                    u.to_le_bytes()
                } else {
                    u.to_be_bytes()
                }
            })
            .collect()
    }

    /// `detect_declared_encoding` は名乗り（BOM やエスケープ）だけを見る。**推測しない。**
    ///
    /// 「通してはいけない入力」と「通さねばならない入力」を対で並べる。
    /// 片方だけだと、判定をきつくして本物を落としても緑のまま通る。
    #[test]
    fn only_a_real_marker_names_an_encoding() {
        let kif = hirate_kif();
        let sjis = SHIFT_JIS.encode(&kif).0.into_owned();

        let cases: Vec<(&str, Vec<u8>, Option<&'static Encoding>)> = vec![
            // --- 名乗っていない ---
            ("空", vec![], None),
            ("1バイト", vec![b'a'], None),
            ("Shift_JIS", sjis.clone(), None),
            // NUL は名乗りにしない。混じるだけで UTF-16 と決めると、
            // Shift_JIS の棋譜が UTF-16 として名乗られる
            (
                "Shift_JIS + NUL 1つ",
                {
                    let mut v = sjis.clone();
                    v.push(0);
                    v
                },
                None,
            ),
            (
                "Shift_JIS + NUL 16個",
                {
                    let mut v = sjis.clone();
                    v.extend(std::iter::repeat_n(0u8, 16));
                    v
                },
                None,
            ),
            // BOM の無い UTF-16 は名乗らない。総当たりが読むので開ける
            ("BOM の無い UTF-16LE", to_utf16(&kif, true), None),
            ("BOM の無い UTF-16BE", to_utf16(&kif, false), None),
            // --- 名乗っている ---
            (
                "UTF-8 の BOM",
                vec![0xEF, 0xBB, 0xBF, b'a'],
                Some(encoding_rs::UTF_8),
            ),
            ("UTF-16LE の BOM", vec![0xFF, 0xFE, b'a', 0], Some(UTF_16LE)),
            ("UTF-16BE の BOM", vec![0xFE, 0xFF, 0, b'a'], Some(UTF_16BE)),
            // 実物の KIF は ASCII の見出しから始まる。エスケープは途中に出るので、
            // 先頭だけ見る実装では拾えない
            (
                "ISO-2022-JP のエスケープ（途中）",
                ISO_2022_JP
                    .encode(&format!("#KIF version=2.0\n{kif}"))
                    .0
                    .into_owned(),
                Some(ISO_2022_JP),
            ),
            // `ESC ( B` / `ESC ( J` は ASCII へ戻す指示で、ASCII のファイルにも
            // 現れうる。ISO-2022-JP である証拠にならない
            ("ESC ( B だけ", b"#KIF\x1b(B\n".to_vec(), None),
            ("ESC ( J だけ", b"#KIF\x1b(J\n".to_vec(), None),
            // `ESC $ B` を混ぜると、他の節を消しても通ってしまう
            (
                "ESC $ B だけ",
                b"#KIF\x1b$B\x24\x22\n".to_vec(),
                Some(ISO_2022_JP),
            ),
            // 8bit があっても名乗る。壊れているのは `declared_but_garbled` が拾う
            (
                "ESC $ B があって 8bit も混じる",
                b"#KIF\x1b$B\x24\x22\xFF\n".to_vec(),
                Some(ISO_2022_JP),
            ),
        ];

        for (label, bytes, expected) in cases {
            assert_eq!(
                detect_declared_encoding(&bytes).map(|e| e.name()),
                expected.map(|e| e.name()),
                "{label}"
            );
        }
    }

    /// 名乗ってよい条件。化けていたら名乗らない。ASCII だけなら名乗らない。
    ///
    /// 手掛かりは `Evidence::of` でバイト列から作る。**手で組み立てない** —
    /// `detect_declared_encoding` が返さない組（`Some(EUC_JP)` など）を書けてしまい、
    /// 起こり得ない状態を固定することになる。
    #[test]
    fn a_garbled_or_ascii_only_read_does_not_claim_an_encoding() {
        let japanese = SHIFT_JIS.encode(&hirate_kif()).0.into_owned();
        let ascii = b"V2.2\nPI\n+\n".to_vec();
        // 名乗りは BOM で付ける。BOM の無い UTF-16 は名乗らない
        let mut utf16 = vec![0xFF, 0xFE];
        utf16.extend(to_utf16(&hirate_kif(), true));

        // 名乗りが無いとき名乗ってよいのは EUC-JP だけ
        let plain = Evidence::of(&japanese);
        assert!(can_be_named(TextEncoding::EucJp, &plain, false));
        assert!(!can_be_named(TextEncoding::Utf16Le, &plain, false));
        assert!(!can_be_named(TextEncoding::Iso2022Jp, &plain, false));

        // 8bit の文字が無いなら、どの日本語文字コードの証拠でもない
        assert!(!can_be_named(
            TextEncoding::EucJp,
            &Evidence::of(&ascii),
            false
        ));

        // 名乗りがあっても、復号で化けていれば名乗らない
        let marked = Evidence::of(&utf16);
        assert!(can_be_named(TextEncoding::Utf16Le, &marked, false));
        assert!(!can_be_named(TextEncoding::Utf16Le, &marked, true));
    }

    /// ASCII だけのファイルを文字コードのせいにしない。
    ///
    /// `.kif` に改名した CSA は EUC-JP としても誤り無く復号できるので、
    /// 「EUC-JP としては読めた」と名乗ると**文字コードを疑わせて遠回りさせる**。
    ///
    /// 出るのはクレートの理由（何行目が読めないか）と、拡張子が中身と合っているかを確認する案内。
    #[test]
    fn a_non_kifu_ascii_file_is_not_blamed_on_an_encoding() {
        let dir = temp_dir("ascii-not-kifu");
        let path = dir.join("actually-csa.kif");
        fs::write(&path, "V2.2\nPI\n+\n+7776FU\n%TORYO\n").expect("書き出し");

        let err = read_path_to_record(&path, KifuKind::Kif).expect_err("読めないこと");
        let message = err.to_string();
        assert!(
            !message.contains("EUC-JP としては読めた"),
            "文字コードのせいにしている: {message}"
        );
        assert!(
            message.contains("拡張子が中身と合っているか"),
            "拡張子を確認する案内が無い: {message}"
        );

        fs::remove_dir_all(&dir).ok();
    }

    /// Shift_JIS の棋譜に NUL が1つ混じっても、理由は棋譜の側から出す。
    ///
    /// NUL は末尾を詰める書き出しや、途中で切れたファイルで現に出る。
    /// それで UTF-16 と断定すると、**クレートが正しく指していた行が消える**。
    #[test]
    fn one_stray_nul_does_not_turn_a_shift_jis_kifu_into_utf16() {
        let dir = temp_dir("stray-nul");
        let path = dir.join("trailing-nul.kif");
        let text = format!("{}{BROKEN_MOVE}\n", hirate_kif());
        let mut bytes = SHIFT_JIS.encode(&text).0.into_owned();
        bytes.push(0);
        fs::write(&path, &bytes).expect("書き出し");

        let err = read_path_to_record(&path, KifuKind::Kif).expect_err("読めないこと");
        let message = err.to_string();
        assert!(
            !message.contains("UTF-16"),
            "NUL 1つで UTF-16 と決めつけている: {message}"
        );
        assert!(
            message.contains(BROKEN_MOVE_NAMED),
            "読めなかった語を指していない: {message}"
        );

        fs::remove_dir_all(&dir).ok();
    }

    /// 1バイト壊れた Shift_JIS の KIF は、Shift_JIS で読み、指し手を残す。
    ///
    /// UTF-8 で化かして読んでも、ASCII の `:` の見出しや1手目より前の `*` のコメントは化けずに残る。
    /// 化けた指し手の行は名前だけの特殊な手になるので、その読みも記録として通る。
    /// 先に試した方を採ると、**開始局面だけの棋譜が警告も無く索引に入る**。
    #[test]
    fn a_shift_jis_kifu_with_one_broken_byte_keeps_its_moves() {
        let dir = temp_dir("one-broken-byte");
        let moves =
            "手数----指手---------消費時間--\n   1 ７六歩(77)\n   2 ３四歩(33)\n   3 ２六歩(27)\n";
        for (name, head) in [
            ("ascii-colon", "先手:山田\n"),
            ("comment-first", "*序盤の研究\n"),
            ("zenkaku-colon", "先手：山田\n"),
        ] {
            let path = dir.join(format!("{name}.kif"));
            let mut bytes = SHIFT_JIS
                .encode(&format!("{head}手合割：平手\n{moves}"))
                .0
                .into_owned();
            // 末尾に、Shift_JIS の2バイト文字の1バイト目だけを置く（途中で切れた形）
            bytes.push(0x82);
            fs::write(&path, &bytes).expect("書き出し");

            let (record, _) = read_indexable(&path, KifuKind::Kif)
                .unwrap_or_else(|e| panic!("{name}: 読めない: {e}"));
            assert_eq!(moves_played(&record), 3, "{name}: 指し手が残っていない");
        }

        fs::remove_dir_all(&dir).ok();
    }

    /// 途中で切れたファイルは「切れている」と言う。
    ///
    /// 名乗った文字コードで復号できたが化けた、は**バイト列が欠けている兆候**。
    /// 「その文字コードでは棋譜として読めない」と一緒にすると、
    /// 利用者は棋譜の中身を疑って、切れていることに辿り着けない。
    #[test]
    fn a_truncated_file_is_reported_as_truncated() {
        let dir = temp_dir("truncated");
        let path = dir.join("cut.kif");
        // BOM 付き UTF-16LE を1バイト欠けさせる。復号が末尾で化ける。
        // 末尾を落とすだけではパーサが通してしまうので、読めない語も入れておく
        let text = format!("{}{BROKEN_MOVE}\n", hirate_kif());
        let mut bytes = vec![0xFFu8, 0xFE];
        bytes.extend(text.encode_utf16().flat_map(u16::to_le_bytes));
        bytes.pop();
        fs::write(&path, &bytes).expect("書き出し");

        let err = read_path_to_record(&path, KifuKind::Kif).expect_err("読めないこと");
        let message = err.to_string();
        assert!(
            message.contains("切れて"),
            "切れていることを言っていない: {message}"
        );

        fs::remove_dir_all(&dir).ok();
    }

    /// BOM の無い UTF-16 は、**バイト順を取り違えた読み方の行を出さない。**
    ///
    /// UTF-16 は LE と BE のどちらで読んでもほとんど誤りが出ないので、
    /// `had_errors` では当てにできない（[`line_count`] の doc）。
    /// 取り違えると改行が `U+0A00` になって**1行にまとまる**ので、
    /// 候補どうしを行数で比べる（[`line_count`]）。1行しか無い候補も落とさない。
    ///
    /// **LE と BE を対で見る。** 片方だけだと、総当たりの並びで先にあるほうが
    /// たまたま通っているだけかもしれない。
    #[test]
    fn a_bomless_utf16_file_is_not_read_with_the_wrong_byte_order() {
        let dir = temp_dir("bomless-byte-order");
        let text = format!("{}{BROKEN_MOVE}\n", hirate_kif());

        for (label, little_endian) in [("le", true), ("be", false)] {
            let path = dir.join(format!("{label}.kif"));
            fs::write(&path, to_utf16(&text, little_endian)).expect("書き出し");

            let err = read_path_to_record(&path, KifuKind::Kif).expect_err("読めないこと");
            let message = err.to_string();
            assert!(
                message.contains(BROKEN_MOVE_NAMED),
                "{label}: バイト順を取り違えた読み方を出している: {message}"
            );
        }

        fs::remove_dir_all(&dir).ok();
    }

    /// BOM の無い UTF-16 でも、**何行目が読めないか**は捨てない。
    ///
    /// 文字コードの名前は出せない（名乗りが無いので特定できない）が、
    /// 誤り無く復号できて棋譜として読めなかったなら、その理由は利用者の役に立つ。
    /// 「棋譜ではないファイルかもしれない」と言うのは、文字にすらできなかったときだけ。
    #[test]
    fn a_bomless_utf16_file_still_reports_the_line() {
        let dir = temp_dir("bomless-utf16");
        let path = dir.join("bomless.kif");
        let text = format!("{}{BROKEN_MOVE}\n", hirate_kif());
        fs::write(&path, to_utf16(&text, true)).expect("書き出し");

        let err = read_path_to_record(&path, KifuKind::Kif).expect_err("読めないこと");
        let message = err.to_string();
        assert!(
            message.contains(BROKEN_MOVE_NAMED),
            "読めなかった語を捨てている: {message}"
        );
        assert!(
            !message.contains("棋譜ではないファイル"),
            "棋譜なのに棋譜でないと言っている: {message}"
        );
        // **文字コードを名乗れなくても、次に何をすればよいかは言う。**
        // このマッチアームはクレートの理由でなく総当たりの理由を使うので、
        // `unreadable_record` を通らない。案内を入れ忘れやすい
        assert!(
            message.contains("その行を直すか"),
            "次に何をすればよいかを言っていない: {message}"
        );

        fs::remove_dir_all(&dir).ok();
    }

    /// 切れた ISO-2022-JP も「切れている」と言う。
    ///
    /// ISO-2022-JP の本文はすべて 0x80 未満なので、クレートの Shift_JIS 復号は
    /// **誤りを出さず `Kif` を返す**。クレートの理由を先に採ると、
    /// 化けた行を「読めない行」として名指しすることになる。
    #[test]
    fn a_truncated_iso2022jp_file_is_reported_as_truncated() {
        let dir = temp_dir("truncated-iso2022");
        let path = dir.join("cut.kif");
        // 末尾を落とすだけではパーサが通してしまうので、読めない語も入れておく。
        // 最後の行は全角で終える。切る2バイトが ASCII へ戻すエスケープ（`ESC ( B`）に掛かり、復号が化ける
        let text = format!("{}{BROKEN_MOVE}\n*切れた\n", hirate_kif());
        let mut bytes = ISO_2022_JP.encode(&text).0.into_owned();
        bytes.truncate(bytes.len() - 2);
        fs::write(&path, &bytes).expect("書き出し");

        let err = read_path_to_record(&path, KifuKind::Kif).expect_err("読めないこと");
        let message = err.to_string();
        assert!(
            message.contains("切れて"),
            "切れていることを言っていない: {message}"
        );
        assert!(
            !message.contains('\u{1b}'),
            "化けた行をそのまま出している: {message}"
        );

        fs::remove_dir_all(&dir).ok();
    }

    /// 局面に合わない手は、文字コードの話にしない。
    ///
    /// 局面に合わない手で木を組めないのは JKF だけ（KIF・KI2・CSA の読み手は検査せずに指し、
    /// 指せない手は索引を組むときに打ち切る。`index_builder` の `play`）。JKF は総当たりを掛けないが、
    /// 案内が文字コードの話になっていないことを見る。
    #[test]
    fn a_move_that_does_not_fit_the_position_is_not_blamed_on_the_encoding() {
        // tag に判定したい語を入れないこと。メッセージにはパスも入るので、
        // `contains` がファイル名を拾って素通りする
        let dir = temp_dir("bad-move");
        let path = dir.join("empty-source.jkf");
        // 5六に駒は無い
        let text = r#"{"header":{},"moves":[{},{"move":{"from":{"x":5,"y":6},"to":{"x":5,"y":5},"piece":"FU","color":0}}]}"#;
        fs::write(&path, text).expect("書き出し");

        let err = read_path_to_record(&path, KifuKind::Jkf).expect_err("読めないこと");
        let message = err.to_string();
        // 読み手の本文（どの手か）は捨てない
        assert!(
            message.contains("invalid move"),
            "どの手かが消えている: {message}"
        );
        // **そのうえで、次に何をすればよいかを言う。**
        assert!(
            message.contains("局面に合いません"),
            "利用者の言葉になっていない: {message}"
        );
        assert!(
            !message.contains("文字コード"),
            "文字コードの話にすり替わっている: {message}"
        );

        fs::remove_dir_all(&dir).ok();
    }

    /// 壊れたバイトが混じっていても、落として読み進める。
    ///
    /// **索引に入るかどうかを決める最後の分岐。** これを外すと、
    /// 1バイト壊れただけの棋譜が丸ごと検索から消える。
    ///
    /// **文字コードごとに表で回す。** 1つの題材だけだと、
    /// たまたまその文字コードを拾う経路が生きているだけで緑になる。
    /// KIF の既定は Shift_JIS なので、そこが一番よく通る道 —
    /// 表から Shift_JIS の行を消すと落ちる。
    ///
    #[test]
    fn a_file_with_one_broken_byte_is_still_read() {
        let dir = temp_dir("lossy");
        let text = format!("*コメント\n{}", hirate_kif());

        for (label, encoded) in [
            ("utf-8", text.clone().into_bytes()),
            ("shift_jis", SHIFT_JIS.encode(&text).0.into_owned()),
            ("euc-jp", EUC_JP.encode(&text).0.into_owned()),
        ] {
            let mut bytes = encoded;
            // コメント行の途中を、どの日本語文字コードでも不正なバイトにする
            let at = bytes.len() / 4;
            bytes[at] = 0xFD;

            let path = dir.join(format!("{label}.kif"));
            fs::write(&path, &bytes).expect("書き出し");

            let record = read_path_to_record(&path, KifuKind::Kif)
                .unwrap_or_else(|e| panic!("{label} が読めない: {e}"));
            assert_eq!(moves_len(&record), 2, "{label} の指し手が落ちた");
        }

        fs::remove_dir_all(&dir).ok();
    }

    /// 中身の無いファイルは索引に入れない。**警告も出さない。**
    ///
    /// KIF / KI2 のパーサは**平手の初期局面1件**として `Ok` を返す。
    /// そのまま索引に入れると平手の初期局面で検索したときに全部ヒットし、
    /// 開いても初期局面しか出ないので「そういう棋譜」と誤解される。
    ///
    /// **指し手が0手の正当な棋譜と混同しないこと。** 判定は読めた記録に
    /// 索引へ入れる局面があるかで、手数だけでは見ない。
    ///
    /// 題材にいろいろな文字コードを並べてあるのは、**バイト列を先に検査する
    /// 作りに戻ると、ここが落ちる**ようにするため。読み通す前に判定すると
    /// 読み手より狭い集合しか見られず、EUC-JP や BOM 無しの UTF-16 が抜ける。
    #[test]
    fn an_empty_file_is_rejected_but_a_moveless_kifu_is_not() {
        let dir = temp_dir("empty");

        // 「書き出しが途中で終わった跡」の形はいくつもある。
        // バイト数だけ、あるいは生バイトの空白だけを見ると取りこぼす
        let cases: [(&str, Vec<u8>); 20] = [
            ("empty", vec![]),
            ("whitespace", b"\n\n   \n".to_vec()),
            ("utf8-bom-only", vec![0xEF, 0xBB, 0xBF]),
            ("utf16le-bom-only", vec![0xFF, 0xFE]),
            ("utf16be-bom-only", vec![0xFE, 0xFF]),
            // UTF-16LE の改行と空白。NUL が挟まる
            (
                "utf16le-whitespace",
                vec![0xFF, 0xFE, 0x0A, 0x00, 0x20, 0x00],
            ),
            // `str::trim` は Unicode の空白を落とす。バイトの集合で数えると
            // 全角スペース1文字で抜ける
            ("zenkaku-utf8", "　".as_bytes().to_vec()),
            ("zenkaku-utf8-lines", "　　　\n".as_bytes().to_vec()),
            ("zenkaku-sjis", vec![0x81, 0x40]),
            ("zenkaku-sjis-nl", vec![0x81, 0x40, 0x0A]),
            ("bom-then-zenkaku", {
                let mut v = vec![0xEF, 0xBB, 0xBF];
                v.extend("　".as_bytes());
                v
            }),
            ("nbsp-utf8", "\u{00A0}".as_bytes().to_vec()),
            ("utf16le-zenkaku", vec![0xFF, 0xFE, 0x00, 0x30]),
            // ここから下は**クレートが試さない文字コード**。
            // 総当たりが読み通すので、
            // 読み通す前に判定する作りだとここが素通りする
            ("eucjp-zenkaku", vec![0xA1, 0xA1]),
            ("iso2022-zenkaku", b"\x1b$B\x21\x21\x1b(B".to_vec()),
            ("bomless-utf16le-space", vec![0x20, 0x00]),
            ("bomless-utf16be-space", vec![0x00, 0x20]),
            (
                "bomless-utf16le-nl-space",
                vec![0x0A, 0x00, 0x20, 0x00, 0x0A, 0x00],
            ),
            ("bomless-utf16le-zenkaku", vec![0x00, 0x30]),
            // 平手は「何も書かなかった」と同じ値になる。区別する意味も無い
            (
                "hirate-only",
                "手合割：平手\n手数----指手---------消費時間--\n"
                    .as_bytes()
                    .to_vec(),
            ),
        ];
        for (label, body) in cases {
            let path = dir.join(format!("{label}.kif"));
            fs::write(&path, &body).expect("書き出し");
            let outcome = read_path_inner(&path, KifuKind::Kif)
                .unwrap_or_else(|e| panic!("{label} が読めなかった扱いになっている: {e}"));
            // **黙って弾くこと。** `{ .. }` で受けると警告が付いても緑になる
            let ReadOutcome::NothingToIndex {
                warns,
                looks_intentional,
            } = outcome
            else {
                panic!("{label} を弾いていない");
            };
            assert!(
                warns.is_empty(),
                "{label} が警告つきで弾かれている: {warns:?}"
            );
            // **「空なのが正しい姿」かも見る。** ここを `..` で受けている限り、
            // 20形をいくら並べても `looks_intentional` は誰も見ていない
            // ——`indexed` に化けて緑の「準備完了」になる
            let intentional_by_design = label == "hirate-only";
            assert_eq!(
                looks_intentional, intentional_by_design,
                "{label} の「空なのが正しい姿か」が違う"
            );
        }

        // 中身のある記録は、指し手が0手でも通る。
        // 「対局前に保存した」棋譜はこの形になる
        let moveless = dir.join("moveless.kif");
        let (bytes, _, _) =
            SHIFT_JIS.encode("先手：山田\n後手：田中\n手数----指手---------消費時間--\n");
        fs::write(&moveless, &bytes).expect("書き出し");
        let record = read_path_to_record(&moveless, KifuKind::Kif).expect("0手の棋譜は読めること");
        assert_eq!(moves_len(&record), 1, "初期局面だけのはず");

        // 盤面や手合割が書いてあれば、それだけで中身がある
        let handicap = dir.join("handicap.kif");
        let (bytes, _, _) = SHIFT_JIS.encode("手合割：香落ち\n");
        fs::write(&handicap, &bytes).expect("書き出し");
        read_path_to_record(&handicap, KifuKind::Kif).expect("手合割だけの棋譜は読めること");

        // 最初の局面へのコメントだけでも中身がある
        let note = dir.join("note.kif");
        let (bytes, _, _) = SHIFT_JIS.encode("*この局面から考える\n");
        fs::write(&note, &bytes).expect("書き出し");
        read_path_to_record(&note, KifuKind::Kif).expect("コメントだけの棋譜は読めること");

        // 盤面だけの棋譜（詰将棋・局面図）
        let mate = dir.join("mate.kif");
        let (bytes, _, _) = SHIFT_JIS.encode(BOARD_ONLY_KIF);
        fs::write(&mate, &bytes).expect("書き出し");
        let board = read_path_to_record(&mate, KifuKind::Kif).expect("盤面だけの棋譜は読めること");
        assert_ne!(
            *board.initial_position(),
            oxshogi::Position::new(),
            "盤面が読めていない題材になっている"
        );

        // 決まった語でない見出しだけでも中身がある。決まった語（`先手` など）とは別の欄に入る
        let custom = dir.join("custom-header.kif");
        let (bytes, _, _) = SHIFT_JIS.encode("研究テーマ：角換わり\n");
        fs::write(&custom, &bytes).expect("書き出し");
        let record = read_path_to_record(&custom, KifuKind::Kif)
            .expect("決まった語でない見出しを落としている");
        assert!(
            record.metadata().standard_metadata_keys().next().is_none(),
            "決まった語の欄に入る題材になっている"
        );

        // `投了` だけの記録は、開始局面しか入る局面が無い。KIF / KI2 / CSA の読み手は手数のある行からしか
        // 特殊な手を作らないので、手で組んだ `.jkf` で見る
        let path = dir.join("special-only.jkf");
        fs::write(&path, r#"{"header":{},"moves":[{},{"special":"TORYO"}]}"#).expect("書き出し");
        let Ok(ReadOutcome::NothingToIndex { .. }) = read_path_inner(&path, KifuKind::Jkf) else {
            panic!("特殊な手だけの記録を索引に入れている");
        };

        // 指し手が変化の中にしか無い記録は、中身がある。本譜だけを見ると落とす
        let path = dir.join("move-only-in-a-fork.kif");
        let (bytes, _, _) = SHIFT_JIS
            .encode("手数----指手---------消費時間--\n   1 投了\n\n変化：1手\n   1 ７六歩(77)\n");
        fs::write(&path, &bytes).expect("書き出し");
        read_path_to_record(&path, KifuKind::Kif).expect("変化の中の手を落としている");

        fs::remove_dir_all(&dir).ok();
    }

    /// 盤面だけを書いた KIF。列の見出しは先頭2文字ぶん空ける（KIF の盤面図の書き方）。
    const BOARD_ONLY_KIF: &str = "後手の持駒：なし
  ９ ８ ７ ６ ５ ４ ３ ２ １
+---------------------------+
| ・ ・ ・ ・v玉 ・ ・ ・ ・|一
| ・ ・ ・ ・ ・ ・ ・ ・ ・|二
| ・ ・ ・ ・ ・ ・ ・ ・ ・|三
| ・ ・ ・ ・ ・ ・ ・ ・ ・|四
| ・ ・ ・ ・ ・ ・ ・ ・ ・|五
| ・ ・ ・ ・ ・ ・ ・ ・ ・|六
| ・ ・ ・ ・ ・ ・ ・ ・ ・|七
| ・ ・ ・ ・ ・ ・ ・ ・ ・|八
| ・ ・ ・ ・ 玉 ・ ・ ・ ・|九
+---------------------------+
先手の持駒：金二
";

    /// **このアプリが作った棋譜を、このアプリが「壊れている」と言わない。**
    ///
    /// 新規作成フォームはファイル名以外すべて任意なので、対局者名を入れずに
    /// 作れる。そのとき本文にするのは「平手の初期局面だけ」で、
    /// `says_nothing` に当たる形そのもの。
    ///
    /// これを `ParseFailed` にすると、**利用者が作った直後のファイルについて
    /// アプリが「保存が途中で終わっていないか」と警告する**。保存は終わっている。
    /// 索引に入れる局面が無いことと、ファイルが壊れていることは別。
    ///
    /// **見ているのは本文にする段階（`export_for_extension`）だけ。**
    /// `create_kifu_file` はその手前で `normalize()` を通すので、
    /// そちらが空の JKF に何かを足すよう変われば、このテストは緑のまま素通りする。
    #[test]
    fn a_kifu_this_app_just_created_is_never_called_broken() {
        use crate::workspace::record::export_for_extension;

        let dir = temp_dir("just-created");

        // `createInitialJKFData` が何も入力しなかったときに組むもの
        let blank: oxshogi::Jkf =
            serde_json::from_str(r#"{"header":{},"initial":{"preset":"HIRATE"},"moves":[{}]}"#)
                .expect("新規作成の既定の JKF");

        for (ext, kind) in [
            ("kif", KifuKind::Kif),
            ("ki2", KifuKind::Ki2),
            ("csa", KifuKind::Csa),
            ("jkf", KifuKind::Jkf),
        ] {
            let path = dir.join(format!("新規.{ext}"));
            // **4形式とも本文にできる。** できなくなったら気付きたいので、
            // 飛ばさずに落とす。`Err` になるのは拡張子が対象外のときだけ
            let content = export_for_extension(&blank, &path)
                .unwrap_or_else(|e| panic!("{ext}: 新規作成の既定を本文にできない: {e:?}"));
            assert!(!content.is_empty(), "{ext}: 0バイトのファイルを作っている");
            fs::write(&path, &content).expect("書き出し");

            // **警告も出させない。** 出しても利用者に直しようが無い。
            // `{ .. }` で受けると `warn` が付いても緑になるので、中身まで見る
            match read_path_inner(&path, kind) {
                // 入れる局面があるかは形式で変わるが、**どちらでも警告は出させない**
                Ok(
                    ReadOutcome::Indexable { warns, .. }
                    | ReadOutcome::NothingToIndex { warns, .. },
                ) => {
                    assert!(
                        warns.is_empty(),
                        "{ext}: 直しようの無い警告が出た: {warns:?}"
                    );
                }
                Err(e) => panic!("{ext}: 作ったばかりの棋譜を壊れていると言っている: {e}"),
            }
        }

        fs::remove_dir_all(&dir).ok();
    }

    /// 利用者に出す文言は、長さを刈って制御文字を落とす。
    ///
    /// クレートのエラーは読めなかった位置から**行末まで**を引用するので、
    /// 改行を含まない大きなファイルではファイルの中身がそのまま文言になる。
    /// それが `IndexWarnPayload` に載り、webview の state に200件まで溜まる。
    #[test]
    fn a_huge_one_line_file_does_not_put_its_contents_in_the_message() {
        let dir = temp_dir("huge-line");
        let path = dir.join("one-line.kif");
        // 改行が1つも無い大きなファイル。制御文字も混ぜる
        let mut bytes = vec![b'x'; 200_000];
        bytes[10] = 0;
        fs::write(&path, &bytes).expect("書き出し");

        let err = read_path_to_record(&path, KifuKind::Kif).expect_err("読めないこと");
        let message = err.to_string();
        // **固定したい定数そのものと比べない。** `SCREEN_MESSAGE_LIMIT` を上げるだけで
        // 通ってしまい、刈り込みが効かなくなったことに気付けない
        assert!(
            message.chars().count() < 1_000,
            "文言が刈られていない: {} 文字",
            message.chars().count()
        );
        assert!(
            !message.contains('\0'),
            "制御文字がそのまま入っている: {message:?}"
        );

        fs::remove_dir_all(&dir).ok();
    }

    /// `describe` の優先順を直接見る。
    ///
    /// 壊れ方はどれもこの順序で起きる（クレートの一語が総当たりの理由を押しのける /
    /// 化けた復号が正しい行を押しのける / 切れている判定が `Kif` の後ろにあって
    /// 到達しない）。ファイル越しのテストは「その題材が通るマッチアーム」しか見ないので、
    /// **優先順で上にあるものと競合させた入力**をここで並べる。
    #[test]
    fn describe_prefers_the_more_certain_reason() {
        let plain = Evidence::of(&SHIFT_JIS.encode(&hirate_kif()).0);
        let mut bom_utf16 = vec![0xFFu8, 0xFE];
        bom_utf16.extend(to_utf16(&hirate_kif(), true));
        let garbled = Evidence::of(&{
            let mut v = bom_utf16.clone();
            v.pop();
            v
        });

        // 本物の読み手が断った理由。手数の前の行数で行番号を変え、どの理由が採られたかを見分ける
        let kif_reason = |blank_lines: usize| {
            let text = format!("{}{}\n", "\n".repeat(blank_lines), BROKEN_MOVE);
            RecordError::Kakinoki(import_kif(&text).expect_err("題材の行を断ること"))
        };
        let named = || {
            Some(Unparsable {
                encoding: Some("EUC-JP"),
                error: kif_reason(3),
            })
        };
        let anonymous = || {
            Some(Unparsable {
                encoding: None,
                error: kif_reason(4),
            })
        };
        let skipped = || {
            Some(Unparsable {
                encoding: None,
                error: RecordError::NothingRecognised {
                    line_number: 6,
                    text: "SKIPPED".to_owned(),
                },
            })
        };
        let nothing = || RecordError::NothingRecognised {
            line_number: 1,
            text: "NOTHING".to_owned(),
        };

        // 1. 化けている > 最初の読みの理由。切れた ISO-2022-JP がここを通る
        let message = describe(kif_reason(8), &garbled, named());
        assert!(message.contains("切れて"), "1 が負けた: {message}");

        // 2. 名乗れる候補 > 最初の読みの理由
        let message = describe(kif_reason(8), &plain, named());
        assert!(message.contains("line 4"), "2 が 4 に負けた: {message}");

        // 3. 最初の読みの理由 > 名乗れない候補。どの文字コードでも化けずに読めて
        //    しまうので、名乗れない候補を先に採ると最初の読みの正しい行を押しのける
        let message = describe(kif_reason(8), &plain, anonymous());
        assert!(
            message.contains("line 9"),
            "名乗れない候補が勝った: {message}"
        );

        // 4. 最初の読みが1行も読めなかったなら、指し手の行で止まった名乗れない候補を使う
        let message = describe(nothing(), &plain, anonymous());
        assert!(message.contains("line 5"), "4 が使われていない: {message}");
        //    行を飛ばしただけの候補は使わない（化けた復号は行を飛ばす）
        let message = describe(nothing(), &plain, skipped());
        assert!(
            message.contains("NOTHING"),
            "飛ばしただけの候補を使った: {message}"
        );

        // 5. 最初の読みが文字にできなければ、名乗れない候補を使う
        let message = describe(RecordError::Undecodable, &plain, anonymous());
        assert!(message.contains("line 5"), "5 が使われていない: {message}");

        // 6. どれも無ければ試した文字コードを並べる
        let message = describe(RecordError::Undecodable, &plain, None);
        assert!(
            message.contains("UTF-16LE"),
            "6 が使われていない: {message}"
        );
    }

    /// ファイルを開けなかった理由も日本語で言う。**4形式すべてで。**
    ///
    /// CSA / JKF はクレートが自分でファイルを開くので、
    /// 形式ごとの分岐より前に見ないと `os error 13` が生のまま画面に出る。
    #[test]
    fn a_file_that_cannot_be_opened_says_why_in_every_format() {
        let dir = temp_dir("unreadable");
        let kinds = [
            ("kif", KifuKind::Kif),
            ("ki2", KifuKind::Ki2),
            ("csa", KifuKind::Csa),
            ("jkf", KifuKind::Jkf),
        ];

        for (label, kind) in kinds {
            // 存在しない
            let missing = dir.join(format!("missing.{label}"));
            let err = read_path_to_record(&missing, kind)
                .err()
                .unwrap_or_else(|| panic!("{label}: 無いファイルが読めた"));
            assert!(
                err.to_string().contains("無くなりました"),
                "{label}: 無いことを言っていない: {err}"
            );

            // 権限が無い。**モードの立て方が OS ごとに違う**ので unix だけ
            #[cfg(unix)]
            {
                let denied = dir.join(format!("denied.{label}"));
                fs::write(&denied, b"x").expect("書き出し");
                let mut perms = fs::metadata(&denied).expect("metadata").permissions();
                std::os::unix::fs::PermissionsExt::set_mode(&mut perms, 0o000);
                fs::set_permissions(&denied, perms).expect("chmod");

                let err = read_path_to_record(&denied, kind)
                    .err()
                    .unwrap_or_else(|| panic!("{label}: 読めない権限で読めた"));
                assert!(
                    err.to_string().contains("権限"),
                    "{label}: 権限のことを言っていない: {err}"
                );
            }
        }

        fs::remove_dir_all(&dir).ok();
    }

    /// 手合割が「その他」なのに盤の無い JKF は、利用者の言葉で断る。
    ///
    /// oxshogi は駒の無い盤で読むが、画面は開き直せない。移行の前は索引を組む側が開始局面を組めずに
    /// 断っていた（`BuildError` の開始局面のマッチアーム）。いまは読み手が断る（`read_jkf`）。
    #[test]
    fn a_jkf_without_an_initial_board_fails_in_the_users_words() {
        let dir = temp_dir("jkf-no-board");
        let path = dir.join("no-board.jkf");
        // `preset: OTHER` は「盤面を書く」の意味なのに `data` が無い
        fs::write(
            &path,
            r#"{"header":{},"initial":{"preset":"OTHER"},"moves":[{}]}"#,
        )
        .expect("書き出し");

        let message = read_path_to_record(&path, KifuKind::Jkf)
            .expect_err("開始局面の無い棋譜が通った")
            .to_string();
        assert!(
            !message.starts_with("failed to") && !message.starts_with("at line"),
            "内部の英語がそのまま画面に出る: {message}"
        );
        assert!(
            message.contains("検索に出ません"),
            "何を失ったかを言っていない: {message}"
        );
        assert!(
            message.contains("ください"),
            "次に何をすればよいかが無い: {message}"
        );

        fs::remove_dir_all(&dir).ok();
    }

    /// 大きすぎるファイルは、読もうとする前に断る。
    ///
    /// 読めないファイルほど高くつく（同じ中身を復号ごとに持つ）。
    /// 索引作りは何本かを並列に読むので、`.kif` に改名した動画や zip が数本あると
    /// その間だけ数 GB 持っていかれる。
    ///
    /// **中身は棋譜として正しくても断る。** 大きさだけで決めるので、
    /// 上限に当たる棋譜が実在するなら上限を上げる話になる。
    #[test]
    fn a_file_too_large_to_be_a_kifu_is_refused_before_it_is_read() {
        let dir = temp_dir("too-large");

        let path = dir.join("huge.kif");
        let mut body = hirate_kif().into_bytes();
        body.resize(SIZE_LIMIT as usize + 1, b' ');
        fs::write(&path, &body).expect("書き出し");

        let Err(err) = read_path_to_record(&path, KifuKind::Kif) else {
            panic!("上限を超えたファイルを読んでしまった");
        };
        assert!(
            err.to_string().contains("大きすぎます"),
            "理由が大きさでない: {err}"
        );

        // 境界。1つずれると、上限ちょうどの棋譜が読めなくなる
        assert!(!too_large_to_be_a_kifu(SIZE_LIMIT), "上限ちょうどを断った");
        assert!(
            too_large_to_be_a_kifu(SIZE_LIMIT + 1),
            "上限の1つ上を通した"
        );

        fs::remove_dir_all(&dir).ok();
    }

    /// Shift_JIS の CSA が読める。
    ///
    /// **ShogiGUI / Shogidokoro が書き出す CSA は Shift_JIS が普通**なので、
    /// これが読めないと同じ対局が KIF なら索引に入って CSA なら入らない。
    /// クレートは拡張子を見ず、バイト列で UTF-8 → Shift_JIS の順に決める。
    #[test]
    fn a_shift_jis_csa_is_read() {
        let dir = temp_dir("sjis-csa");
        let path = dir.join("対局.csa");
        let (bytes, _, _) = SHIFT_JIS.encode("V2.2\nN+山田太郎\nPI\n+\n+7776FU\n");
        fs::write(&path, &bytes).expect("書き出し");

        let record =
            read_path_to_record(&path, KifuKind::Csa).expect("Shift_JIS の CSA が読めること");
        assert!(
            header_values(&record).any(|v| v == "山田太郎"),
            "Shift_JIS の対局者名が化けている: {:?}",
            header_values(&record).collect::<Vec<_>>()
        );
        assert_eq!(moves_len(&record), 2, "指し手が読めていない");

        fs::remove_dir_all(&dir).ok();
    }

    /// CSA も、クレートが試さない文字コードで読める。
    ///
    /// CSA は KIF / KI2 と同じ [`read_portable`] を通る。通らないと、
    /// **同じ対局が KIF なら索引に入って CSA なら入らない**。
    ///
    /// ISO-2022-JP を並べていないのは、そこに届かないから — 7bit なので
    /// クレートの UTF-8 復号が誤り無く通り、CSA の指し手行は ASCII なので
    /// そのまま `Ok` になる。[`read_portable`] の doc にある。
    ///
    /// **EUC-JP は本文しだいで届かない。** 題材に名前を2つと棋戦名を置いてあるのは、
    /// 短い本文だと EUC-JP のバイト列が丸ごと Shift_JIS の半角カナとして
    /// 誤り無く復号できてしまい、クレートが化けたまま `Ok` を返すため
    /// （`N+山田太郎` だけだと `ｻｳﾅﾄﾂﾀﾏｺ` になる）。ここで固定するのは
    /// **総当たりに届いた場合に読めること**で、届くこと自体ではない。
    #[test]
    fn a_csa_is_read_in_the_encodings_the_crate_skips() {
        let dir = temp_dir("csa-encodings");
        let body = "V2.2\nN+山田太郎\nN-田中一郎\n$EVENT:研究会\nPI\n+\n+7776FU\n";

        // BOM の無い UTF-16 は `encoding_rs` では綴れないので手で組む
        let utf16 = |big: bool| -> Vec<u8> {
            body.encode_utf16()
                .flat_map(|u| {
                    let [a, b] = if big {
                        u.to_be_bytes()
                    } else {
                        u.to_le_bytes()
                    };
                    [a, b]
                })
                .collect()
        };

        let cases: [(&str, Vec<u8>); 3] = [
            ("euc-jp", EUC_JP.encode(body).0.into_owned()),
            ("utf16le", utf16(false)),
            ("utf16be", utf16(true)),
        ];

        for (name, bytes) in cases {
            let path = dir.join(format!("{name}.csa"));
            fs::write(&path, &bytes).expect("書き出し");

            let record = read_path_to_record(&path, KifuKind::Csa)
                .unwrap_or_else(|e| panic!("{name} の CSA が読めない: {e}"));
            assert!(
                header_values(&record).any(|v| v == "山田太郎"),
                "{name}: 対局者名が化けている: {:?}",
                header_values(&record).collect::<Vec<_>>()
            );
            assert_eq!(moves_len(&record), 2, "{name}: 指し手が読めていない");
        }

        fs::remove_dir_all(&dir).ok();
    }

    /// 盤面図だけを書いた CSA の盤面部。これがあると [`says_nothing`] は
    /// 「中身がある」と判定する。`initial.data` は `PI`（駒落ち）や
    /// `P+` / `P-`（駒別）でも埋まるので、書き方はこれだけではない
    const BOARD_ONLY_CSA: &str = "P1 *  *  *  *  * -OU *  *  * \nP2 *  *  *  *  *  *  *  *  * \n\
P3 *  *  *  *  *  *  *  *  * \nP4 *  *  *  *  *  *  *  *  * \n\
P5 *  *  *  *  *  *  *  *  * \nP6 *  *  *  *  *  *  *  *  * \n\
P7 *  *  *  *  *  *  *  *  * \nP8 *  *  *  *  *  *  *  *  * \n\
P9 *  *  *  * +OU *  *  *  * ";

    /// **索引が読めた棋譜は、画面も同じ文字列として読める。**
    ///
    /// 索引（ここ）と画面（`workspace::record` の `read_text_portable`）は
    /// 別々の入口だが、**文字コードの判断は oxshogi の `decode_record_bytes` が1人で持つ**。
    /// 持ち主が2人いると、同じファイルについて片方が化けた文字列を見る。
    /// 化けた文字列は `tsshogi` が0手の棋譜にするので、利用者からは
    /// 「検索には出るのに、開くと中身が無い」に見える。
    ///
    /// ここで見るのは**両者が同じ文字列に着く**ことだけ。索引側は誤りを落とす
    /// 復号まで持っているので読める範囲は広いが、その差は
    /// 誤りを含む復号で読んだ棋譜だけに閉じる。
    ///
    /// 題材は**すべて合成**。
    #[test]
    fn the_index_and_the_viewer_decode_a_kifu_to_the_same_text() {
        let dir = temp_dir("same-text");
        // `山田太郎` は EUC-JP で全バイトが 0xA1〜0xDF に入るので、
        // Shift_JIS でも誤り無く読めてしまう。順序が効いていないと化ける
        let kifu = "V2.2\nN+山田太郎\nPI\n+\n+7776FU\n-3334FU\n%TORYO\n";

        for enc in [UTF_8, EUC_JP, SHIFT_JIS, ISO_2022_JP, UTF_16LE, UTF_16BE] {
            let name = enc.name();
            let path = dir.join(format!("{name}.csa"));
            fs::write(&path, enc.encode(kifu).0.as_ref()).expect("書き出し");

            // 索引が読める
            let (record, _) = read_indexable(&path, KifuKind::Csa)
                .unwrap_or_else(|e| panic!("{name}: 索引が読めない: {e}"));
            assert_eq!(moves_len(&record), 4, "{name}: 索引の手数が違う");

            // 画面も同じ文字列に着く
            let bytes = fs::read(&path).expect("読み直し");
            let decoded = oxshogi::decode_record_bytes(&bytes)
                .unwrap_or_else(|| panic!("{name}: 索引は読めたのに画面が断った"));
            assert_eq!(
                decoded.text,
                kifu,
                "{name}: 画面が違う文字列を見ている（{} として読まれた）",
                decoded.encoding.name()
            );
        }

        fs::remove_dir_all(&dir).ok();
    }

    /// 画面に開くほうの行パターン。
    ///
    /// `viewer_refuses` の doc には tsshogi のパターンを写した表があるが、
    /// **写した表は、写した時点の tsshogi しか知らない**。ここでは
    /// `tests/fixtures/tsshogi_csa_patterns.json` を読んで当てる。
    ///
    /// # なぜ `node_modules` を直接読まないか
    ///
    /// **`cargo test` がクレートの外に依存しなくなるから。** 直接読むと
    /// `npm ci` 済みの作業ツリーでしか通らず、しかも読む先は npm が配る
    /// **ビルド成果物**なので、tsshogi がバンドラを変えて1行にまとめただけで
    /// **obs-shogi と無関係な理由で Rust のテストが赤くなる**。
    ///
    /// fixture が古くなっていないかを見るのは TS 側
    /// （`src/__tests__/tsshogiCsaPatterns.test.ts`）。tsshogi を上げるのは
    /// あちらの仕事なので、ずれたときに落ちるのもあちら。
    /// **正しい持ち主が落ちる**ようにしてある。
    fn viewer_line_patterns() -> Vec<regex::Regex> {
        #[derive(serde::Deserialize)]
        struct Fixture {
            patterns: Vec<String>,
        }

        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests/fixtures/tsshogi_csa_patterns.json");
        let raw = fs::read_to_string(&path).unwrap_or_else(|e| {
            panic!("行パターンの fixture を読めない（{}）: {e}", path.display())
        });
        let fixture: Fixture = serde_json::from_str(&raw)
            .unwrap_or_else(|e| panic!("行パターンの fixture が読めない形になっている: {e}"));

        assert!(
            fixture.patterns.len() > 8,
            "fixture のパターンが {} 個しかない。作り直すこと",
            fixture.patterns.len()
        );

        fixture
            .patterns
            .iter()
            .map(|body| {
                regex::Regex::new(body).unwrap_or_else(|e| {
                    panic!("fixture のパターンを Rust の regex にできない: /{body}/: {e}")
                })
            })
            .collect()
    }

    /// 画面の検査は、画面の行パターンと同じ判定をする。
    ///
    /// [`viewer_refuses`] は、クレートは読むが画面（`tsshogi`）は断る文
    /// （手番・`PI`・盤面の段）を断る。判定が画面とずれると、
    /// 検索に出るのに開けない棋譜か、開けるのに読めませんと言われる棋譜ができる。
    /// 画面の判定は fixture に写したパターンで取る（[`viewer_line_patterns`]）。
    ///
    /// 題材は**すべて合成**。
    #[test]
    fn the_viewer_check_agrees_with_the_viewers_patterns() {
        let patterns = viewer_line_patterns();
        let accepted = |line: &str| patterns.iter().any(|re| re.is_match(line));

        let rank = "P1 *  *  *  *  * -OU *  *  * ";
        let bases = [
            "PI",
            "PI82HI22KA",
            "+",
            "-",
            rank,
            "P1 * * * * * -OU * * *",
            "P1 *  *  *  *  *  *  *",
            "P1-KY-KE-GI-KI-OU-KI-GI-KE-KY",
        ];
        /// 綴りの揺れ1つ。名前と、健全な行を揺らす手続き
        type Wobble = (&'static str, fn(&str) -> String);
        let wobbles: [Wobble; 5] = [
            ("そのまま", |s: &str| s.to_owned()),
            ("末尾に空白", |s: &str| format!("{s} ")),
            ("末尾に空白2つ", |s: &str| format!("{s}  ")),
            ("末尾にタブ", |s: &str| format!("{s}\t")),
            ("末尾の空白を削る", |s: &str| {
                s.trim_end_matches(' ').to_owned()
            }),
        ];

        for base in bases {
            for (wobble, apply) in wobbles {
                let line = apply(base);
                // 画面はファイル末尾の空白を落としてから読むので、行が最後に来ると
                // 末尾の空白の揺れが届かない。コメント行を続けて途中の行にする
                let file = format!("{line}\n'");
                assert_eq!(
                    viewer_refuses(file.as_bytes()).is_some(),
                    !accepted(&line),
                    "画面と判定が食い違う（{wobble}）: {line:?}"
                );
            }
        }
    }

    /// 読めなかったと言うときは、**何を失ったかも言う**。
    ///
    /// 理由だけを出すと「読めない行が1つある」と受け取られる。実際にはその
    /// ファイルの局面が1件も索引に入らないので、あとで検索して出てこなくても
    /// 利用者はそれを「その局面は指されていない」と読む。
    ///
    /// **上限（[`SCREEN_MESSAGE_LIMIT`]）の外で足していることを見る。** 中に入れると
    /// クレートの文言が長いときに刈られて消える。題材はクレートが長い引用を
    /// 返すように、読めない行を上限より長くしてある。
    #[test]
    fn an_unreadable_file_is_told_what_it_costs() {
        let dir = temp_dir("csa-cost");

        for (name, capped_case, kind, ext, body, guidance) in [
            (
                "短い理由",
                false,
                KifuKind::Csa,
                "csa",
                "V2.2\nPI\n+ \n+7776FU\n%TORYO\n".to_owned(),
                "V2.2 のヘッダと手番行",
            ),
            // KIF は読めなかった行を文言に引用するので、行を長くすると上限に当たる
            (
                "上限を超える理由",
                true,
                KifuKind::Kif,
                "kif",
                format!(
                    "手合割：平手\n1 ５五歩(56){}\n",
                    "ん".repeat(SCREEN_MESSAGE_LIMIT * 2)
                ),
                "その行を直すか",
            ),
            // **JKF は案内の位置が問われる。** `serde_json` は読めなかった値を
            // 丸ごと引用するので、案内を引用の後ろに置くと刈られて消える
            (
                "上限を超える JKF",
                true,
                KifuKind::Jkf,
                "jkf",
                format!(
                    "{{\"header\":{{}},\"moves\":\"{}\"}}",
                    "7g7f ".repeat(SCREEN_MESSAGE_LIMIT)
                ),
                "元のアプリで書き出し直してください",
            ),
        ] {
            let path = dir.join(format!("{name}.{ext}"));
            fs::write(&path, &body).expect("書き出し");

            let Err(KifuReadError::ParseFailed(message)) = read_path_inner(&path, kind) else {
                panic!("{name}: 読めないはずの題材が読めた");
            };
            // **ここは組んだ直後の値。** 画面まで届くかは `file_build` 側で見る
            let message = message.to_string();
            assert!(
                message.ends_with("このファイルの局面は検索に出ません"),
                "{name}: 失うものを言っていない: {message}"
            );
            // **案内は引用より前に置く。** 後ろに置くと、引用が長いマッチアームで刈られて消える。
            // 末尾の一文は上限の外なので残ってしまい、これが無いと気付けない
            assert!(
                message.contains(guidance),
                "{name}: 案内が刈られて消えた: {message}"
            );
            if capped_case {
                // **題材が実際に刈られたことを見る。** 刈られた本文（上限ちょうど）に
                // 一文が乗るので、全体は必ず上限を超える。上限に届かない題材に
                // すり替わると、上の2つの assert が何も見ていないことに気付けない
                assert!(
                    message.chars().count() > SCREEN_MESSAGE_LIMIT,
                    "{name}: 一文が上限の内側で刈られている: {}文字",
                    message.chars().count()
                );
            }
        }

        fs::remove_dir_all(&dir).ok();
    }

    /// 画面が捨てる所の形は、検査でも見ない。
    ///
    /// 画面はファイル全体を `trim` し、`/` だけの行から後ろを捨ててから読む。
    /// 末尾の手番行の空白や、2局目の崩れた行で断ると、**開ける棋譜を索引から落とす**。
    /// 捨てる範囲が広すぎないこと（1局目の崩れた行と、`/` で始まるだけの行）も見る。
    ///
    /// 題材は**すべて合成**。
    #[test]
    fn the_viewer_check_skips_what_the_viewer_drops() {
        for (name, text) in [
            ("手の無い棋譜が手番行の空白で終わる", "V2.2\nPI\n+ "),
            ("同じく改行で終わる", "V2.2\nPI\n+ \r\n"),
            ("BOM の後ろ", "\u{feff}V2.2\nPI\n+ \n"),
            ("2局目の手番行", "V2.2\nPI\n+\n/\nV2.2\nPI\n+ \n"),
            ("CRLF の2局目", "V2.2\r\nPI\r\n+\r\n/\r\nPI \r\n"),
            (
                "`/` で区切らずに続けた2局目の見出し",
                "V2.2\nPI\n+\n+7776FU\n%TORYO\nV2.2\nPI \n+ \n+2726FU\n%TORYO\n",
            ),
            ("`$` の行の値の中のカンマ", "$EVENT:A,PI \nPI\n+\n+7776FU\n"),
            ("名前の行の値の中のカンマ", "N+a,+ \nPI\n+\n+7776FU\n"),
        ] {
            assert!(
                viewer_refuses(text.as_bytes()).is_none(),
                "{name}: 画面が読まない所で断った: {text:?}"
            );
        }

        for (name, text) in [
            ("1局目の手番行", "V2.2\nPI\n+ \n+7776FU\n/\nV2.2\nPI\n+\n"),
            (
                "`/` で始まるだけの行は区切りでない",
                "V2.2\n/x\nPI\n+ \n+7776FU\n",
            ),
            ("段の空きの直後に駒", "P2 *-HI *  *  *  *  * -KA * "),
            (
                "手番の前の文はカンマの後ろでも見る",
                "V2.2\nPI,+ \n+7776FU\n",
            ),
        ] {
            assert!(
                viewer_refuses(text.as_bytes()).is_some(),
                "{name}: 画面が断る形を通した: {text:?}"
            );
        }
    }

    /// 画面で開けない形は索引でも断り、開ける形は索引でも読む。
    ///
    /// クレートは CSA の仕様に沿って読み、文の後ろの空白を読み飛ばす。画面の
    /// `tsshogi` は手番行と `PI` の末尾の空白を受けず、盤面の段は
    /// 升9つちょうどで、3文字ずつ切って駒名になる形しか受けない。
    /// その差は [`viewer_refuses`] が先に断る。
    ///
    /// 逆に、画面が読まない所は調べない。`/` の行から後ろ（2局目以降）と
    /// ファイル末尾の空白は、画面が捨ててから読む。
    ///
    /// カンマは `tsshogi` も文の区切りとして受けるので、盤面をカンマで繋いだ形は
    /// 両方で読める。
    ///
    /// 題材は**すべて合成**。
    #[test]
    fn what_the_viewer_refuses_the_index_refuses() {
        let dir = temp_dir("csa-viewer-bound");
        let whole = "V2.2\nN+山田\nPI\n+\n+7776FU\n-3334FU\n%TORYO\n";

        let board_csa = format!("V2.2\n{BOARD_ONLY_CSA}\n+\n+5958OU\n%TORYO\n");
        let first_rank = BOARD_ONLY_CSA.split('\n').next().expect("1段目");

        // tsshogi も断る（か、黙って違うものを描く）形。**索引でも断つ**
        for (name, body) in [
            ("手番行の末尾に空白", whole.replace("\n+\n", "\n+ \n")),
            ("PI の末尾に空白", whole.replace("PI\n", "PI \n")),
            (
                "段の末尾に空白が1つ余る",
                board_csa.replace(first_rank, &format!("{first_rank} ")),
            ),
            (
                "段が7升で切れている",
                board_csa.replace(first_rank, "P1 *  *  *  *  *  *  *"),
            ),
            (
                // 行パターンには合うが、画面は ` *-`・`HI ` と切って駒名にならない
                "空きの升の直後に空白なしで駒",
                board_csa.replace(
                    "P2 *  *  *  *  *  *  *  *  * ",
                    "P2 *-HI *  *  *  *  * -KA * ",
                ),
            ),
        ] {
            let path = dir.join(format!("{name}.csa").replace('/', "_"));
            fs::write(&path, &body).expect("書き出し");

            let read = read_path_inner(&path, KifuKind::Csa);
            assert!(
                matches!(read, Err(KifuReadError::ParseFailed(_))),
                "{name}: 画面で開けない形を索引に入れた"
            );
        }

        // tsshogi が受ける形。**索引でも読める**
        let mut board_trimmed = String::new();
        for line in BOARD_ONLY_CSA.split('\n') {
            board_trimmed.push_str(line.trim_end());
            board_trimmed.push('\n');
        }
        for (name, body) in [
            (
                "駒別の持駒行の末尾に空白",
                "V2.2\nPI\nP+00FU\nP-00KY\n+\n+7776FU\n%TORYO\n".replace("P+00FU\n", "P+00FU \n"),
            ),
            (
                "盤面の段の最後の空升の空白が消えている",
                format!("V2.2\n{}+\n+5958OU\n%TORYO\n", board_trimmed),
            ),
            (
                // 画面は `/` の行から後ろを捨てるので、2局目の手番行の空白は見ない
                "2局目の手番行の末尾に空白",
                format!("{whole}/\nV2.2\nPI\n+ \n+2726FU\n%TORYO\n"),
            ),
            ("ファイル末尾に空白行", format!("{whole} \n\t\n")),
            (
                "盤面をカンマで繋いだ",
                format!(
                    "V2.2\n{}\n+\n+5958OU\n-4142OU\n%TORYO\n",
                    BOARD_ONLY_CSA.replace('\n', ",")
                ),
            ),
        ] {
            let path = dir.join(format!("{name}.csa").replace('/', "_"));
            fs::write(&path, &body).expect("書き出し");

            let (record, warns) = read_indexable(&path, KifuKind::Csa)
                .unwrap_or_else(|e| panic!("{name}: 画面で開ける形を索引が断った: {e}"));
            assert!(
                moves_len(&record) >= 2,
                "{name}: 手が読めていない: {}",
                moves_len(&record)
            );
            assert!(warns.is_empty(), "{name}: 直しようの無い警告: {warns:?}");
        }

        fs::remove_dir_all(&dir).ok();
    }

    /// 画面が読む綴りは索引でも読み、読めない行は行を名指しして断る。
    ///
    /// 画面（`tsshogi`）は、指し手の後ろの空白・タブ、アポストロフィだけの行、
    /// 最後の行の改行なしを気にせず読む。索引側（クレート）も同じく読む。
    ///
    /// 棋譜の形をしていない行が指し手の間に混ざると、クレートは KIF と同じく
    /// その行を名指しして断る。途中までの記録を `Ok` にはしない。
    ///
    /// 題材は**すべて合成**。
    #[test]
    fn csa_spelling_the_viewer_reads_is_read_and_an_unplayable_move_is_named() {
        let dir = temp_dir("csa-spelling");
        let whole = "V2.2\nN+山田\nPI\n+\n+7776FU\n-3334FU\n%TORYO\n";
        // アプリが対局者名なしで書き出す形（保存の書き手は空のヘッダを書かない）
        let headerless = "V2.2\nPI\n+\n+7776FU\n-3334FU\n%TORYO\n";

        /// 健全な CSA の綴りを揺らす
        type Wobble = (&'static str, &'static dyn Fn(&str) -> String);
        let readable: [Wobble; 5] = [
            ("1手目の末尾に空白", &|s: &str| {
                s.replace("+7776FU\n", "+7776FU \n")
            }),
            ("2手目の末尾に空白", &|s: &str| {
                s.replace("-3334FU\n", "-3334FU \n")
            }),
            ("手のあとにタブ", &|s: &str| {
                s.replace("+7776FU\n", "+7776FU\t\n")
            }),
            ("アポストロフィだけの行", &|s: &str| {
                s.replace("-3334FU\n", "'\n-3334FU\n")
            }),
            ("最後の行の改行なし", &|s: &str| {
                s.trim_end().to_owned()
            }),
        ];

        for (base_name, base) in [("ヘッダあり", whole), ("ヘッダなし", headerless)] {
            for (wobble, apply) in
                std::iter::once::<Wobble>(("そのまま", &|s: &str| s.to_owned())).chain(readable)
            {
                let name = format!("{base_name}/{wobble}");
                let path = dir.join(format!("{name}.csa").replace('/', "_"));
                fs::write(&path, apply(base)).expect("書き出し");

                let (record, warns) = read_indexable(&path, KifuKind::Csa)
                    .unwrap_or_else(|e| panic!("{name}: 画面が読む綴りを断った: {e}"));
                assert_eq!(moves_len(&record), 4, "{name}: 全部読めていない");
                assert!(warns.is_empty(), "{name}: 直しようの無い警告: {warns:?}");
            }

            // CSA の文でない行は飛ばして読む（`docs/MIGRATION.md` の受け入れる違い K8）
            let path = dir.join(format!("skipped-{base_name}.csa"));
            let body = base.replace("-3334FU\n", "ZZZZ これは棋譜の行ではない\n-3334FU\n");
            fs::write(&path, &body).expect("書き出し");
            let (record, _) = read_indexable(&path, KifuKind::Csa)
                .unwrap_or_else(|e| panic!("{base_name}: 飛ばせる行で記録を断った: {e}"));
            assert_eq!(
                moves_len(&record),
                4,
                "{base_name}: 飛ばした行の後ろを落とした"
            );

            // 指せない手（5五に後手の駒は無い）は、その行を名指しして断る
            let path = dir.join(format!("broken-{base_name}.csa"));
            let body = base.replace("-3334FU\n", "-5554FU\n");
            fs::write(&path, &body).expect("書き出し");
            let Err(KifuReadError::ParseFailed(message)) = read_path_inner(&path, KifuKind::Csa)
            else {
                panic!("{base_name}: 指せない手のある記録を通した");
            };
            assert!(
                message.to_string().contains("5554"),
                "{base_name}: 読めなかった行を名指ししていない: {message}"
            );
        }

        fs::remove_dir_all(&dir).ok();
    }

    /// 終局の後ろに続くものは、記録を断る理由にならない。
    ///
    /// 2局を1ファイルに置く形（`/` の有無を問わない）と、感想戦の書き起こしを
    /// 終局の後ろに置く形が実際にある。クレートは終局（`%`）の後ろの、CSA の文
    /// として読めない行で記録を終える（クレートの判断 D36）。終局の後ろの
    /// 指し手の形の行は、中断と再開でありうるので読む。
    ///
    /// 題材は**すべて合成**。
    #[test]
    fn a_csa_that_reached_its_end_gets_no_warning() {
        let dir = temp_dir("csa-not-cut");
        let whole = "V2.2\nN+山田\nPI\n+\n+7776FU\n-3334FU\n+2726FU\n-8384FU\n%TORYO\n";
        let timed_out = "V2.2\nN+山田\nPI\n+\n+7776FU\n%TIME_UP\n";

        let cases: [(&str, String); 5] = [
            ("2局を連結", format!("{whole}{whole}")),
            ("2局を区切りで分ける", format!("{whole}/\n{whole}")),
            (
                "終局の後ろに解説行",
                format!("{whole}-3122GI が敗着だった\n"),
            ),
            ("終局の後ろに指し手の形の行", format!("{whole}-3122GI\n")),
            (
                "special にしない終局のあとに2局目",
                format!("{timed_out}{whole}"),
            ),
        ];

        for (name, body) in cases {
            let path = dir.join(format!("{name}.csa"));
            fs::write(&path, &body).expect("書き出し");

            let (record, warns) = read_indexable(&path, KifuKind::Csa)
                .unwrap_or_else(|e| panic!("{name}: 読めている CSA を断った: {e}"));
            assert!(moves_len(&record) > 1, "{name}: 指し手が1つも入っていない");
            assert!(warns.is_empty(), "{name}: 余計な警告が出た: {warns:?}");
        }

        fs::remove_dir_all(&dir).ok();
    }

    /// 棋譜として読めなかった理由も、4形式とも利用者の言葉で出す。
    ///
    /// **ファイルを開けない経路とは別。** こちらはファイルが開けたあと、
    /// 中身が棋譜でなかったときの話。案内を付けないと、`describe` を通らない
    /// JKF はクレートの英語がそのまま画面に出る。
    /// `KifuReadError::ParseFailed` の doc が定めた「次に何をすればよいか」を、
    /// **`describe` を通る形式だけが満たしている**状態になりやすい。
    #[test]
    fn why_a_file_is_not_a_kifu_is_said_in_every_format() {
        let dir = temp_dir("not-a-kifu");

        // (拡張子, 中身, 文言に必ず含まれるもの)
        // **クレートが読めた経路だけでは `describe` の総当たり側のマッチアームを通らない。**
        // Shift_JIS / UTF-8 の壊れた棋譜はクレートが `ParseError::Kif` を返すので
        // `unreadable_record` が案内を付けるが、EUC-JP / BOM 無しの UTF-16 /
        // ISO-2022-JP は総当たりが読んだ側に落ちる。そちらにも案内が要る
        // 移動元に駒の無い手。語彙に無い語（`ZZZZ`）は名前だけの特殊な手として読まれ、断られない
        let broken_move = "先手：山田\n後手：田中\n手合割：平手\n\
                           手数----指手---------消費時間--\n   1 ５五歩(56)\n";
        let cases: [(&str, KifuKind, Vec<u8>, &str); 6] = [
            (
                "csa",
                KifuKind::Csa,
                b"this is not a csa file\n".to_vec(),
                "CSA として読めません",
            ),
            (
                "jkf",
                KifuKind::Jkf,
                br#"{"header":"#.to_vec(),
                "JKF（JSON）として壊れています",
            ),
            (
                "kif",
                KifuKind::Kif,
                b"%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\n".to_vec(),
                "棋譜として読めない行があります",
            ),
            (
                "ki2",
                KifuKind::Ki2,
                b"%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\n".to_vec(),
                "棋譜として読めない行があります",
            ),
            // クレートが試さない文字コード。総当たりが読んだ側に落ちる
            (
                "kif",
                KifuKind::Kif,
                EUC_JP.encode(broken_move).0.into_owned(),
                "棋譜として読めない行があります",
            ),
            (
                "kif",
                KifuKind::Kif,
                UTF_16LE.encode(broken_move).0.into_owned(),
                "棋譜として読めない行があります",
            ),
        ];

        for (i, (ext, kind, body, must_say)) in cases.into_iter().enumerate() {
            let path = dir.join(format!("case{i}.{ext}"));
            fs::write(&path, &body).expect("書き出し");
            let err = read_path_to_record(&path, kind)
                .err()
                .unwrap_or_else(|| panic!("case{i}: 読めてしまった"));
            let message = err.to_string();
            assert!(
                message.contains(must_say),
                "case{i}: 「{must_say}」を言っていない: {message}"
            );
        }

        fs::remove_dir_all(&dir).ok();
    }

    /// 手合割つきの棋譜が読める。
    ///
    /// 手合割の盤面はクレートの表（[src/handicap.rs](https://github.com/Rioh1118/shogi-kifu-converter-obsshogi/blob/v0.6.1/src/handicap.rs)）が `Preset`
    /// （[src/record.rs](https://github.com/Rioh1118/shogi-kifu-converter-obsshogi/blob/v0.6.1/src/record.rs)）ごとに持つ。表に無い名前は
    /// **平手として素通しされ**（`Preset` の enum に無い名前は値にならない）、
    /// 上手の初手が指せずに `ParseError::Normalize(MakeMoveFailed)` で落ちる。
    /// **不正な手を記録した棋譜と見分けが付かない**ので、全種が読めることを
    /// ここで固定する。
    #[test]
    fn every_handicap_is_readable() {
        let dir = temp_dir("handicap");

        for name in HANDICAPS {
            let path = dir.join(format!("{name}.kif"));
            fs::write(&path, one_move_kif(name)).expect("書き出し");

            let record = read_path_to_record(&path, KifuKind::Kif)
                .unwrap_or_else(|e| panic!("{name} が読めない: {e}"));
            assert_eq!(moves_len(&record), 2, "{name} の指し手数");
        }

        fs::remove_dir_all(&dir).ok();
    }
}
