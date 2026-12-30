//! 形式ごとの棋譜の読み取り。

use oxshogi::{import_csa, import_jkf, import_ki2, import_kif, ImportedRecord, Jkf, Record};

use crate::kifu::format::KifuFormat;
use crate::search::message::ScreenMessage;
use crate::search::read::content::says_nothing;
use crate::search::read::encoding::read_portable;
use crate::search::read::failure::{not_indexed, unreadable_record, RecordError};

/// `bytes` を、`format` の棋譜として読み取る。
///
/// # エラー
///
/// 棋譜として読み取れない場合に、画面に表示する文を返す。
pub(super) fn parse(format: KifuFormat, bytes: &[u8]) -> Result<Record, ScreenMessage> {
    match format {
        KifuFormat::Kif => read_portable(bytes, |text| {
            import_kif(text).map_err(RecordError::Kakinoki)
        }),
        KifuFormat::Ki2 => read_portable(bytes, |text| {
            import_ki2(text).map_err(RecordError::Kakinoki)
        }),
        KifuFormat::Csa => read_portable(bytes, parse_csa),
        KifuFormat::Jkf => parse_jkf(bytes).map_err(|e| not_indexed(unreadable_record(&e))),
    }
}

/// 終局の文より後の行で読み取りが失敗した場合は、その行より前だけを棋譜として返す。
fn parse_csa(text: &str) -> Result<ImportedRecord, RecordError> {
    let imported = match import_csa(text) {
        Err(e) if has_ended_before(text, e.line_number) => {
            let before: String = text.split_inclusive('\n').take(e.line_number - 1).collect();
            import_csa(&before)
        }
        read => read,
    }
    .map_err(RecordError::Csa)?;

    match imported.skipped_lines.first() {
        Some(first) if says_nothing(&imported.record) => Err(RecordError::CsaNothingRecognised {
            line_number: first.line_number,
            text: first.text.clone(),
        }),
        _ => Ok(imported),
    }
}

fn has_ended_before(text: &str, line_number: usize) -> bool {
    text.lines()
        .take(line_number.saturating_sub(1))
        .any(|line| line.trim_start().starts_with('%'))
}

fn parse_jkf(bytes: &[u8]) -> Result<Record, RecordError> {
    let bytes = bytes.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(bytes);
    let text = std::str::from_utf8(bytes).map_err(|_| RecordError::JkfNotUtf8)?;
    let jkf: Jkf = serde_json::from_str(text).map_err(RecordError::JkfJson)?;
    let has_no_board = jkf
        .initial
        .as_ref()
        .is_some_and(|initial| initial.preset == "OTHER" && initial.data.is_none());
    if has_no_board {
        return Err(RecordError::JkfNoBoard);
    }
    import_jkf(&jkf).map_err(RecordError::JkfRecord)
}
