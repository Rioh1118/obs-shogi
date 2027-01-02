use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use parking_lot::Mutex;
use serde_json::{json, Value};
use tokio::sync::mpsc::UnboundedSender;
use tokio::sync::Notify;
use tokio::time::{sleep, timeout};

use crate::search::catalog::Catalog;
use crate::search::events::{EventSink, SearchEvent};
use crate::search::indexing::host::IndexHost;
use crate::search::indexing::index_files::{index_files, IndexingPace, Tally};
use crate::search::indexing::open::Indexer;
use crate::search::indexing::run::IndexRun;
use crate::search::position::position_key::position_key_from_sfen;
use crate::search::scan::scan;
use crate::search::status::IndexStatus;
use crate::search::store::index_store::{IndexStore, Restart, Superseded};
use crate::search::types::IndexState;
use crate::search::warnings::{indexing_crashed, IndexWarnPayload};
use crate::storage::{BlobStore, DiskStore};
use crate::workspace::watch::ChangedPaths;

const AFTER_76FU: &str = "lnsgkgsnl/1r5b1/ppppppppp/9/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL w - 2";
const AFTER_26FU: &str = "lnsgkgsnl/1r5b1/ppppppppp/9/9/7P1/PPPPPPP1P/1B5R1/LNSGKGSNL w - 2";

fn kif(first_move: &str) -> String {
    format!("手合割：平手\n手数----指手---------消費時間--\n   1 {first_move}\n")
}

/// 発行したイベントと、登録された送信先を記録する `IndexHost`。
struct Recorder {
    blobs: PathBuf,
    events: Mutex<Vec<(&'static str, Value)>>,
    emitted: Notify,
    fed: Mutex<Vec<(PathBuf, UnboundedSender<ChangedPaths>)>>,
    /// 最初の `Ready` を発行した時点で、1回だけ呼び出す
    on_ready: Mutex<Option<Box<dyn FnOnce() + Send>>>,
}

impl EventSink for Recorder {
    fn emit(&self, event: SearchEvent) {
        let recorded = match event {
            SearchEvent::IndexState(payload) => ("state", json!(payload)),
            SearchEvent::IndexProgress(payload) => ("progress", json!(payload)),
            SearchEvent::IndexWarn(payload) => ("warn", json!(payload)),
            other => panic!("索引の準備が発行しないイベント: {other:?}"),
        };
        if recorded.1["state"] == "Ready" {
            if let Some(run) = self.on_ready.lock().take() {
                run();
            }
        }
        self.events.lock().push(recorded);
        self.emitted.notify_one();
    }
}

impl IndexHost for Recorder {
    fn cache(&self) -> Result<Box<dyn BlobStore>, String> {
        Ok(Box::new(DiskStore::new(self.blobs.clone())))
    }

    fn watch(&self, _root: &Path) -> Result<(), String> {
        Ok(())
    }

    fn feed(&self, root: &Path, changed: UnboundedSender<ChangedPaths>) -> bool {
        self.fed.lock().push((root.to_path_buf(), changed));
        true
    }
}

/// 一時的なワークスペースと、その索引を準備する値。
struct Bench {
    dir: PathBuf,
    host: Arc<Recorder>,
    store: Arc<IndexStore>,
    indexer: Indexer,
}

impl Bench {
    fn new(tag: &str) -> Self {
        let dir = test_support::dir::temp_dir(tag)
            .canonicalize()
            .expect("解決できない");
        let store = Arc::<IndexStore>::default();
        let bench = Self {
            host: Arc::new(Recorder {
                blobs: dir.join("blobs"),
                events: Mutex::default(),
                emitted: Notify::new(),
                fed: Mutex::default(),
                on_ready: Mutex::default(),
            }),
            indexer: Indexer::new(store.clone()),
            store,
            dir,
        };
        fs::create_dir(bench.root()).expect("作れない");
        bench
    }

    fn root(&self) -> PathBuf {
        self.dir.join("ws")
    }

    fn write(&self, name: &str, body: &str) -> PathBuf {
        let path = self.root().join(name);
        fs::write(&path, body).expect("書けない");
        path
    }

    /// アプリを再起動した場合と同じく、キャッシュだけを引き継ぐ。
    fn restart(&mut self) {
        self.store = Arc::default();
        self.indexer = Indexer::new(self.store.clone());
        self.host.events.lock().clear();
    }

    async fn open(&self, root: &Path) -> Result<u32, String> {
        self.indexer
            .open(self.host.clone(), root.to_path_buf())
            .await
            .map_err(|e| e.to_string())
    }

