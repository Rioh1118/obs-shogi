//! 索引のキャッシュの保存と復元。キャッシュの名前と、同時に書き込む処理の制限を隠蔽する。

use std::path::Path;

use parking_lot::Mutex;

use crate::search::cache::format::{root_hash, IndexCodec};
use crate::search::catalog::Catalog;
use crate::search::store::contents::IndexContents;
use crate::storage::{self, BlobStore, Zstd};

static ONE_WRITER: Mutex<()> = Mutex::new(());

/// 索引と棋譜の一覧を、`blobs` に1つのキャッシュとして書き込む。同じ `root` の前のキャッシュは置き換える。
///
/// `contents` と `catalog` は、同じ時点の値である必要がある。時点が異なると、次に復元したときに、
/// `catalog` にない `FileId` が索引に残り、新しい棋譜の `FileId` と重複する。
/// 同時に呼び出した場合は、1つずつ順に書き込む。
///
/// # エラー
///
/// `blobs` への書き込みに失敗した場合に返す。
pub fn save(
    blobs: &dyn BlobStore,
    root: &Path,
    contents: &IndexContents,
    catalog: &Catalog,
) -> Result<(), String> {
    let _one_writer = ONE_WRITER.lock();
    storage::save(
        blobs,
        &Zstd(IndexCodec { root }),
        &cache_key(root),
        (contents, catalog),
    )
}

/// `blobs` のキャッシュから、`root` の索引と棋譜の一覧を復元する。
///
/// 復元した内容は、保存した時点のものである。その後の棋譜の変更は、差分の取り込みで適用する。
///
/// # エラー
///
/// キャッシュがない場合、バージョンまたはワークスペースが一致しない場合、内容の検査に合格しない場合に返す。
/// 呼び出し側は、全件を構築する。
pub fn restore(blobs: &dyn BlobStore, root: &Path) -> Result<(IndexContents, Catalog), String> {
    storage::load(blobs, &Zstd(IndexCodec { root }), &cache_key(root))
}

/// キャッシュの名前を返す。ワークスペースのパスのハッシュを16進で表記した64文字で、全部の OS でファイル名に使用できる。
fn cache_key(root: &Path) -> String {
    root_hash(root).to_hex().to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::kifu::format::KifuFormat;
    use crate::search::scan::KifuFile;
    use crate::search::store::fixtures::{key_of, one_file};
    use crate::storage::{InMemory, StoreError};

    #[test]
    fn two_projects_never_share_a_key() {
        let a = cache_key(Path::new("/tmp/project-a"));
        let b = cache_key(Path::new("/tmp/project-b"));
        assert_ne!(a, b, "別のプロジェクトが同じ名前になっている");
    }

    #[test]
    fn a_key_is_safe_as_a_file_name() {
        let k = cache_key(Path::new("/tmp/a b/日本語/../c"));
        assert_eq!(k.len(), 64, "16進64文字でない");
        assert!(
            k.chars().all(|c| c.is_ascii_hexdigit()),
            "16進以外が混ざっている: {k}"
        );
    }

    const ROOT: &str = "/tmp/obs-shogi-checkpoint";

    fn a_small_index() -> (IndexContents, Catalog) {
        let root = Path::new(ROOT);
        let (catalog, _) = Catalog::first(&[KifuFile {
            path: root.join("a.kif"),
            format: KifuFormat::Kif,
            size: 10,
            mtime_ms: 1,
        }]);
        let mut contents = IndexContents::default();
        contents.add(vec![one_file(1, key_of(1))]);
        (contents, catalog)
    }

    #[test]
    fn a_checkpoint_can_be_written_and_read_back() {
        let blobs = InMemory::default();
        let (contents, catalog) = a_small_index();
        save(&blobs, Path::new(ROOT), &contents, &catalog).expect("書けない");

        let (contents, back) = restore(&blobs, Path::new(ROOT)).expect("読み戻せない");
        assert_eq!(contents.find(key_of(1)).len(), 1);
        assert_eq!(back.by_path(), catalog.by_path());
    }

    #[test]
    fn restoring_without_a_checkpoint_fails() {
        assert!(restore(&InMemory::default(), Path::new(ROOT)).is_err());
    }

    #[test]
    fn a_failing_store_makes_the_checkpoint_fail() {
        struct Failing;
        impl BlobStore for Failing {
            fn save(&self, _: &str, _: &[u8]) -> Result<(), StoreError> {
                Err(StoreError::Io("disk full".to_owned()))
            }
            fn load(&self, _: &str) -> Result<Vec<u8>, StoreError> {
                Err(StoreError::NotFound)
            }
            fn delete(&self, _: &str) -> Result<(), StoreError> {
                Ok(())
            }
        }
        let (contents, catalog) = a_small_index();
        assert!(save(&Failing, Path::new(ROOT), &contents, &catalog).is_err());
    }

    #[test]
    fn a_checkpoint_of_another_project_is_refused_even_under_the_same_key() {
        let blobs = InMemory::default();
        let (contents, catalog) = a_small_index();
        let (mine, other) = (Path::new(ROOT), Path::new("/tmp/other"));
        save(&blobs, mine, &contents, &catalog).expect("書けない");
        let bytes = blobs.load(&cache_key(mine)).expect("ない");
        blobs.save(&cache_key(other), &bytes).expect("書けない");

        let error = restore(&blobs, other).map(|_| ()).expect_err("受け入れた");
        assert!(error.contains("root hash"), "{error}");
    }
}
