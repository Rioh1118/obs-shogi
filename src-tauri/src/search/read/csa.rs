//! CSA の棋譜の読み取り。終局の文より後の行の扱いを隠蔽する。

use oxshogi::{import_csa, ImportedRecord, Record};

use crate::search::read::diagnosis::RecordError;
use crate::search::read::encoding::read_portable;
use crate::search::read::kifu_reader::says_nothing;
use crate::search::read::outcome::KifuReadError;

/// CSA の棋譜を読み取る。
///
/// 終局の文より後の行で読み取りが失敗した場合は、その行より前だけを棋譜として返す。
///
/// # エラー
///
/// 棋譜として読み取れない場合に返す。
pub(crate) fn parse_csa_portable(bytes: &[u8]) -> Result<Record, KifuReadError> {
    read_portable(bytes, |text| {
        let imported = read_up_to_the_first_error_after_the_end(text)?;
        match imported.skipped_lines.first() {
            Some(first) if says_nothing(&imported.record) => {
                Err(RecordError::CsaNothingRecognised {
                    line_number: first.line_number,
                    text: first.text.clone(),
                })
            }
            _ => Ok(imported),
        }
    })
}

fn read_up_to_the_first_error_after_the_end(text: &str) -> Result<ImportedRecord, RecordError> {
    match import_csa(text) {
        Err(error) if has_ended_before(text, error.line_number) => {
            let before: String = text
                .split_inclusive('\n')
                .take(error.line_number - 1)
                .collect();
            import_csa(&before).map_err(RecordError::Csa)
        }
        read => read.map_err(RecordError::Csa),
    }
}

fn has_ended_before(text: &str, line_number: usize) -> bool {
    text.lines()
        .take(line_number.saturating_sub(1))
        .any(|line| line.trim_start().starts_with('%'))
}
