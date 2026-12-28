//! 棋譜（JKF）の、各形式の文字列への変換。oxshogi の出力と、このアプリが保存する形式の違いを隠蔽する。

use std::path::Path;

use oxshogi::{
    export_csa, export_jkf, export_ki2, export_kif, import_jkf, CsaExportOptions, InvalidJkfError,
    Jkf, Ki2ExportOptions, KifExportOptions, Record,
};

use ::fs::path::lowercase_extension;

/// 棋譜のファイルの形式。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum KifuFormat {
    Kif,
    Ki2,
    Csa,
    Jkf,
}

impl KifuFormat {
    /// 形式の名前（`kif`、`ki2`、`csa`、`jkf`、`json`）から、形式を返す。大文字と小文字を区別しない。
    pub fn from_name(name: &str) -> Option<Self> {
        match name.to_lowercase().as_str() {
            "kif" => Some(Self::Kif),
            "ki2" => Some(Self::Ki2),
            "csa" => Some(Self::Csa),
            "jkf" | "json" => Some(Self::Jkf),
            _ => None,
        }
    }

    /// `path` の拡張子から、形式を返す。大文字と小文字を区別しない。`from_name` と異なり、
    /// `json` の場合は `None` を返す。
    pub fn of_path(path: &Path) -> Option<Self> {
        match lowercase_extension(path).as_deref() {
            Some("kif") => Some(Self::Kif),
            Some("ki2") => Some(Self::Ki2),
            Some("csa") => Some(Self::Csa),
            Some("jkf") => Some(Self::Jkf),
            _ => None,
        }
    }
}

/// 棋譜を文字列に変換できない理由。
#[derive(Debug, thiserror::Error)]
pub enum ExportError {
    /// oxshogi が JKF を読み取れない。定義されていない手合割、駒がないマスから移動する指し手などが該当する
    #[error("{0}")]
    Record(#[from] InvalidJkfError),
    /// `preset` が `OTHER` で、`data` がない
    #[error("initial: preset OTHER has no board")]
    NoBoard,
    /// JKF を JSON に変換できない
    #[error("{0}")]
    Json(#[from] serde_json::Error),
}

/// `jkf` を `format` の形式の文字列に変換する。CSA の文字列は、本譜だけを含む。
///
/// `jkf` を正規化しない。JKF の形式の場合は、受け取った値をそのまま JSON に変換する。
/// 局面から計算する項目（`capture`、`same`、`relative` など）を設定する場合は、先に [`normalized`] を呼び出す。
pub fn export_kifu(jkf: &Jkf, format: KifuFormat) -> Result<String, ExportError> {
    // oxshogi の `import_jkf` は、`preset` が `OTHER` で `data` がない場合に、駒が1つもない局面として読み取る。
    let record = |jkf: &Jkf| -> Result<Record, ExportError> {
        if jkf
            .initial
            .as_ref()
            .is_some_and(|initial| initial.preset == "OTHER" && initial.data.is_none())
        {
            return Err(ExportError::NoBoard);
        }
        Ok(import_jkf(jkf)?)
    };
    Ok(match format {
        KifuFormat::Kif => {
            with_converter_board_lines(&export_kif(&record(jkf)?, &KifExportOptions::default()))
        }
        KifuFormat::Ki2 => {
            with_converter_board_lines(&export_ki2(&record(jkf)?, &Ki2ExportOptions::default()))
        }
        KifuFormat::Csa => export_csa(
            &record(&with_csa_comment_lines(jkf))?,
            &CsaExportOptions::default(),
        ),
        KifuFormat::Jkf => serde_json::to_string_pretty(jkf)?,
    })
}

const BOARD_LINES: usize = 15;

const CONVERTER_HAND_ORDER: [char; 7] = ['飛', '角', '金', '銀', '桂', '香', '歩'];

// oxshogi の `export_kif` と `export_ki2` は、局面図の前に `手合割：その他` の行を出力しない。
// 持ち駒を歩、香、桂、銀、金、角、飛の順に出力して、先手番の場合も `先手番` の行を出力する。
fn with_converter_board_lines(text: &str) -> String {
    let mut lines: Vec<String> = text.split('\n').map(str::to_owned).collect();
    let Some(start) = lines
        .iter()
        .take_while(|line| !line.starts_with("手数----") && !line.starts_with(['▲', '△']))
        .position(|line| line.starts_with("後手の持駒："))
    else {
        return text.to_owned();
    };
    if lines.len() < start + BOARD_LINES {
        return text.to_owned();
    }
    for hand in [start, start + BOARD_LINES - 2] {
        lines[hand] = in_converter_hand_order(&lines[hand]);
    }
    if lines[start + BOARD_LINES - 1] == "先手番" {
        lines.remove(start + BOARD_LINES - 1);
    }
    lines.insert(start, "手合割：その他".to_owned());
    lines.join("\n")
}

fn in_converter_hand_order(line: &str) -> String {
    let Some((label, held)) = line.split_once('：') else {
        return line.to_owned();
    };
    if held == "なし" {
        return line.to_owned();
    }
    let mut pieces: Vec<&str> = held
        .split('\u{3000}')
        .filter(|piece| !piece.is_empty())
        .collect();
    pieces.sort_by_key(|piece| {
        CONVERTER_HAND_ORDER
            .iter()
            .position(|kind| piece.starts_with(*kind))
    });
    let mut written = format!("{label}：");
    for piece in pieces {
        written.push_str(piece);
        written.push('\u{3000}');
    }
    written
}

// oxshogi の `export_csa` は、コメントを `\n` だけで行に分割して、空の行も `'*` として出力する。
fn with_csa_comment_lines(jkf: &Jkf) -> Jkf {
    let mut lined = jkf.clone();
    for comments in lined
        .moves
        .iter_mut()
        .filter_map(|entry| entry.comments.as_mut())
    {
        *comments = comments
            .iter()
            .flat_map(|comment| comment.split(['\n', '\r']))
            .filter(|line| !line.is_empty())
            .map(str::to_owned)
            .collect();
    }
    lined
}

/// 手番、駒、取った駒、`same`、`relative`、消費時間の合計を、局面と指し手から計算し直した JKF を返す。
///
/// コメントの末尾の空白と改行は失われる。
///
/// # エラー
///
/// oxshogi が JKF を読み取れない場合に返す。条件は [`ExportError::Record`] と同じである。
pub fn normalized(jkf: &Jkf) -> Result<Jkf, InvalidJkfError> {
    Ok(export_jkf(&import_jkf(jkf)?))
}
