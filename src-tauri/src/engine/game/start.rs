//! 対局のエンジンを起こし、`usinewgame` まで進める段取りと、その締切。
//!
//! 隠すのは、1局ぶんの締切（`START_TIMEOUT`）を段階ごとの上限へどう配るかと、
//! 締切で断るときの断り文句の形（先頭の `TIMED_OUT`）。

use std::sync::Arc;
use std::time::{Duration, Instant};

use tokio_util::sync::CancellationToken;

use crate::engine::analysis_start::{self, StartInput, BOOK_PATH_CHECK_LIMIT, EVAL_STAT_TIMEOUT};
use crate::engine::binding::{self, BindingInput, Bound, EvalTarget};
use crate::engine::logging::{shown, MAX_SUMMARY_LEN};
use crate::engine::pool::{Applied, EnginePool, Origin, Parked, Role};
use crate::engine::protocol::{self, READY_TIMEOUT, USI_OK_TIMEOUT};
use crate::engine::registry::SPAWN_TIMEOUT;
use crate::engine::registry::{EngineId, EngineProcess, EngineRegistry};
use crate::engine::setup;
use crate::engine::types::StartWarning;
use crate::engine::types::{
    engine_error_text, BookPathSupport, EngineError, StartupReason, TIMED_OUT,
};

use super::types::*;

/// `start_game` が返るまでの上限。**1局ぶん全体で見る。**
///
/// 段階ごとの上限（`SPAWN_TIMEOUT` / `USI_OK_TIMEOUT` / `READY_TIMEOUT`）を
/// 素直に足すとここを大きく超える（関係は `the_steps_alone_would_overrun_the_start_budget`）。
/// その間 `start_game` は返らず、
/// **フロントには進捗も残り時間も無く、取り消す経路も無い**。
/// `EvalDir` を1文字間違えて `readyok` を返さなくなったエンジン——F-27 が
/// 「最も起きやすい」と書いている形——がそこに落ちる。
///
/// **段階ごとの上限を消さない。** ここは全体の締切で、段階ごとの上限は
/// 「そこで待つのが妥当な長さ」。どちらか一方だと、片方の段階が全部を食う。
/// 各段階には残りを渡して縮めさせる（`SPAWN_TIMEOUT.min(left)` の形）——
/// 渡さないと、締切が尽きかけていても段階は自前の上限を丸ごと使える。
///
/// **厳密な上限ではない。** 段階に入る前に残りを見るので、入った段階が
/// 締切を跨ぐぶんは超える。**どの段階も入口で残りを見る**ので、跨ぎうるのは
/// 書き込み1件ぶん（`WRITE_TIMEOUT`）と、失敗したときの後始末
/// （`registry::shutdown`）。どのコマンドかは書かない——`send_game_setup` に
/// 1行足すたびに離れたここが嘘になる。
///
/// 90秒にしたのは、評価関数の読み込みが重いエンジン（数十秒）を通し、
/// かつ人が「反応が無い」と判断する前に返るため。
///
/// **この締切で断るときは `TIMED_OUT` の綴りを入れる。** フロントは
/// それだけで「再試行してよい失敗」を見分ける（→ `failure-surfacing.md` の F-27）。
pub const START_TIMEOUT: Duration = Duration::from_secs(90);

const LOGT: &str = "obs_shogi::engine::game::start";

/// 締切までの残り（`setup::remaining`）を、対局の断り文句の形で返す。
fn remaining(deadline: Instant, what: &str) -> Result<Duration, String> {
    protocol::remaining(deadline, what).map_err(|e| engine_error_text(&e))
}

/// エンジン側の対局者を全部起動する。2体は並べて起動し、締切は2体で共有する。
///
/// 片方が失敗しても、もう一方は返るまで待ってから落とす。途中で打ち切ると、
/// 起動の途中でまだ `registry` に載っていない子プロセスは、誰も落とせずに残る。
/// 両方が失敗したら先手の失敗を返す。並べても、断りの文が実行ごとに変わらないように
///
/// **待機しているプロセスがあれば借りる**（`pool`）。同じ起こし方と同じ重い名前の値のプロセスを、対局の設定へ合わせ直して使う。
/// 片方が失敗したら、借りた側も待機させずに落とす（`game-play.md` の AC-P46「V4 が出た時点で、その対局のエンジンの
/// プロセスは1つも残っていない」）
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

