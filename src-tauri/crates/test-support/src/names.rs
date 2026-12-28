//! OS またはファイルシステムによって、作成できるかどうかと、保存される表記が異なる名前のフィクスチャ。

use std::io;
use std::path::{Path, PathBuf};

pub struct NameSample {
    pub label: &'static str,
    pub relative: PathBuf,
}

impl NameSample {
    /// ファイルに書き込む内容。フィクスチャごとに異なるので、名前が変わったファイルを内容で特定できる。
    pub fn contents(&self) -> Vec<u8> {
        format!("見本: {}\n", self.label).into_bytes()
    }
}

fn sample(label: &'static str, relative: impl Into<PathBuf>) -> NameSample {
    NameSample {
        label,
        relative: relative.into(),
    }
}

pub fn name_samples() -> Vec<NameSample> {
    let mut samples = vec![
        sample("日本語と半角の空白", "対局 2026-12-15 先手.kif"),
        sample("全角の空白", "研究\u{3000}角換わり.kif"),
        sample("合成済みの仮名（NFC）", "が.kif"),
        sample("分解した仮名（NFD）", "か\u{3099}.kif"),
        sample("大文字と小文字だけ違う名前（大）", "Mixed.kif"),
        sample("大文字と小文字だけ違う名前（小）", "mixed.kif"),
        sample("Windows の予約の名前 CON", "CON.kif"),
        sample("Windows の予約の名前 nul", "nul.kif"),
        sample("Windows の予約の名前 COM1", "COM1.kif"),
        sample("Windows の予約の名前のフォルダ", "AUX/予約の下.kif"),
        sample("末尾の点", "末尾の点.kif."),
        sample("末尾の空白", "末尾の空白.kif "),
        sample("末尾が点のフォルダ", "点のフォルダ./下.kif"),
        sample("末尾が空白のフォルダ", "空白のフォルダ /下.kif"),
        sample(
            "255バイトを超える日本語の名前",
            format!("{}.kif", "長".repeat(90)),
        ),
        sample(
            "255バイトを超える ASCII の名前",
            format!("{}.kif", "a".repeat(252)),
        ),
        sample(
            "置き換え文字そのものの名前",
            "\u{FFFD}\u{FFFD}\u{FFFD}\u{FFFD}.kif",
        ),
    ];
    samples.extend(bytes_samples());
    samples
}

#[cfg(unix)]
fn bytes_samples() -> Vec<NameSample> {
    use std::ffi::OsString;
    use std::os::unix::ffi::OsStringExt;
    let bytes = |b: &[u8]| PathBuf::from(OsString::from_vec(b.to_vec()));
    vec![
        sample(
            "UTF-8 でない名前（Shift_JIS の棋譜）",
            bytes(b"\x8a\xfb\x95\x88.kif"),
        ),
        sample(
            "UTF-8 でない名前（末尾の1バイト違い）",
            bytes(b"\x8a\xfb\x95\x89.kif"),
        ),
        sample(
            "UTF-8 でない名前のフォルダ",
            bytes(b"\x8a\xfb\x95\x88").join("下.kif"),
        ),
    ]
}

#[cfg(not(unix))]
fn bytes_samples() -> Vec<NameSample> {
    Vec::new()
}

/// `name_samples` の全部のファイルを `root` の中に作成して、結果を返す。
///
/// 作成できない名前も、結果に含める。`write` は、親のフォルダも作成する関数を指定する。
pub fn make_samples(
    root: &Path,
    write: impl Fn(&Path, &[u8]) -> io::Result<()>,
) -> Vec<(NameSample, io::Result<PathBuf>)> {
    name_samples()
        .into_iter()
        .map(|s| {
            let path = root.join(&s.relative);
            let made = write(&path, &s.contents()).map(|()| path);
            (s, made)
        })
        .collect()
}

/// 作成の結果を、テストの失敗の文に使用する、1件ごとに1行の文字列に変換する。
pub fn describe(made: &[(NameSample, io::Result<PathBuf>)]) -> String {
    made.iter()
        .map(|(s, result)| match result {
            Ok(_) => format!("作れた   {}", s.label),
            Err(e) => format!("断られた {}: {e}", s.label),
        })
        .collect::<Vec<_>>()
        .join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_label_is_its_own() {
        let samples = name_samples();
        let labels: std::collections::HashSet<_> = samples.iter().map(|s| s.label).collect();
        assert_eq!(labels.len(), samples.len(), "見本の名札が重なった");
    }

    #[test]
    fn the_long_names_cross_the_limits_they_are_meant_to() {
        let long = |label: &str| {
            name_samples()
                .into_iter()
                .find(|s| s.label == label)
                .expect("見本が無い")
                .relative
                .into_os_string()
                .into_string()
                .expect("UTF-8")
        };
        let japanese = long("255バイトを超える日本語の名前");
        assert!(japanese.len() > 255);
        assert!(japanese.encode_utf16().count() <= 255);
        let ascii = long("255バイトを超える ASCII の名前");
        assert!(ascii.len() > 255 && ascii.encode_utf16().count() > 255);
    }
}
