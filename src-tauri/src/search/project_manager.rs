use std::{
    collections::HashMap,
    ops::ControlFlow,
    path::{Path, PathBuf},
    sync::Arc,
    time::Duration,
};

use tauri::{AppHandle, Manager};

use crate::search::emit::emit;
use tokio::{
    sync::{Mutex, Notify},
    task, time,
};

use crate::search::announce::{
    announce_progress, announce_state, build_failure, warn_scan_failed, warn_unreadable,
    IndexAnnouncement, IndexProgress, IndexSurvival, RescanOutcome,
};
use crate::search::cache::format;
use crate::search::index::file_build::{self, build_file_index};
use crate::search::message::ScreenMessage;
use crate::search::read::fs_scan::{
    carry_over_unreadable, diff_snapshot, path_key, restat, scan_kifu_files, snapshot_from_records,
    FileRecord, ScanDiff, ScanError, ScanOptions, ScanSnapshot,
};
use crate::search::store::bucket::{empty_buckets, BucketEntries, FileBucketEntries};
use crate::search::store::index_store::IndexStore;
use crate::search::store::node_table::NodeTable;
use crate::search::store::snapshot::{IndexSnapshot, IndexState as StoreIndexState};
use crate::search::types::{
    FileEntry, FileId, IndexProgressPayload, IndexWarnPayload, EVT_INDEX_PROGRESS, EVT_INDEX_WARN,
};
use crate::workspace::watch::{is_kifu_temp_file, ChangedPaths, WorkspaceWatch};

#[derive(Debug, Default)]
struct Inner {
    /// いま据わっているプロジェクトの代。**索引の代と同じ値。**
    ///
    /// `IndexStore` の代は索引だけを守る。帳簿（`root_dir` / `scan` /
    /// `path_to_id` / `next_file_id`）と取り込みのループが代を持たないと、
    /// **索引は新しいプロジェクトのもの・帳簿は前のもの**という組が作れる
    /// ——全件構築は最後の代の検査を通った後に帳簿を据えるので、その間に
    /// 2回目の `open` が入るとそうなる。そのあとの差分適用は
    /// 「索引の代」を拾うので代の検査を素通りし、**前のプロジェクトの `file_id` で
    /// 新しい索引に墓標を打つ**。`run_rescan_diff_apply` の doc が
    /// 「守らないと起きる」と書いている当のもの。
    ///
    /// 0 は「まだ何も据わっていない」。代は 1 から増える（`IndexStore::take_epoch`）。
    epoch: u64,

    root_dir: Option<PathBuf>,
    scan: ScanSnapshot,

    path_to_id: HashMap<String, FileId>,
    next_file_id: FileId,
    /// 最後に全件を走査したとき、読めない場所があったか。`None` はまだ全件を走査していない。
    ///
    /// 書き換わった棋譜だけを読み直す回は読めない場所を見ないので、この値を結末に写す。
    /// 写さないと、読めない場所が残っているのに緑の「準備完了」が出る
    partially_unreadable: Option<bool>,

    ingest_task: Option<task::JoinHandle<()>>,
    checkpoint_task: Option<task::JoinHandle<()>>,
}

/// チェックポイントを書く間合い。書くのは索引の全体なので（1万局で 0.1 秒・24MB）、
/// 1手ごとに保存される棋譜の編集に合わせて書かない。
#[derive(Clone, Copy)]
struct CheckpointPace {
    /// 差分を取り込んでから、次の知らせが来ないまま待つ時間
    quiet: Duration,
    /// 前に書いてから、次に書くまでの最短の間
    min_interval: Duration,
}

const CHECKPOINT_PACE: CheckpointPace = CheckpointPace {
    quiet: Duration::from_secs(10),
    min_interval: Duration::from_secs(300),
};

/// チェックポイントに書く一式。**索引と帳簿は同じ瞬間のもの。**
///
/// 組が割れると、次の起動で帳簿に無い `file_id` が索引に残り、新しく振った
/// `file_id` と衝突して、押すと違う局面が出るヒットになる。
pub struct Checkpoint {
    pub root_dir: PathBuf,
    pub snap: Arc<IndexSnapshot>,
    pub scan: ScanSnapshot,
    pub path_to_id: HashMap<String, FileId>,
    pub next_file_id: FileId,
}

impl Checkpoint {
    /// アプリのキャッシュの置き場へ書く。**ブロックする**ので `spawn_blocking` の中から呼ぶ。
    ///
    /// 落ちてもログに残すだけ。次の起動で復元できず、全件構築に落ちる。
    pub fn save_to_app_cache(&self, app: &AppHandle) {
        match crate::storage::app_cache(app, "index") {
            Ok(blobs) => {
                let _ = format::save_checkpoint(
                    &blobs,
                    &self.root_dir,
                    &self.snap,
                    &self.scan,
                    &self.path_to_id,
                    self.next_file_id,
                );
            }
            Err(e) => log::error!("[index cache] チェックポイントの置き場を作れない: {e}"),
        }
    }
}

