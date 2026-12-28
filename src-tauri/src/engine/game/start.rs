//! 対局のエンジンの起動から `usinewgame` までの手順。待機しているプロセスの使用と、上限の時間の配分を
//! 隠蔽する。

use std::sync::Arc;
use std::time::{Duration, Instant};

use tokio_util::sync::CancellationToken;

use crate::engine::binding::{self, BindingInput, Bound, EvalTarget};
use crate::engine::logging::{shown, MAX_SUMMARY_LEN};
use crate::engine::pool::{keeps_heavy_values, Applied, EnginePool, Origin, Parked, Role};
use crate::engine::protocol::{self, READY_TIMEOUT, USI_OK_TIMEOUT};
use crate::engine::registry::SPAWN_TIMEOUT;
use crate::engine::registry::{EngineId, EngineProcess, EngineRegistry};
use crate::engine::setup;
use crate::engine::start_input::{self, StartInput, BOOK_PATH_CHECK_LIMIT, EVAL_STAT_TIMEOUT};
use crate::engine::types::StartWarning;
use crate::engine::types::{
    engine_error_text, BookPathSupport, EngineError, StartupReason, TIMED_OUT,
};

use super::types::*;

/// 対局の全部のエンジンの、起動から `usinewgame` までの上限。上限に達した時点で実行中の書き込みと、失敗した場合の
/// プロセスの終了の時間は含まない
pub const START_TIMEOUT: Duration = Duration::from_secs(90);

const LOGT: &str = "obs_shogi::engine::game::start";

fn remaining(deadline: Instant, what: &str) -> Result<Duration, String> {
    protocol::remaining(deadline, what).map_err(|e| engine_error_text(&e))
}

/// エンジンの対局者のプロセスを並行して準備して、`usinewgame` を送る。待機しているプロセスを使用できる場合は、
/// 起動しない。戻り値の配列は先手と後手の順で、人の対局者は `None` である。
///
/// # エラー
///
/// 対局者の名前を含む失敗の説明を返す。両方が失敗した場合は、先手の失敗を返す。`deadline` を超えた場合の説明は
/// `TIMED_OUT` で開始する。返す前に、もう一方の対局者のプロセスも終了させる。
pub(super) async fn spawn_players(
    pool: &Arc<EnginePool>,
    settings: &GameSettings,
    deadline: Instant,
) -> Result<(Vec<EngineId>, [Option<PlayerEngine>; 2]), String> {
    let registry = pool.registry();
    let [first, second] = SIDES;
    let (first, second) = tokio::join!(
        spawn_player(pool, settings, first, deadline),
        spawn_player(pool, settings, second, deadline),
    );

    match (first, second) {
        (Ok(first), Ok(second)) => {
            let engines = [first, second];
            let ids = engines
                .iter()
                .flatten()
                .map(|engine| engine.process.id.clone())
                .collect();
            Ok((ids, engines))
        }
        (first, second) => {
            let mut error = None;
            for started in [first, second] {
                match started {
                    Ok(Some(engine)) => registry.shutdown(&engine.process.id).await,
                    Ok(None) => {}
                    Err(e) => {
                        error.get_or_insert(e);
                    }
                }
            }
            Err(error.expect("どちらかが失敗している"))
        }
    }
}

/// 対局を開始できる状態のプロセスと、`Parked` に設定する値
#[derive(Debug)]
pub(super) struct PlayerEngine {
    pub process: Arc<EngineProcess>,
    pub origin: Origin,
    pub applied: Applied,
}

async fn spawn_player(
    pool: &Arc<EnginePool>,
    settings: &GameSettings,
    side: Side,
    deadline: Instant,
) -> Result<Option<PlayerEngine>, String> {
    let spec = settings.spec(side);
    let PlayerSpec::Engine {
        engine_path,
        work_dir,
        options,
        eval_path,
        book,
        ponder,
        ..
    } = spec
    else {
        return Ok(None);
    };
    let input = StartInput {
        values: options.clone(),
        eval_path: eval_path.clone(),
        book: book.clone(),
    };

    let prepared = async {
        let left = remaining(deadline, "the evaluation file was looked up")?;
        let origin = Origin::read(
            engine_path,
            work_dir.as_deref(),
            input.eval_path.as_deref(),
            input.book.as_ref(),
            EVAL_STAT_TIMEOUT.min(left),
        )
        .await;
        if let Some(engine) = borrow(pool, origin.clone(), &input, *ponder, deadline).await {
            return Ok(engine);
        }
        prepare_engine(
            pool.registry(),
            engine_path,
            work_dir.as_deref(),
            &input,
            origin,
            *ponder,
            deadline,
        )
        .await
    };
    prepared.await.map(Some).map_err(|e| {
        let name = shown(spec.name(), MAX_SUMMARY_LEN);
        if e.starts_with(TIMED_OUT) {
            format!("{e} (while starting {name})")
        } else {
            format!("failed to start {name}: {e}")
        }
    })
}

