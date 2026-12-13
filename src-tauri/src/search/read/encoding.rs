//! どの文字コードなら読めるかを決め、決められなければ根拠を残す。

use std::fs;
use std::path::Path;

use encoding_rs::{Encoding, EUC_JP, ISO_2022_JP, SHIFT_JIS, UTF_16BE, UTF_16LE, UTF_8};
use oxshogi::{
    decode_record_bytes, detect_declared_encoding, ImportedRecord, Record, TextEncoding,
};

use crate::search::message::for_screen;
use crate::search::read::diagnosis::{cannot_open, parse_failed, unreadable_record, RecordError};
use crate::search::read::kifu_reader::{moves_played, recognised};
use crate::search::read::outcome::KifuReadError;

/// バイト列を文字列にして読み、だめなら他の文字コードで読み直す。
///
/// 1. oxshogi の `decode_record_bytes` で文字列にして読む。BOM、ISO-2022-JP のエスケープ、
///    候補の6つ（[`TextEncoding::CANDIDATES`]）の順に、**誤り無く復号できた最初のもの**。
///    画面に開くとき（`workspace::record` の `read_text_portable`）と同じ文字列になる
/// 2. 読めなければ、候補の6つを順に、誤りを含んでも復号して読む（[`try_other_encodings`]）。
///    **1バイト壊れただけの棋譜**は 1 で捨てられ、ここで読む
///
/// どの段も、読み手が読めない行を飛ばして何も読めなかったときは読めなかったことにする（[`recognised`]）。
/// oxshogi の読み手は読めない行を飛ばして `Ok` を返す（`skipped_lines`）ので、誤った文字コードで復号した
/// 文字列も `Ok` になる。何か読めていれば、行を飛ばしていても受ける（`docs/MIGRATION.md` の受け入れる違い K8）。
/// 化けた手の行は名前だけの特殊な手になり、`says_nothing` はそれを数えない。ただし化けずに残った
/// ASCII の見出しやコメントがあると通るので、化けた読みどうしは指し手の数で比べる（[`try_other_encodings`]）。
pub(crate) fn read_portable<Parse>(bytes: &[u8], mut parse: Parse) -> Result<Record, KifuReadError>
where
    Parse: FnMut(&str) -> Result<ImportedRecord, RecordError>,
{
    let first = match decode_record_bytes(bytes).map(|decoded| parse(&decoded.text)) {
        Some(read) => match read.and_then(recognised) {
            Ok(record) => return Ok(record),
            Err(e) => e,
        },
        None => RecordError::Undecodable,
    };
    let evidence = Evidence::of(bytes);
    let by_fallback = match try_other_encodings(bytes, &evidence, &mut parse) {
        Ok(record) => return Ok(record),
        Err(by_fallback) => by_fallback,
    };
    // 最終手段。誤りを落として読み進める
    // 誤りを落としても読めない。誤りを落とした復号は理由の候補にしない
    // （指す位置が元のファイルの位置と合わない）
    Err(parse_failed(describe(first, &evidence, by_fallback)))
}

/// ファイルを丸ごと読む。開けなければ、開けなかった理由の警告にする
pub(crate) fn read_bytes(path: &Path) -> Result<Vec<u8>, KifuReadError> {
    fs::read(path).map_err(cannot_open)
}

/// `TextEncoding` の復号器。`TextEncoding` は名前しか出さないので、ここで写す
pub(crate) fn encoding_of(encoding: TextEncoding) -> &'static Encoding {
    match encoding {
        TextEncoding::Utf8 => UTF_8,
        TextEncoding::EucJp => EUC_JP,
        TextEncoding::ShiftJis => SHIFT_JIS,
        TextEncoding::Iso2022Jp => ISO_2022_JP,
        TextEncoding::Utf16Le => UTF_16LE,
        TextEncoding::Utf16Be => UTF_16BE,
    }
}