#[derive(Debug, Default)]
pub struct ProjectManager {
    inner: Mutex<Inner>,
    /// 差分の取り込みと、チェックポイントの一式を取るのを1つずつにする。
    ///
    /// 取り込みは索引を書いてから帳簿を書く。その間に一式を取ると、索引と帳簿が割れる。
    /// 取り込みどうしも、同じ帳簿から `file_id` を振るので重ねられない。
    one_at_a_time: Mutex<()>,
    /// 差分を索引に書いたことの知らせ。チェックポイントを書くタスクが待つ
    checkpoint_due: Notify,
}

impl ProjectManager {
    pub fn new() -> Self {
        Self::default()
    }

    /// 構築し終えた帳簿を据える。**自分の代のものだけ。**
    ///
    /// `epoch` は `IndexStore::restart` / `install_restored` が返した値。
    /// **据えられたかを返す**——据えなかったら、呼び出し側も監視へのチャネルの登録と
    /// checkpoint を飛ばすこと。据えないのに続けると、新しいプロジェクトの
    /// 変化を前のプロジェクトの帳簿で取り込む。
    pub async fn install_after_full_build(
        &self,
        epoch: u64,
        root_dir: PathBuf,
        scan: ScanSnapshot,
        path_to_id: HashMap<String, FileId>,
        next_file_id: FileId,
    ) -> bool {
        let mut g = self.inner.lock().await;
        // **古い代は据えない。** 代は増えるだけなので、自分より新しいものが
        // 既に据わっていれば、この構築はもう誰のものでもない
        if epoch < g.epoch {
            log::info!("[project] 据え直された後の構築なので帳簿を据えない（epoch={epoch}）");
            return false;
        }
        g.epoch = epoch;
        g.root_dir = Some(root_dir);
        g.scan = scan;
        g.path_to_id = path_to_id;
        g.next_file_id = next_file_id;
        g.partially_unreadable = None;
        true
    }

    /// ワークスペースの監視から変わったパスを受け取り、索引に取り込むループを起こす。
    ///
    /// 監視はワークスペースの側（`workspace::watch`）が持ち、索引を待たずに動いている。
    /// ここはチャネルを登録するだけ。登録する前の変化は届かない（`workspace::watch` の `//!`）。
    ///
    /// **代を持ち回る。** 据え直されていたら何もしない。古い呼び出し側が新しいループを
    /// 落として自分のものを据えると、新しいワークスペースの変更が二度と索引に入らない。
    pub async fn start_ingest(
        self: Arc<Self>,
        app: AppHandle,
        store: Arc<IndexStore>,
        epoch: u64,
    ) -> Result<(), String> {
        let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<ChangedPaths>();
        let mut g = self.inner.lock().await;
        if epoch != g.epoch {
            return Ok(());
        }
        for h in [g.ingest_task.take(), g.checkpoint_task.take()]
            .into_iter()
            .flatten()
        {
            h.abort();
        }

        // **チャネルより先に起こす。** 監視へチャネルを登録できなかった回も、
        // 復元の後の取り込みが書いた差分は残す
        let (pm, app2, store2) = (self.clone(), app.clone(), store.clone());
        g.checkpoint_task = Some(task::spawn(async move {
            pace_checkpoints(&pm.checkpoint_due, CHECKPOINT_PACE, || {
                pm.write_checkpoint(&app2, &store2, epoch)
            })
            .await;
        }));

        let root = g.root_dir.clone().ok_or("project root_dir is not set")?;
        if !app.state::<WorkspaceWatch>().feed_index(&root, tx) {
            return Err(format!(
                "監視しているワークスペースが索引のワークスペースと違う（{}）",
                root.display()
            ));
        }

        let pm = self.clone();
        g.ingest_task = Some(task::spawn(async move {
            // 監視がチャネルを外すと終わる
            while let Some(mut changed) = rx.recv().await {
                // 取り込んでいる間に溜まった知らせは、1回にまとめる
                while let Ok(more) = rx.try_recv() {
                    changed.extend(more);
                }
                // **結末を捨てない。** 捨てると、読めない場所がまだあるのに
                // 緑の「準備完了」が出る（旗を知っているのは結末だけ）
                let outcome = pm
                    .run_rescan_diff_apply(app.clone(), store.clone(), Some(&changed))
                    .await;
                // **自分の代を渡す。** いま store に載っている代を読み直すと、
                // 据え直された直後でも必ず一致するので照合が素通りし、
                // **他人の索引の件数**を自分の結末として出す
                announce_state(&app, &store, epoch, IndexAnnouncement::Rescanned(outcome));
            }
        }));
        Ok(())
    }

    /// いまの索引と帳簿を、チェックポイントとして書く。**自分の代のときだけ。**
    async fn write_checkpoint(&self, app: &AppHandle, store: &IndexStore, epoch: u64) {
        let Some(checkpoint) = self.checkpoint_of(store, epoch).await else {
            return;
        };
        let app = app.clone();
        if let Err(e) = task::spawn_blocking(move || checkpoint.save_to_app_cache(&app)).await {
            log::warn!("[index cache] チェックポイントを書く仕事が落ちた: {e}");
        }
    }

