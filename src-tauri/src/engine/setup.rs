//! エンジンに設定を送って、探索できる状態（`readyok`）にする。検討、詰み探索、対局が使用する。送る値の
//! 上限と、定跡のパスを受け付けるかどうかをエンジンの応答から判定する方法を隠蔽する。

use std::time::{Duration, Instant};

use crate::engine::logging::shown;
use crate::engine::protocol::{contains_usi_breaking_char, UsiProtocol};
use crate::engine::types::{BookPathSupport, EngineError, SetOptionValue};

/// `setoption` の名前と値、対局の開始局面の長さの上限（バイト）
pub const MAX_WIRE_FIELD: usize = 8 * 1024;

/// 1回の起動で送る `setoption` の件数の上限
pub const MAX_SENT_OPTIONS: usize = 128;

/// 件数、長さ、USI の行を分割する文字を検査する。エンジンには何も送らない。
///
/// # エラー
///
/// 条件を満たさない値がある場合に `EngineError::InvalidState` を返す。
pub fn validate_options(options: &[SetOptionValue]) -> Result<(), EngineError> {
    if options.len() > MAX_SENT_OPTIONS {
        return Err(EngineError::InvalidState(format!(
            "{} options; the limit is {MAX_SENT_OPTIONS}",
            options.len()
        )));
    }
    for SetOptionValue { name, value } in options {
        if name.len() > MAX_WIRE_FIELD || value.len() > MAX_WIRE_FIELD {
            return Err(EngineError::InvalidState(format!(
                "option '{}' is longer than {MAX_WIRE_FIELD} bytes",
                shown(name, 40)
            )));
        }
        if contains_usi_breaking_char(name) || contains_usi_breaking_char(value) {
            return Err(EngineError::InvalidState(format!(
                "option '{}' contains a forbidden control character",
                shown(name, 40)
            )));
        }
    }
    Ok(())
}

/// `options` を検査してから、`UsiProtocol::prepare` を実行する。戻り値は、`readyok` までにエンジンが
/// 返した `info string` の文である。
///
/// `setoption` は `options` の順序で送る。`usinewgame` は送らない。`deadline` は起動の全体の期限、
/// `ready_limit` は `readyok` を待つ時間の上限で、`None` は上限がないことを示す。
///
/// # エラー
///
/// `validate_options` と `UsiProtocol::prepare` のエラーを返す。
pub async fn checked_prepare(
    protocol: &UsiProtocol,
    options: &[SetOptionValue],
    deadline: Option<Instant>,
    ready_limit: Option<Duration>,
) -> Result<Vec<String>, EngineError> {
    validate_options(options)?;
    protocol.prepare(options, deadline, ready_limit).await
}

/// `name` のオプションに存在しないパスを送って、選択肢にない値を拒否するかどうかを返す。
///
/// `Accepts` は、拒否の行がなかったことだけを示す。値を破棄しても何も返さないエンジンも該当するので、
/// 定跡を送った後に `binding::book_load_warning` で確認する。`limit` までに `usiok` が返らない場合は
/// `NoAnswer` を返す。`readyok` の前に呼び出す。
///
/// # エラー
///
/// 書き込みの失敗と、`usiok` の前のプロセスの終了を返す。
pub async fn check_book_path_support(
    protocol: &UsiProtocol,
    name: &str,
    limit: Duration,
) -> Result<BookPathSupport, EngineError> {
    let probe_path = std::env::temp_dir()
        .join(format!(
            "obs-shogi-no-such-book-{}-{}.db",
            std::process::id(),
            uuid::Uuid::new_v4()
        ))
        .to_string_lossy()
        .into_owned();
    validate_options(&[SetOptionValue {
        name: name.to_string(),
        value: probe_path.clone(),
    }])?;

    let support = match protocol.check_value(name, &probe_path, limit).await? {
        Some(texts) if texts.iter().any(|text| says_value_not_in_vars(text)) => {
            BookPathSupport::Rejects
        }
        Some(_) => BookPathSupport::Accepts,
        None => BookPathSupport::NoAnswer,
    };
    Ok(support)
}

