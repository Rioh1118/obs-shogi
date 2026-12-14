//! 画面から届いた JKF を、棋譜ファイルの形式の本文にする。KIF・KI2・CSA を書くのは oxshogi の `export_kif`・`export_ki2`・`export_csa`。

use std::path::Path;

use oxshogi::{
    export_csa, export_jkf, export_ki2, export_kif, import_jkf, CsaExportOptions, InvalidJkfError,
    Jkf, Ki2ExportOptions, KifExportOptions, Record,
};

use ::fs::path::lowercase_extension;

/// 棋譜ファイルの形式。保存の要求の名前からは [`Self::from_name`]、パスの拡張子からは [`Self::of_path`] で引く。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum KifuFormat {
    Kif,
    Ki2,
    Csa,
    Jkf,
}

impl KifuFormat {
    /// 保存の要求の `format`（`kif` / `ki2` / `csa` / `jkf`）が指す形式。`json` も JKF。大文字も読む
    pub fn from_name(name: &str) -> Option<Self> {
        match name.to_lowercase().as_str() {
            "kif" => Some(Self::Kif),
            "ki2" => Some(Self::Ki2),
            "csa" => Some(Self::Csa),
            "jkf" | "json" => Some(Self::Jkf),
            _ => None,
        }
    }

    /// `path` の拡張子が指す形式。大文字も読む。[`Self::from_name`] と違い、`.json` は JKF にしない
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

/// 本文にできなかった理由。
#[derive(Debug, thiserror::Error)]
pub enum ExportError {
    /// oxshogi の JKF の読み手が木を組めなかった（知らない手合割、駒の無い升から動かす手など）
    #[error("{0}")]
    Record(#[from] InvalidJkfError),
    /// 手合割が `OTHER` なのに盤が無い。oxshogi は駒の無い盤で読むが、開き直すと別の局面になるので書かない
    #[error("initial: preset OTHER has no board")]
    NoBoard,
    /// JKF を JSON にできなかった
    #[error("{0}")]
    Json(#[from] serde_json::Error),
}

/// `jkf` を `format` の形式の本文にする。
///
/// **JKF は受けたまま書く。** KIF・KI2・CSA は oxshogi が木を組んでから書くので、手番・駒・`same`・`relative` は
/// 局面から作り直される。局面から作り直したいときは [`normalized`] を先に通す。
pub fn export_kifu(jkf: &Jkf, format: KifuFormat) -> Result<String, ExportError> {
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

/// 局面図の後手の持ち駒から手番までの行の数
const BOARD_LINES: usize = 15;

/// 持ち駒の行に並べる駒の順。converter の順で、oxshogi は逆の歩から書く
const CONVERTER_HAND_ORDER: [char; 7] = ['飛', '角', '金', '銀', '桂', '香', '歩'];

/// KIF・KI2 の局面図を、converter で書いていたときと同じ行にする。
///
/// oxshogi は局面図の前に `手合割：その他` を書かず、持ち駒を歩から並べ、先手番でも `先手番` の行を書く。
/// どれも開き直した局面は同じだが、`docs/MIGRATION.md` の受け入れる違いの一覧に無いので、converter の行に戻す。
/// 一覧に足すと決まったら、この関数を外す
fn with_converter_board_lines(text: &str) -> String {
    let mut lines: Vec<String> = text.split('\n').map(str::to_owned).collect();
    // 局面図は見出しの直後、指し手の前にある。指し手の後ろの行は見ない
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

/// `先手の持駒：歩　角　` の駒を [`CONVERTER_HAND_ORDER`] の順に並べ直す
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

/// 本譜のコメントを `\n`・`\r` で行に割り、空の行を落とした `jkf`。
///
/// oxshogi の CSA の書き手は `\n` でだけ行を割り、空の行も `'*` と書く。画面（tsshogi）は `\r` でも行を割り、
/// `'*` だけの行を読まないので、そのまま書くと `\r` の後ろが手のコメントでない行になる。converter で書いていたときと
/// 同じ行を書くよう、ここで揃える。CSA は変化を書かないので本譜だけを直す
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

/// `jkf` を oxshogi の木に読んで JKF に書き直す。手番・駒・取る駒・`same`・`relative`・消費時間の合計が局面から埋まる。
///
/// 書き直すとコメントの末尾の空白が落ちる。
pub fn normalized(jkf: &Jkf) -> Result<Jkf, InvalidJkfError> {
    Ok(export_jkf(&import_jkf(jkf)?))
}
