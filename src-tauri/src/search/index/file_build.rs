//! 1つの棋譜のファイルから、索引に追加するデータと警告を作成する処理。複数の棋譜の並列の処理も含む。
//!
//! 読み取りの結果と警告の対応と、並列に実行するタスクの管理を隠蔽する。

use std::collections::HashMap;
use std::future::Future;
use std::ops::ControlFlow;
use std::sync::Arc;

use tokio::task::{self, JoinError, JoinSet};

use crate::search::index::index_builder::{build_index_for_record, BuildPolicy};
use crate::search::message::{for_screen, ScreenMessage};
use crate::search::read::fs_scan::FileRecord;
use crate::search::read::kifu_reader::read_to_record;
use crate::search::read::outcome::{KifuReadError, ReadOutcome};
use crate::search::store::bucket::{bucketize_entries, empty_buckets, BucketEntries};
use crate::search::store::node_table::NodeTable;
use crate::search::types::{FileId, Gen};

/// 並列に処理する棋譜の数を返す。CPU の数より1つ少ない数で、2から16の範囲である。
///
/// CPU の数を取得できない場合は3を返す。
pub fn concurrency() -> usize {
    std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4)
        .saturating_sub(1)
        .clamp(2, 16)
}

/// パニックなどの理由で、結果を返さないで停止した処理。
#[derive(Debug)]
pub struct Crashed {
    /// `run_in_parallel` に渡した順の、0から開始する番号
    pub job: usize,
    pub error: JoinError,
}

/// `jobs` の処理を、最大 `limit` 個ずつ並列に実行する。`limit` が0の場合は1として扱う。
///
/// `on_finished` は、処理が完了した順に呼び出す。渡した順とは一致しない。
/// `start` は、処理を開始する時点で呼び出す。`on_finished` と同時には実行しない。
///
/// `on_finished` が `Break` を返した場合は、残りの処理を開始しないで `Break` を返す。
/// 実行中の処理の結果は破棄する。その処理の中の `spawn_blocking` は中断できないので、最後まで実行される。
pub async fn run_in_parallel<J, O, Fut>(
    jobs: impl IntoIterator<Item = J>,
    limit: usize,
    mut start: impl FnMut(J) -> Fut,
    mut on_finished: impl FnMut(Result<O, Crashed>) -> ControlFlow<()>,
) -> ControlFlow<()>
where
    Fut: Future<Output = O> + Send + 'static,
    O: Send + 'static,
{
    let limit = limit.max(1);
    let mut running: JoinSet<O> = JoinSet::new();
    let mut job_of: HashMap<task::Id, usize> = HashMap::new();

    for (job, input) in jobs.into_iter().enumerate() {
        if running.len() >= limit
            && receive_one(&mut running, &mut job_of, &mut on_finished)
                .await
                .is_break()
        {
            return ControlFlow::Break(());
        }
        let id = running.spawn(start(input)).id();
        job_of.insert(id, job);
    }
    while !running.is_empty() {
        if receive_one(&mut running, &mut job_of, &mut on_finished)
            .await
            .is_break()
        {
            return ControlFlow::Break(());
        }
    }
    ControlFlow::Continue(())
}

async fn receive_one<O: Send + 'static>(
    running: &mut JoinSet<O>,
    job_of: &mut HashMap<task::Id, usize>,
    on_finished: &mut impl FnMut(Result<O, Crashed>) -> ControlFlow<()>,
) -> ControlFlow<()> {
    let Some(joined) = running.join_next_with_id().await else {
        return ControlFlow::Continue(());
    };
    let result = match joined {
        Ok((id, output)) => {
            job_of.remove(&id);
            Ok(output)
        }
        Err(error) => {
            let Some(job) = job_of.remove(&error.id()) else {
                log::error!("[index] 番号の分からない仕事が落ちた: {error}");
                return ControlFlow::Continue(());
            };
            Err(Crashed { job, error })
        }
    };
    on_finished(result)
}

/// 1つの棋譜から作成した、索引に追加するデータ。
pub struct FileBuild {
    pub by_bucket: BucketEntries,
    pub node_table: Arc<NodeTable>,
    /// 画面に表示する警告。変換済みなので、`for_screen` にもう一度渡さない
    pub warns: Vec<ScreenMessage>,
    /// `FileEntry::indexed` に設定する値。追加する局面がない場合も `true` になることがある
    pub indexed: bool,
}