// やねうら王 V9.00 は、選択肢にない値を受信すると、`info string Error! : combo value not found, …` の
// 形式の行を返す。
fn says_value_not_in_vars(text: &str) -> bool {
    text.to_ascii_lowercase().contains("value not found")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine::types::TIMED_OUT;
    use oxshogi_usi::{EngineCommand, InfoField};

    fn option(name: &str, value: &str) -> SetOptionValue {
        SetOptionValue {
            name: name.to_string(),
            value: value.to_string(),
        }
    }

    #[test]
    fn options_that_cannot_be_sent_are_refused_before_starting() {
        let refused = |options: &[SetOptionValue]| {
            matches!(validate_options(options), Err(EngineError::InvalidState(_)))
        };
        assert!(validate_options(&vec![option("EvalDir", "/eval"); MAX_SENT_OPTIONS]).is_ok());
        assert!(validate_options(&[option("x", &"1".repeat(MAX_WIRE_FIELD))]).is_ok());

        assert!(refused(&vec![option("x", "1"); MAX_SENT_OPTIONS + 1]));
        assert!(refused(&[option("x", &"1".repeat(MAX_WIRE_FIELD + 1))]));
        assert!(refused(&[option(&"x".repeat(MAX_WIRE_FIELD + 1), "1")]));
        assert!(refused(&[option("EvalDir", "/eval\ninjected")]));
        assert!(refused(&[option("Eval\rDir", "/eval")]));
    }

    #[cfg(unix)]
    mod with_a_process {
        use super::*;
        use crate::engine::protocol::script::spawn_protocol;
        use std::sync::Arc;

        const ANSWERS: &str = r#"while read line; do
  echo "$line" >> log
  case "$line" in
    usi) printf 'id name Setup\nusiok\n' ;;
    isready) echo readyok ;;
  esac
done"#;

        async fn spawn(dir: &std::path::Path, body: &str) -> Arc<UsiProtocol> {
            Arc::new(spawn_protocol(dir, body).await)
        }

        fn log_lines(dir: &std::path::Path) -> Vec<String> {
            std::fs::read_to_string(dir.join("log"))
                .unwrap_or_default()
                .lines()
                .map(str::to_string)
                .collect()
        }

        #[tokio::test]
        async fn options_go_in_order_and_isready_is_sent_every_time() {
            let dir = test_support::dir::temp_dir("setup-order");
            let protocol = spawn(&dir, ANSWERS).await;
            checked_prepare(&protocol, &[option("B", "1"), option("A", "2")], None, None)
                .await
                .expect("readyok まで通る");
            checked_prepare(&protocol, &[option("C", "3")], None, None)
                .await
                .expect("2度目も readyok まで通る");

            assert_eq!(
                log_lines(&dir),
                [
                    "setoption name B value 1",
                    "setoption name A value 2",
                    "isready",
                    "setoption name C value 3",
                    "isready",
                ]
            );
            protocol.kill_engine().await;
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn the_info_strings_before_readyok_are_returned() {
            let dir = test_support::dir::temp_dir("setup-info-strings");
            let protocol = spawn(
                &dir,
                r#"while read line; do
  case "$line" in
    usi) printf 'id name Talks\nusiok\n' ;;
    isready) printf 'info string reading book\ninfo depth 1 score cp 0 pv 7g7f\ninfo string book loaded\nreadyok\n' ;;
  esac
done"#,
            )
            .await;

            let texts = checked_prepare(&protocol, &[option("BookFile", "a.db")], None, None)
                .await
                .expect("readyok まで通る");
            assert_eq!(texts, ["reading book", "book loaded"]);
            protocol.kill_engine().await;
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn an_engine_that_dies_on_isready_is_reported_with_its_output() {
            let dir = test_support::dir::temp_dir("setup-dies");
            let protocol = spawn(
                &dir,
                r#"while read line; do
  case "$line" in
    usi) printf 'id name Dies\nusiok\n' ;;
    isready) echo 'Error! : failed to read nn.bin' >&2; exit 1 ;;
  esac
