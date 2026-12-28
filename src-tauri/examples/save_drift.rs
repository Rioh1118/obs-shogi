use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

use app_lib::kifu::export::{export_kifu, KifuFormat};
use app_lib::search::read::fs_scan::{scan_kifu_files, FileRecord, KifuKind, ScanOptions};
use shogi_kifu_converter_obsshogi::converter::{ToCsa, ToKi2, ToKif};
use shogi_kifu_converter_obsshogi::jkf::JsonKifuFormat;
use shogi_kifu_converter_obsshogi::parser::{
    parse_csa_str, parse_jkf_str, parse_ki2_str, parse_kif_str,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum DriftKind {
    HeaderOrder,
    HeaderLines,
    HeaderValue,
    ForkMark,
    Spacing,
    MoveTimeAdded,
    MoveTimeRemoved,
    MoveElapsed,
    MoveTotal,
    ClosingLine,
    IgnoredLine,
    CsaTimeLine,
    CommentLine,
    BlankLine,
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

fn without_move_time(line: &str) -> &str {
    let line = line.trim_end_matches('+');
    match line.strip_suffix(')').and_then(|rest| rest.rfind('(')) {
        Some(open) if line[open..].contains('/') => &line[..open],
        _ => line,
    }
}

fn move_time(line: &str) -> Option<(&str, &str)> {
    let line = line.trim_end_matches('+');
    let rest = line.strip_suffix(')')?;
    let open = rest.rfind('(')?;
    rest[open + 1..].split_once('/')
}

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

enum Outcome {
    Unreadable,
    UndecodableSource,
    Panicked,
    NothingToSave,
    PreviousUnwritable,
    Unwritable,
    Written {
        kinds: BTreeSet<DriftKind>,
        reopens_differently: bool,
        previous_cannot_read: bool,
    },
}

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
    // Rust の標準のパニックの文は、処理の対象の文字列（利用者の棋譜の内容）の一部を含む場合がある。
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
