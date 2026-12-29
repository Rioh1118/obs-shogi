//! ブロックする処理の、並列の実行。同時に実行する数の制限と、異常終了した処理の特定を隠蔽する。

use std::collections::HashMap;
use std::sync::Arc;

use tokio::task::{Id, JoinError, JoinSet};

/// 並列に処理する棋譜の数を返す。CPU の数より1つ少ない数で、2から16の範囲である。
///
/// CPU の数を取得できない場合は3を返す。
pub fn concurrency() -> usize {
    std::thread::available_parallelism()
        .map_or(4, |n| n.get())
        .saturating_sub(1)
        .clamp(2, 16)
}

/// 全部の `jobs` に対する `work` を、最大 `limit` 個ずつ並列に実行する。`limit` が0の場合は1として扱う。
///
/// `on_finished` は、処理が完了した順に呼び出す。渡した順とは一致しない。`work` がパニックした場合は、
/// `Err` を渡して呼び出す。
///
/// # エラー
///
/// `on_finished` が返したエラーを返す。この場合は、残りの処理を開始しない。
/// 実行中の処理は中断できないので、最後まで実行して、結果を破棄する。
pub async fn run_in_parallel<J, O, E>(
    jobs: impl IntoIterator<Item = J>,
    limit: usize,
    work: impl Fn(&J) -> O + Clone + Send + 'static,
    mut on_finished: impl FnMut(&J, Result<O, JoinError>) -> Result<(), E>,
) -> Result<(), E>
where
    J: Send + Sync + 'static,
    O: Send + 'static,
{
    let mut waiting = jobs.into_iter();
    let mut running = JoinSet::new();
    let mut job_of: HashMap<Id, Arc<J>> = HashMap::new();
    loop {
        for job in waiting.by_ref().take(limit.max(1) - running.len()) {
            let job = Arc::new(job);
            let (work, input) = (work.clone(), job.clone());
            let id = running.spawn_blocking(move || work(&input)).id();
            job_of.insert(id, job);
        }
        let Some(joined) = running.join_next_with_id().await else {
            return Ok(());
        };
        let (id, output) = match joined {
            Ok((id, output)) => (id, Ok(output)),
            Err(e) => (e.id(), Err(e)),
        };
        if let Some(job) = job_of.remove(&id) {
            on_finished(&job, output)?;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::convert::Infallible;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::time::Duration;

    #[tokio::test]
    async fn every_job_runs_once_and_no_more_than_the_limit_at_the_same_time() {
        for limit in [0, 1, 3] {
            let (running, most) = (Arc::new(AtomicUsize::new(0)), Arc::new(AtomicUsize::new(0)));
            let (now, peak) = (running.clone(), most.clone());
            let mut done = Vec::new();

            let result: Result<(), Infallible> = run_in_parallel(
                0..10,
                limit,
                move |job: &u32| {
                    peak.fetch_max(now.fetch_add(1, Ordering::SeqCst) + 1, Ordering::SeqCst);
                    std::thread::sleep(Duration::from_millis(5));
                    now.fetch_sub(1, Ordering::SeqCst);
                    job * 2
                },
                |job, output| {
                    done.push((*job, output.expect("落ちた")));
                    Ok(())
                },
            )
            .await;

            assert_eq!(result, Ok(()));
            done.sort_unstable();
            assert_eq!(done, (0..10).map(|job| (job, job * 2)).collect::<Vec<_>>());
            let most = most.load(Ordering::SeqCst);
            assert!(most <= limit.max(1), "枠より多く同時に走った: {most}");
            assert!(limit < 2 || most > 1, "並列に走っていない");
        }
    }

    #[tokio::test]
    async fn an_error_stops_starting_and_receiving() {
        let started = Arc::new(AtomicUsize::new(0));
        let counter = started.clone();
        let mut finished = 0;

        let result = run_in_parallel(
            0..10,
            2,
            move |_: &u32| counter.fetch_add(1, Ordering::SeqCst),
            |_, _| {
                finished += 1;
                Err("やめる")
            },
        )
        .await;

        assert_eq!(result, Err("やめる"));
        assert_eq!(finished, 1);
        assert!(started.load(Ordering::SeqCst) <= 2);
    }

    #[tokio::test]
    async fn a_crashed_job_is_reported_with_its_input() {
        let (mut crashed, mut done) = (Vec::new(), Vec::new());

        let result: Result<(), Infallible> = run_in_parallel(
            ["a", "b", "c", "d"],
            2,
            |job: &&str| assert_ne!(*job, "c", "この仕事だけ落とす"),
            |job, output| {
                match output {
                    Ok(()) => done.push(*job),
                    Err(e) => {
                        assert!(e.is_panic());
                        crashed.push(*job);
                    }
                }
                Ok(())
            },
        )
        .await;

        assert_eq!(result, Ok(()));
        done.sort_unstable();
        assert_eq!(crashed, ["c"]);
        assert_eq!(done, ["a", "b", "d"]);
    }
}