    /// 開いた直後の走査が完了するまで待つ。全件の構築の後は、構築と走査が、1回ずつ `Ready` を発行する。
    async fn open_until_ready(&self) -> u32 {
        let total = self.open(&self.root()).await.expect("開けない");
        self.until(|| {
            let states = self.of("state");
            let count = |name: &str| states.iter().filter(|s| s["state"] == name).count();
            let expected = 1 + count("Building").min(1);
            (count("Ready") >= expected).then_some(())
        })
        .await;
        total
    }

    /// 最後に発行した状態が `state` になるまで待つ。
    async fn until_state(&self, state: &str) -> Value {
        self.until(|| {
            let last = self.of("state").pop()?;
            (last["state"] == state).then_some(last)
        })
        .await
    }

    async fn until<T>(&self, mut found: impl FnMut() -> Option<T>) -> T {
        let waiting = async {
            loop {
                if let Some(found) = found() {
                    return found;
                }
                tokio::select! {
                    () = self.host.emitted.notified() => {}
                    () = sleep(Duration::from_millis(20)) => {}
                }
            }
        };
        timeout(Duration::from_secs(20), waiting)
            .await
            .unwrap_or_else(|_| panic!("待っても来ない: {:#?}", self.host.events.lock()))
    }

    fn of(&self, kind: &str) -> Vec<Value> {
        let events = self.host.events.lock();
        let of_kind = events.iter().filter(|(k, _)| *k == kind);
        of_kind.map(|(_, payload)| payload.clone()).collect()
    }

    fn states(&self) -> Vec<String> {
        let mut states: Vec<String> = self
            .of("state")
            .iter()
            .map(|s| s["state"].as_str().expect("状態").to_owned())
            .collect();
        states.dedup();
        states
    }

    async fn until_fed(&self) {
        self.until(|| self.host.fed.lock().last().map(|_| ())).await;
    }

    /// 最後に登録された送信先に、変更されたパスを通知して、取り込みの完了を待つ。
    async fn change(&self, paths: &[&Path]) -> Value {
        self.until_fed().await;
        self.host.events.lock().clear();
        let changed: ChangedPaths = paths.iter().map(|p| p.to_path_buf()).collect();
        let fed = self.host.fed.lock().last().map(|(_, tx)| tx.clone());
        fed.expect("登録されていない")
            .send(changed)
            .expect("取り込むタスクが終了している");
        self.until_state("Ready").await
    }

    fn hits(&self, sfen: &str) -> Vec<String> {
        let key = position_key_from_sfen(sfen).expect("SFEN");
        let snapshot = self.store.snapshot();
        let contents = snapshot.contents();
        let mut names: Vec<String> = contents
            .find(key)
            .iter()
            .map(|occ| {
                let entry = contents.files().get(occ.file_id).expect("棋譜");
                let name = Path::new(&*entry.path).file_name().expect("名前");
                name.to_string_lossy().into_owned()
            })
            .collect();
        names.sort();
        names
    }

    async fn until_checkpointed(&self) {
        self.until(|| {
            let blobs = fs::read_dir(&self.host.blobs).ok()?;
            let written = blobs
                .flatten()
                .any(|f| f.path().extension().is_some_and(|e| e == "blob"));
            written.then_some(())
        })
        .await;
    }
}

impl Drop for Bench {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.dir);
    }
}

fn state(state: &str, indexed: u32, total: u32) -> Value {
    json!({
        "state": state, "dirtyCount": 0, "indexedFiles": indexed, "totalFiles": total,
        "scanFailed": false, "partiallyUnreadable": false,
    })
}

