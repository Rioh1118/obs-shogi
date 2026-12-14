//! 手元の棋譜のフォルダを全部、移行の前の書き手（converter）と oxshogi の書き手の両方で保存し直し、
//! 2つの本文の違いを**数だけ**出す（`docs/MIGRATION.md` の自動の比べの2）。
//!
//! 実行: `cd src-tauri && cargo run --example save_drift -- <棋譜のフォルダ>`
//!
//! **ファイル名と本文は出さない。** 利用者の手元の棋譜を扱うので、出すのは件数と、
//! 違いの種類ごとの件数だけ。
//!
//! 棋譜は converter で読み（移行の前の索引と同じ読み手）、読んだ JKF を2つの書き手で、元と同じ形式で書く。
//! 保存のコマンドが受けるのは画面（tsshogi）が組んだ JKF で、ここで渡す JKF とは欄の埋まり方が違いうる。
//! 値の空の見出しは、画面が開くときに捨てるので、ここでも捨ててから書く。
//! oxshogi で書いた本文は、oxshogi で読み直して別の棋譜にならないかと、converter（前の版）で読めるかも数える。
//! 違いの種類は行の単位で分ける（`DriftKind`）。

use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

use app_lib::kifu::export::{export_kifu, KifuFormat};
use app_lib::search::read::fs_scan::{scan_kifu_files, FileRecord, KifuKind, ScanOptions};
use shogi_kifu_converter_obsshogi::converter::{ToCsa, ToKi2, ToKif};
use shogi_kifu_converter_obsshogi::jkf::JsonKifuFormat;
use shogi_kifu_converter_obsshogi::parser::{
    parse_csa_str, parse_jkf_str, parse_ki2_str, parse_kif_str,
};

/// 元の本文と書いた本文の、行の違いの種類
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum DriftKind {
    /// 見出しの行（KIF・KI2 の先頭の `：` を含む行）の集まりは同じで、順だけが違う
    HeaderOrder,
    /// 見出しの行が増えたか減った
    HeaderLines,
    /// 同じ見出しの値が変わった
    HeaderValue,
    /// 変化のある手の行の後ろの `+` が付いたか消えた
    ForkMark,
    /// 空白の数か位置だけが違う
    Spacing,
    /// 手の行に、消費時間の欄（`( 0:00/00:00:00)`）が付いた
    MoveTimeAdded,
    /// 手の行から、消費時間の欄が消えた
    MoveTimeRemoved,
    /// 手の行の、消費時間の欄の1手の時間が違う
    MoveElapsed,
    /// 手の行の、消費時間の欄の合計だけが違う
    MoveTotal,
    /// 「まで…」で始まる終わりの行が増えたか減った
    ClosingLine,
    /// `#`・`&` で始まる行が増えたか減った
    IgnoredLine,
    /// CSA の消費時間の行（`T` で始まる行）が増えたか減った
    CsaTimeLine,
    /// コメントの行（KIF・KI2 の `*`、CSA の `'`）が違う
    CommentLine,
    /// 空の行が増えたか減った
    BlankLine,
    /// 上のどれでもない行の違い
    Other,
}

impl DriftKind {
    fn label(self) -> &'static str {
        match self {
            DriftKind::HeaderOrder => "見出しの行の順",
            DriftKind::HeaderLines => "見出しの行の増減",
            DriftKind::HeaderValue => "見出しの値",
            DriftKind::ForkMark => "変化の印 `+`",
            DriftKind::Spacing => "空白だけの違い",
            DriftKind::MoveTimeAdded => "手の行に消費時間の欄が付く",
            DriftKind::MoveTimeRemoved => "手の行から消費時間の欄が消える",
            DriftKind::MoveElapsed => "手の行の1手の消費時間",
            DriftKind::MoveTotal => "手の行の消費時間の合計だけ",
            DriftKind::ClosingLine => "「まで…」の行",
            DriftKind::IgnoredLine => "`#`・`&` の行",
            DriftKind::CsaTimeLine => "CSA の消費時間の行",
            DriftKind::CommentLine => "コメントの行",
            DriftKind::BlankLine => "空の行",
            DriftKind::Other => "その他の行",
        }
    }
}