/// 対局者のプロセスと、対局を終えて待機させるときに要るもの
#[derive(Debug)]
pub(super) struct PlayerEngine {
    pub process: Arc<EngineProcess>,
    pub origin: Origin,
    pub applied: Applied,
}

/// 片側の対局者を起動する。人なら何もせず `None`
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
        // **評価関数と定跡を見るのは起こす前**（検討の起動と同じ）。ディスクを見る待ちも締切の内に置く
        let left = remaining(deadline, "the evaluation file was looked up")?;
        let origin = Origin::read(
            engine_path,
            work_dir.as_deref(),
            input.eval_path.as_deref(),
            input.book.as_ref(),
            EVAL_STAT_TIMEOUT.min(left),
        )
        .await;
        if let Some(engine) = reuse(pool, origin.clone(), &input, *ponder, deadline).await {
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
        // **目印を先頭から外さない。** 包むと `TIMED_OUT` が中へ潜り、
        // フロントが「遅かっただけ」を見分けられなくなる。
        // **名前も潰す。** webview から来る値なので、素で載せると
        // 断り文句に制御文字が入る（利用者にそのまま見せる契約）
        let name = shown(spec.name(), MAX_SUMMARY_LEN);
        if e.starts_with(TIMED_OUT) {
            format!("{e} (while starting {name})")
        } else {
            format!("failed to start {name}: {e}")
        }
    })
}

/// 起動の失敗を文字列にする。**`usiok` が来なかったときだけ、待った長さで分ける。**
///
/// `identify` は「答えなかった＝そのファイルは USI エンジンではない」と
/// 断る（`NO_USIOK`）。それが正しいのは**満額の `USI_OK_TIMEOUT` を渡したとき**
/// だけで、締切で取り分を削ったときは、満額なら答えていた可能性が残る。
///
/// 削られるのは実際に起きる。`START_TIMEOUT` は2体が共有する締切で、2体は並べて起動するので
/// `usiok` を待つのはどちらも締切の始めのほうだが、`spawn` が長引く（応答の遅いネットワーク
/// ボリューム上のエンジン、`fork` が重い状況）と、`usiok` の取り分は 0 と `USI_OK_TIMEOUT` の間の
/// 任意の値になる。
///
/// **`for_usiok.is_zero()` の判定だけでは足りない。** 0 は断るが、1ミリ秒は通る。
/// 分けないと、締切の食い潰しが「設定の誤り」として届き、受け手は正常なエンジンの
/// パスを疑う——押し直せば通ったはずの起動をそこで捨てる（F-27）。
fn usiok_refusal(error: EngineError, for_usiok: Duration) -> String {
    // **理由の欄で見る。** 文で見ると、OS の文言やパスに同じ綴りを持ち込まれたときに分類が動く
    let starved = for_usiok < USI_OK_TIMEOUT
        && matches!(&error, EngineError::StartupFailed(detail) if matches!(detail.reason, StartupReason::NoUsiOk { .. }));
    if starved {
        format!("{TIMED_OUT} before the engine said usiok")
    } else {
        engine_error_text(&error)
    }
}

