//! 途中で壊れない書き込み。

use std::fs;
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};

/// `path` の中身を `data` に置き換える。書いている途中でプロセスが落ちても、
/// `path` に書きかけの中身は残らない。
///
/// 隣の一時ファイル（`a.kif` なら `a.kif.tmp`）に書いてから rename する。
/// 親のフォルダが無ければ作る。rename に失敗したら一時ファイルを消して、その失敗を返す。
///
/// `path` が symlink なら、リンク先を同じやり方で置き換え、symlink は残す。
/// 一時ファイルもリンク先の隣に置く。リンク先が無ければ、`path` に普通のファイルとして書く。
/// リンクが輪になっているなど、ほかの理由で辿れなければ失敗を返す。
pub fn atomic_write(path: &Path, data: &[u8]) -> std::io::Result<()> {
    let path = &replaced_file(path)?;
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)?;
        }
    }
    let tmp = match path.extension() {
        Some(ext) => {
            let mut new_ext = ext.to_os_string();
            new_ext.push(".tmp");
            path.with_extension(new_ext)
        }
        None => path.with_extension("tmp"),
    };
    {
        let mut f = fs::OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(true)
            .open(&tmp)?;
        f.write_all(data)?;
        f.flush()?;
    }
    match fs::rename(&tmp, path) {
        Ok(_) => Ok(()),
        Err(e) => {
            let _ = fs::remove_file(&tmp);
            Err(e)
        }
    }
}