/// 本文を、見出しの行と残りの行に分ける。見出しは先頭から続く塊（`：` を含む行と `#`・`&` の行）の
/// うち、`：` を含む行。本文の中の `変化：` やコメントの `：` は見出しにしない。CSA の見出しは `$` の行
fn split_header(lines: &[&str], kind: KifuKind) -> (Vec<String>, Vec<String>) {
    if kind == KifuKind::Csa {
        let (header, body): (Vec<&str>, Vec<&str>) = lines.iter().partition(|l| l.starts_with('$'));
        return (
            header.into_iter().map(str::to_owned).collect(),
            body.into_iter().map(str::to_owned).collect(),
        );
    }
    let head = {
        lines
            .iter()
            .take_while(|l| {
                let t = l.trim_start();
                l.contains('：') || t.starts_with('#') || t.starts_with('&')
            })
            .count()
    };
    let (header, rest): (Vec<&str>, Vec<&str>) =
        lines[..head].iter().partition(|l| l.contains('：'));
    let body = rest
        .into_iter()
        .chain(lines[head..].iter().copied())
        .map(str::to_owned)
        .collect();
    (header.into_iter().map(str::to_owned).collect(), body)
}

fn without_spaces(line: &str) -> String {
    line.chars()
        .filter(|c| !c.is_whitespace() && *c != '\u{3000}')
        .collect()
}

/// 空白を除いた手の行から、末尾の消費時間の欄 `(…)` と変化の印 `+` を除く
fn without_move_time(line: &str) -> &str {
    let line = line.trim_end_matches('+');
    match line.strip_suffix(')').and_then(|rest| rest.rfind('(')) {
        Some(open) if line[open..].contains('/') => &line[..open],
        _ => line,
    }
}

/// 空白を除いた手の行の消費時間の欄の、1手の時間と合計
fn move_time(line: &str) -> Option<(&str, &str)> {
    let line = line.trim_end_matches('+');
    let rest = line.strip_suffix(')')?;
    let open = rest.rfind('(')?;
    rest[open + 1..].split_once('/')
}

/// 1行だけで種類が決まる行の種類。決まらなければ `None`
fn kind_of_line(line: &str, kind: KifuKind) -> Option<DriftKind> {
    let trimmed = line.trim();
    if trimmed.is_empty() {
        return Some(DriftKind::BlankLine);
    }
    if trimmed.starts_with("まで") {
        return Some(DriftKind::ClosingLine);
    }
    if trimmed.starts_with('#') || trimmed.starts_with('&') {
        return Some(DriftKind::IgnoredLine);
    }
    match kind {
        KifuKind::Csa if trimmed.starts_with('T') => Some(DriftKind::CsaTimeLine),
        KifuKind::Csa if trimmed.starts_with('\'') => Some(DriftKind::CommentLine),
        KifuKind::Kif | KifuKind::Ki2 if trimmed.starts_with('*') => Some(DriftKind::CommentLine),
        _ => None,
    }
}

/// `before` を `after` に書き直したときの、違いの種類の集まり。空なら同じ本文
fn drift_kinds(before: &str, after: &str, kind: KifuKind) -> BTreeSet<DriftKind> {
    let mut kinds = BTreeSet::new();
    let before: Vec<&str> = before.lines().collect();
    let after: Vec<&str> = after.lines().collect();
    if before == after {
        return kinds;
    }
    if kind == KifuKind::Jkf {
        kinds.insert(DriftKind::Other);
        return kinds;
    }

    let (before_header, before) = split_header(&before, kind);
    let (after_header, after) = split_header(&after, kind);
    let sorted = |lines: &[String]| {
        let mut lines = lines.to_vec();
        lines.sort();
        lines
    };
    let keys = |lines: &[String]| {
        let mut keys: Vec<String> = lines
            .iter()
            .map(|l| l.split(['：', ':']).next().unwrap_or_default().to_owned())
            .collect();
        keys.sort();
        keys
    };
    if keys(&before_header) != keys(&after_header) {
        kinds.insert(DriftKind::HeaderLines);
    } else if sorted(&before_header) != sorted(&after_header) {
        kinds.insert(DriftKind::HeaderValue);
    } else if before_header != after_header {
        kinds.insert(DriftKind::HeaderOrder);
    }

    // 見出しを除いた行を、順に突き合わせる。並びが揃っている所だけ比べ、残りは種類で数える
    let (mut i, mut j) = (0, 0);
    while i < before.len() || j < after.len() {
        let (b, a) = (before.get(i), after.get(j));
        if let (Some(b), Some(a)) = (b, a) {
            if b == a {
                i += 1;
                j += 1;
                continue;
            }
            let (b_plain, a_plain) = (without_spaces(b), without_spaces(a));
            if b_plain == a_plain {
                kinds.insert(DriftKind::Spacing);
                i += 1;
                j += 1;
                continue;
            }
            if b_plain.trim_end_matches('+') == a_plain.trim_end_matches('+') {
                kinds.insert(DriftKind::ForkMark);
                i += 1;
                j += 1;
                continue;
            }
            if without_move_time(&b_plain) == without_move_time(&a_plain) {
                kinds.insert(match (move_time(&b_plain), move_time(&a_plain)) {
                    (Some((b_one, _)), Some((a_one, _))) if b_one != a_one => {
                        DriftKind::MoveElapsed
                    }
                    (Some(_), Some(_)) => DriftKind::MoveTotal,
                    (Some(_), None) => DriftKind::MoveTimeRemoved,
                    _ => DriftKind::MoveTimeAdded,
                });
                i += 1;
                j += 1;
                continue;
            }
        }
        // 片側にしか無い行。種類の決まる行なら飛ばして数え、決まらなければ両側を1行進める
        if let Some(found) = b.and_then(|b| kind_of_line(b, kind)) {
            if a.and_then(|a| kind_of_line(a, kind)) != Some(found) {
                kinds.insert(found);
                i += 1;
                continue;
            }
        }
        if let Some(found) = a.and_then(|a| kind_of_line(a, kind)) {
            kinds.insert(found);
            j += 1;
            continue;
        }
        let comment = b.and_then(|b| kind_of_line(b, kind)) == Some(DriftKind::CommentLine);
        kinds.insert(if comment {
            DriftKind::CommentLine
        } else {
            DriftKind::Other
        });
        i += 1;
        j += 1;
    }
    kinds
}