fn usiok_refusal(error: EngineError, for_usiok: Duration) -> String {
    let starved = for_usiok < USI_OK_TIMEOUT
        && matches!(&error, EngineError::StartupFailed(detail) if matches!(detail.reason, StartupReason::NoUsiOk { .. }));
    if starved {
        format!("{TIMED_OUT} before the engine said usiok")
    } else {
        engine_error_text(&error)
    }
}

async fn borrow(
    pool: &Arc<EnginePool>,
    origin: Origin,
    input: &StartInput,
    ponder: bool,
    deadline: Instant,
) -> Option<PlayerEngine> {
    let bound = |parked: &Parked| {
        binding::bind(
            &parked.process.info.options,
            &game_binding_input(
                input,
                origin.eval_target(),
                ponder,
                parked.applied.book_path_support,
            ),
        )
    };
    let fits = |parked: &Parked| keeps_heavy_values(parked, &bound(parked).options);
    let parked = pool.take(Role::Game, &origin, fits).await?;
    let options = bound(&parked).options;
    let id = parked.process.id.clone();
    match pool
        .refit(
            parked,
            Role::Game,
            options,
            Some(deadline),
            &CancellationToken::new(),
        )
        .await
    {
        Ok(parked) => {
            log::info!(target: LOGT, "start_game: reused {id}");
            Some(PlayerEngine {
                process: parked.process,
                origin: parked.origin,
                applied: parked.applied,
            })
        }
        Err(e) => {
            log::warn!(target: LOGT, "start_game: could not reuse {id}; starting another: {e}");
            None
        }
    }
}

async fn prepare_engine(
    registry: &EngineRegistry,
    engine_path: &str,
    work_dir: Option<&str>,
    input: &StartInput,
    origin: Origin,
    ponder: bool,
    deadline: Instant,
) -> Result<PlayerEngine, String> {
    let eval = origin.eval_target();

    let left = remaining(deadline, "the engine started")?;
    let for_spawn = SPAWN_TIMEOUT.min(left);
    let for_usiok = USI_OK_TIMEOUT.min(left.saturating_sub(for_spawn));
    if for_usiok.is_zero() {
        return Err(format!("{TIMED_OUT} before the engine said usiok"));
    }
    let process = registry
        .spawn(engine_path, work_dir, for_spawn, for_usiok)
        .await
        .map_err(|e| usiok_refusal(e, for_usiok))?;

    let (bound, book_path_support) =
        match bind_for_game(&process, input, eval, ponder, deadline).await {
            Ok(bound) => bound,
            Err(e) => {
                registry.shutdown(&process.id).await;
                return Err(e);
            }
        };
    let load_warnings = match send_game_setup(&process, &bound, deadline).await {
        Ok(load_warnings) => load_warnings,
        Err(e) => {
            registry.shutdown(&process.id).await;
            return Err(e);
        }
    };
    Ok(PlayerEngine {
        process,
        origin,
        applied: Applied {
            sent: bound.options,
            book_path_support,
            load_warnings,
        },
    })
}

async fn bind_for_game(
    process: &EngineProcess,
    input: &StartInput,
    eval: Option<EvalTarget>,
    ponder: bool,
    deadline: Instant,
) -> Result<(Bound, BookPathSupport), String> {
    let needs_check =
        binding::book_path_check_name(&process.info.options, input.book.as_ref()).is_some();
    let book_path_support = if needs_check {
        let left = remaining(deadline, "the book path was checked")?;
        start_input::book_path_support(
            process,
            input.book.as_ref(),
            BOOK_PATH_CHECK_LIMIT.min(left),
        )
        .await
        .map_err(|e| engine_error_text(&e))?
    } else {
        BookPathSupport::Unchecked
    };
    let bound = binding::bind(
        &process.info.options,
        &game_binding_input(input, eval, ponder, book_path_support),
    );
    Ok((bound, book_path_support))
}