    /// 索引と帳簿を、同じ瞬間の一式として取る。代が合わなければ `None`。
    ///
    /// **差分の取り込みが終わるまで待つ。**
    async fn checkpoint_of(&self, store: &IndexStore, epoch: u64) -> Option<Checkpoint> {
        let _one_at_a_time = self.one_at_a_time.lock().await;
        let g = self.inner.lock().await;
        if g.epoch != epoch {
            return None;
        }
        Some(Checkpoint {
            root_dir: g.root_dir.clone()?,
            snap: store.snapshot_if_epoch(epoch)?,
            scan: g.scan.clone(),
            path_to_id: g.path_to_id.clone(),
            next_file_id: g.next_file_id,
        })
    }

    /// Step2本体：scan -> diff -> apply
    /// 走査し直して差分を索引に取り込む。
    ///
    /// **2回目の `open` が来ても、このタスクは止まらない。** 前の `root_dir` と
    /// 前の `scan` を持ったまま、**差し替わった索引に書く**ことになる。
    /// だから索引への書き込みは全部 `update_if_epoch` を通し、
    /// 代が変わっていたら書かずに抜ける。
    ///
    /// 守らないと、前のプロジェクトの `file_id` で墓標を立てて
    /// **別の棋譜のヒットが黙って消える**し、構築中の索引を `Ready` に上げて
    /// **半分しか入っていない結果が「最新」として画面に並ぶ**。
    ///
    /// `changed` は監視が知らせた変わったパス。全部が索引に載っている棋譜の書き換えなら、
    /// その棋譜だけを読み直す（`rescan_only`）。それ以外（`None` を含む）は全件を走査する。
    pub async fn run_rescan_diff_apply(
        &self,
        app: AppHandle,
        store: Arc<IndexStore>,
        changed: Option<&ChangedPaths>,
    ) -> RescanOutcome {
        let _one_at_a_time = self.one_at_a_time.lock().await;
        // **代は帳簿から読む。** 索引から拾うと、帳簿と索引が別のプロジェクトの
        // 組でも代の検査を素通りする——前のプロジェクトの `path_to_id` の `file_id` で
        // 新しい索引に墓標を打つことになる。帳簿から読めば、以後の
        // `update_if_epoch` が「帳簿と索引が同じ代」を式で検査することになる
        // **代と帳簿の中身を1回のロックで取る。** 別々に取ると、その間に
        // `install_after_full_build` が挟まって「代は N・ルートは N+1」という組になる。
        // 壊れはしないが、新しいワークスペースの全走査が丸ごと空振りする
        let (epoch, root, prev_scan, mut path_to_id, mut next_file_id, last_partial) = {
            let g = self.inner.lock().await;
            let Some(root) = g.root_dir.clone() else {
                // 据え直しの最中。この走査はもう誰のものでもない
                return RescanOutcome::Superseded;
            };
            (
                g.epoch,
                root,
                g.scan.clone(),
                g.path_to_id.clone(),
                g.next_file_id,
                g.partially_unreadable,
            )
        };
        let commit = |f: &dyn Fn(&IndexSnapshot) -> IndexSnapshot| -> bool {
            if store.update_if_epoch(epoch, f) {
                return true;
            }
            log::warn!("[rescan] 索引が別の代に差し替わったので、差分の取り込みをやめる");
            false
        };

        let targeted = changed
            .zip(last_partial)
            .and_then(|(changed, partial)| Some((rescan_only(&prev_scan, changed)?, partial)));
        let (next_scan, diff, partial) = match targeted {
            Some((next_scan, partial)) => {
                let diff = diff_snapshot(&prev_scan, &next_scan);
                (next_scan, diff, partial)
            }
            None => match rescan_all(&app, &store, epoch, &root, &prev_scan).await {
                Ok(v) => v,
                Err(outcome) => return outcome,
            },
        };
        let snap = store.snapshot();

        let dirty_count = (diff.added.len() + diff.modified.len() + diff.removed.len()) as u32;
        if dirty_count == 0 {
            // **索引の代も見る。** このマッチアームは `update_if_epoch` を1度も通らないので、
            // 帳簿だけ見ると素通りする——全件構築の間は「索引は新しい代・帳簿は
            // 前の代」なので、前のワークスペースの取り込みのループが
            // **作りかけの索引に「準備完了」を出す**
            if store.snapshot().epoch != epoch {
                return RescanOutcome::Superseded;
            }
            // 変化なし：scanだけ更新して終了。**代が変わっていたら書かない**
            let mut g = self.inner.lock().await;
            if epoch != g.epoch {
                return RescanOutcome::Superseded;
            }
            g.scan = next_scan;
            g.partially_unreadable = Some(partial);
            return RescanOutcome::Committed {
                partially_unreadable: partial,
            };
        }

        // state=Updating（クエリは stale=true になる）
        if !commit(&|s: &IndexSnapshot| s.with_state(StoreIndexState::Updating)) {
            return RescanOutcome::Superseded;
        }
        let mut done_dirty: u32 = 0;

        // **墓標は1回で立てる。** 理由は `IndexSnapshot::with_tombstones` の doc
        let gone: Vec<FileId> = diff
            .removed
            .iter()
            .filter_map(|path_key| path_to_id.remove(path_key))
            .collect();
        if !gone.is_empty() && !commit(&|s: &IndexSnapshot| s.with_tombstones(&gone)) {
            return RescanOutcome::Superseded;
        }

        // **墓標を立ててから出す。** `announce_progress` は索引から件数を数えるので、
        // 先に出すと**消える予定の棋譜まで数えて**「索引済み 5,000 / 4,500」になる
        // ——入れた数が対象より多い数字は、壊れた索引にしか見えない
        announce_progress(
            &app,
            &store,
            epoch,
            IndexProgress::Updating {
                total: next_scan.by_path.len() as u32,
                dirty: dirty_count,
                partially_unreadable: partial,
            },
        );

        // **進捗は間引く。** 理由と間隔は `crate::search::announce::EMIT_INTERVAL` の doc
        let mut last_emit = std::time::Instant::now();
        for path_key in &diff.removed {
            done_dirty += 1;
            if last_emit.elapsed() < crate::search::announce::EMIT_INTERVAL {
                continue;
            }
            last_emit = std::time::Instant::now();
            emit(
                &app,
                EVT_INDEX_PROGRESS,
                IndexProgressPayload {
                    current_path: path_key.clone(),
                    done_files: done_dirty,
                    total_files: dirty_count,
                },
            );
        }
        // **最後の1回は必ず出す。** 間引きの谷で終わると、進捗が途中の数字のまま止まる
        if !diff.removed.is_empty() {
            emit(
                &app,
                EVT_INDEX_PROGRESS,
                IndexProgressPayload {
                    current_path: String::new(),
                    done_files: done_dirty,
                    total_files: dirty_count,
                },
            );
        }

        // modified + added → 並列ビルドして 1 回の insert_many にまとめる
        struct PendingBuild {
            rec: FileRecord,
            file_id: FileId,
            new_gen: u32,
        }
        let mut pending: Vec<PendingBuild> = Vec::new();

        for rec in &diff.modified {
            let path_key = crate::search::read::fs_scan::path_key(&rec.path);
            let file_id = match path_to_id.get(&path_key).copied() {
                Some(id) => id,
                None => {
                    let id = next_file_id;
                    next_file_id = next_file_id.wrapping_add(1);
                    path_to_id.insert(path_key.clone(), id);
                    id
                }
            };
            let old_gen = snap.file_table.get(file_id).map(|e| e.r#gen).unwrap_or(0);
            let new_gen = old_gen.wrapping_add(1).max(1);
            pending.push(PendingBuild {
                rec: rec.clone(),
                file_id,
                new_gen,
            });
        }

        for rec in &diff.added {
            let path_key = crate::search::read::fs_scan::path_key(&rec.path);
            let file_id = next_file_id;
            next_file_id = next_file_id.wrapping_add(1);
            path_to_id.insert(path_key.clone(), file_id);
            pending.push(PendingBuild {
                rec: rec.clone(),
                file_id,
                new_gen: 1,
            });
        }

        // **据え直されたら、読む途中でもやめる。** 読み終えても書けず、
        // その間 `one_at_a_time` を握って新しいプロジェクトの取り込みを待たせる
        if store.snapshot().epoch != epoch {
            return RescanOutcome::Superseded;
        }
        // **組めなかったときに載せる項目を、始める前に作っておく。** 仕事が落ちると
        // 結果が返らないので、渡した順の番号（`Crashed::job`）で引く
        let unbuilt: Vec<FileBucketEntries> = pending
            .iter()
            .map(|pb| {
                (
                    FileEntry {
                        file_id: pb.file_id,
                        path: pb.rec.path.to_string_lossy().to_string(),
                        deleted: false,
                        // **組めなかった。消えたのではない**ので `deleted` は
                        // 立てない。表には載せる（`gen` を上げて前の世代の
                        // セグメントを落とすため）が、局面は1つも無い
                        indexed: false,
                        r#gen: pb.new_gen,
                    },
                    Arc::new(NodeTable::empty()),
                    empty_buckets(),
                )
            })
            .collect();

        let mut batch: Vec<FileBucketEntries> = Vec::with_capacity(pending.len());
        let read_one = |(pb, fallback): (PendingBuild, FileBucketEntries)| {
            let app = app.clone();
            async move {
                build_one_file(&app, &pb.rec, pb.file_id, pb.new_gen)
                    .await
                    .unwrap_or(fallback)
            }
        };
        let take_one = |joined: Result<FileBucketEntries, file_build::Crashed>| {
            if store.snapshot().epoch != epoch {
                return ControlFlow::Break(());
            }
            done_dirty += 1;
            let item = match joined {
                Ok(item) => item,
                Err(crashed) => {
                    log::error!(
                        "[rescan] 棋譜を組む仕事を包んだタスクが落ちた: {}",
                        crashed.error
                    );
                    unbuilt[crashed.job].clone()
                }
            };
            let path_str = item.0.path.clone();
            batch.push(item);
            // 削除の側と同じく間引く。フォルダを1つ移すと、移した先は全部
            // `added` になるので件数は同じ桁になる（`crate::search::announce::EMIT_INTERVAL`）
            if last_emit.elapsed() >= crate::search::announce::EMIT_INTERVAL {
                last_emit = std::time::Instant::now();
                emit(
                    &app,
                    EVT_INDEX_PROGRESS,
                    IndexProgressPayload {
                        current_path: path_str,
                        done_files: done_dirty,
                        total_files: dirty_count,
                    },
                );
            }
            ControlFlow::Continue(())
        };
        if file_build::run_in_parallel(
            pending.into_iter().zip(unbuilt.iter().cloned()),
            file_build::concurrency(),
            read_one,
            take_one,
        )
        .await
        .is_break()
        {
            return RescanOutcome::Superseded;
        }

        // **`commit` ヘルパを通さない。** あれは `&dyn Fn` を取るので閉包が
        // `batch` を消費できず、`clone()` を強いる。閉包に消費させておくと、
        // 束縛を `FnMut` に緩める変更をコンパイラがその場で落とす——`FileBucketEntries` は
        // `[Vec<_>; 256]` を持つので、**書き込みロックの中で**ファイル数 × 256本の
        // `Vec` を確保し直すことになる（`snapshot_cell` の doc どおり、その長さが
        // そのまま検索の読みの待ちになる）
        let wrote = batch.is_empty() || store.update_if_epoch(epoch, move |s| s.with_files(batch));
        if !wrote {
            log::warn!("[rescan] 索引が別の代に差し替わったので、差分の取り込みをやめる");
            return RescanOutcome::Superseded;
        }

        if !commit(&|s: &IndexSnapshot| s.with_state(StoreIndexState::Ready)) {
            return RescanOutcome::Superseded;
        }

        // プロジェクト状態をコミット。**索引と同じ代の検査を通す**
        // ——ここを飛ばすと、索引は書けなかったのに帳簿だけが進む
        let mut g = self.inner.lock().await;
        if epoch != g.epoch {
            log::warn!("[rescan] 据え直されたので帳簿の書き戻しをやめる");
            return RescanOutcome::Superseded;
        }
        g.scan = next_scan;
        g.partially_unreadable = Some(partial);
        g.path_to_id = path_to_id;
        g.next_file_id = next_file_id;
        self.checkpoint_due.notify_one();
        RescanOutcome::Committed {
            partially_unreadable: partial,
        }
    }
}

/// ルートから全件を走査し、前回との差を取る。返すのは新しい走査、差、読めない場所があったか。
///
/// 走査できなかったら、その回の結末を `Err` で返す。索引は前のまま残る。
async fn rescan_all(
    app: &AppHandle,
    store: &Arc<IndexStore>,
    epoch: u64,
    root: &Path,
    prev_scan: &ScanSnapshot,
) -> Result<(ScanSnapshot, ScanDiff, bool), RescanOutcome> {
    // 再スキャン（雑にフルスキャンでOK：notify取りこぼしも補正できる）。
    // **`spawn_blocking` へ逃がす。** ファイル1件ごとに `metadata` の syscall を
    // 回すので、大きなワークスペースでは秒の単位で tokio のワーカーを1本握る。
    // ここは取り込みのループの中なので、逃がさないと同じワーカーに載った
    // 他のタスクまで止まる
    let scan_root = root.to_path_buf();
    let joined = tauri::async_runtime::spawn_blocking(move || {
        scan_kifu_files(&scan_root, &ScanOptions::default())
    })
    .await;
    let scanned =
        match joined.unwrap_or_else(|e| Err(ScanError::Io(std::io::Error::other(e.to_string())))) {
            Ok(v) => v,
            Err(e) => {
                // **索引は残っている。** 当たっていないのは差分だけ
                warn_scan_failed(app, store, epoch, root, &e, IndexSurvival::Kept);
                return Err(RescanOutcome::ScanFailed);
            }
        };

    // **読めなかった場所の下は、前回の走査から引き継ぐ。** 引き継がないと
    // そのファイルは削除として索引から消える（読めないのと消えたのは
    // 見分けが付かない）。捨てるだけでも足りない——次回の基準からも落ちるので、
    // 二度と差分に現れなくなる（`carry_over_unreadable` の doc）
    // 完全だったかは `files` を取り出す前に決める。取り出した後は
    // 判断の元が手元に無く、写した式だけが残る（`Scanned::is_partial` の doc）
    let partial = scanned.is_partial();
    let unreadable = scanned.unreadable;
    let unknown_gaps = scanned.unknown_gaps;
    let mut next_scan = snapshot_from_records(root, scanned.files);
    let carried = carry_over_unreadable(prev_scan, &mut next_scan, &unreadable);
    let mut diff = diff_snapshot(prev_scan, &next_scan);

    // **引き継げた件数で言い分ける。** 「読めない場所があったか」ではない
    // ——前回の走査に無かった場所（新しく作られたフォルダ）は引き継げないので、
    // 「前回の索引のまま残ります」と言うとその棋譜は検索に出ないのに残ると読める
    warn_unreadable(
        app,
        store,
        epoch,
        &unreadable,
        unknown_gaps,
        &carried,
        IndexSurvival::Kept,
    );
    if unknown_gaps {
        // **どこが読めなかったか分からない。** 範囲を絞れないので、この回は
        // 削除を1件も当てない。基準にも前回のものを戻す——戻さないと
        // 次の走査で差分に出せず、二度と削除できなくなる
        for key in &diff.removed {
            if let Some(prev) = prev_scan.by_path.get(key) {
                next_scan.by_path.insert(key.clone(), prev.clone());
            }
        }
        diff.removed.clear();
    }
    log::debug!(
        "[rescan] 読めない場所の下から {} 件を引き継いだ",
        carried.len()
    );
    Ok((next_scan, diff, partial))
}

/// 変わったパスが全部、前回の走査に載っていて今もファイルとして在る棋譜なら、それだけを読み直した走査を返す。
///
/// 1件でも外れたら `None` を返し、呼び出し側は全件を走査する。外れるのは、新しい棋譜、消えた棋譜、
/// フォルダ、取りこぼしの合図で積んだルート、属性を読めないファイル。条件を広げると、
/// 取りこぼした変化が索引に入らないまま残る。棋譜の一時ファイル（`a.kif.tmp`）は数えない
fn rescan_only(prev_scan: &ScanSnapshot, changed: &ChangedPaths) -> Option<ScanSnapshot> {
    let mut next = prev_scan.clone();
    for p in changed {
        if is_kifu_temp_file(p) {
            continue;
        }
        let key = path_key(p);
        let record = restat(prev_scan.by_path.get(&key)?)?;
        next.by_path.insert(key, record);
    }
    Some(next)
}

/// 1ファイル分の構築を `spawn_blocking` で行い、`store` に直接書かずに
/// `FileBucketEntries` を返す。呼び出し側が束ねて `with_files` を1回呼ぶ用。
async fn build_one_file(
    app: &AppHandle,
    rec: &FileRecord,
    file_id: FileId,
    new_gen: u32,
) -> Option<FileBucketEntries> {
    let path_str = rec.path.to_string_lossy().to_string();
    let rec_cloned = rec.clone();

    let built = task::spawn_blocking(
            move || -> Result<(BucketEntries, Arc<NodeTable>, Vec<ScreenMessage>, bool), ScreenMessage> {
                let built = build_file_index(&rec_cloned, file_id, new_gen)?;
                Ok((
                    built.by_bucket,
                    built.node_table,
                    built.warns,
                    built.indexed,
                ))
            },
        )
        .await;

    let (by_bucket, node_table, warns, indexed) = match built {
        Ok(Ok(v)) => v,
        Ok(Err(e)) => {
            emit(app, EVT_INDEX_WARN, IndexWarnPayload::file(path_str, e));
            return None;
        }
        Err(e) => {
            // **理由はログへ。** 画面には内部の綴りを出さない
            log::warn!("[rescan] 索引を組む仕事が落ちた（{path_str}）: {e}");
            emit(
                app,
                EVT_INDEX_WARN,
                IndexWarnPayload::file(path_str, build_failure()),
            );
            return None;
        }
    };

    for w in warns {
        emit(
            app,
            EVT_INDEX_WARN,
            IndexWarnPayload::file(path_str.clone(), w),
        );
    }

    Some((
        FileEntry {
            file_id,
            path: path_str,
            deleted: false,
            // **`Ok` を「入った」と読まない**（`FileBuild::indexed` の doc）
            indexed,
            r#gen: new_gen,
        },
        node_table,
        by_bucket,
    ))
}

/// 知らせが来たら、`pace` の間合いを守ってチェックポイントを書く。終わらない。
async fn pace_checkpoints<F, W>(due: &Notify, pace: CheckpointPace, mut write: F)
where
    F: FnMut() -> W,
    W: std::future::Future<Output = ()>,
{
    let mut written_at: Option<time::Instant> = None;
    loop {
        due.notified().await;
        wait_until_quiet(due, pace.quiet).await;
        if let Some(at) = written_at {
            time::sleep_until(at + pace.min_interval).await;
        }
        write().await;
        written_at = Some(time::Instant::now());
    }
}

/// 知らせが `quiet` の間1度も来なくなるまで待つ。来るたびに数え直す。
async fn wait_until_quiet(due: &Notify, quiet: Duration) {
    loop {
        tokio::select! {
            _ = due.notified() => continue,
            _ = time::sleep(quiet) => return,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::search::store::snapshot::Restart;

    /// 書き換わった棋譜だけを読み直した走査が、全件を走査し直した結果と一致する
    #[test]
    fn rechecking_a_rewritten_kifu_matches_a_full_rescan() {
        let ws = test_support::dir::temp_dir("recheck-one");
        // 走査はルートのパスを解いて揃える（`/var` → `/private/var`）。監視が知らせるのも揃えたパス
        let ws = ws.canonicalize().expect("揃えられない");
        std::fs::create_dir_all(ws.join("2026")).expect("作れない");
        let a = ws.join("2026/a.kif");
        std::fs::write(&a, "1").expect("書けない");
        std::fs::write(ws.join("b.csa"), "1").expect("書けない");
        let full = |ws: &Path| {
            let scanned = scan_kifu_files(ws, &ScanOptions::default()).expect("走査できない");
            snapshot_from_records(ws, scanned.files)
        };
        let prev = full(&ws);

        std::fs::write(&a, "12345").expect("書けない");
        let changed: ChangedPaths = [a.clone(), a.with_extension("kif.tmp")].into();
        let only = rescan_only(&prev, &changed).expect("書き換えだけなのに全件へ回した");

        let all = full(&ws);
        let records = |snap: &ScanSnapshot| {
            let mut v: Vec<_> = snap
                .by_path
                .iter()
                .map(|(k, r)| (k.clone(), r.size, r.mtime_ms))
                .collect();
            v.sort();
            v
        };
        assert_eq!(records(&only), records(&all));
        assert_eq!(diff_snapshot(&prev, &only).modified.len(), 1);
        let _ = std::fs::remove_dir_all(&ws);
    }

    /// 書き換え以外が1件でも混ざったら、全件を走査する側に回す
    #[test]
    fn anything_but_a_rewrite_falls_back_to_a_full_rescan() {
        let ws = test_support::dir::temp_dir("recheck-fallback");
        let ws = ws.canonicalize().expect("揃えられない");
        let a = ws.join("a.kif");
        std::fs::write(&a, "1").expect("書けない");
        let gone = ws.join("gone.kif");
        std::fs::write(&gone, "1").expect("書けない");
        let scanned = scan_kifu_files(&ws, &ScanOptions::default()).expect("走査できない");
        let prev = snapshot_from_records(&ws, scanned.files);
        std::fs::remove_file(&gone).expect("消せない");
        std::fs::write(ws.join("new.kif"), "1").expect("書けない");
        std::fs::create_dir(ws.join("D")).expect("作れない");

        for other in [
            ws.join("new.kif"), // 外で足した棋譜
            gone.clone(),       // 外で消した棋譜
            ws.join("D"),       // フォルダ
            ws.clone(),         // 取りこぼしの合図で積んだルート
        ] {
            let changed: ChangedPaths = [a.clone(), other.clone()].into();
            assert!(rescan_only(&prev, &changed).is_none(), "{other:?}");
        }
        let _ = std::fs::remove_dir_all(&ws);
    }

    fn ledger() -> ProjectManager {
        ProjectManager::new()
    }

    /// **据え直された後の構築が、帳簿を奪い返さないこと。**
    ///
    /// 全件構築は索引の最後の代の検査を通った後に帳簿を据える。その間に2回目の
    /// `open` が入ると、索引は新しいプロジェクトのもの・帳簿は前のものになる。
    /// そのあとの差分適用は帳簿から代を読むので、**帳簿が古いままだと
    /// 前のプロジェクトの `file_id` で新しい索引に墓標を打つ**。
    #[tokio::test]
    async fn a_build_from_a_previous_project_does_not_take_the_ledger_back() {
        let pm = ledger();

        assert!(
            pm.install_after_full_build(
                2,
                PathBuf::from("/b"),
                ScanSnapshot::default(),
                HashMap::new(),
                1
            )
            .await,
            "新しい代の構築を据えていない"
        );
        assert!(
            !pm.install_after_full_build(
                1,
                PathBuf::from("/a"),
                ScanSnapshot::default(),
                HashMap::new(),
                1
            )
            .await,
            "据え直された後の構築が帳簿を奪い返した"
        );

        let g = pm.inner.lock().await;
        assert_eq!(g.epoch, 2, "帳簿の代が古い方へ戻っている");
        assert_eq!(
            g.root_dir.as_deref(),
            Some(Path::new("/b")),
            "帳簿のルートが前のプロジェクトのものになっている"
        );
    }

    /// **同じ代なら据え直せること。**
    ///
    /// 復元 → 差分適用 のように、同じプロジェクトが2度据えることがある。
    /// ここを弾くと、復元した索引に差分が二度と当たらなくなる。
    #[tokio::test]
    async fn the_same_project_can_install_twice() {
        let pm = ledger();
        assert!(
            pm.install_after_full_build(
                3,
                PathBuf::from("/a"),
                ScanSnapshot::default(),
                HashMap::new(),
                1
            )
            .await
        );
        assert!(
            pm.install_after_full_build(
                3,
                PathBuf::from("/a"),
                ScanSnapshot::default(),
                HashMap::new(),
                9
            )
            .await,
            "同じ代の据え直しを弾いている"
        );
        assert_eq!(pm.inner.lock().await.next_file_id, 9);
    }

    /// 知らせが来るたびに、静けさを数え直す。
    ///
    /// 数え直さないと、棋譜を続けて保存している最中にチェックポイントを書く。
    #[tokio::test(start_paused = true)]
    async fn a_new_notice_restarts_the_quiet_wait() {
        let due = Arc::new(Notify::new());
        let quiet = Duration::from_secs(10);
        let started = time::Instant::now();

        let poke = due.clone();
        tokio::spawn(async move {
            time::sleep(Duration::from_secs(6)).await;
            poke.notify_one();
        });
        wait_until_quiet(&due, quiet).await;

        assert_eq!(
            started.elapsed(),
            Duration::from_secs(16),
            "途中の知らせで静けさを数え直していない"
        );
    }

    /// 索引を作り直しに入れ、帳簿を `ledger_epoch` の代で据える。
    async fn installed(ledger_epoch: impl FnOnce(u64) -> u64) -> (ProjectManager, IndexStore, u64) {
        let store = IndexStore::default();
        let epoch = store.restart(Restart::Building);
        let pm = ledger();
        assert!(
            pm.install_after_full_build(
                ledger_epoch(epoch),
                PathBuf::from("/a"),
                ScanSnapshot::default(),
                HashMap::new(),
                1
            )
            .await
        );
        (pm, store, epoch)
    }

    /// 差分の取り込みの最中は、チェックポイントの一式を取らない。
    ///
    /// 取り込みは索引を書いてから帳簿を書くので、その間に取ると索引と帳簿が割れる。
    #[tokio::test(start_paused = true)]
    async fn a_checkpoint_waits_for_the_rescan_in_progress() {
        let (pm, store, epoch) = installed(|e| e).await;
        let pm = Arc::new(pm);
        let store = Arc::new(store);

        let rescanning = pm.one_at_a_time.lock().await;
        let taking = {
            let (pm, store) = (pm.clone(), store.clone());
            tokio::spawn(async move { pm.checkpoint_of(&store, epoch).await.is_some() })
        };
        time::sleep(Duration::from_secs(60)).await;
        assert!(!taking.is_finished(), "取り込みの最中に一式を取った");

        drop(rescanning);
        assert!(
            taking.await.expect("落ちた"),
            "取り込みの後に一式を取れない"
        );
    }

    /// 帳簿か索引のどちらかが別の代なら、一式を取らない。
    #[tokio::test]
    async fn a_checkpoint_is_not_taken_when_the_ledger_and_the_index_differ() {
        let (pm, store, epoch) = installed(|e| e).await;
        assert!(pm.checkpoint_of(&store, epoch).await.is_some());

        let rebuilt = store.restart(Restart::Building);
        assert!(
            pm.checkpoint_of(&store, epoch).await.is_none(),
            "索引が作り直された後に、古い代の一式を取った"
        );
        assert!(
            pm.checkpoint_of(&store, rebuilt).await.is_none(),
            "帳簿がまだ前の代なのに、新しい索引と組にした"
        );

        let (ahead, store, epoch) = installed(|e| e + 1).await;
        assert!(
            ahead.checkpoint_of(&store, epoch).await.is_none(),
            "帳簿が別の代なのに、索引と組にした"
        );
    }

    /// 書いたあと次に書くのは、静かになってからで、しかも前に書いてから最短の間を空けてから。
    ///
    /// 間を空けないと、1手ごとに保存される棋譜を編集している間、索引の全体を何度も書く。
    #[tokio::test(start_paused = true)]
    async fn checkpoints_wait_for_quiet_and_keep_their_distance() {
        let due = Arc::new(Notify::new());
        let pace = CheckpointPace {
            quiet: Duration::from_secs(10),
            min_interval: Duration::from_secs(300),
        };
        let started = time::Instant::now();
        let written = Arc::new(std::sync::Mutex::new(Vec::<Duration>::new()));

        let (d, w) = (due.clone(), written.clone());
        let writer = tokio::spawn(async move {
            pace_checkpoints(&d, pace, || {
                let w = w.clone();
                async move { w.lock().expect("毒").push(started.elapsed()) }
            })
            .await;
        });

        due.notify_one();
        time::sleep(Duration::from_secs(20)).await;
        due.notify_one();
        time::sleep(Duration::from_secs(400)).await;
        writer.abort();

        assert_eq!(
            *written.lock().expect("毒"),
            vec![Duration::from_secs(10), Duration::from_secs(310)],
            "静けさか最短の間を守っていない"
        );
    }
}
