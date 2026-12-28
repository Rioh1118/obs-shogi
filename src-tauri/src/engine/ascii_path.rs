//! エンジンに送るパスを、Windows の 8.3 形式の短い名前に変換する。変換の要否の判定と、Windows の API の
//! 呼び出しを隠蔽する。
//!
//! やねうら王の V9.00 から v9.40 は、`EvalDir` の値に `nn.bin` を連結して `std::ifstream` で開く
//! （<https://github.com/yaneurao/YaneuraOu/blob/v9.40/source/eval/nnue/evaluate_nnue.cpp>）。
//! Windows ではこの文字列が ANSI コードページで解釈されるので、UTF-8 の日本語のパスを開けない。

use std::time::Duration;

/// `path` の代わりにエンジンに送るパスを返す。
///
/// 次の場合は `path` をそのまま返す。ASCII だけのパスである場合、Windows ではない場合、短い名前がない
/// 場合、短い名前にも ASCII ではない文字がある場合、短い名前を `limit` までに取得できない場合である。最後の
/// 名前が ASCII だけの場合は、その名前を変更しないで、上のフォルダだけを短い名前にする。
pub async fn prefer_ascii(path: &str, limit: Duration) -> String {
    if path.is_ascii() {
        return path.to_string();
    }
    let (shortened, kept) = split_ascii_name(path);
    let long = shortened.to_string();
    let looked_up = tokio::task::spawn_blocking(move || short_name(&long));
    let short = match tokio::time::timeout(limit, looked_up).await {
        Ok(Ok(short)) => short,
        Ok(Err(_)) | Err(_) => None,
    };
    join_if_ascii(short, kept).unwrap_or_else(|| path.to_string())
}

// 8.3 形式の短い名前は、拡張子が3文字までになる（例: `model.onnx` は `MODEL~1.ONN`）。
fn split_ascii_name(path: &str) -> (&str, &str) {
    match path.rfind(['\\', '/']) {
        Some(at) if at > 0 && path[at..].is_ascii() => path.split_at(at),
        _ => (path, ""),
    }
}

// `GetShortPathNameW` は、短い名前がないファイルとフォルダを、長い名前のまま返す。ボリュームの設定に
// よっては、短い名前が作成されない
// （<https://learn.microsoft.com/windows-server/administration/windows-commands/fsutil-8dot3name>）。
fn join_if_ascii(short: Option<String>, kept: &str) -> Option<String> {
    short
        .filter(|short| short.is_ascii())
        .map(|short| short + kept)
}

#[cfg(windows)]
fn short_name(path: &str) -> Option<String> {
    use std::ffi::OsString;
    use std::os::windows::ffi::{OsStrExt, OsStringExt};
    use windows_sys::Win32::Storage::FileSystem::GetShortPathNameW;

    let wide: Vec<u16> = std::ffi::OsStr::new(path)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    // `GetShortPathNameW` は、書き込み先の長さが不足している場合に、書き込まないで、必要な長さ（終端を
    // 含む）を返す
    // （<https://learn.microsoft.com/windows/win32/api/fileapi/nf-fileapi-getshortpathnamew>）。
    // SAFETY: `wide` は終端の 0 を含む。書き込み先は null で、長さは 0 なので、何も書き込まれない。
    let needed = unsafe { GetShortPathNameW(wide.as_ptr(), std::ptr::null_mut(), 0) };
    if needed == 0 {
        return None;
    }
    let mut buf = vec![0u16; needed as usize];
    // SAFETY: `wide` は終端の 0 を含む。`buf` の長さは `needed` で、同じ長さを引数で渡している。
    let written = unsafe { GetShortPathNameW(wide.as_ptr(), buf.as_mut_ptr(), needed) };
    if written == 0 || written >= needed {
        return None;
    }
    buf.truncate(written as usize);
    OsString::from_wide(&buf).into_string().ok()
}

#[cfg(not(windows))]
fn short_name(_path: &str) -> Option<String> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_an_ascii_short_name_replaces_the_folder() {
        let join = |short: &str| join_if_ascii(Some(short.to_string()), r"\eval");
        assert_eq!(join(r"C:\5C06~1").as_deref(), Some(r"C:\5C06~1\eval"));
        assert_eq!(join(r"C:\5C06~1\評価 関数"), None);
        assert_eq!(join_if_ascii(None, r"\eval"), None);
    }

    #[test]
    fn an_ascii_last_name_is_kept_and_another_is_shortened_too() {
        for (path, expected) in [
            (r"C:\将棋\model.onnx", (r"C:\将棋", r"\model.onnx")),
            ("/将棋/model.onnx", ("/将棋", "/model.onnx")),
            (r"C:\ai\評価.bin", (r"C:\ai\評価.bin", "")),
            ("評価.bin", ("評価.bin", "")),
        ] {
            assert_eq!(split_ascii_name(path), expected);
        }
    }

    #[tokio::test]
    async fn an_ascii_path_is_sent_as_it_is() {
        let path = r"C:\ai sp\eval";
        assert_eq!(prefer_ascii(path, Duration::from_secs(1)).await, path);
    }

    #[cfg(not(windows))]
    #[tokio::test]
    async fn outside_windows_a_non_ascii_path_is_sent_as_it_is() {
        let path = "/将棋 エンジン/eval";
        assert_eq!(prefer_ascii(path, Duration::from_secs(1)).await, path);
    }

    #[cfg(windows)]
    #[tokio::test]
    async fn on_windows_a_japanese_folder_is_sent_by_its_short_name() {
        let fixture = windows_japanese_eval::Fixture::new("ascii-path");
        let sent = prefer_ascii(&fixture.dir(), Duration::from_secs(5)).await;

        assert!(sent.is_ascii(), "短い名前にならない: {sent}");
        assert_eq!(
            std::fs::read(std::path::Path::new(&sent).join("nn.bin")).expect("短い名前で開けない"),
            b"nn"
        );
    }

    #[cfg(windows)]
    #[tokio::test]
    async fn on_windows_an_ascii_file_name_keeps_its_extension() {
        let fixture = windows_japanese_eval::Fixture::new("ascii-path-ext");
        let file = std::path::Path::new(&fixture.dir()).join("model.onnx");
        std::fs::write(&file, b"onnx").expect("書けない");
        let sent = prefer_ascii(&file.to_string_lossy(), Duration::from_secs(5)).await;

        assert!(sent.is_ascii(), "短い名前にならない: {sent}");
        assert!(
            sent.ends_with(r"\model.onnx"),
            "ファイル名が変わった: {sent}"
        );
        assert_eq!(std::fs::read(&sent).expect("短い名前で開けない"), b"onnx");
    }
}

#[cfg(all(test, windows))]
pub(crate) mod windows_japanese_eval {
    use std::path::PathBuf;

    pub struct Fixture {
        base: PathBuf,
    }

    impl Fixture {
        pub fn new(name: &str) -> Self {
            let base = std::env::temp_dir().join(format!("{name}-{}", std::process::id()));
            let fixture = Self { base };
            std::fs::create_dir_all(fixture.dir_path()).expect("作れない");
            std::fs::write(fixture.dir_path().join("nn.bin"), b"nn").expect("書けない");
            fixture
        }

        fn dir_path(&self) -> PathBuf {
            self.base
                .join("将棋 エンジン")
                .join("評価 関数")
                .join("eval")
        }

        pub fn dir(&self) -> String {
            self.dir_path().to_string_lossy().into_owned()
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            std::fs::remove_dir_all(&self.base).ok();
        }
    }
}
