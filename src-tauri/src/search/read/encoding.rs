//! 棋譜の文字コードの判定。複数の文字コードを順に試す方法と、失敗の理由の優先順位を隠蔽する。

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

/// 文字コードを判定して、棋譜を読み取る。`parse` は、文字コードごとに、複数回呼び出す場合がある。
///
/// 最初に oxshogi の `decode_record_bytes` の結果を使用する。棋譜を読み取れない場合は、
/// `TextEncoding::CANDIDATES` を順に試す。誤りなしでデコードして、棋譜として読み取れる文字コードがない
/// 場合は、読み取れない文字を置き換えた結果のうち、指し手の数が最も多い棋譜を返す。
///
/// # エラー
///
/// どの文字コードでも読み取れない場合に、画面に表示する文を返す。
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
    Err(parse_failed(describe(first, &evidence, by_fallback)))
}

/// ファイルの全体を読み取る。失敗した場合は、画面に表示する文を返す。
pub(crate) fn read_bytes(path: &Path) -> Result<Vec<u8>, KifuReadError> {
    fs::read(path).map_err(cannot_open)
}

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

/// 文字コードを推測するための、バイト列の特徴。
pub(crate) struct Evidence {
    declared: Option<TextEncoding>,
    has_high_bytes: bool,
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

/// 読み取れない理由の文に、文字コードの名前を含めてよい場合に `true` を返す。
///
/// 名前を含めるのは、`had_errors` が偽で、BOM またはエスケープシーケンスが `enc` を示す場合である。
/// どちらもない場合は、ASCII ではないバイトを含む EUC-JP だけを対象にする。UTF-16 は、ほとんどのバイト列を
/// 誤りなしでデコードできるので、BOM がない場合は対象にしない。
pub(crate) fn can_be_named(enc: TextEncoding, evidence: &Evidence, had_errors: bool) -> bool {
    if had_errors {
        return false;
    }
    match evidence.declared {
        Some(named) => named == enc,
        None => enc == TextEncoding::EucJp && evidence.has_high_bytes,
    }
}

/// デコードできたが、棋譜として読み取れなかった結果。
pub(crate) struct Unparsable {
    /// 文字コードの名前。特定できない場合は `None` である
    pub(crate) encoding: Option<&'static str>,
    pub(crate) error: RecordError,
}

fn try_other_encodings<F>(
    bytes: &[u8],
    evidence: &Evidence,
    mut parse: F,
) -> Result<Record, Option<Unparsable>>
where
    F: FnMut(&str) -> Result<ImportedRecord, RecordError>,
{
    let mut named = None;
    let mut anonymous: Option<(usize, Unparsable)> = None;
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
            named = Some(Unparsable {
                encoding: Some(enc.name()),
                error,
            });
        } else if !had_errors {
            // clippy の `collapsible_if` は、間にコメントがない場合に、2つの `if` の結合を要求する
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

pub(crate) fn line_count(decoded: &str) -> usize {
    decoded.lines().count()
}

/// 読み取れない理由の候補から、最も確実なものを選択して、画面に表示する文を返す。
///
/// 優先順位は、BOM またはエスケープシーケンスが示す文字コードのデコードの誤り、文字コードを特定できた
/// `by_fallback`、`first`、文字コードを特定できない `by_fallback` の順である。
/// `first` が、デコードの失敗である場合と、読み取れた行が1つもないことを示し、`by_fallback` が失敗した行を示す場合は、
/// `by_fallback` を `first` より優先する。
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
        return format!(
            "{name} としては読めましたが、棋譜として読めない行があります。\
             その行を直すか、拡張子が中身と合っているか確認してください:\n{}",
            for_screen(error)
        );
    }

    match first {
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
        readable => unreadable_record(readable),
    }
}
