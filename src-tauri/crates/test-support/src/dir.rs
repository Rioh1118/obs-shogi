use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};

static NEXT: AtomicUsize = AtomicUsize::new(0);

/// 空の一時ディレクトリを作成して、パスを返す。パスは、呼び出しごとに異なる。削除は、呼び出し元が実行する。
///
/// # パニック
///
/// 作成できない場合にパニックを発生させる。
pub fn temp_dir(tag: &str) -> PathBuf {
    let serial = NEXT.fetch_add(1, Ordering::Relaxed);
    let dir = std::env::temp_dir().join(format!(
        "obs-shogi-{tag}-{}-{:?}-{serial}",
        std::process::id(),
        std::thread::current().id()
    ));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).expect("一時ディレクトリ");
    dir
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_same_tag_twice_gives_two_empty_directories() {
        let first = temp_dir("twice");
        std::fs::write(first.join("a"), "").unwrap();
        let second = temp_dir("twice");

        assert_ne!(first, second);
        assert!(first.join("a").exists(), "先に作った方が消された");
        assert_eq!(std::fs::read_dir(&second).unwrap().count(), 0);

        let _ = std::fs::remove_dir_all(&first);
        let _ = std::fs::remove_dir_all(&second);
    }
}
