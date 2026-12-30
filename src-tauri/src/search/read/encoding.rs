//! 棋譜の文字コードの判定。複数の文字コードを順に試す方法と、失敗の理由の優先順位を隠蔽する。

use encoding_rs::{Encoding, EUC_JP, ISO_2022_JP, SHIFT_JIS, UTF_16BE, UTF_16LE, UTF_8};
use oxshogi::{
    decode_record_bytes, detect_declared_encoding, ImportedRecord, Record, TextEncoding,
};

use crate::search::message::{for_screen, ScreenMessage};
use crate::search::read::content::{moves_played, says_nothing};
use crate::search::read::failure::{not_indexed, unreadable_record, RecordError};

/// 文字コードを判定して、棋譜を読み取る。`parse` は、文字コードごとに、複数回呼び出す場合がある。
///
/// 最初に oxshogi の `decode_record_bytes` の結果を使用する。棋譜を読み取れない場合は、
/// `TextEncoding::CANDIDATES` を順に試す。誤りなしでデコードして、棋譜として読み取れる文字コードがない
/// 場合は、読み取れない文字を置き換えた結果のうち、指し手の数が最も多い棋譜を返す。
///
/// # エラー
///
/// どの文字コードでも読み取れない場合に、画面に表示する文を返す。
pub(super) fn read_portable(
    bytes: &[u8],
    parse: impl Fn(&str) -> Result<ImportedRecord, RecordError>,
) -> Result<Record, ScreenMessage> {
    let parse = |text: &str| parse(text).and_then(recognised);

    let detected = decode_record_bytes(bytes)
        .ok_or(RecordError::Undecodable)
        .and_then(|decoded| parse(&decoded.text));
    let first = match detected {
        Ok(record) => return Ok(record),
        Err(e) => e,
    };

    let evidence = Evidence::of(bytes);
    try_every_encoding(bytes, &evidence, parse)
        .map_err(|by_fallback| not_indexed(describe(first, &evidence, by_fallback)))
}

/// 読み飛ばした行があり、追加する内容がない結果を、エラーに変換する。
///
/// oxshogi は、棋譜ではない文字列を、全部の行を読み飛ばした空の棋譜として返す場合がある。
/// 読み飛ばした行がない空の棋譜は、エラーにしない。
fn recognised(imported: ImportedRecord) -> Result<Record, RecordError> {
    match imported.skipped_lines.first() {
        Some(first) if says_nothing(&imported.record) => Err(RecordError::NothingRecognised {
            line_number: first.line_number,
            text: first.text.clone(),
        }),
        _ => Ok(imported.record),
    }
}

fn encoding_of(encoding: TextEncoding) -> &'static Encoding {
    match encoding {
        TextEncoding::Utf8 => UTF_8,
        TextEncoding::EucJp => EUC_JP,
        TextEncoding::ShiftJis => SHIFT_JIS,
        TextEncoding::Iso2022Jp => ISO_2022_JP,
        TextEncoding::Utf16Le => UTF_16LE,
        TextEncoding::Utf16Be => UTF_16BE,
    }
}

/// どれかの文字コードでデコードした内容が、空白、BOM、NUL だけの場合に `true` を返す。
pub(super) fn is_blank(bytes: &[u8]) -> bool {
    let blank = |text: &str| {
        text.chars()
            .all(|c| c.is_whitespace() || matches!(c, '\u{feff}' | '\0'))
    };
    blank(&String::from_utf8_lossy(bytes))
        || TextEncoding::CANDIDATES
            .iter()
            .map(|encoding| encoding_of(*encoding))
            .chain([SHIFT_JIS])
            .any(|encoding| blank(&encoding.decode(bytes).0))
}

/// 文字コードを推測するための、バイト列の特徴。
pub(super) struct Evidence {
    /// BOM またはエスケープシーケンスが示す文字コード
    declared: Option<TextEncoding>,
    has_high_bytes: bool,
    declared_but_garbled: bool,
}

impl Evidence {
    pub(super) fn of(bytes: &[u8]) -> Self {
        let declared = detect_declared_encoding(bytes);
        Self {
            declared,
            has_high_bytes: !bytes.is_ascii(),
            declared_but_garbled: declared.is_some_and(|enc| encoding_of(enc).decode(bytes).2),
        }
    }
}