fn game_binding_input(
    input: &StartInput,
    eval: Option<EvalTarget>,
    ponder: bool,
    book_path_support: BookPathSupport,
) -> BindingInput {
    BindingInput {
        values: input.values.clone(),
        eval,
        book: input.book.clone(),
        fixed: game_fixed_values(ponder),
        book_path_support,
    }
}

fn game_fixed_values(ponder: bool) -> Vec<SetOptionValue> {
    [
        ("MultiPV", "1"),
        ("USI_Ponder", if ponder { "true" } else { "false" }),
    ]
    .into_iter()
    .map(|(name, value)| SetOptionValue {
        name: name.to_string(),
        value: value.to_string(),
    })
    .collect()
}

async fn send_game_setup(
    process: &EngineProcess,
    bound: &Bound,
    deadline: Instant,
) -> Result<Vec<StartWarning>, String> {
    let protocol = process.protocol();
    let texts = setup::checked_prepare(
        &protocol,
        &bound.options,
        Some(deadline),
        Some(READY_TIMEOUT),
    )
    .await
    .map_err(|e| engine_error_text(&e))?;
    let load_warnings: Vec<StartWarning> = bound
        .book_path_sent
        .iter()
        .filter_map(|sent| binding::book_load_warning(&texts, sent))
        .collect();
    for warning in bound.warnings.iter().chain(&load_warnings) {
        log::info!(target: LOGT, "start_game: not sent as saved: {warning:?}");
    }

    remaining(deadline, "usinewgame was sent")?;
    protocol
        .new_game()
        .await
        .map_err(|e| engine_error_text(&e))?;

    Ok(load_warnings)
}

#[cfg(test)]
mod tests {
    use super::super::fixtures::two_humans;
    use super::*;
    #[cfg(unix)]
    use crate::engine::registry::script::place_script;
    use crate::engine::types::BookChoice;
    use oxshogi_usi::OptionDefinition;

    const V900: &str = include_str!("../../../tests/fixtures/usi/yaneuraou-v900.usi.txt");

    fn declared_v900() -> Vec<crate::engine::types::EngineOption> {
        V900.lines()
            .filter_map(|line| line.parse::<OptionDefinition>().ok())
            .map(crate::engine::types::EngineOption::from)
            .collect()
    }

    fn sent(input: &BindingInput) -> Vec<(String, String)> {
        binding::bind(&declared_v900(), input)
            .options
            .into_iter()
            .map(|o| (o.name, o.value))
            .collect()
    }

    fn value_of<'a>(sent: &'a [(String, String)], name: &str) -> Option<&'a str> {
        sent.iter()
            .find(|(n, _)| n == name)
            .map(|(_, v)| v.as_str())
    }

    #[test]
    fn a_game_engine_gets_the_preset_evaluation_and_book() {
        let input = StartInput {
            values: vec![SetOptionValue {
                name: "Threads".to_string(),
                value: "4".to_string(),
            }],
            eval_path: Some("/ai/AobaNNUE/eval/nn.bin".to_string()),
            book: Some(BookChoice {
                path: "/ai/AobaNNUE/book/user_book1.db".to_string(),
                use_in_analysis: true,
            }),
        };
        let sent = sent(&game_binding_input(
            &input,
            Some(EvalTarget::File("/ai/AobaNNUE/eval/nn.bin".to_string())),
            false,
            BookPathSupport::Unchecked,
        ));

        assert!(
            sent.iter()
                .any(|(n, v)| n.starts_with("Eval") && v.contains("/ai/AobaNNUE/eval")),
            "評価関数の場所を送っていない: {sent:?}"
        );
        assert!(
            sent.iter().any(|(_, v)| v.contains("user_book1")),
            "定跡を送っていない: {sent:?}"
        );
        assert_eq!(value_of(&sent, "Threads"), Some("4"), "利用者の値が落ちた");
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn a_started_game_engine_receives_the_evaluation_and_book() {
        const LOGS_WHAT_IT_GETS: &str = r#"while read line; do
  echo "$line" >> got.txt
  case "$line" in
    usi) printf 'id name Logged\noption name EvalDir type string default eval\noption name BookFile type string default book.db\noption name MultiPV type spin default 1 min 1 max 10\noption name USI_Ponder type check default false\nusiok\n' ;;
    isready) echo readyok ;;
  esac