/// バイト列から一度だけ読み取る手掛かり。
///
/// `declared` は `bytes` から導ける値なので、別々に持ち回ると
/// **食い違った組を作れてしまう**（`detect_declared_encoding` が返さない
/// `Some(EucJp)` を渡す、など）。1箇所で作って持ち回る。
pub(crate) struct Evidence {
    /// バイト列が名乗っている文字コード
    declared: Option<TextEncoding>,
    /// 0x80 以上のバイトがあるか
    has_high_bytes: bool,
    /// 名乗った文字コードで復号したら化けたか。
    ///
    /// 化けるのは**ファイルが途中で切れている**か、別の文字コードが混ざっている兆候。
    /// 「その文字コードでは読めない」とは別の話で、利用者のすることも違う。
    declared_but_garbled: bool,
}

impl Evidence {
    pub(crate) fn of(bytes: &[u8]) -> Self {
        let declared = detect_declared_encoding(bytes);
        Self {
            declared,
            has_high_bytes: bytes.iter().any(|b| *b >= 0x80),
            declared_but_garbled: declared.is_some_and(|enc| encoding_of(enc).decode(bytes).2),
        }
    }
}

/// この文字コードで読めた理由を、利用者に**その名前で**出してよいか。
///
/// **復号で1文字でも化けたら名乗らない。** 化けたまま「〜としては読めた」と出すと、
/// 利用者は文字コードが合っていると思い込み、本当の原因（途中で切れている、
/// 別の文字コードが混ざっている）に辿り着けない。
///
/// 名乗り（BOM やエスケープ）があればその文字コードだけ。名乗りが無いときに名乗ってよいのは **EUC-JP だけ**で、
/// 消去法で決まる。
///
/// - UTF-16 は BOM が無ければ名前を出さない。BOM の無いバイト列でも
///   ほぼ必ず誤り無く復号できるので、`had_errors` では EUC-JP と区別が付かない
/// - ISO-2022-JP は必ずエスケープを持つので、名乗りが無いなら ISO-2022-JP ではない
/// - UTF-8 と Shift_JIS で誤り無く読めたなら、1 の `decode_record_bytes` が先に採っている
///   （EUC-JP より前の UTF-8 か、EUC-JP で化けた後の Shift_JIS）
///
/// ただし**名乗りが無いとき**は、8bit の文字が1つも無ければ EUC-JP の証拠でもない。
/// ASCII だけのファイル（`.kif` に改名した CSA、SFEN のメモ）は EUC-JP としても
/// 誤り無く復号できてしまうので、名乗らせない。
/// （名乗りがある側では見ない。ISO-2022-JP は 7bit なので、そこで弾くと必ず落ちる）
///
/// 名乗れなかった試行をどう扱うかは [`try_other_encodings`] が決める。
pub(crate) fn can_be_named(enc: TextEncoding, evidence: &Evidence, had_errors: bool) -> bool {
    if had_errors {
        return false;
    }
    match evidence.declared {
        Some(named) => named == enc,
        None => enc == TextEncoding::EucJp && evidence.has_high_bytes,
    }
}

/// 文字として読めたのに棋譜として読めなかった試行
pub(crate) struct Unparsable {
    /// どの文字コードで読めたか。**化けずに読めたが名乗れないときは `None`。**
    ///
    /// 名前を出せないことと、理由（何行目で止まったか）を出せないことは別。
    /// 名前が無くても行番号は利用者の役に立つ。
    pub(crate) encoding: Option<&'static str>,
    /// どこで止まったか
    pub(crate) error: RecordError,
}

