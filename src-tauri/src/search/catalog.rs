//! ワークスペースの棋譜の一覧。`FileId` の割り当てと、前の走査との差分の計算を隠蔽する。

use std::collections::{HashMap, HashSet};
use std::path::Path;

use crate::search::scan::{KifuFile, Scan};
use crate::search::types::FileId;

/// 最後の走査で検出した棋譜と、割り当てた `FileId`。
///
/// `FileId` は、一覧から削除した棋譜の値を再使用しない。索引に、削除した棋譜の出現が残るためである。
#[derive(Debug, Clone, Default)]
pub struct Catalog {
    /// キーは `path_key` の戻り値である
    files: HashMap<String, CatalogedFile>,
    next_id: FileId,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CatalogedFile {
    pub file_id: FileId,
    pub file: KifuFile,
}

/// 索引に適用する、前の走査との差分。
#[derive(Debug, Default)]
pub struct Changes {
    pub removed: Vec<FileId>,
    /// 追加された棋譜と、変更された棋譜。パスの順である
    pub to_read: Vec<CatalogedFile>,
}

impl Changes {
    pub fn len(&self) -> usize {
        self.removed.len() + self.to_read.len()
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
}

impl Catalog {
    /// 走査で検出した棋譜に、パスの順に、1から `FileId` を割り当てる。
    ///
    /// 戻り値の2つ目は、索引を作成する全部の棋譜である。
    pub fn first(files: &[KifuFile]) -> (Self, Vec<CatalogedFile>) {
        let mut catalog = Self {
            files: HashMap::with_capacity(files.len()),
            next_id: 1,
        };
        let changes = catalog.update(files, |_, _| true);
        (catalog, changes.to_read)
    }

    /// 保存した棋譜の一覧と `FileId` から作成する。
    ///
    /// # エラー
    ///
    /// 2つの引数の棋譜が一致しない場合に返す。
    pub fn restored(
        files: Vec<KifuFile>,
        mut ids: HashMap<String, FileId>,
        next_id: FileId,
    ) -> Result<Self, String> {
        let files = files
            .into_iter()
            .map(|file| {
                let key = path_key(&file.path);
                match ids.remove(&key) {
                    Some(file_id) => Ok((key, CatalogedFile { file_id, file })),
                    None => Err(format!("no file_id for {key}")),
                }
            })
            .collect::<Result<_, _>>()?;
        match ids.keys().next() {
            Some(key) => Err(format!("file_id without a scanned file: {key}")),
            None => Ok(Self { files, next_id }),
        }
    }

    pub fn len(&self) -> usize {
        self.files.len()
    }

    pub fn is_empty(&self) -> bool {
        self.files.is_empty()
    }

    /// 次に検出した棋譜に割り当てる `FileId`
    pub fn next_id(&self) -> FileId {
        self.next_id
    }

    /// パスの順に、キーと棋譜を返す。
    pub fn by_path(&self) -> Vec<(&str, &CatalogedFile)> {
        let mut files: Vec<_> = self.files.iter().map(|(k, f)| (k.as_str(), f)).collect();
        files.sort_unstable_by(|(_, a), (_, b)| a.file.path.cmp(&b.file.path));
        files
    }

    /// 一覧を新しい走査の結果に合わせて、差分を返す。
    ///
    /// 大きさと更新時刻が等しいファイルは、内容が異なっていても、変更されていないファイルとして扱う。
    ///
    /// 読み取れなかった場所にある棋譜は、削除されたとは限らないので、一覧に残す。戻り値の2つ目は、
    /// 棋譜を残した場所の集合である。パスが分からない失敗がある走査では、どの棋譜も削除しない。
    pub fn rescanned(&mut self, scan: &Scan) -> (Changes, HashSet<String>) {
        let unreadable: HashSet<&str> = scan
            .unreadable
            .iter()
            .map(|place| place.trim_end_matches('/'))
            .collect();
        let mut carried = HashSet::new();
        let changes = self.update(&scan.files, |key, _| {
            let place = Path::new(key)
                .ancestors()
                .find(|a| unreadable.contains(a.to_string_lossy().as_ref()));
            if let Some(place) = place {
                carried.insert(place.to_string_lossy().into_owned());
            }
            place.is_some() || scan.unknown_gaps
        });
        (changes, carried)
    }

