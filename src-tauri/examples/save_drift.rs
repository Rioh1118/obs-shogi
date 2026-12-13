//! 手元の棋譜のフォルダを全部、今の書き手で保存し直し、元のファイルとの違いを**数だけ**出す。
//!
//! 実行: `cd src-tauri && cargo run --example save_drift -- <棋譜のフォルダ>`
//!
//! **ファイル名と本文は出さない。** 利用者の手元の棋譜を扱うので、出すのは件数と、
//! 違いの種類ごとの件数だけ。
//!
//! 棋譜は索引と同じ読み手（`read_to_jkf`）で読み、保存のコマンドと同じ書き手
//! （`write_kifu_file_internal`）で、元と同じ形式で書く。書いた本文を同じ読み手で
//! 読み直し、別の棋譜になったものも数える。違いの種類は行の単位で分ける（`DriftKind`）。

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

use app_lib::kifu::convert::write_kifu_file_internal;
use app_lib::search::read::fs_scan::{scan_kifu_files, FileRecord, KifuKind, ScanOptions};
use app_lib::search::read::kifu_reader::read_to_jkf;
use app_lib::search::read::outcome::{Jkf, ReadOutcome};

/// 元の本文と書いた本文の、行の違いの種類
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum DriftKind {
    /// 見出しの行（KIF・KI2 の先頭の `：` を含む行）の集まりは同じで、順だけが違う
    HeaderOrder,
    /// 見出しの行が増えたか減ったか、値が変わった
    HeaderLines,
    /// 変化のある手の行の後ろの `+` が付いたか消えた
    ForkMark,
    /// 空白の数か位置だけが違う
    Spacing,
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
            DriftKind::HeaderLines => "見出しの行の増減・値",
            DriftKind::ForkMark => "変化の印 `+`",
            DriftKind::Spacing => "空白だけの違い",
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
/// うち、`：` を含む行。本文の中の `変化：` やコメントの `：` は見出しにしない。CSA に見出しは無い
fn split_header(lines: &[&str], kind: KifuKind) -> (Vec<String>, Vec<String>) {
    let head = if kind == KifuKind::Csa {
        0
    } else {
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
    if sorted(&before_header) != sorted(&after_header) {
        kinds.insert(DriftKind::HeaderLines);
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

fn extension(kind: KifuKind) -> &'static str {
    match kind {
        KifuKind::Kif => "kif",
        KifuKind::Ki2 => "ki2",
        KifuKind::Csa => "csa",
        KifuKind::Jkf => "jkf",
    }
}

/// 1件の結果。名前と本文は持たない
enum Outcome {
    Unreadable,
    UndecodableSource,
    Panicked,
    NothingToSave,
    Unwritable,
    Written {
        kinds: BTreeSet<DriftKind>,
        reopens_differently: bool,
    },
}

/// 元の本文を文字にする。BOM を落とし、UTF-8・Shift_JIS・EUC-JP の順に、置き換え無しで読めたもの。
/// 読み手（`read_to_jkf`）と同じ判定ではないので、読めなかったものは比べずに数える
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

fn read_jkf(record: &FileRecord) -> Option<Option<Jkf>> {
    match read_to_jkf(record) {
        Ok(ReadOutcome::Indexable { jkf, .. }) => Some(Some(*jkf)),
        Ok(ReadOutcome::NothingToIndex { .. }) => Some(None),
        Err(_) => None,
    }
}

fn record_at(path: PathBuf, kind: KifuKind) -> FileRecord {
    let size = std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
    FileRecord {
        path,
        kind,
        size,
        mtime_ms: 0,
    }
}

fn resave(record: &FileRecord, work: &Path) -> Outcome {
    let Some(read) = read_jkf(record) else {
        return Outcome::Unreadable;
    };
    let Some(jkf) = read else {
        return Outcome::NothingToSave;
    };
    let Ok(source) = std::fs::read(&record.path) else {
        return Outcome::Unreadable;
    };
    let Some(source) = decode_source(&source) else {
        return Outcome::UndecodableSource;
    };

    let ext = extension(record.kind);
    let written_path = work.join(format!("written.{ext}"));
    if write_kifu_file_internal(&jkf, &written_path, ext).is_err() {
        return Outcome::Unwritable;
    }
    let Ok(written) = std::fs::read_to_string(&written_path) else {
        return Outcome::Unwritable;
    };

    let reopened = read_jkf(&record_at(written_path, record.kind)).flatten();
    let reopens_differently =
        reopened.map(|j| serde_json::to_value(j).ok()) != Some(serde_json::to_value(&jkf).ok());

    Outcome::Written {
        kinds: drift_kinds(&source, &written, record.kind),
        reopens_differently,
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

    let work = std::env::temp_dir().join(format!("obs-shogi-save-drift-{}", std::process::id()));
    std::fs::create_dir_all(&work).expect("作業の置き場を作れない");

    let mut total = 0;
    let mut unreadable = 0;
    let mut undecodable = 0;
    let mut panicked = 0;
    let mut nothing = 0;
    let mut unwritable = 0;
    let mut same = 0;
    let mut changed = 0;
    let mut reopens_differently = 0;
    let mut by_kind: BTreeMap<DriftKind, usize> = BTreeMap::new();

    for record in &scanned.files {
        total += 1;
        let outcome =
            std::panic::catch_unwind(|| resave(record, &work)).unwrap_or(Outcome::Panicked);
        match outcome {
            Outcome::Unreadable => unreadable += 1,
            Outcome::UndecodableSource => undecodable += 1,
            Outcome::Panicked => panicked += 1,
            Outcome::NothingToSave => nothing += 1,
            Outcome::Unwritable => unwritable += 1,
            Outcome::Written {
                kinds,
                reopens_differently: differs,
            } => {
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
    let _ = std::fs::remove_dir_all(&work);

    println!("棋譜: {total}");
    println!("  読めない: {unreadable}");
    println!("  変換が panic した: {panicked}");
    println!("  元の本文の文字コードが分からない（比べない）: {undecodable}");
    println!("  指し手の無い棋譜（書かない）: {nothing}");
    println!("  書けない: {unwritable}");
    println!("  本文が同じ: {same}");
    println!("  本文が違う: {changed}");
    println!("  書いた本文を索引の読み手で読み直すと別の棋譜: {reopens_differently}");
    println!("違いの種類ごとの棋譜の数:");
    for (kind, count) in by_kind {
        println!("  {}: {count}", kind.label());
    }
}