done"#;
        let dir = test_support::dir::temp_dir("game-start-binding");
        let eval_dir = dir.join("eval");
        std::fs::create_dir_all(&eval_dir).expect("評価関数のフォルダを作れない");
        let path = place_script(&dir, "logged.sh", LOGS_WHAT_IT_GETS).await;
        let book = dir.join("book").join("user_book1.db");

        let mut settings = two_humans(vec![]);
        settings.white = PlayerSpec::Engine {
            name: "台本".to_string(),
            engine_path: path.to_string_lossy().into_owned(),
            work_dir: None,
            options: vec![SetOptionValue {
                name: "MultiPV".to_string(),
                value: "3".to_string(),
            }],
            ponder: false,
            eval_path: Some(eval_dir.to_string_lossy().into_owned()),
            book: Some(BookChoice {
                path: book.to_string_lossy().into_owned(),
                use_in_analysis: true,
            }),
        };
        let pool = Arc::new(EnginePool::new(Arc::new(EngineRegistry::new())));
        let registry = pool.registry();
        let (ids, _) = spawn_players(&pool, &settings, Instant::now() + START_TIMEOUT)
            .await
            .expect("起動できる");

        let got = std::fs::read_to_string(dir.join("got.txt")).expect("受けた行");
        for line in [
            format!("setoption name EvalDir value {}", eval_dir.display()),
            format!("setoption name BookFile value {}", book.display()),
            "setoption name MultiPV value 1".to_string(),
            "setoption name USI_Ponder value false".to_string(),
        ] {
            assert!(got.contains(&line), "{line} が届いていない: {got}");
        }

        for id in &ids {
            registry.shutdown(id).await;
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[cfg(unix)]
    const READY_AFTER_A_SECOND: &str = r#"while read line; do
  case "$line" in
    usi) printf 'id name Slow\nusiok\n' ;;
    isready) sleep 1; echo readyok ;;
  esac