/// 候補の6つの文字コードで decode → parse を試す。
///
/// 化けずに復号できて読めた最初の候補を採る。無ければ、化けて復号した読みのうち
/// **指し手を一番多く読めたもの**を採る（1バイト壊れただけの棋譜はここで読む）。
///
/// 読めなければ、**誤り無く復号できた試行**の理由を返す。名乗ってよい文字コード
/// （[`can_be_named`]）があればそれを優先し、無ければ名前を伏せて理由だけ返す。
/// 名乗れない候補が複数あるときは、**行数が一番多いもの**（[`line_count`]）。
///
/// 「どの文字コードでも読めなかった」と「4行目が棋譜として読めない」は
/// 利用者にとって別の話で、後者には直す手がある。
fn try_other_encodings<F>(
    bytes: &[u8],
    evidence: &Evidence,
    mut parse: F,
) -> Result<Record, Option<Unparsable>>
where
    F: FnMut(&str) -> Result<ImportedRecord, RecordError>,
{
    let mut named = None;
    // 名乗れない候補は**行数が一番多いもの**を採る。並び順で決めると、
    // バイト順を取り違えた UTF-16（1行にまとまる）が先にあるだけで勝ってしまう。
    // 同点の扱いは [`line_count`]
    let mut anonymous: Option<(usize, Unparsable)> = None;
    // 復号で化けた読みは、化けずに読めた候補が無いときだけ採り、**指し手を一番多く読めたもの**にする。
    // 読み手は化けた行を飛ばすので、Shift_JIS の棋譜を UTF-8 で化かして読んでも、
    // ASCII の見出しが残れば指し手0の記録として通ってしまう
    let mut garbled: Option<(usize, Record)> = None;

    for enc in TextEncoding::CANDIDATES {
        let (cow, _, had_errors) = encoding_of(enc).decode(bytes);
        let lines = line_count(&cow);
        let error = match parse(&cow).and_then(recognised) {
            Ok(record) if !had_errors => return Ok(record),
            Ok(record) => {
                let moves = moves_played(&record);
                if garbled.as_ref().is_none_or(|(best, _)| moves > *best) {
                    garbled = Some((moves, record));
                }
                continue;
            }
            Err(error) => error,
        };

        if can_be_named(enc, evidence, had_errors) {
            // `can_be_named` は1つのバイト列について高々1つの文字コードにしか
            // 真を返さない（名乗りがあればその1つ、無ければ EUC-JP だけ）ので、
            // ここが2度通ることはない
            named = Some(Unparsable {
                encoding: Some(enc.name()),
                error,
            });
        } else if !had_errors {
            // 名乗れないが文字にはできた。行番号だけでも利用者の役に立つ
            if anonymous.as_ref().is_none_or(|(best, _)| lines > *best) {
                anonymous = Some((
                    lines,
                    Unparsable {
                        encoding: None,
                        error,
                    },
                ));
            }
        }
    }

    match garbled {
        Some((_, record)) => Ok(record),
        None => Err(named.or_else(|| anonymous.map(|(_, u)| u))),
    }
}

/// 復号した結果が何行になったか。**候補どうしを比べるためだけに使う。**
///
/// バイト順を取り違えた UTF-16 を弾くのが目的。UTF-16 は LE と BE のどちらで
/// 読んでもほとんど誤りが出ないので `had_errors` では当てにできないが、取り違えると
/// 改行 `U+000A` が `U+0A00` になり、**行が1つにまとまる**。
/// 改行が1つでもある棋譜なら、正しい読み方のほうが行数が多い。
/// **1行しか無い棋譜では同数になる** — そのときは先に試したほうを採る。
///
/// **「改行があること」を通過条件にはしない。** 1行しかない KI2 は正当な入力で、
/// 候補が1つならそれを採る。落とすのは
/// 「他にもっと行数の多い読み方があるとき」だけ。
pub(crate) fn line_count(decoded: &str) -> usize {
    decoded.lines().count()
}