/// 読み取れない理由の文に、文字コードの名前を含めてよい場合に `true` を返す。
///
/// 名前を含めるのは、`had_errors` が偽で、BOM またはエスケープシーケンスが `enc` を示す場合である。
/// どちらもない場合は、ASCII ではないバイトを含む EUC-JP だけを対象にする。UTF-16 は、ほとんどのバイト列を
/// 誤りなしでデコードできるので、BOM がない場合は対象にしない。
pub(super) fn can_be_named(enc: TextEncoding, evidence: &Evidence, had_errors: bool) -> bool {
    !had_errors
        && match evidence.declared {
            Some(declared) => declared == enc,
            None => enc == TextEncoding::EucJp && evidence.has_high_bytes,
        }
}

/// 誤りなしでデコードできたが、棋譜として読み取れなかった結果。
pub(super) struct Unparsable {
    /// 文字コードの名前。特定できない場合は `None` である
    pub(super) encoding: Option<&'static str>,
    pub(super) error: RecordError,
}

fn try_every_encoding(
    bytes: &[u8],
    evidence: &Evidence,
    parse: impl Fn(&str) -> Result<Record, RecordError>,
) -> Result<Record, Option<Unparsable>> {
    let mut garbled = Best::default();
    let mut named = None;
    let mut anonymous = Best::default();

    for enc in TextEncoding::CANDIDATES {
        let (text, _, had_errors) = encoding_of(enc).decode(bytes);
        match parse(&text) {
            Ok(record) if !had_errors => return Ok(record),
            Ok(record) => garbled.offer(moves_played(&record), record),
            Err(error) if can_be_named(enc, evidence, had_errors) => {
                named = Some(Unparsable {
                    encoding: Some(enc.name()),
                    error,
                });
            }
            Err(error) if !had_errors => anonymous.offer(
                text.lines().count(),
                Unparsable {
                    encoding: None,
                    error,
                },
            ),
            Err(_) => {}
        }
    }

    garbled
        .into_value()
        .ok_or_else(|| named.or(anonymous.into_value()))
}

/// 点数が最も大きい値。点数が等しい場合は、先に渡した値を保持する。
struct Best<T>(Option<(usize, T)>);

impl<T> Default for Best<T> {
    fn default() -> Self {
        Self(None)
    }
}

impl<T> Best<T> {
    fn offer(&mut self, score: usize, value: T) {
        if self.0.as_ref().is_none_or(|(best, _)| score > *best) {
            self.0 = Some((score, value));
        }
    }

    fn into_value(self) -> Option<T> {
        self.0.map(|(_, value)| value)
    }
}

/// 読み取れない理由の候補から、最も確実なものを選択して、画面に表示する文を返す。
///
/// 優先順位は、BOM またはエスケープシーケンスが示す文字コードのデコードの誤り、文字コードを特定できた
/// `by_fallback`、`first`、文字コードを特定できない `by_fallback` の順である。
/// `first` が、デコードの失敗である場合と、読み取れた行が1つもないことを示し、`by_fallback` が失敗した行を示す場合は、
/// `by_fallback` を `first` より優先する。
pub(super) fn describe(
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

    let Some(Unparsable { encoding, error }) = by_fallback else {
        return match first {
            RecordError::Undecodable => nothing_decodes(&first),
            _ => unreadable_record(&first),
        };
    };
    if let Some(name) = encoding {
        return format!(
            "{name} としては読めましたが、棋譜として読めない行があります。{}",
            fix_the_line(&error)
        );
    }
    let fallback_says_more = match first {
        RecordError::Undecodable => true,
        RecordError::NothingRecognised { .. } | RecordError::CsaNothingRecognised { .. } => {
            error.names_a_broken_line()
        }
        _ => false,
    };
    if fallback_says_more {
        format!(
            "文字コードは特定できませんが、棋譜として読めない行があります。{}",
            fix_the_line(&error)
        )
    } else {
        unreadable_record(&first)
    }
}

fn fix_the_line(error: &RecordError) -> String {
    format!(
        "その行を直すか、拡張子が中身と合っているか確認してください:\n{}",
        for_screen(error)
    )
}

fn nothing_decodes(error: &RecordError) -> String {
    let tried = TextEncoding::CANDIDATES.map(|enc| enc.name()).join(" / ");
    format!(
        "{tried} のどれでも文字として読めませんでした。棋譜ではないファイルに\
         棋譜の拡張子が付いていないか確認してください（{}）",
        for_screen(error)
    )
}