/// 待機しているプロセスを借りて、対局の設定へ合わせ直す。借りられないか合わせ直せなければ `None`
/// （呼び出し側が起こす。使い回したせいで、起こせば通った対局を失敗させない）
async fn reuse(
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
    let fits = |parked: &Parked| {
        let declared = &parked.process.info.options;
        binding::heavy_values(declared, &parked.applied.sent)
            == binding::heavy_values(declared, &bound(parked).options)
    };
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

    // **段階ごとの上限を締切で縮める。** 縮めないと、`start_game` 全体の締切が
    // 尽きかけていても各段階は自前の上限を丸ごと使えるので、`START_TIMEOUT` は
    // 「返るまでの上限」にならない（各段階の上限が、締切の外に積まれる）
    // **残りを2つの段階に配る。** 1つの `min` で済ませると、`spawn` の取り分が残りを
    // 丸ごと食って `usiok` の取り分が 0 になる——プロセスは実際に起こしたうえで
    // 1回 poll しただけで殺し、フロントには「エンジンが `usiok` を返さない」と返る。
    // 利用者は起こしたばかりのエンジンのパスと評価関数を疑うが、
    // **そのエンジンには1ナノ秒も与えていない。**
    //
    // `spawn` は fork/exec だけで普通は数ミリ秒しか使わないので、取り分を先に
    // 決めてから引く。`usiok` に何も残らないなら**起こす前に締切として断る。**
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

/// 送る `setoption` の並びを、**その回の申告から**決める（`binding::bind`。検討の起動と同じ規則）。
///
/// 定跡をパスで受けるかの検査（`analysis_start::book_path_support`）も、締切の残りの内で行う
async fn bind_for_game(
    process: &EngineProcess,
    input: &StartInput,
    eval: Option<EvalTarget>,
    ponder: bool,
    deadline: Instant,
) -> Result<(Bound, BookPathSupport), String> {
    // 締切の残りを見るのは検査する回だけ。検査しない回に見ると、定跡を選んでいないのに
    // 「定跡の検査の前に時間切れ」と断ることになる（続く `checked_prepare` も同じ締切で断る）
    let needs_check =
        binding::book_path_check_name(&process.info.options, input.book.as_ref()).is_some();
    let book_path_support = if needs_check {
        let left = remaining(deadline, "the book path was checked")?;
        analysis_start::book_path_support(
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

/// `bind` へ渡す入力。利用者の値・評価関数・定跡は検討と同じく受け、方針の値だけ対局のものにする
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

/// 対局の方針として送る値（申告にある名前だけが送られ、利用者の値より優先する）:
/// 候補手は1つ、先読みは対局者の設定（`PlayerSpec::Engine` の `ponder`）のとおり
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

/// `setoption` を送って `readyok` を待ち、`usinewgame` を出す。返すのは、定跡を読んだかを検査した結果の警告。
///
/// 送って待つところは `setup::checked_prepare`（解析の `EngineAnalyzer::start_engine` と同じ段階）を通す。
/// **締切を引き直しながら進む**
/// （`setoption` の件数はフロントから来るので、1件あたり `WRITE_TIMEOUT` が積まれる）。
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
    // 定跡をパスで送った回は、`readyok` までの `info string` で読めたかを検査する。
    // 対局はまだ警告を画面へ返す欄を持たないので、ログにだけ残す
    let load_warnings: Vec<StartWarning> = bound
        .book_path_sent
        .iter()
        .filter_map(|sent| binding::book_load_warning(&texts, sent))
        .collect();
    for warning in bound.warnings.iter().chain(&load_warnings) {
        log::info!(target: LOGT, "start_game: not sent as saved: {warning:?}");
    }

    // **ここも残りを見る。** 見ないと、`readyok` の待ちが残りを使い切った直後でも
    // 無条件に書きに行く。しかもその `usinewgame` は、直後に2体目の
    // `prepare_engine` が締切で断って**落とすエンジン**へ送っていることがある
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
    use crate::engine::option_line::parse_option_line;
    #[cfg(unix)]
    use crate::engine::registry::script::place_script;
    use crate::engine::types::BookChoice;

    /// やねうら王 V9.00 の申告。評価関数を `EvalDir` で受けるので、送らないと実行ファイルの隣の `eval/` を探す
    const V900: &str = include_str!("../../../tests/fixtures/usi/yaneuraou-v900.usi.txt");

    fn declared_v900() -> Vec<crate::engine::types::EngineOption> {
        V900.lines()
            .filter_map(|line| parse_option_line(line).ok())
            .map(|parsed| parsed.option)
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

    /// 対局のエンジンにも、プリセットの評価関数・定跡を、その回の申告の名前で送る。
    /// 送らないと、エンジンは実行ファイルの隣の `eval/` を探し、無ければ起動の直後に終了する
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

    /// 対局の起動の経路（`spawn_players` → `prepare_engine`）を通って、評価関数・定跡・方針の値が
    /// **実際にエンジンへ届く**こと。上の2本は `bind` の入力しか見ないので、経路で欄を落としても通る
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

        // 台本は受けた行を書いてから答えるので、`readyok` を受けた時点で `isready` までの行は書かれている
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

    /// `isready` に1秒かけてから答える台本
    #[cfg(unix)]
    const READY_AFTER_A_SECOND: &str = r#"while read line; do
  case "$line" in
    usi) printf 'id name Slow\nusiok\n' ;;
    isready) sleep 1; echo readyok ;;
  esac
done"#;

    /// `usi` に答えずに終わる台本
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

    /// AC-P46: エンジン同士の2体は並べて起動する。順に起動すると、`readyok` に1秒かかる2体で2秒を超える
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

    /// AC-P46: 片方が起動に失敗したら、もう一方も落とし、失敗した側の名前で断る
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

    /// AC-P46: 待機していたプロセスを借りた側も、もう一方が起動に失敗したら落とす。待機へ戻さない
    /// （`engine-pool.md` の K2×P7）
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

    /// AC-P46: 両方が失敗したら先手の失敗を出す。並べても、断りの文が実行ごとに変わらない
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

    /// 送る値を決める途中（定跡の検査）で失敗したら、起こしたエンジンを落とす。
    /// 台本は選択肢の `BookFile` を申告し、パスを受けるかの検査（2回目の `usi`）で終了する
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

    /// 候補手は1つ、先読みは対局者の設定のとおり。利用者の値より優先する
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

    /// 締切で削った取り分で `usiok` を待ち損ねたとき、**エンジンのせいにしないこと。**
    ///
    /// `a_thin_budget_never_starts_an_engine_it_cannot_wait_for` が守るのは
    /// **厳密に 0 のときだけ**。1ミリ秒は `is_zero()` の判定を通り、そこで答えが来なければ
    /// `identify` は「そのファイルは USI エンジンではない」と断る。
    ///
    /// **その断り方は満額を渡したときにしか正しくない。** 締切の食い潰しが
    /// 「設定の誤り」として届くと、受け手は正常なエンジンのパスを疑い、
    /// 押し直せば通ったはずの起動をそこで捨てる（F-27）。
    ///
    /// 実プロセスは要らない——分けているのは `usiok_refusal` の中だけなので、
    /// 4通り（満額 × 理由が `NoUsiOk` か）を直に当てる。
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

        // 削られた取り分 × `usiok` が来ない → 時間切れとして返す
        assert!(
            usiok_refusal(no_usiok(), USI_OK_TIMEOUT - Duration::from_millis(1))
                .starts_with(TIMED_OUT),
            "締切の食い潰しをエンジンのせいにしている"
        );

        // 満額 × `usiok` が来ない → そのまま。**待ち直しても変わらない**
        let full = usiok_refusal(no_usiok(), USI_OK_TIMEOUT);
        assert!(
            !full.starts_with(TIMED_OUT) && full.contains(NO_USIOK),
            "満額待った失敗が再試行の目印を名乗っている: {full}"
        );

        // 削られた取り分 × `usiok` 以外の失敗 → 書き換えない。
        // **実行権限が無いファイルを「遅かっただけ」にすると、直すものが消える**
        let denied =
            EngineError::StartupFailed("Failed to spawn engine: …os error 13".to_string().into());
        let text = usiok_refusal(denied, Duration::from_millis(1));
        assert!(
            !text.starts_with(TIMED_OUT) && text.contains("os error 13"),
            "`usiok` と無関係な失敗まで時間切れにしている: {text}"
        );

        // 削られた取り分 × 文に綴りがあるだけ → 書き換えない
        let smuggled =
            EngineError::StartupFailed(format!("Failed to spawn engine: /x/{NO_USIOK}/eng").into());
        assert!(
            !usiok_refusal(smuggled, Duration::from_millis(1)).starts_with(TIMED_OUT),
            "外から持ち込んだ綴りで分類が動いている"
        );
    }

    /// 締切が細ったとき、`usiok` の取り分を 0 にしないこと。
    ///
    /// **0 にすると、プロセスは実際に起こしたうえで1回 poll しただけで殺される。**
    /// フロントに返るのは「エンジンが `usiok` を返さない」で、利用者は起こしたばかりの
    /// エンジンのパスと評価関数を疑う——**そのエンジンには1ナノ秒も与えていないのに。**
    /// 与えられないなら、起こす前に締切として断る。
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
        // `spawn` の取り分（`SPAWN_TIMEOUT`）は残っているが、`usiok` に回らない幅
        let deadline = Instant::now() + SPAWN_TIMEOUT;
        let error = spawn_players(&pool, &settings, deadline)
            .await
            .expect_err("`usiok` を待てない締切で起動している");

        assert!(
            error.contains(TIMED_OUT),
            "エンジンのせいとして断っている: {error}"
        );
    }

    /// 起動の段階の時間切れが、`TIMED_OUT` の綴りを必ず持つこと。
    ///
    /// **フロントが「再試行してよい失敗」を見分ける唯一の鍵。**（→ `failure-surfacing.md` の F-27）
    /// 綴りが揃っていないと、**再試行で通る失敗を見分けられない**。
    ///
    /// 見ているのは `remaining` と `prepare_engine` の2つだけ。実プロセスを要する側の
    /// `readyok` の締切は `setup.rs` の `a_spent_deadline_is_a_timeout_before_sending` が踏む。
    /// `registry::spawn` と書き込みの締切は踏めない。
    #[test]
    fn a_startup_timeout_always_carries_the_marker() {
        let past = Instant::now() - Duration::from_secs(1);
        let error = remaining(past, "the options were sent").expect_err("締切を過ぎている");
        assert!(error.starts_with(TIMED_OUT), "先頭に目印が無い: {error}");
    }

    /// 時間切れ**でない**失敗が、目印を名乗れないこと。
    ///
    /// **部分一致で見ると、外から同じ綴りを持ち込める。** 断り文句には
    /// 対局者の表示名が素で載り、OS の文言も連なる（macOS の `ETIMEDOUT` は
    /// `Operation timed out`）。フロントは目印を見て「遅かっただけ。設定は
    /// 誤っていない」と表示するので、名乗られると**パスを直す導線が出ない**
    /// ——F-27 が挙げている唯一の導線。何度再試行しても通らない。
    #[tokio::test]
    async fn a_setup_failure_cannot_claim_the_retry_marker() {
        let pool = Arc::new(EnginePool::new(Arc::new(EngineRegistry::new())));
        let mut settings = two_humans(vec![]);
        settings.black = PlayerSpec::Engine {
            // 目印を名乗る表示名
            name: TIMED_OUT.to_string(),
            engine_path: "/nonexistent/engine".to_string(),
            work_dir: None,
            options: vec![],
            ponder: false,
            eval_path: None,
            book: None,
        };

        // **締切は十分に残す。** 残りが `SPAWN_TIMEOUT` を切ると
        // `prepare_engine` が本物の時間切れで断り、測りたいものが測れない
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

        // **本物の時間切れは、包んでも先頭に残ること。** 包み方を素に戻すと
        // 目印が中へ潜り、再試行で通る失敗を行き止まりとして案内することになる
        let timed_out = spawn_players(&pool, &settings, Instant::now() - Duration::from_secs(1))
            .await
            .expect_err("締切を過ぎている");

        assert!(
            timed_out.starts_with(TIMED_OUT),
            "包んだせいで目印が先頭から外れている: {timed_out}"
        );
    }

    /// 対局の起動が、締切を過ぎたら**プロセスを起こす前に**断ること。
    ///
    /// 段階ごとの上限しか無いと、それを足したぶんのあいだ `start_game` が返らない。
    /// フロントには進捗も残り時間も無く、取り消す経路も無い。
    ///
    /// **`timeout` で包まないので、後始末が普通に走る。** 包むと、上限に当たった
    /// ときに中の future ごと落ちて、レジストリに載ったプロセスの ID を誰も知らないまま消える。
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

        // 起こそうとして失敗したのではなく、起こす前に締切で断ったこと
        assert!(
            error.contains(TIMED_OUT),
            "締切ではなく起動の失敗で断っている: {error}"
        );
    }
}