impl FileBuild {
    // TODO(#501): 見出しの途中で内容が失われた棋譜と、指し手がない棋譜を区別する方法を決定する。
    fn empty(warns: Vec<ScreenMessage>, looks_intentional: bool) -> Self {
        Self {
            by_bucket: empty_buckets(),
            node_table: Arc::new(NodeTable::empty()),
            indexed: looks_intentional,
            warns,
        }
    }
}

/// 棋譜を読み取って、索引に追加するデータを作成する。
///
/// ファイルの読み取りと計算でブロックするので、非同期の処理からは `spawn_blocking` の中で呼び出す。
/// 追加する局面がない棋譜は、エラーではなく、バケットが空の `FileBuild` になる。
///
/// # エラー
///
/// 棋譜として読み取れない場合に、画面に表示する文を返す。
pub fn build_file_index(
    rec: &FileRecord,
    file_id: FileId,
    gen: Gen,
) -> Result<FileBuild, ScreenMessage> {
    let outcome = read_to_record(rec).map_err(|KifuReadError::ParseFailed(m)| m)?;

    let (record, warns) = match outcome {
        ReadOutcome::Indexable { record, warns } => (record, warns),
        ReadOutcome::NothingToIndex {
            warns,
            looks_intentional,
        } => return Ok(FileBuild::empty(warns, looks_intentional)),
    };

    let built = build_index_for_record(file_id, gen, &record, BuildPolicy::Loose)
        .map_err(|e| for_screen(&e))?;

    let warns = warns
        .into_iter()
        .chain(built.warns.into_iter().map(|w| {
            log::warn!(
                "[index] {}: {:?}: {}",
                rec.path.display(),
                w.cursor,
                w.message
            );
            for_screen(&w)
        }))
        .collect();

    let indexed = !built.entries.is_empty();

    Ok(FileBuild {
        by_bucket: bucketize_entries(built.entries),
        node_table: built.node_table,
        warns,
        indexed,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::search::message::SCREEN_MESSAGE_LIMIT;
    use crate::search::read::fs_scan::KifuKind;
    use std::fs;
    use test_support::dir::temp_dir;

    fn write_and_build(name: &str, body: &str) -> FileBuild {
        write_and_try_build(name, body).expect("読めるはず")
    }

    fn write_and_try_build(name: &str, body: &str) -> Result<FileBuild, ScreenMessage> {
        let dir = temp_dir("file-build");
        let path = dir.join(name);
        fs::write(&path, body).expect("下ごしらえ");
        let rec = FileRecord {
            path: path.clone(),
            kind: KifuKind::from_path(&path).expect("拡張子から種別が決まること"),
            size: body.len() as u64,
            mtime_ms: 0,
        };
        let built = build_file_index(&rec, 1, 1);
        fs::remove_dir_all(&dir).ok();
        built
    }

    #[test]
    fn a_csa_with_an_unplayable_move_is_not_built() {
        let message = write_and_try_build("broken.csa", "V2.2\nPI\n+\n+5554FU\n-3334FU\n%TORYO\n")
            .err()
            .expect("指せない手がある棋譜を組んだ");
        assert!(
            message.to_string().contains("5554"),
            "行を名指ししていない: {message}"
        );
    }

    #[test]
    fn a_genuinely_empty_kifu_is_not_a_failure() {
        for (name, body) in [
            ("empty.csa", "V2.2\nPI\n+\n"),
            (
                "appnew.kif",
                "手合割：平手\n\n手数----指手---------消費時間--\n",
            ),
        ] {
            let built = write_and_build(name, body);
            assert!(built.indexed, "本当に空の棋譜を失敗に数えている: {name}");
        }
    }

    #[test]
    fn a_zero_byte_file_is_not_a_genuinely_empty_kifu() {
        for name in ["empty.kif", "empty.ki2"] {
            let built = write_and_build(name, "");
            assert!(
                !built.indexed,
                "0バイトのファイルを「索引済み」に数えている: {name}"
            );
        }
    }

    #[test]
    fn a_file_with_only_whitespace_or_a_bom_is_not_a_genuinely_empty_kifu() {
        for (name, body) in [
            ("ws.kif", "\n"),
            ("spaces.kif", "   \n\n"),
            ("bom.kif", "\u{feff}"),
            ("bomws.ki2", "\u{feff}\n"),
        ] {
            let built = write_and_build(name, body);
            assert!(
                !built.indexed,
                "中身の無いファイルを「索引済み」に数えている: {name}"
            );
        }
    }

    #[test]
    fn a_csa_cut_mid_move_is_not_a_genuinely_empty_kifu() {
        let message = write_and_try_build("trunc.csa", "V2.2\nPI\n+\n+7776F")
            .err()
            .expect("切れた棋譜を組んだ");
        assert!(
            message.to_string().contains("+7776F"),
            "切れた行を名指ししていない: {message}"
        );
    }

    #[test]
    fn a_kifu_with_moves_is_counted() {
        let built = write_and_build(
            "ok.csa",
            "V2.2\nN+Sente\nN-Gote\nPI\n+\n+7776FU\n-3334FU\n%TORYO\n",
        );
        assert!(built.indexed, "指し手のある棋譜を数えていない");
    }

    #[test]
    fn what_the_file_costs_survives_all_the_way_to_the_warning() {
        let dir = temp_dir("file-build-costs");
        let path = dir.join("long.kif");
        fs::write(
            &path,
            format!(
                "手合割：平手\n1 ５五歩(56){}\n",
                "ん".repeat(SCREEN_MESSAGE_LIMIT * 2)
            ),
        )
        .expect("書き出し");

        let rec = FileRecord {
            path: path.clone(),
            kind: KifuKind::Kif,
            size: 0,
            mtime_ms: 0,
        };
        let Err(message) = build_file_index(&rec, 1, 1) else {
            panic!("読めないはずの題材が読めた");
        };
        let message = message.to_string();

        assert!(
            message.chars().count() > SCREEN_MESSAGE_LIMIT,
            "題材が上限に届いていないので、二重刈りを見ていない: {} 文字",
            message.chars().count()
        );
        assert!(
            message.ends_with("このファイルの局面は検索に出ません"),
            "失うものが画面へ届いていない: {message}"
        );

        fs::remove_dir_all(&dir).ok();
    }

    #[derive(Default)]
    struct Log {
        started: usize,
        finished: usize,
        started_at_each_finish: Vec<usize>,
        running_at_each_start: Vec<usize>,
    }

    #[tokio::test]
    async fn results_are_received_before_every_job_is_started() {
        let log = std::rc::Rc::new(std::cell::RefCell::new(Log::default()));
        let (in_start, in_finish) = (log.clone(), log.clone());

        let flow = run_in_parallel(
            0..10,
            2,
            |job: usize| {
                let mut l = in_start.borrow_mut();
                l.started += 1;
                let running = l.started - l.finished;
                l.running_at_each_start.push(running);
                async move { job }
            },
            |result| {
                let mut l = in_finish.borrow_mut();
                l.finished += 1;
                let started = l.started;
                l.started_at_each_finish.push(started);
                assert!(result.is_ok());
                ControlFlow::Continue(())
            },
        )
        .await;

        assert_eq!(flow, ControlFlow::Continue(()));
        let l = log.borrow();
        assert_eq!((l.started, l.finished), (10, 10));
        assert_eq!(
            l.started_at_each_finish.first(),
            Some(&2),
            "最初の受け取りが、枠の数だけ始めた直後でない: {:?}",
            l.started_at_each_finish
        );
        assert!(
            l.running_at_each_start.iter().all(|&n| n <= 2),
            "枠より多く同時に走った: {:?}",
            l.running_at_each_start
        );
    }

    #[tokio::test]
    async fn breaking_stops_starting_and_receiving() {
        let started = std::rc::Rc::new(std::cell::Cell::new(0));
        let counter = started.clone();
        let mut finished = 0;

        let flow = run_in_parallel(
            0..10,
            2,
            |job: usize| {
                counter.set(counter.get() + 1);
                async move { job }
            },
            |_| {
                finished += 1;
                ControlFlow::Break(())
            },
        )
        .await;

        assert_eq!(flow, ControlFlow::Break(()));
        assert_eq!(finished, 1);
        assert_eq!(started.get(), 2);
    }

    #[tokio::test]
    async fn a_crashed_job_is_reported_by_its_position() {
        let mut crashed = Vec::new();
        let mut done = Vec::new();

        let flow = run_in_parallel(
            0..4,
            2,
            |job: usize| async move {
                if job == 2 {
                    panic!("落ちる仕事");
                }
                job
            },
            |result| {
                match result {
                    Ok(job) => done.push(job),
                    Err(Crashed { job, error }) => {
                        assert!(error.is_panic());
                        crashed.push(job);
                    }
                }
                ControlFlow::Continue(())
            },
        )
        .await;

        assert_eq!(flow, ControlFlow::Continue(()));
        done.sort_unstable();
        assert_eq!(crashed, [2]);
        assert_eq!(done, [0, 1, 3]);
    }
}