done"#;

    #[cfg(unix)]
    const EXITS_AT_ONCE: &str = "exit 0";

    #[cfg(unix)]
    fn script_engine(name: &str, path: &std::path::Path) -> PlayerSpec {
        PlayerSpec::Engine {
            name: name.to_string(),
            engine_path: path.to_string_lossy().into_owned(),
            work_dir: None,
            options: vec![],
            ponder: false,
            eval_path: None,
            book: None,
        }
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn two_engines_start_side_by_side() {
        let dir = test_support::dir::temp_dir("game-start-side-by-side");
        let path = place_script(&dir, "slow.sh", READY_AFTER_A_SECOND).await;
        let mut settings = two_humans(vec![]);
        settings.black = script_engine("先手の台本", &path);
        settings.white = script_engine("後手の台本", &path);
        let pool = Arc::new(EnginePool::new(Arc::new(EngineRegistry::new())));
        let registry = pool.registry();

        let started = Instant::now();
        let (ids, engines) = spawn_players(&pool, &settings, Instant::now() + START_TIMEOUT)
            .await
            .expect("起動できる");
        let took = started.elapsed();

        assert_eq!(ids.len(), 2);
        assert!(engines.iter().all(Option::is_some));
        assert!(took < Duration::from_millis(1800), "並んでいない: {took:?}");
        for id in &ids {
            registry.shutdown(id).await;
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn one_failing_engine_takes_the_other_down() {
        let dir = test_support::dir::temp_dir("game-start-one-fails");
        let slow = place_script(&dir, "slow.sh", READY_AFTER_A_SECOND).await;
        let exits = place_script(&dir, "exits.sh", EXITS_AT_ONCE).await;
        let mut settings = two_humans(vec![]);
        settings.black = script_engine("先手の台本", &slow);
        settings.white = script_engine("後手の台本", &exits);
        let pool = Arc::new(EnginePool::new(Arc::new(EngineRegistry::new())));
        let registry = pool.registry();

        let error = spawn_players(&pool, &settings, Instant::now() + START_TIMEOUT)
            .await
            .expect_err("後手が起動できない");

        assert!(
            error.contains("後手の台本"),
            "失敗した側の名前が無い: {error}"
        );
        assert!(
            registry.ids().await.is_empty(),
            "起動できた先手が残っている"
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn a_borrowed_engine_is_shut_down_when_the_other_fails() {
        let dir = test_support::dir::temp_dir("game-start-borrowed-fails");
        let slow = place_script(&dir, "slow.sh", READY_AFTER_A_SECOND).await;
        let exits = place_script(&dir, "exits.sh", EXITS_AT_ONCE).await;
        let pool = Arc::new(EnginePool::new(Arc::new(EngineRegistry::new())));
        let mut alone = two_humans(vec![]);
        alone.black = script_engine("先手の台本", &slow);
        let (_, [black, _]) = spawn_players(&pool, &alone, Instant::now() + START_TIMEOUT)
            .await
            .expect("起動できる");
        let black = black.expect("先手はエンジン");
        pool.park(Parked {
            process: black.process,
            origin: black.origin,
            role: Role::Game,
            applied: black.applied,
            after_game: true,
        })
        .await;
        assert_eq!(pool.parked_count().await, 1);

        let mut settings = two_humans(vec![]);
        settings.black = script_engine("先手の台本", &slow);
        settings.white = script_engine("後手の台本", &exits);
        let error = spawn_players(&pool, &settings, Instant::now() + START_TIMEOUT)
            .await
            .expect_err("後手が起動できない");

        assert!(error.contains("後手の台本"), "{error}");
        assert!(
            pool.registry().ids().await.is_empty(),
            "借りた先手が残っている"
        );
        assert_eq!(pool.parked_count().await, 0, "借りた先手を待機へ戻している");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn when_both_fail_the_first_player_is_reported() {
        let dir = test_support::dir::temp_dir("game-start-both-fail");
        let exits = place_script(&dir, "exits.sh", EXITS_AT_ONCE).await;
        let mut settings = two_humans(vec![]);
        settings.black = script_engine("先手の台本", &exits);
        settings.white = script_engine("後手の台本", &exits);
        let pool = Arc::new(EnginePool::new(Arc::new(EngineRegistry::new())));
        let registry = pool.registry();

        let error = spawn_players(&pool, &settings, Instant::now() + START_TIMEOUT)
            .await
            .expect_err("どちらも起動できない");

        assert!(error.contains("先手の台本"), "先手の失敗ではない: {error}");
        assert!(registry.ids().await.is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn an_engine_that_fails_the_book_check_is_not_left_running() {
        const EXITS_ON_CHECK: &str = r#"N=0
while read line; do
  case "$line" in
    usi)
      N=$((N+1))
      if [ "$N" -gt 1 ]; then exit 0; fi
      printf 'id name Exits\noption name BookDir type string default book\noption name BookFile type combo default no_book var no_book var standard_book.db\nusiok\n' ;;
    isready) echo readyok ;;
  esac
done"#;
        let dir = test_support::dir::temp_dir("game-start-book-check");
        let path = place_script(&dir, "exits.sh", EXITS_ON_CHECK).await;

        let mut settings = two_humans(vec![]);
        settings.white = PlayerSpec::Engine {
            name: "台本".to_string(),
            engine_path: path.to_string_lossy().into_owned(),
            work_dir: None,
            options: Vec::new(),
            ponder: false,
            eval_path: None,
            book: Some(BookChoice {
                path: dir.join("mine.db").to_string_lossy().into_owned(),
                use_in_analysis: true,
            }),
        };
        let pool = Arc::new(EnginePool::new(Arc::new(EngineRegistry::new())));
        let registry = pool.registry();
        spawn_players(&pool, &settings, Instant::now() + START_TIMEOUT)
            .await
            .expect_err("検査の途中で終了したエンジンで対局を始めている");
        assert!(
            registry.ids().await.is_empty(),
            "失敗した起動のエンジンが登録に残っている"
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_game_engine_reads_one_line_and_ponders_only_when_asked() {
        let input = StartInput {
            values: vec![SetOptionValue {
                name: "MultiPV".to_string(),
                value: "3".to_string(),
            }],
            ..StartInput::default()
        };
        let off = sent(&game_binding_input(
            &input,
            None,
            false,
            BookPathSupport::Unchecked,
        ));
        assert_eq!(value_of(&off, "MultiPV"), Some("1"));
        assert_eq!(value_of(&off, "USI_Ponder"), Some("false"));

        let on = sent(&game_binding_input(
            &input,
            None,
            true,
            BookPathSupport::Unchecked,
        ));
        assert_eq!(value_of(&on, "USI_Ponder"), Some("true"));
    }
    use crate::engine::types::NO_USIOK;

    #[test]
    fn a_budget_starved_start_is_not_blamed_on_the_engine() {
        let no_usiok = || {
            EngineError::StartupFailed(
                StartupReason::NoUsiOk {
                    waited: Duration::from_millis(1),
                }
                .into(),
            )
        };

        assert!(
            usiok_refusal(no_usiok(), USI_OK_TIMEOUT - Duration::from_millis(1))
                .starts_with(TIMED_OUT),
            "締切の食い潰しをエンジンのせいにしている"
        );

        let full = usiok_refusal(no_usiok(), USI_OK_TIMEOUT);
        assert!(
            !full.starts_with(TIMED_OUT) && full.contains(NO_USIOK),
            "満額待った失敗が再試行の目印を名乗っている: {full}"
        );

        let denied =
            EngineError::StartupFailed("Failed to spawn engine: …os error 13".to_string().into());
        let text = usiok_refusal(denied, Duration::from_millis(1));
        assert!(
            !text.starts_with(TIMED_OUT) && text.contains("os error 13"),
            "`usiok` と無関係な失敗まで時間切れにしている: {text}"
        );

        let smuggled =
            EngineError::StartupFailed(format!("Failed to spawn engine: /x/{NO_USIOK}/eng").into());
        assert!(
            !usiok_refusal(smuggled, Duration::from_millis(1)).starts_with(TIMED_OUT),
            "外から持ち込んだ綴りで分類が動いている"
        );
    }

    #[tokio::test]
    async fn a_thin_budget_never_starts_an_engine_it_cannot_wait_for() {
        let mut settings = two_humans(vec![]);
        settings.black = PlayerSpec::Engine {
            name: "後手番のエンジン".to_string(),
            engine_path: "/nonexistent/engine".to_string(),
            work_dir: None,
            options: Vec::new(),
            ponder: false,
            eval_path: None,
            book: None,
        };

        let pool = Arc::new(EnginePool::new(Arc::new(EngineRegistry::new())));
        let deadline = Instant::now() + SPAWN_TIMEOUT;
        let error = spawn_players(&pool, &settings, deadline)
            .await
            .expect_err("`usiok` を待てない締切で起動している");

        assert!(
            error.contains(TIMED_OUT),
            "エンジンのせいとして断っている: {error}"
        );
    }

    #[test]
    fn a_startup_timeout_always_carries_the_marker() {
        let past = Instant::now() - Duration::from_secs(1);
        let error = remaining(past, "the options were sent").expect_err("締切を過ぎている");
        assert!(error.starts_with(TIMED_OUT), "先頭に目印が無い: {error}");
    }

    #[tokio::test]
    async fn a_setup_failure_cannot_claim_the_retry_marker() {
        let pool = Arc::new(EnginePool::new(Arc::new(EngineRegistry::new())));
        let mut settings = two_humans(vec![]);
        settings.black = PlayerSpec::Engine {
            name: TIMED_OUT.to_string(),
            engine_path: "/nonexistent/engine".to_string(),
            work_dir: None,
            options: vec![],
            ponder: false,
            eval_path: None,
            book: None,
        };

        let error = spawn_players(
            &pool,
            &settings,
            Instant::now() + SPAWN_TIMEOUT + USI_OK_TIMEOUT,
        )
        .await
        .expect_err("実在しないエンジンで起動している");

        assert!(
            !error.starts_with(TIMED_OUT),
            "設定の誤りが「遅かっただけ」を名乗っている: {error}"
        );

        let timed_out = spawn_players(&pool, &settings, Instant::now() - Duration::from_secs(1))
            .await
            .expect_err("締切を過ぎている");

        assert!(
            timed_out.starts_with(TIMED_OUT),
            "包んだせいで目印が先頭から外れている: {timed_out}"
        );
    }

    #[tokio::test]
    async fn starting_a_game_stops_at_the_deadline() {
        let mut settings = two_humans(vec![]);
        settings.black = PlayerSpec::Engine {
            name: "存在しないエンジン".to_string(),
            engine_path: "/nonexistent/engine".to_string(),
            work_dir: None,
            options: Vec::new(),
            ponder: false,
            eval_path: None,
            book: None,
        };

        let pool = Arc::new(EnginePool::new(Arc::new(EngineRegistry::new())));
        let error = spawn_players(&pool, &settings, Instant::now())
            .await
            .expect_err("締切を過ぎているのに起動している");

        assert!(
            error.contains(TIMED_OUT),
            "締切ではなく起動の失敗で断っている: {error}"
        );
    }
}