/// rename で置き換えるファイル。symlink ならリンクを全部辿った先、それ以外は `path` のまま。
///
/// rename は行き先の symlink を辿らず、リンクそのものを置き換える
/// （<https://pubs.opengroup.org/onlinepubs/9799919799/functions/rename.html>）。
/// 辿らずに置き換えると、リンクが普通のファイルになり、リンク先は古いまま残る
fn replaced_file(path: &Path) -> std::io::Result<PathBuf> {
    let is_symlink = fs::symlink_metadata(path).is_ok_and(|m| m.file_type().is_symlink());
    if !is_symlink {
        return Ok(path.to_path_buf());
    }
    match fs::canonicalize(path) {
        Ok(target) => Ok(target),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(path.to_path_buf()),
        Err(e) => Err(e),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(tag: &str) -> std::path::PathBuf {
        let dir =
            std::env::temp_dir().join(format!("obs-shogi-write-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("作れない");
        dir
    }

    /// 書いた後に一時ファイルを残さない。
    ///
    /// 残ると、棋譜の隣に `.tmp` が溜まる。ツリーは棋譜の拡張子しか出さないので、
    /// 利用者からは見えないまま残る
    #[test]
    fn replaces_the_contents_and_leaves_no_temporary_file() {
        let dir = temp_dir("replace");
        let path = dir.join("nested").join("a.kif");

        atomic_write(&path, b"first").expect("書けない");
        atomic_write(&path, b"second").expect("書けない");

        assert_eq!(fs::read(&path).unwrap(), b"second");
        assert!(!dir.join("nested").join("a.kif.tmp").exists());
        let _ = fs::remove_dir_all(&dir);
    }

    /// 前の実行が残した長い一時ファイルの続きを、新しい中身に混ぜない
    #[test]
    fn a_leftover_temporary_file_does_not_leak_into_the_result() {
        let dir = temp_dir("leftover");
        let path = dir.join("a.kif");
        fs::write(dir.join("a.kif.tmp"), b"a much longer leftover").unwrap();

        atomic_write(&path, b"short").expect("書けない");

        assert_eq!(fs::read(&path).unwrap(), b"short");
        let _ = fs::remove_dir_all(&dir);
    }

    /// 一時ファイルを作れなければ失敗し、元の中身には触らない
    #[test]
    fn the_original_is_untouched_when_the_temporary_file_cannot_be_made() {
        let dir = temp_dir("blocked");
        for (name, tmp) in [("a.kif", "a.kif.tmp"), ("a", "a.tmp")] {
            let path = dir.join(name);
            fs::write(&path, b"original").unwrap();
            fs::create_dir_all(dir.join(tmp)).unwrap();

            assert!(
                atomic_write(&path, b"new").is_err(),
                "{name} に書けてしまった"
            );
            assert_eq!(fs::read(&path).unwrap(), b"original");
        }
        let _ = fs::remove_dir_all(&dir);
    }

    /// ファイルへの symlink。**張れたかを返す。**
    ///
    /// Windows は開発者モードか権限が要る。張れなければ呼び出し側のテストが飛ばす
    #[must_use]
    fn symlink_file(target: &Path, link: &Path) -> bool {
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(target, link).expect("張れない");
            true
        }
        #[cfg(windows)]
        {
            std::os::windows::fs::symlink_file(target, link).is_ok()
        }
    }

    fn is_symlink(path: &Path) -> bool {
        fs::symlink_metadata(path)
            .map(|m| m.file_type().is_symlink())
            .unwrap_or(false)
    }

    /// symlink に書くと、リンク先の中身が変わり、symlink はリンクのまま残る。
    ///
    /// rename で symlink そのものを置き換えると、同じ棋譜が2つに分かれ、リンク先は古いまま残る
    #[test]
    fn writing_to_a_symlink_updates_the_target_and_keeps_the_link() {
        let dir = temp_dir("symlink");
        let target = dir.join("2026").join("a.kif");
        fs::create_dir_all(target.parent().unwrap()).unwrap();
        fs::write(&target, b"old").unwrap();
        let link = dir.join("link.kif");
        if !symlink_file(&target, &link) {
            return; // symlink を張れない環境（Windows の既定）
        }

        atomic_write(&link, b"new").expect("書けない");

        assert_eq!(fs::read(&target).unwrap(), b"new", "リンク先が古いまま");
        assert!(is_symlink(&link), "symlink が普通のファイルになった");
        assert!(!dir.join("link.kif.tmp").exists());
        assert!(!dir.join("2026").join("a.kif.tmp").exists());
        let _ = fs::remove_dir_all(&dir);
    }

    /// 相対のリンクと、リンクを指すリンクも、最後のリンク先へ書く
    #[test]
    fn a_chain_of_relative_symlinks_writes_to_the_final_target() {
        let dir = temp_dir("symlink-chain");
        fs::create_dir_all(dir.join("2026")).unwrap();
        fs::write(dir.join("2026").join("a.kif"), b"old").unwrap();
        let relative = Path::new("2026").join("a.kif");
        if !symlink_file(&relative, &dir.join("first.kif"))
            || !symlink_file(Path::new("first.kif"), &dir.join("second.kif"))
        {
            return; // symlink を張れない環境（Windows の既定）
        }

        atomic_write(&dir.join("second.kif"), b"new").expect("書けない");

        assert_eq!(fs::read(dir.join("2026").join("a.kif")).unwrap(), b"new");
        for link in ["first.kif", "second.kif"] {
            assert!(
                is_symlink(&dir.join(link)),
                "{link} が普通のファイルになった"
            );
        }
        let _ = fs::remove_dir_all(&dir);
    }

    /// リンク先が無い symlink には、リンクの場所へ普通のファイルとして書く
    #[test]
    fn a_dangling_symlink_is_replaced_by_the_written_file() {
        let dir = temp_dir("symlink-dangling");
        let link = dir.join("link.kif");
        if !symlink_file(&dir.join("gone.kif"), &link) {
            return; // symlink を張れない環境（Windows の既定）
        }

        atomic_write(&link, b"new").expect("書けない");

        assert_eq!(fs::read(&link).unwrap(), b"new", "書いた中身を失った");
        assert!(!is_symlink(&link));
        assert!(
            !dir.join("gone.kif").exists(),
            "リンク先を作った。どこへ書くかを、検査していないリンクの文字列が決めてしまう"
        );
        let _ = fs::remove_dir_all(&dir);
    }

    /// rename が断られたら、一時ファイルを消してから失敗を返す
    #[cfg(unix)]
    #[test]
    fn a_failed_rename_cleans_up_the_temporary_file() {
        let dir = temp_dir("rename");
        let path = dir.join("taken");
        fs::create_dir_all(path.join("child")).unwrap();

        assert!(atomic_write(&path, b"data").is_err());
        assert!(!dir.join("taken.tmp").exists(), "一時ファイルが残った");
        let _ = fs::remove_dir_all(&dir);
    }

    /// Windows で、ほかのアプリが削除の共有を許さずに開いている棋譜へ保存すると、OS の理由つきで断られ、
    /// 元の中身と名前は残り、一時ファイルも残らない。
    ///
    /// 共有の許可は開いたハンドルごとに OS が見るので、同じプロセスのハンドルで、ほかのアプリが
    /// 開いているときと同じ条件になる
    #[cfg(windows)]
    #[test]
    fn windows_refuses_to_replace_a_kifu_another_app_holds_open() {
        use std::os::windows::fs::OpenOptionsExt;
        /// CreateFileW の共有の指定のうち、読み取りだけを許すもの（FILE_SHARE_READ。https://learn.microsoft.com/windows/win32/api/fileapi/nf-fileapi-createfilew）
        const SHARE_READ_ONLY: u32 = 0x1;

        let dir = temp_dir("held-open");
        let path = dir.join("a.kif");
        fs::write(&path, b"original").unwrap();
        let held = fs::OpenOptions::new()
            .read(true)
            .share_mode(SHARE_READ_ONLY)
            .open(&path)
            .expect("開けない");

        let refused = atomic_write(&path, b"new").expect_err("開かれている棋譜を置き換えた");
        drop(held);

        assert!(
            refused.raw_os_error().is_some(),
            "OS の理由が無い: {refused:?}"
        );
        assert_eq!(fs::read(&path).unwrap(), b"original", "元の中身が変わった");
        assert!(!dir.join("a.kif.tmp").exists(), "一時ファイルが残った");
        let _ = fs::remove_dir_all(&dir);
    }
}
