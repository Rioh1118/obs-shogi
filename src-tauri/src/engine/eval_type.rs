//! 評価関数のファイル（やねうら王の NNUE の `nn.bin`）の先頭から、評価関数の型を読み取る。ファイルの
//! 形式を隠蔽する。

use std::fs::File;
use std::io::Read;
use std::path::Path;

const MAX_ARCHITECTURE_LEN: usize = 4096;

/// 評価関数の型を返す（例: `HalfKA2 1024x2`。特徴量の名前と、入力の幅である）。
///
/// ファイルを読み取れない場合、NNUE の形式ではない場合、型の文字列に `Features=` がない場合は `None` を
/// 返す。ファイルを同期で読み取るので、非同期の処理からは `spawn_blocking` で呼び出す。
pub fn read_eval_type(path: &Path) -> Option<String> {
    eval_type(&read_architecture(File::open(path).ok()?)?)
}

// やねうら王の NNUE のファイルは、バージョン、ハッシュ、型の文字列の長さの3つの `u32` と、型の文字列で開始する。
fn read_architecture(mut file: impl Read) -> Option<String> {
    let mut head = [[0u8; 4]; 3];
    file.read_exact(head.as_flattened_mut()).ok()?;
    let len = u32::from_le_bytes(head[2]) as usize;
    if len == 0 || len > MAX_ARCHITECTURE_LEN {
        return None;
    }
    let mut text = vec![0u8; len];
    file.read_exact(&mut text).ok()?;
    String::from_utf8(text).ok()
}

// 例: `Features=HalfKA2(Friend)[73305->1024x2],Network=…`
fn eval_type(architecture: &str) -> Option<String> {
    let (_, features) = architecture.split_once("Features=")?;
    let features = features.split(',').next()?;
    let name_len = features
        .find(|c: char| !c.is_ascii_alphanumeric() && c != '_')
        .unwrap_or(features.len());
    let name = &features[..name_len];
    if name.is_empty() {
        return None;
    }
    let width = features
        .split_once("->")
        .map(|(_, rest)| rest.split(']').next().unwrap_or(rest))
        .filter(|width| !width.is_empty() && width.chars().all(|c| c.is_ascii_alphanumeric()));
    Some(match width {
        Some(width) => format!("{name} {width}"),
        None => name.to_string(),
    })
}

/// 型の文字列が `architecture` である、評価関数のファイルの先頭のバイト列を返す。
#[cfg(test)]
pub fn nnue_header(architecture: &str) -> Vec<u8> {
    let mut bytes = vec![0u8; 8];
    bytes.extend((architecture.len() as u32).to_le_bytes());
    bytes.extend(architecture.as_bytes());
    bytes
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(bytes: &[u8]) -> Option<String> {
        eval_type(&read_architecture(bytes)?)
    }

    fn padded(len: usize) -> String {
        format!("{:x<len$}", "Features=HalfKP,")
    }

    #[test]
    fn the_type_is_the_feature_name_and_the_input_width() {
        let at_limit = padded(MAX_ARCHITECTURE_LEN);
        for (architecture, expected) in [
            (
                "Features=HalfKA2(Friend)[73305->1024x2],Network=AffineTransform[1<-32]",
                "HalfKA2 1024x2",
            ),
            (
                "Features=HalfKP(Friend)[125388->256x2],Network=x",
                "HalfKP 256x2",
            ),
            ("Features=HalfKP(Friend),Network=x[1->2]", "HalfKP"),
            ("Features=HalfKP[1->256 x2]", "HalfKP"),
            ("Features=HalfKP[1->]", "HalfKP"),
            (&at_limit, "HalfKP"),
        ] {
            assert_eq!(read(&nnue_header(architecture)).as_deref(), Some(expected));
        }
    }

    #[test]
    fn what_is_not_an_nnue_header_has_no_type() {
        let whole = nnue_header("Features=HalfKP(Friend)[1->256x2]");
        for bytes in [
            &b"short"[..],
            &nnue_header("Network=x"),
            &nnue_header("Features=(Friend)"),
            &nnue_header(&padded(MAX_ARCHITECTURE_LEN + 1)),
            &nnue_header(""),
            &whole[..whole.len() - 1],
        ] {
            assert_eq!(read(bytes), None);
        }
        assert_eq!(read_eval_type(Path::new("/nonexistent/nn.bin")), None);
    }
}