#[tokio::test(flavor = "multi_thread")]
async fn a_workspace_without_a_cache_is_built_from_every_kifu() {
    let bench = Bench::new("open-build");
    bench.write("a.kif", &kif("７六歩(77)"));
    bench.write("b.kif", &kif("２六歩(27)"));
    let broken = bench.write("broken.kif", &kif("５五歩(56)"));
    bench.write("empty.kif", "");

    assert_eq!(bench.open_until_ready().await, 4);

    assert_eq!(bench.states(), ["Restoring", "Building", "Ready"]);
    assert_eq!(bench.of("state")[0], state("Restoring", 0, 0));
    assert_eq!(bench.of("state")[1], state("Building", 0, 4));
    assert_eq!(bench.of("state").pop(), Some(state("Ready", 2, 4)));
    assert_eq!(
        bench.of("progress").pop(),
        Some(json!({ "currentPath": "", "doneFiles": 4, "totalFiles": 4 }))
    );
    let warnings = bench.of("warn");
    assert_eq!(warnings.len(), 1, "{warnings:?}");
    assert_eq!(warnings[0]["kind"], "file");
    assert_eq!(warnings[0]["path"], json!(broken));

    assert!(bench.store.snapshot().is_ready());
    assert_eq!(bench.hits(AFTER_76FU), ["a.kif"]);
    assert_eq!(bench.hits(AFTER_26FU), ["b.kif"]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_restored_index_takes_in_what_changed_while_the_app_was_closed() {
    let mut bench = Bench::new("open-restore");
    bench.write("changed.kif", &kif("７六歩(77)"));
    let gone = bench.write("gone.kif", &kif("７六歩(77)"));
    bench.write("same.kif", &kif("７六歩(77)"));
    bench.open_until_ready().await;
    bench.until_checkpointed().await;

    bench.restart();
    bench.write("changed.kif", &format!("{}*指した\n", kif("２六歩(27)")));
    bench.write("new.kif", &kif("２六歩(27)"));
    fs::remove_file(gone).expect("消せない");
    assert_eq!(bench.open_until_ready().await, 3);

    assert_eq!(bench.states(), ["Restoring", "Updating", "Ready"]);
    assert_eq!(bench.of("state")[1], state("Updating", 3, 3));
    let updating = &bench.of("state")[2];
    assert_eq!(
        (&updating["dirtyCount"], &updating["totalFiles"]),
        (&json!(3), &json!(3))
    );
    assert_eq!(bench.of("state").pop(), Some(state("Ready", 3, 3)));
    assert!(bench.store.snapshot().is_ready());
    assert_eq!(bench.hits(AFTER_76FU), ["same.kif"]);
    assert_eq!(bench.hits(AFTER_26FU), ["changed.kif", "new.kif"]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_kifu_changed_during_the_build_is_taken_in_without_another_change() {
    let bench = Bench::new("open-build-change");
    let a = bench.write("a.kif", &kif("７六歩(77)"));
    let rewritten = format!("{}*指した\n", kif("２六歩(27)"));
    *bench.host.on_ready.lock() = Some(Box::new(move || {
        fs::write(a, rewritten).expect("書けない");
    }));

    bench.open_until_ready().await;

    assert_eq!(bench.hits(AFTER_26FU), ["a.kif"]);
    assert!(
        bench.hits(AFTER_76FU).is_empty(),
        "構築の間に変更した棋譜の、前の局面が残った"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_restored_index_without_changes_becomes_ready() {
    let mut bench = Bench::new("open-same");
    bench.write("a.kif", &kif("７六歩(77)"));
    bench.open_until_ready().await;
    bench.until_checkpointed().await;

    bench.restart();
    bench.open_until_ready().await;

    assert_eq!(bench.of("state").len(), 3, "{:?}", bench.of("state"));
    assert!(bench.of("progress").is_empty());
    assert!(bench.store.snapshot().is_ready());
    assert_eq!(bench.hits(AFTER_76FU), ["a.kif"]);
}

#[tokio::test(flavor = "multi_thread")]
async fn changes_from_the_watch_are_taken_in() {
    let bench = Bench::new("open-watch");
    let a = bench.write("a.kif", &kif("７六歩(77)"));
    bench.write("b.kif", &kif("７六歩(77)"));
    bench.open_until_ready().await;

    let b = bench.write("b.kif", &format!("{}*指した\n", kif("２六歩(27)")));
    assert_eq!(bench.change(&[&b]).await, state("Ready", 2, 2));
    assert_eq!(bench.hits(AFTER_26FU), ["b.kif"]);
    assert_eq!(bench.states(), ["Updating", "Ready"]);

    bench.write("b.kif", &kif("５五歩(56)"));
    assert_eq!(bench.change(&[&b]).await, state("Ready", 1, 2));
    assert!(
        bench.hits(AFTER_26FU).is_empty(),
        "読めなくなった棋譜の前の局面が残った"
    );
    assert_eq!(bench.of("warn").len(), 1);

    fs::remove_file(&a).expect("消せない");
    assert_eq!(bench.change(&[&a]).await, state("Ready", 0, 1));
    assert!(bench.hits(AFTER_76FU).is_empty());
    assert_eq!(
        bench.of("progress"),
        [json!({ "currentPath": "", "doneFiles": 1, "totalFiles": 1 })]
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_change_without_a_difference_only_reports_ready() {
    let bench = Bench::new("open-nodiff");
    let a = bench.write("a.kif", &kif("７六歩(77)"));
    bench.open_until_ready().await;

    for _ in 0..2 {
        bench.change(&[&a]).await;
        assert_eq!(bench.of("state"), [state("Ready", 1, 1)]);
    }
    assert!(bench.store.snapshot().is_ready());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_failed_rescan_keeps_the_index_and_says_so() {
    let bench = Bench::new("open-lost");
    bench.write("a.kif", &kif("７六歩(77)"));
    bench.open_until_ready().await;
    bench.until_fed().await;
    fs::rename(bench.root(), bench.dir.join("moved")).expect("移せない");

    let last = bench.change(&[&bench.root()]).await;

    let mut expected = state("Ready", 1, 1);
    expected["scanFailed"] = json!(true);
    assert_eq!(last, expected);
    assert_eq!(bench.of("warn")[0]["kind"], "place");
    assert!(bench.store.snapshot().is_ready());
    assert_eq!(
        bench.hits(AFTER_76FU),
        ["a.kif"],
        "最後に読めた索引が消えた"
    );

    fs::rename(bench.dir.join("moved"), bench.root()).expect("戻せない");
    assert_eq!(bench.change(&[&bench.root()]).await, state("Ready", 1, 1));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_restored_index_becomes_ready_even_when_the_first_scan_fails() {
    let mut bench = Bench::new("open-restored-lost");
    bench.write("a.kif", &kif("７六歩(77)"));
    bench.open_until_ready().await;
    bench.until_checkpointed().await;
    fs::remove_dir_all(bench.root()).expect("消せない");

    bench.restart();
    bench.open_until_ready().await;

    let mut expected = state("Ready", 1, 1);
    expected["scanFailed"] = json!(true);
    assert_eq!(bench.of("state").pop(), Some(expected));
    assert_eq!(bench.of("warn").len(), 1);
    assert!(bench.store.snapshot().is_ready());
    assert_eq!(bench.hits(AFTER_76FU), ["a.kif"]);
}

#[test]
fn a_run_of_a_previous_workspace_neither_writes_nor_emits() {
    let bench = Bench::new("superseded-run");
    let start = || IndexRun::restart(bench.host.clone(), bench.store.clone(), Restart::Building);
    let previous = start();
    let path = Path::new("/previous/a.kif");
    let warning = || IndexWarnPayload::file(path, indexing_crashed());

    assert_eq!(previous.warn(warning()), Ok(()));
    assert_eq!(previous.progress(path, 1, 2), Ok(()));
    assert_eq!(previous.announce(IndexStatus::Restoring), Ok(()));
    assert_eq!(bench.host.events.lock().len(), 3);

    let _next = start();
    assert_eq!(previous.warn(warning()), Err(Superseded));
    assert_eq!(previous.progress(path, 1, 2), Err(Superseded));
    assert_eq!(previous.announce(IndexStatus::Restoring), Err(Superseded));
    assert_eq!(previous.set_state(IndexState::Ready), Err(Superseded));
    assert_eq!(previous.edit(|_| panic!("書き込んだ")), Err(Superseded));
    assert_eq!(
        bench.host.events.lock().len(),
        3,
        "前の警告か進行を発行した"
    );
    assert!(!bench.store.snapshot().is_ready());
}

#[tokio::test(flavor = "multi_thread")]
async fn the_tally_counts_only_the_indexed_kifu_as_indexed() {
    let bench = Bench::new("tally");
    bench.write("a.kif", &kif("７六歩(77)"));
    bench.write("broken.kif", &kif("５五歩(56)"));
    let (_, files) = Catalog::first(&scan(&bench.root()).expect("走査できない").files);
    let run = IndexRun::restart(bench.host.clone(), bench.store.clone(), Restart::Building);
    let every_file = IndexingPace {
        commit_every: 1,
        report_every: Duration::ZERO,
    };

    let mut reported = Vec::new();
    index_files(&run, files, every_file, |_, tally| {
        reported.push(tally);
        Ok(())
    })
    .await
    .expect("開き直していない");

    assert_eq!(reported.len(), 2);
    let whole = Tally {
        done: 2,
        indexed: 1,
    };
    assert_eq!(reported.pop(), Some(whole));
}

#[tokio::test(flavor = "multi_thread")]
async fn the_tasks_of_a_previous_workspace_stop_without_another_change() {
    let bench = Bench::new("open-stop");
    bench.open_until_ready().await;
    bench.until_fed().await;
    let (_, to_previous) = bench.host.fed.lock()[0].clone();
    assert!(!to_previous.is_closed());

    let next = bench.dir.join("next");
    fs::create_dir(&next).expect("作れない");
    bench.open(&next).await.expect("開けない");

    bench.until(|| to_previous.is_closed().then_some(())).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_workspace_opened_during_a_build_replaces_it() {
    let bench = Bench::new("open-during-build");
    for i in 0..300 {
        bench.write(&format!("{i}.kif"), &kif("７六歩(77)"));
    }
    let next = bench.dir.join("next");
    fs::create_dir(&next).expect("作れない");
    fs::write(next.join("b.kif"), kif("２六歩(27)")).expect("書けない");

    bench.open(&bench.root()).await.expect("開けない");
    bench.open(&next).await.expect("開けない");
    bench
        .until(|| (bench.of("state").pop() == Some(state("Ready", 1, 1))).then_some(()))
        .await;
    bench.until_fed().await;

    assert!(bench.hits(AFTER_76FU).is_empty());
    assert_eq!(bench.hits(AFTER_26FU), ["b.kif"]);
    let fed: Vec<_> = bench
        .host
        .fed
        .lock()
        .iter()
        .map(|(r, _)| r.clone())
        .collect();
    assert_eq!(fed, [next], "前の構築が、変更を取り込むタスクを開始した");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_build_that_cannot_scan_never_becomes_ready() {
    let bench = Bench::new("open-missing");

    let error = bench.open(&bench.dir.join("missing")).await;

    assert!(error.expect_err("開けた").contains("見つかりません"));
    assert_eq!(bench.states(), ["Restoring", "Empty"]);
    let mut expected = state("Empty", 0, 0);
    expected["scanFailed"] = json!(true);
    assert_eq!(bench.of("state").pop(), Some(expected));
    assert_eq!(bench.of("warn").len(), 1);
    assert!(
        !bench.store.snapshot().is_ready(),
        "空の索引の0件を、最新の結果にしている"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn what_a_previous_workspace_still_reports_does_not_reach_the_next_one() {
    let bench = Bench::new("open-twice");
    bench.write("a.kif", &kif("７六歩(77)"));
    bench.open_until_ready().await;
    bench.until_fed().await;
    let (_, to_previous) = bench.host.fed.lock()[0].clone();

    let next = bench.dir.join("next");
    fs::create_dir(&next).expect("作れない");
    fs::write(next.join("b.kif"), kif("２六歩(27)")).expect("書けない");
    bench.open(&next).await.expect("開けない");
    let added = bench.write("late.kif", &kif("７六歩(77)"));
    let _ = to_previous.send([added].into());
    bench.until_state("Ready").await;
    bench
        .until(|| (bench.host.fed.lock().len() == 2).then_some(()))
        .await;

    bench.until(|| to_previous.is_closed().then_some(())).await;
    assert_eq!(bench.hits(AFTER_26FU), ["b.kif"]);
    assert!(
        bench.hits(AFTER_76FU).is_empty(),
        "前のワークスペースの棋譜が混ざった"
    );
    assert_eq!(bench.of("state").pop(), Some(state("Ready", 1, 1)));
}

#[cfg(unix)]
#[tokio::test(flavor = "multi_thread")]
async fn a_folder_that_became_unreadable_keeps_its_kifu() {
    use std::os::unix::fs::PermissionsExt;

    let bench = Bench::new("open-closed");
    let closed = bench.root().join("closed");
    fs::create_dir(&closed).expect("作れない");
    bench.write("closed/a.kif", &kif("７六歩(77)"));
    let b = bench.write("b.kif", &kif("２六歩(27)"));
    bench.open_until_ready().await;

    fs::set_permissions(&closed, fs::Permissions::from_mode(0o000)).expect("権限");
    let last = bench.change(&[&closed]).await;
    let warnings = bench.of("warn");
    bench.write("b.kif", &format!("{}*指した\n", kif("７六歩(77)")));
    let only_b = bench.change(&[&b]).await;
    fs::set_permissions(&closed, fs::Permissions::from_mode(0o755)).expect("権限");

    let mut expected = state("Ready", 2, 2);
    expected["partiallyUnreadable"] = json!(true);
    assert_eq!(last, expected);
    assert_eq!(warnings.len(), 1);
    assert!(warnings[0]["message"]
        .as_str()
        .expect("文")
        .contains("前回の索引のまま残ります"));
    assert_eq!(
        only_b, expected,
        "全件を走査しない回が、前の結果を引き継がない"
    );
    assert_eq!(bench.hits(AFTER_76FU), ["a.kif", "b.kif"]);
}