fn format_of(kind: KifuKind) -> KifuFormat {
    match kind {
        KifuKind::Kif => KifuFormat::Kif,
        KifuKind::Ki2 => KifuFormat::Ki2,
        KifuKind::Csa => KifuFormat::Csa,
        KifuKind::Jkf => KifuFormat::Jkf,
    }
}

/// 1件の結果。名前と本文は持たない
enum Outcome {
    Unreadable,
    UndecodableSource,
    Panicked,
    NothingToSave,
    /// 前の書き手が書けない
    PreviousUnwritable,
    /// oxshogi の書き手が書けない
    Unwritable,
    Written {
        kinds: BTreeSet<DriftKind>,
        reopens_differently: bool,
        previous_cannot_read: bool,
    },
}

/// 元の本文を文字にする。BOM を落とし、UTF-8・Shift_JIS・EUC-JP の順に、置き換え無しで読めたもの
fn decode_source(bytes: &[u8]) -> Option<String> {
    let bytes = bytes.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(bytes);
    [
        encoding_rs::UTF_8,
        encoding_rs::SHIFT_JIS,
        encoding_rs::EUC_JP,
    ]
    .into_iter()
    .find_map(|enc| enc.decode_without_bom_handling_and_without_replacement(bytes))
    .map(|text| text.into_owned())
}

fn read_by_converter(kind: KifuKind, text: &str) -> Option<JsonKifuFormat> {
    match kind {
        KifuKind::Kif => parse_kif_str(text),
        KifuKind::Ki2 => parse_ki2_str(text),
        KifuKind::Csa => parse_csa_str(text),
        KifuKind::Jkf => parse_jkf_str(text),
    }
    .ok()
}

/// 移行の前の保存の書き手（`write_kifu_file_internal` が converter で書いていたもの）。CSA はコメントの
/// 行ごとに `*` を足して画面が読める形にしていた
fn write_by_converter(jkf: &JsonKifuFormat, kind: KifuKind) -> Option<String> {
    match kind {
        KifuKind::Kif => jkf.try_to_kif_owned().ok(),
        KifuKind::Ki2 => jkf.try_to_ki2_owned().ok(),
        KifuKind::Csa => {
            let mut starred = jkf.clone();
            for comment in starred
                .moves
                .iter_mut()
                .filter_map(|mf| mf.comments.as_mut())
                .flatten()
            {
                *comment = comment
                    .split(['\n', '\r'])
                    .filter(|line| !line.is_empty())
                    .map(|line| format!("*{line}"))
                    .collect::<Vec<_>>()
                    .join("\n");
            }
            starred.try_to_csa_owned().ok()
        }
        KifuKind::Jkf => serde_json::to_string_pretty(jkf).ok(),
    }
}

/// 本文を oxshogi で読み、JKF に書き直したもの。比べるための形
fn read_by_oxshogi(kind: KifuKind, text: &str) -> Option<oxshogi::Jkf> {
    let record = match kind {
        KifuKind::Kif => oxshogi::import_kif(text).ok()?.record,
        KifuKind::Ki2 => oxshogi::import_ki2(text).ok()?.record,
        KifuKind::Csa => oxshogi::import_csa(text).ok()?.record,
        KifuKind::Jkf => oxshogi::import_jkf_string(text).ok()?,
    };
    Some(oxshogi::export_jkf(&record))
}