/// 読めなかった理由を利用者に出す文言にする。
///
/// 優先順は次のとおり。**上から順に、より確かなものを採る。**
///
/// 1. 名乗った文字コードで復号が化けた — バイト列そのものが欠けている兆候。
///    **最初の読み（`decode_record_bytes`）が文字にできていても、こちらを先に採る**（下）
/// 2. 総当たりが**名乗れる文字コード**で読んだ理由 — 何行目で止まったかを言う
/// 3. 最初の読みが文字にできていた — その理由をそのまま出す。ただし1行も読めなかったときは、
///    総当たりが指し手の行で止まった読み方を先に採る（名前は伏せる）
/// 4. 総当たりが名乗れない文字コードで読んだ理由 — 名前を伏せて行番号だけ出す
/// 5. どれでもない — 試した文字コードを並べる
///
/// 4 が 3 より後なのは、**どの文字コードでもたいてい誤り無く復号できてしまう**から。
/// Shift_JIS の棋譜は UTF-16 としても化けずに読めて、化けた1行目で止まる。
/// それを先に採ると、最初の読みが正しく指した行を押しのける。
///
/// 1 が 3 より先なのは、**ISO-2022-JP の本文がすべて 0x80 未満**だから。
/// 切れた ISO-2022-JP は UTF-8 として誤り無く復号できるので、3 を先に見ると
/// **化けた行を名指し**する。
///
/// # どのマッチアームも、案内を先・引用を後ろに置く
///
/// 戻り値は [`parse_failed`] がもう一度刈るので、引用の後ろに置いた案内は
/// 引用が長いマッチアームで丸ごと落ちる。根拠は [`unreadable_record`] の doc。
pub(crate) fn describe(
    first: RecordError,
    evidence: &Evidence,
    by_fallback: Option<Unparsable>,
) -> String {
    if let (Some(enc), true) = (evidence.declared, evidence.declared_but_garbled) {
        return format!(
            "{} として読めましたが、途中に読めないバイトがあります。\
             ファイルが途中で切れていないか確認してください",
            enc.name()
        );
    }

    if let Some(Unparsable {
        encoding: Some(name),
        error,
    }) = &by_fallback
    {
        // **最初の読みと同じ案内を付ける。** 付けないと、文字コードによって案内が出たり出なかったりする
        return format!(
            "{name} としては読めましたが、棋譜として読めない行があります。\
             その行を直すか、拡張子が中身と合っているか確認してください:\n{}",
            for_screen(error)
        );
    }

    match first {
        // 最初の読みも文字にできなかった。誤り無く復号できた試行があれば、
        // 名前は伏せて理由だけ使う
        RecordError::Undecodable => match by_fallback {
            Some(Unparsable { error, .. }) => {
                format!(
                    "文字コードは特定できませんが、棋譜として読めない行があります。\
                     その行を直すか、拡張子が中身と合っているか確認してください:\n{}",
                    for_screen(&error)
                )
            }
            None => {
                let tried: Vec<&str> = TextEncoding::CANDIDATES
                    .iter()
                    .map(|enc| enc.name())
                    .collect();
                format!(
                    "{} のどれでも文字として読めませんでした。棋譜ではないファイルに\
                         棋譜の拡張子が付いていないか確認してください（{}）",
                    tried.join(" / "),
                    for_screen(&first)
                )
            }
        },
        // 最初の読みは文字にできたが、1行も読めなかった。誤った文字コードで読んだ兆候なので、
        // 総当たりが**指し手の行で止まった**読み方があれば、名前は伏せてそちらの行を出す
        RecordError::NothingRecognised { .. } | RecordError::CsaNothingRecognised { .. } => {
            match by_fallback {
                Some(Unparsable { error, .. }) if error.names_a_broken_line() => format!(
                    "文字コードは特定できませんが、棋譜として読めない行があります。\
                 その行を直すか、拡張子が中身と合っているか確認してください:\n{}",
                    for_screen(&error)
                ),
                _ => unreadable_record(first),
            }
        }
        // 最初の読みが文字にできていた。**形式ごとの案内は `unreadable_record` が持つ**
        readable => unreadable_record(readable),
    }
}
