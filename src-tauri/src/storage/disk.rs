//! ディスクへの保存。書き込みの途中で停止した場合に、前の値を残す手順を隠蔽する。

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

use super::{BlobStore, StoreError};

/// 1つのフォルダに、`key` ごとのファイルを作成する [`BlobStore`]。
///
/// 本体のファイルを読み取れない場合は、1つ前の値のバックアップがあれば、その値を返す。値の内容は検査しない。
pub struct DiskStore {
    root: PathBuf,
}

impl DiskStore {
    /// `root` のフォルダを保存先にする `DiskStore` を返す。フォルダは、最初の `save` が作成する。
    pub fn new(root: PathBuf) -> Self {
        Self { root }
    }

    fn paths(&self, key: &str) -> (PathBuf, PathBuf, PathBuf) {
        let path = |extension: &str| self.root.join(format!("{key}.{extension}"));
        (path("blob"), path("bak"), path("tmp"))
    }
}

impl BlobStore for DiskStore {
    fn save(&self, key: &str, bytes: &[u8]) -> Result<(), StoreError> {
        let (final_path, bak, tmp) = self.paths(key);
        let io = |e: std::io::Error| StoreError::Io(e.to_string());

        if let Some(dir) = final_path.parent() {
            fs::create_dir_all(dir).map_err(io)?;
        }

        {
            let mut out = fs::File::create(&tmp).map_err(io)?;
            out.write_all(bytes).map_err(io)?;
            // `std::fs::File` の `flush` は何も実行しない。ディスクへの書き込みの完了を待つ関数は
            // `sync_all` である。
            out.sync_all().map_err(io)?;
        }

        if final_path.exists() {
            let _ = fs::remove_file(&bak);
            fs::rename(&final_path, &bak).map_err(io)?;
        }
        fs::rename(&tmp, &final_path).map_err(io)?;

        let _ = fs::remove_file(&bak);
        Ok(())
    }

    fn load(&self, key: &str) -> Result<Vec<u8>, StoreError> {
        let (final_path, bak, _) = self.paths(key);
        match read(&final_path) {
            Ok(v) => Ok(v),
            Err(_) if bak.exists() => read(&bak),
            Err(e) => Err(e),
        }
    }

    fn delete(&self, key: &str) -> Result<(), StoreError> {
        let (final_path, bak, tmp) = self.paths(key);
        for p in [final_path, bak, tmp] {
            match fs::remove_file(&p) {
                Ok(()) => {}
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
                Err(e) => return Err(StoreError::Io(e.to_string())),
            }
        }
        Ok(())
    }
}

fn read(p: &Path) -> Result<Vec<u8>, StoreError> {
    match fs::read(p) {
        Ok(v) => Ok(v),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Err(StoreError::NotFound),
        Err(e) => Err(StoreError::Io(e.to_string())),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::storage::InMemory;

    fn tmp_root(name: &str) -> PathBuf {
        test_support::dir::temp_dir(&format!("blob-{name}"))
    }

    fn behaves_like_a_store(store: &dyn BlobStore) {
        assert!(matches!(store.load("k"), Err(StoreError::NotFound)));

        store.save("k", b"first").expect("置けない");
        assert_eq!(store.load("k").expect("読めない"), b"first");

        store.save("k", b"second").expect("置き直せない");
        assert_eq!(store.load("k").expect("読めない"), b"second");

        store.delete("k").expect("捨てられない");
        assert!(
            matches!(store.load("k"), Err(StoreError::NotFound)),
            "捨てたのに読めている"
        );

        store.delete("k").expect("無いものを捨てて失敗した");
    }

    #[test]
    fn the_disk_store_keeps_the_promise() {
        behaves_like_a_store(&DiskStore::new(tmp_root("promise")));
    }

    #[test]
    fn the_in_memory_store_keeps_the_promise() {
        behaves_like_a_store(&InMemory::new());
    }

    #[test]
    fn a_missing_blob_falls_back_to_the_previous_one() {
        let root = tmp_root("fallback");
        let store = DiskStore::new(root.clone());
        store.save("k", b"only").expect("置けない");

        fs::copy(root.join("k.blob"), root.join("k.bak")).expect("退避を作れない");
        fs::remove_file(root.join("k.blob")).expect("本体を消せない");

        assert_eq!(store.load("k").expect("退避から読めない"), b"only");
    }

    #[test]
    fn deleting_also_drops_the_fallback() {
        let root = tmp_root("delete-bak");
        let store = DiskStore::new(root.clone());
        store.save("k", b"only").expect("置けない");
        fs::copy(root.join("k.blob"), root.join("k.bak")).expect("退避を作れない");

        store.delete("k").expect("捨てられない");

        assert!(
            matches!(store.load("k"), Err(StoreError::NotFound)),
            "退避から戻ってきている"
        );
    }

    #[test]
    fn two_keys_do_not_share_a_file() {
        let store = DiskStore::new(tmp_root("two-keys"));
        store.save("a", b"for a").expect("置けない");
        store.save("b", b"for b").expect("置けない");

        assert_eq!(store.load("a").expect("読めない"), b"for a");
        assert_eq!(store.load("b").expect("読めない"), b"for b");
    }

    #[test]
    fn keys_that_differ_after_a_dot_do_not_share_a_file() {
        let store = DiskStore::new(tmp_root("dotted-keys"));
        store.save("x.1", b"one").expect("置けない");
        store.save("x.2", b"two").expect("置けない");

        assert_eq!(store.load("x.1").expect("読めない"), b"one");
        assert_eq!(store.load("x.2").expect("読めない"), b"two");
    }

    #[test]
    fn saving_creates_the_root() {
        let root = tmp_root("no-root").join("obs-shogi").join("index");
        let store = DiskStore::new(root);

        store.save("k", b"x").expect("ルートが無いと置けない");
        assert_eq!(store.load("k").expect("読めない"), b"x");
    }

    #[test]
    fn saving_again_leaves_no_fallback_behind() {
        let root = tmp_root("no-bak");
        let store = DiskStore::new(root.clone());
        store.save("k", b"first").expect("置けない");
        store.save("k", b"second").expect("置き直せない");

        assert!(!root.join("k.bak").exists(), "退避が残っている");
        assert!(!root.join("k.tmp").exists(), "作業中のファイルが残っている");
    }

    #[test]
    fn deleting_also_drops_a_leftover_temporary() {
        let root = tmp_root("delete-tmp");
        let store = DiskStore::new(root.clone());
        fs::write(root.join("k.tmp"), b"half").expect("作業中のファイルを作れない");

        store.delete("k").expect("捨てられない");

        assert!(!root.join("k.tmp").exists(), "作業中のファイルが残っている");
    }

    #[test]
    fn a_blob_that_cannot_be_read_is_not_reported_as_missing() {
        let root = tmp_root("unreadable");
        fs::create_dir_all(root.join("k.blob")).expect("フォルダを作れない");
        let store = DiskStore::new(root);

        assert!(
            matches!(store.load("k"), Err(StoreError::Io(_))),
            "読めないのに無いと答えた"
        );
        assert!(
            matches!(store.delete("k"), Err(StoreError::Io(_))),
            "消せないのに成功と答えた"
        );
    }

    #[test]
    fn a_failing_store_reports_the_failure() {
        assert!(matches!(
            InMemory::failing().save("k", b"x"),
            Err(StoreError::Io(_))
        ));
    }
}