    fn update(
        &mut self,
        found: &[KifuFile],
        mut keeps_missing: impl FnMut(&str, &CatalogedFile) -> bool,
    ) -> Changes {
        let mut found: Vec<(String, &KifuFile)> =
            found.iter().map(|f| (path_key(&f.path), f)).collect();
        found.sort_unstable_by(|(_, a), (_, b)| a.path.cmp(&b.path));
        let mut keys = HashSet::with_capacity(found.len());
        found.retain(|(key, _)| keys.insert(key.clone()));

        let mut changes = Changes::default();
        self.files.retain(|key, cataloged| {
            let stays = keys.contains(key) || keeps_missing(key, cataloged);
            if !stays {
                changes.removed.push(cataloged.file_id);
            }
            stays
        });

        for (key, file) in found {
            let file_id = match self.files.get_mut(&key) {
                Some(known) if known.file.is_unchanged(file) => {
                    known.file = file.clone();
                    continue;
                }
                Some(known) => known.file_id,
                None => {
                    self.next_id += 1;
                    self.next_id - 1
                }
            };
            let cataloged = CatalogedFile {
                file_id,
                file: file.clone(),
            };
            self.files.insert(key, cataloged.clone());
            changes.to_read.push(cataloged);
        }
        changes
    }

    /// `paths` の棋譜だけの大きさと更新時刻を取得し直して、差分を返す。
    ///
    /// 一覧にない棋譜、または削除された棋譜がある場合は、一覧を変更しないで `None` を返す。
    /// この場合は、全体の走査が必要である。
    pub fn restat<'a>(&mut self, paths: impl IntoIterator<Item = &'a Path>) -> Option<Changes> {
        let restated: Vec<(String, KifuFile)> = paths
            .into_iter()
            .map(|path| {
                let key = path_key(path);
                let file = KifuFile::stat(&self.files.get(&key)?.file.path)?;
                Some((key, file))
            })
            .collect::<Option<_>>()?;

        let mut changes = Changes::default();
        for (key, file) in restated {
            if let Some(known) = self
                .files
                .get_mut(&key)
                .filter(|known| !known.file.is_unchanged(&file))
            {
                known.file = file;
                changes.to_read.push(known.clone());
            }
        }
        changes
            .to_read
            .sort_by(|a, b| a.file.path.cmp(&b.file.path));
        Some(changes)
    }
}

/// パスを `Catalog` のキーに変換する。
///
/// 正規化しないので、同じファイルでも表記が異なるパスは、別のキーになる。キーは索引のキャッシュに保存する。
pub fn path_key(path: &Path) -> String {
    path.to_string_lossy().into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::kifu::format::KifuFormat;
    use crate::search::scan::scan;
    use std::path::PathBuf;
    use test_support::dir::temp_dir;

    fn file(path: &str, size: u64, mtime_ms: u64) -> KifuFile {
        KifuFile {
            path: PathBuf::from(path),
            format: KifuFormat::Kif,
            size,
            mtime_ms,
        }
    }

    fn whole(files: Vec<KifuFile>) -> Scan {
        Scan {
            files,
            unreadable: Vec::new(),
            unknown_gaps: false,
        }
    }

    fn read_paths(changes: &Changes) -> Vec<(FileId, String)> {
        changes
            .to_read
            .iter()
            .map(|f| (f.file_id, path_key(&f.file.path)))
            .collect()
    }

    #[test]
    fn paths_with_the_same_key_are_read_once() {
        let (catalog, to_read) = Catalog::first(&[file("/k/a.kif", 1, 1), file("/k/a.kif", 2, 2)]);

        assert_eq!(catalog.len(), 1);
        assert_eq!(to_read.len(), 1);
    }

    #[cfg(unix)]
    #[test]
    fn names_that_are_not_utf8_are_not_read_again_without_a_change() {
        use std::ffi::OsStr;
        use std::os::unix::ffi::OsStrExt;

        let named = |name: &[u8], size| KifuFile {
            path: Path::new("/k").join(OsStr::from_bytes(name)),
            ..file("", size, 1)
        };
        let found = whole(vec![
            named(b"a\xfe.kif", 1),
            named(b"a\xfe1.kif", 1),
            named(b"a\xff.kif", 2),
        ]);

        let (mut catalog, to_read) = Catalog::first(&found.files);
        assert_eq!(to_read.len(), 2, "同じキーの棋譜を2回読み取る");
        assert!(catalog.rescanned(&found).0.is_empty());

        let saved = catalog.by_path();
        let ids = saved.iter().map(|(k, f)| (k.to_string(), f.file_id));
        let files = saved.iter().map(|(k, f)| KifuFile {
            path: PathBuf::from(k),
            ..f.file.clone()
        });
        let mut restored = Catalog::restored(files.collect(), ids.collect(), catalog.next_id())
            .expect("復元できない");
        assert!(restored.rescanned(&found).0.is_empty());
        assert!(
            restored
                .by_path()
                .iter()
                .all(|(_, f)| found.files.contains(&f.file)),
            "変換した後のパスが残ると、書き換えられた棋譜だけを確認できない"
        );
    }

    #[test]
    fn file_ids_are_dense_from_one_in_the_order_of_the_paths() {
        let (catalog, to_read) = Catalog::first(&[
            file("/w/c.kif", 1, 1),
            file("/w/a.kif", 1, 1),
            file("/w/b.kif", 1, 1),
        ]);

        let ids: Vec<_> = to_read
            .iter()
            .map(|f| (f.file_id, f.file.path.to_str().expect("UTF-8")))
            .collect();
        assert_eq!(ids, [(1, "/w/a.kif"), (2, "/w/b.kif"), (3, "/w/c.kif")]);
        assert_eq!((catalog.len(), catalog.next_id()), (3, 4));
    }

    #[test]
    fn a_changed_size_or_mtime_is_read_again_under_the_same_id() {
        let (catalog, _) = Catalog::first(&[file("/w/a.kif", 10, 1), file("/w/b.kif", 10, 1)]);

        for changed in [file("/w/b.kif", 11, 1), file("/w/b.kif", 10, 2)] {
            let mut next = catalog.clone();
            let (changes, _) = next.rescanned(&whole(vec![file("/w/a.kif", 10, 1), changed]));
            assert_eq!(read_paths(&changes), [(2, "/w/b.kif".to_owned())]);
            assert!(changes.removed.is_empty());
            assert_eq!(next.next_id(), 3);
        }
    }

    #[test]
    fn the_same_size_and_mtime_is_treated_as_unchanged() {
        let (mut catalog, _) = Catalog::first(&[file("/w/a.kif", 10, 1)]);
        let (changes, _) = catalog.rescanned(&whole(vec![file("/w/a.kif", 10, 1)]));
        assert!(changes.is_empty(), "{changes:?}");
    }

    #[test]
    fn a_new_file_does_not_take_the_id_of_a_removed_one() {
        let (mut catalog, _) = Catalog::first(&[file("/w/gone.kif", 1, 1)]);

        let (changes, _) = catalog.rescanned(&whole(vec![file("/w/new.kif", 1, 1)]));

        assert_eq!(changes.removed, [1]);
        assert_eq!(read_paths(&changes), [(2, "/w/new.kif".to_owned())]);
        assert_eq!(changes.len(), 2);
        assert_eq!(catalog.len(), 1);

        let (changes, _) = catalog.rescanned(&whole(vec![
            file("/w/new.kif", 1, 1),
            file("/w/gone.kif", 1, 1),
        ]));
        assert_eq!(read_paths(&changes), [(3, "/w/gone.kif".to_owned())]);
    }

    #[test]
    fn a_file_under_an_unreadable_place_is_not_reported_as_removed() {
        let (mut catalog, _) = Catalog::first(&[
            file("/w/closed/a.kif", 1, 1),
            file("/w/closed/sub/b.kif", 1, 1),
            file("/w/closed2/c.kif", 1, 1),
            file("/w/open/d.kif", 1, 1),
        ]);

        let (changes, carried) = catalog.rescanned(&Scan {
            files: vec![file("/w/open/d.kif", 1, 1)],
            unreadable: vec!["/w/closed/".to_owned(), "/w/other".to_owned()],
            unknown_gaps: false,
        });

        assert_eq!(changes.removed, [3], "読める場所の削除だけが当たるべき");
        assert_eq!(
            carried,
            HashSet::from(["/w/closed".to_owned()]),
            "棋譜を残した場所を、1つずつ返していない"
        );
        assert_eq!(catalog.len(), 3);
    }

    #[test]
    fn nothing_is_removed_when_the_unread_place_is_unknown() {
        let (mut catalog, _) = Catalog::first(&[file("/w/a.kif", 1, 1), file("/w/b.kif", 1, 1)]);

        let (changes, carried) = catalog.rescanned(&Scan {
            files: vec![file("/w/b.kif", 2, 1)],
            unreadable: Vec::new(),
            unknown_gaps: true,
        });

        assert_eq!(read_paths(&changes), [(2, "/w/b.kif".to_owned())]);
        assert!(changes.removed.is_empty() && carried.is_empty());
        assert_eq!(catalog.len(), 2);
    }

    #[test]
    fn the_place_in_a_real_scan_is_spelled_like_the_keys() {
        #[cfg(unix)]
        {
            use std::fs::{self, Permissions};
            use std::os::unix::fs::PermissionsExt;

            let dir = temp_dir("catalog-carry");
            let closed = dir.join("closed");
            fs::create_dir_all(&closed).expect("テスト用のディレクトリ");
            fs::write(closed.join("a.kif"), b"x").expect("下ごしらえ");
            let (mut catalog, _) = Catalog::first(&scan(&dir).expect("1回目").files);

            fs::set_permissions(&closed, Permissions::from_mode(0o000)).expect("権限を落とす");
            let after = scan(&dir);
            fs::set_permissions(&closed, Permissions::from_mode(0o755)).expect("権限を戻す");
            let _ = fs::remove_dir_all(&dir);

            let after = after.expect("2回目");
            let unreadable: HashSet<String> = after.unreadable.iter().cloned().collect();
            let (changes, carried) = catalog.rescanned(&after);
            assert!(changes.is_empty(), "{changes:?}");
            assert_eq!(carried, unreadable);
            assert_eq!(carried.len(), 1);
        }
    }

    #[test]
    fn rechecking_a_rewritten_kifu_matches_a_full_rescan() {
        let dir = temp_dir("catalog-restat")
            .canonicalize()
            .expect("揃えられない");
        std::fs::create_dir_all(dir.join("2026")).expect("作れない");
        let a = dir.join("2026/a.kif");
        std::fs::write(&a, "1").expect("書けない");
        std::fs::write(dir.join("b.csa"), "1").expect("書けない");
        let (catalog, _) = Catalog::first(&scan(&dir).expect("走査できない").files);

        std::fs::write(&a, "12345").expect("書けない");
        let a = catalog.by_path()[0].1.file.path.clone();
        let (mut only, mut all) = (catalog.clone(), catalog);
        let changes = only
            .restat([a.as_path()])
            .expect("書き換えだけなのに全件へ回した");
        let (rescanned, _) = all.rescanned(&scan(&dir).expect("走査できない"));
        let _ = std::fs::remove_dir_all(&dir);

        assert_eq!(changes.to_read.len(), 1);
        assert_eq!(changes.to_read, rescanned.to_read);
        assert_eq!(only.by_path(), all.by_path());
    }

    #[test]
    fn anything_but_a_rewrite_needs_a_full_rescan() {
        let dir = temp_dir("catalog-fallback")
            .canonicalize()
            .expect("揃えられない");
        let [a, gone, new] = ["a.kif", "gone.kif", "new.kif"].map(|name| dir.join(name));
        std::fs::write(&a, "1").expect("書けない");
        std::fs::write(&gone, "1").expect("書けない");
        let (catalog, _) = Catalog::first(&scan(&dir).expect("走査できない").files);
        std::fs::write(&a, "12345").expect("書けない");
        std::fs::remove_file(&gone).expect("消せない");
        std::fs::write(&new, "1").expect("書けない");
        std::fs::create_dir(dir.join("D")).expect("作れない");

        for other in [new, gone, dir.join("D"), dir.clone()] {
            let paths = [a.as_path(), other.as_path()];
            let mut tried = catalog.clone();
            assert!(tried.restat(paths).is_none(), "{other:?}");
            assert_eq!(tried.by_path(), catalog.by_path(), "{other:?}");
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_saved_list_that_does_not_match_its_ids_is_refused() {
        let files = || vec![file("/w/a.kif", 1, 1)];
        let ids = |paths: &[&str]| paths.iter().map(|p| ((*p).to_owned(), 1)).collect();

        assert!(Catalog::restored(files(), ids(&["/w/a.kif"]), 2).is_ok());
        assert!(Catalog::restored(files(), ids(&[]), 2).is_err());
        assert!(Catalog::restored(files(), ids(&["/w/a.kif", "/w/b.kif"]), 2).is_err());
    }
}