done"#,
            )
            .await;

            let error = checked_prepare(&protocol, &[], None, None)
                .await
                .expect_err("readyok を返さずに終わったのに通っている");
            let EngineError::CommunicationFailed(why) = &error else {
                panic!("出力が終わった失敗になっていない: {error}");
            };
            assert!(why.to_string().contains("failed to read nn.bin"), "{why}");
            protocol.kill_engine().await;
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn an_option_refused_by_a_dead_engine_is_reported_with_its_output() {
            let dir = test_support::dir::temp_dir("setup-dead-before-option");
            let protocol = spawn(&dir, "echo 'Error! : bad option Threads' >&2; exit 1").await;
            let ended =
                tokio::time::timeout(Duration::from_secs(5), protocol.end_watch().wait()).await;
            let Ok(_) = ended else {
                panic!("落ちたエンジンの出力の終わりが見えない");
            };

            let error = checked_prepare(&protocol, &[option("Threads", "1")], None, None)
                .await
                .expect_err("落ちたのに通っている");
            let EngineError::CommunicationFailed(why) = &error else {
                panic!("出力が終わった失敗になっていない: {error}");
            };
            assert!(why.to_string().contains("bad option Threads"), "{why}");
            protocol.kill_engine().await;
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn killing_while_waiting_for_readyok_is_a_cancellation() {
            let dir = test_support::dir::temp_dir("setup-cancel");
            let protocol = spawn(
                &dir,
                r#"while read line; do
  case "$line" in
    usi) printf 'id name Silent\nusiok\n' ;;
  esac
done"#,
            )
            .await;

            let waiting = {
                let protocol = std::sync::Arc::clone(&protocol);
                tokio::spawn(async move { checked_prepare(&protocol, &[], None, None).await })
            };
            tokio::time::sleep(Duration::from_millis(100)).await;
            protocol.kill_engine().await;

            let error = tokio::time::timeout(Duration::from_secs(10), waiting)
                .await
                .expect("落としても待ちが解けない")
                .expect("タスク")
                .expect_err("落としたのに通っている");
            assert!(
                matches!(error, EngineError::Cancelled(_)),
                "取り消しになっていない: {error}"
            );
            protocol.kill_engine().await;
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn a_spent_deadline_is_a_timeout_before_sending() {
            let dir = test_support::dir::temp_dir("setup-deadline");
            let protocol = spawn(&dir, ANSWERS).await;
            let error = checked_prepare(&protocol, &[option("A", "1")], Some(Instant::now()), None)
                .await
                .expect_err("締切を過ぎているのに送っている");
            let EngineError::Timeout(why) = &error else {
                panic!("時間切れとして断っていない: {error}");
            };
            assert!(why.starts_with(TIMED_OUT), "{why}");
            assert!(
                !log_lines(&dir).iter().any(|l| l.starts_with("setoption")),
                "締切の後に送っている"
            );
            protocol.kill_engine().await;
            let _ = std::fs::remove_dir_all(&dir);
        }
    }

    #[test]
    fn the_real_v900_rejection_line_is_read_as_a_rejection() {
        let lines: Vec<&str> = include_str!("../../tests/fixtures/usi/yaneuraou-book-lines.txt")
            .lines()
            .filter(|l| !l.starts_with('#'))
            .collect();
        let parsed = lines[0].parse::<EngineCommand>().expect("解ける");
        let EngineCommand::Info(params) = parsed else {
            panic!("info として読めない: {parsed:?}");
        };
        assert!(params
            .iter()
            .any(|p| matches!(p, InfoField::String(t) if says_value_not_in_vars(t))));
        for line in &lines[1..] {
            assert!(!says_value_not_in_vars(line), "{line}");
        }
        assert!(says_value_not_in_vars("info string COMBO VALUE NOT FOUND"));
    }
}
