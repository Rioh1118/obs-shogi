//! 扱いを誤りやすい名前の見本帳。名前とパスを扱う境界の関数（ツリー、root の検査、書き込み、監視）に当て、
//! 3つの OS の CI で流す。
//!
//! どの名前を作れるかは OS とファイルシステムで違う。テストは OS ごとの結果を書き分けず、
//! [`make_samples`] が返す「作れた」「断られた」のどちらでも成り立つことを見る。

use std::io;
use std::path::{Path, PathBuf};

/// 見本の1行
pub struct NameSample {
    /// 何の見本か。失敗の文に出す。見本帳の中で重ならない
    pub label: &'static str,
    /// ルートからの相対パス。フォルダの名前の見本は、その下に棋譜を1つ置く
    pub relative: PathBuf,
}

impl NameSample {
    /// この見本に書く中身。見本ごとに違うので、読んだ中身から、どの見本を書いたファイルかが分かる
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

/// 見本帳の全部。
///
/// 同じ名前に化けうる組（合成済みと分解した仮名、大文字と小文字だけ違う名前、末尾の点と空白の有無、
/// UTF-8 でない名前と置き換え文字の名前）は、組のまま同じフォルダに置く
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

/// UTF-8 でないバイト列の名前。Windows の名前は UTF-16 なので、Unix でだけ組む。
///
/// 2つの棋譜はどちらも `����.kif` に化け、上の「置き換え文字そのものの名前」とも同じ文字列になる
#[cfg(unix)]
fn bytes_samples() -> Vec<NameSample> {
    use std::ffi::OsString;
    use std::os::unix::ffi::OsStringExt;
    let bytes = |b: &[u8]| PathBuf::from(OsString::from_vec(b.to_vec()));
    vec![
        // Shift_JIS の「棋譜」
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

/// 見本を1つずつ `root` の下に `write` で作り、作れたか、OS がどう断ったかを返す。
///
/// `write` には、テストする書き手（`fs::write::atomic_write` など）を渡す。フォルダは作らないので、
/// フォルダの名前の見本は `write` が親を作れることを前提にする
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

/// `make_samples` の結果を、CI のログで OS ごとの違いを読める表にする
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

    /// 長さの見本が、狙った境目の外にある。ext4 と APFS は1つの名前を255バイトまで、NTFS は UTF-16 で255単位まで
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