fn resave(record: &FileRecord) -> Outcome {
    let Ok(source) = std::fs::read(&record.path) else {
        return Outcome::Unreadable;
    };
    let Some(source) = decode_source(&source) else {
        return Outcome::UndecodableSource;
    };
    let Some(mut jkf) = read_by_converter(record.kind, &source) else {
        return Outcome::Unreadable;
    };
    // 画面（tsshogi）は開くときに値の空の見出しを捨てるので、保存のコマンドに空の見出しは届かない
    jkf.header.retain(|_, value| !value.is_empty());
    if jkf.moves.len() <= 1 {
        return Outcome::NothingToSave;
    }
    let Some(previous) = write_by_converter(&jkf, record.kind) else {
        return Outcome::PreviousUnwritable;
    };
    let Some(sent) = serde_json::to_value(&jkf)
        .ok()
        .and_then(|value| serde_json::from_value::<oxshogi::Jkf>(value).ok())
    else {
        return Outcome::Unwritable;
    };
    let Ok(written) = export_kifu(&sent, format_of(record.kind)) else {
        return Outcome::Unwritable;
    };

    let expected = oxshogi::import_jkf(&sent)
        .ok()
        .map(|r| oxshogi::export_jkf(&r));
    let reopens_differently = read_by_oxshogi(record.kind, &written) != expected;
    let previous_cannot_read = read_by_converter(record.kind, &written).is_none();

    Outcome::Written {
        kinds: drift_kinds(&previous, &written, record.kind),
        reopens_differently,
        previous_cannot_read,
    }
}

fn main() {
    let Some(root) = std::env::args().nth(1) else {
        eprintln!("使い方: cargo run --example save_drift -- <棋譜のフォルダ>");
        std::process::exit(2);
    };
    let scanned = match scan_kifu_files(Path::new(&root), &ScanOptions::default()) {
        Ok(scanned) => scanned,
        Err(_) => {
            eprintln!("フォルダを走査できない");
            std::process::exit(1);
        }
    };
    // 変換で panic すると、標準の文は切り出した文字列（棋譜の本文）を含む。固定の文だけを出す
    std::panic::set_hook(Box::new(|_| {
        eprintln!("1件の棋譜で変換が panic した（内容は出さない）")
    }));

    let mut total = 0;
    let mut unreadable = 0;
    let mut undecodable = 0;
    let mut panicked = 0;
    let mut nothing = 0;
    let mut unwritable = 0;
    let mut previous_unwritable = 0;
    let mut previous_cannot_read = 0;
    let mut same = 0;
    let mut changed = 0;
    let mut reopens_differently = 0;
    let mut by_kind: BTreeMap<DriftKind, usize> = BTreeMap::new();

    for record in &scanned.files {
        total += 1;
        let outcome = std::panic::catch_unwind(|| resave(record)).unwrap_or(Outcome::Panicked);
        match outcome {
            Outcome::Unreadable => unreadable += 1,
            Outcome::UndecodableSource => undecodable += 1,
            Outcome::Panicked => panicked += 1,
            Outcome::NothingToSave => nothing += 1,
            Outcome::Unwritable => unwritable += 1,
            Outcome::PreviousUnwritable => previous_unwritable += 1,
            Outcome::Written {
                kinds,
                reopens_differently: differs,
                previous_cannot_read: unreadable_before,
            } => {
                if unreadable_before {
                    previous_cannot_read += 1;
                }
                if kinds.is_empty() {
                    same += 1;
                } else {
                    changed += 1;
                }
                if differs {
                    reopens_differently += 1;
                }
                for kind in kinds {
                    *by_kind.entry(kind).or_default() += 1;
                }
            }
        }
    }

    println!("棋譜: {total}");
    println!("  読めない: {unreadable}");
    println!("  変換が panic した: {panicked}");
    println!("  元の本文の文字コードが分からない（比べない）: {undecodable}");
    println!("  指し手の無い棋譜（書かない）: {nothing}");
    println!("  前の書き手（converter）が書けない（比べない）: {previous_unwritable}");
    println!("  oxshogi の書き手が書けない: {unwritable}");
    println!("  2つの書き手の本文が同じ: {same}");
    println!("  2つの書き手の本文が違う: {changed}");
    println!("  oxshogi で書いた本文を oxshogi で読み直すと別の棋譜: {reopens_differently}");
    println!("  oxshogi で書いた本文を前の版（converter）が読めない: {previous_cannot_read}");
    println!("違いの種類ごとの棋譜の数（前の書き手の本文 → oxshogi の本文）:");
    for (kind, count) in by_kind {
        println!("  {}: {count}", kind.label());
    }
}
