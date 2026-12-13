//! エンジンを起こして申告（`id` と `option` 行）だけを取り、すぐ落とすレイヤ。
//!
//! プリセット編集の画面が、取った定義をプリセットに残すために使う。**送る側はここを使わない**——
//! 起動のたびにその回の申告を見る（`binding::bind`）。ここで取った定義は画面に出すためだけのもの。
//!
//! 新しい取得が来たら、起こしている途中（`usiok` まで）の前の取得を取り消す（起こしたプロセスも落ちる）。
//! 申告を取り終えて落としている最中の前の取得は取り消さず、結果も返す——その間だけプロセスが2本並びうる。

use std::sync::Arc;

use tokio::sync::Mutex;
use tokio_util::sync::CancellationToken;

use crate::engine::binding;
use crate::engine::option_labels;
use crate::engine::protocol::USI_OK_TIMEOUT;
use crate::engine::registry::{EngineRegistry, SPAWN_TIMEOUT};
use crate::engine::start_failure;
use crate::engine::types::{EngineError, ProbeOutcome, SetOptionValue, StartFailure, UsiOptionDef};

const LOGT: &str = "obs_shogi::engine::probe";

/// 画面が取得を撃つたびに上げる番号（線の名前は `token`）。**既に受けた番号以下の取得は何もせずに
/// 断る**——Tauri の async コマンドは別々のタスクで走るので、後から撃った取得が先にロックを取ることがある。
///
/// **同じ番号も断る。** 検討の起動の番号（`analyzer::Request`）は同じ番号を通すが、こちらは通せない。
/// 取得の後始末は番号で自分を見分ける（`latest_request == request` を見て取り消しの欄を外す）ので、
/// 同じ番号を通すと、取り消された前の取得の後始末が後の取得の取り消しの欄を外してしまい、
/// 次の取得がそれを取り消せない
pub type ProbeRequest = u64;

#[derive(Default)]
struct InFlight {
    latest_request: ProbeRequest,
    cancel: Option<CancellationToken>,
}

pub struct EngineProber {
    registry: Arc<EngineRegistry>,
    in_flight: Mutex<InFlight>,
}

impl EngineProber {
    pub fn new(registry: Arc<EngineRegistry>) -> Self {
        Self {
            registry,
            in_flight: Mutex::new(InFlight::default()),
        }
    }

    /// `probe_steps` の失敗を、起動の失敗と同じ種類（`StartFailureKind`）に分けて返す
    pub async fn probe(
        &self,
        engine_path: &str,
        request: ProbeRequest,
        fixed: &[SetOptionValue],
    ) -> Result<ProbeOutcome, StartFailure> {
        match self.probe_steps(engine_path, request, fixed).await {
            Ok(outcome) => Ok(outcome),
            Err(e) => {
                // 取得は `isready` を送らないので、評価関数を読まない（型の不一致は起きない）
                let failure = start_failure::describe(&e, engine_path, None).await;
                log::info!(target: LOGT, "probe: failed ({:?}): {e}", failure.kind);
                Err(failure)
            }
        }
    }

    /// `engine_path` を起こして申告を取り、落とす。cwd は実行ファイルのフォルダ（検討の起動と同じ）。
    ///
    /// `fixed` は起動で呼び出し側が決める値（検討なら `analysis_fixed_values`）。その名前は
    /// `reserved` に入る
    async fn probe_steps(
        &self,
        engine_path: &str,
        request: ProbeRequest,
        fixed: &[SetOptionValue],
    ) -> Result<ProbeOutcome, EngineError> {
        let cancel = {
            let mut in_flight = self.in_flight.lock().await;
            if request <= in_flight.latest_request {
                return Err(superseded_request());
            }
            in_flight.latest_request = request;
            if let Some(previous) = in_flight.cancel.take() {
                previous.cancel();
            }
            let cancel = CancellationToken::new();
            in_flight.cancel = Some(cancel.clone());
            cancel
        };

        let spawned = self
            .registry
            .spawn_cancellable(engine_path, None, SPAWN_TIMEOUT, USI_OK_TIMEOUT, &cancel)
            .await;
        {
            let mut in_flight = self.in_flight.lock().await;
            if in_flight.latest_request == request {
                in_flight.cancel = None;
            }
        }
        let process = spawned?;
        // **申告を写してから落とす。** 落とすのを待つ間に次の取得が来ても、この結果は返す
        // （捨てるかは画面が番号で決める）
        let info = process.info.clone();
        self.registry.shutdown(&process.id).await;
        log::info!(
            target: LOGT,
            "probe: {} option(s) from {}",
            info.options.len(),
            info.name
        );

        Ok(ProbeOutcome {
            token: request,
            engine_path: engine_path.to_string(),
            reserved: binding::reserved_names(&info.options, fixed),
            definitions: info
                .options
                .iter()
                .map(|o| {
                    let mut def = option_labels::labeled(UsiOptionDef::from(o));
                    def.sent_with_book = binding::sent_with_book(&def.name).map(str::to_string);
                    def
                })
                .collect(),
            name: info.name,
            author: info.author,
        })
    }
}

/// 取得が、既に受けた番号以上の取得に追い越されていた（`ProbeRequest`）
fn superseded_request() -> EngineError {
    EngineError::Cancelled("a newer probe was already requested".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine::types::StartFailureKind;

    /// 保存する定義の形は**ファイルに残る**。綴りが動けば、保存済みのプリセットが読めなくなる
    #[test]
    fn a_stored_definition_keeps_its_spelling() {
        use crate::engine::types::UsiOptionKind;
        let def = |kind| UsiOptionDef {
            name: "X".to_string(),
            kind,
            label: None,
            group: None,
            sent_with_book: None,
        };
        let cases = [
            (
                def(UsiOptionKind::Spin {
                    default: Some(1),
                    min: Some(0),
                    max: Some(8),
                }),
                r#"{"name":"X","type":"spin","default":1,"min":0,"max":8}"#,
            ),
            (
                def(UsiOptionKind::Check {
                    default: Some(true),
                }),
                r#"{"name":"X","type":"check","default":true}"#,
            ),
            (
                def(UsiOptionKind::Combo {
                    default: None,
                    vars: vec!["a".to_string()],
                }),
                r#"{"name":"X","type":"combo","default":null,"vars":["a"]}"#,
            ),
            (
                def(UsiOptionKind::String { default: None }),
                r#"{"name":"X","type":"string","default":null}"#,
            ),
            (
                def(UsiOptionKind::Filename { default: None }),
                r#"{"name":"X","type":"filename","default":null}"#,
            ),
            (
                def(UsiOptionKind::Button),
                r#"{"name":"X","type":"button"}"#,
            ),
            // 画面の名前と分類は取得の結果にだけ載る（保存の前に画面が外す。`UsiOptionDef::label`）
            (
                UsiOptionDef {
                    label: Some("定跡を使う手数".to_string()),
                    group: Some(crate::engine::types::OptionGroup::Book),
                    ..def(UsiOptionKind::Button)
                },
                r#"{"name":"X","type":"button","label":"定跡を使う手数","group":"book"}"#,
            ),
            (
                UsiOptionDef {
                    sent_with_book: Some("true".to_string()),
                    ..def(UsiOptionKind::Check {
                        default: Some(false),
                    })
                },
                r#"{"name":"X","type":"check","default":false,"sentWithBook":"true"}"#,
            ),
        ];
        for (value, wire) in cases {
            assert_eq!(serde_json::to_string(&value).expect("書ける"), wire);
        }
    }

    #[cfg(unix)]
    mod real_process {
        use super::*;
        use crate::engine::registry::script::place_script as place;

        /// `EvalFile` と `ConsiderationMode` を申告し、起きたら目印のファイルを置く台本
        const DECLARES: &str = r#"touch started
while read line; do
  case "$line" in
    usi) printf 'id name Probed\nid author Someone\noption name Threads type spin default 4 min 1 max 512\noption name EvalFile type string default nn.bin\noption name ConsiderationMode type check default false\nusiok\n' ;;
    quit) exit 0 ;;
  esac
done"#;

        /// 起きたら目印のファイルを置き、`usi` に何も返さない台本
        const SILENT: &str = r#"touch silent-started
while read line; do :; done"#;

        fn fixed() -> Vec<SetOptionValue> {
            vec![SetOptionValue {
                name: "ConsiderationMode".to_string(),
                value: "true".to_string(),
            }]
        }

        fn path_of(path: &std::path::Path) -> &str {
            path.to_str().expect("パス")
        }

        /// 申告の順で定義を返し、評価関数と固定値の名前を `reserved` に挙げ、**起こしたプロセスを残さない**
        #[tokio::test]
        async fn a_probe_returns_the_declaration_and_leaves_nothing_running() {
            let dir = test_support::dir::temp_dir("probe-ok");
            let path = place(&dir, "declares.sh", DECLARES).await;
            let registry = Arc::new(EngineRegistry::new());
            let prober = EngineProber::new(Arc::clone(&registry));

            let outcome = prober
                .probe(path_of(&path), 1, &fixed())
                .await
                .expect("取れる");

            assert_eq!(outcome.token, 1);
            assert_eq!(outcome.engine_path, path_of(&path));
            assert_eq!(
                (outcome.name.as_str(), outcome.author.as_str()),
                ("Probed", "Someone")
            );
            let names: Vec<&str> = outcome
                .definitions
                .iter()
                .map(|d| d.name.as_str())
                .collect();
            assert_eq!(names, ["Threads", "EvalFile", "ConsiderationMode"]);
            assert_eq!(outcome.reserved, ["EvalFile", "ConsiderationMode"]);
            // 画面の名前を辞書から添える（`option_labels`）
            assert_eq!(outcome.definitions[0].label.as_deref(), Some("スレッド数"));
            assert!(
                registry.ids().await.is_empty(),
                "取った後もプロセスが残っている"
            );
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// 既に受けた番号より古い取得は、**起こさずに**断る
        #[tokio::test]
        async fn an_older_probe_is_refused_without_starting() {
            let dir = test_support::dir::temp_dir("probe-stale");
            let path = place(&dir, "declares.sh", DECLARES).await;
            let registry = Arc::new(EngineRegistry::new());
            let prober = EngineProber::new(Arc::clone(&registry));

            prober.probe(path_of(&path), 5, &[]).await.expect("取れる");
            let _ = std::fs::remove_file(dir.join("started"));

            let stale = prober.probe(path_of(&path), 3, &[]).await;
            assert!(
                matches!(&stale, Err(f) if f.kind == StartFailureKind::Cancelled),
                "{stale:?}"
            );
            assert!(!dir.join("started").exists(), "古い取得が起こしている");
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// 既に受けた番号と同じ番号の取得も、起こさずに断る
        #[tokio::test]
        async fn the_same_token_twice_is_refused_without_starting() {
            let dir = test_support::dir::temp_dir("probe-same-token");
            let path = place(&dir, "declares.sh", DECLARES).await;
            let registry = Arc::new(EngineRegistry::new());
            let prober = EngineProber::new(Arc::clone(&registry));

            prober.probe(path_of(&path), 7, &[]).await.expect("取れる");
            let _ = std::fs::remove_file(dir.join("started"));

            let again = prober.probe(path_of(&path), 7, &[]).await;
            assert!(
                matches!(&again, Err(f) if f.kind == StartFailureKind::Cancelled),
                "{again:?}"
            );
            assert!(
                !dir.join("started").exists(),
                "同じ番号の取得が起こしている"
            );
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// 次の取得が来たら、`usiok` を待っている前の取得は取り消されてプロセスも落ちる
        #[tokio::test]
        async fn a_newer_probe_cancels_the_one_in_flight() {
            let dir = test_support::dir::temp_dir("probe-replace");
            let silent = place(&dir, "silent.sh", SILENT).await;
            let declares = place(&dir, "declares.sh", DECLARES).await;
            let registry = Arc::new(EngineRegistry::new());
            let prober = Arc::new(EngineProber::new(Arc::clone(&registry)));

            let first = {
                let prober = Arc::clone(&prober);
                let silent = silent.clone();
                tokio::spawn(async move { prober.probe(path_of(&silent), 1, &[]).await })
            };
            // 前の取得が起こし終えて `usiok` を待つところまで進める
            for _ in 0..500 {
                if dir.join("silent-started").exists() {
                    break;
                }
                tokio::time::sleep(std::time::Duration::from_millis(10)).await;
            }
            assert!(dir.join("silent-started").exists(), "前の取得が起きない");

            prober
                .probe(path_of(&declares), 2, &[])
                .await
                .expect("新しい取得は通る");
            let first = first.await.expect("タスク");
            assert!(
                matches!(&first, Err(f) if f.kind == StartFailureKind::Cancelled),
                "{first:?}"
            );
            assert!(registry.ids().await.is_empty(), "プロセスが残っている");
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// 受けた行を `received` に書き、`usi` に実機の記録（`usi.txt`）を返す台本
        const REPLAYS_RECORD: &str = r#"while read line; do
  echo "$line" >> received
  case "$line" in
    usi) cat usi.txt ;;
    quit) exit 0 ;;
  esac
done"#;

        /// 実機のエンジンの `usi` の応答を流し、プリセット編集の画面へ返す値と、エンジンが受けた行の順を固定する。
        ///
        /// 状態機械（`oxshogi_usi::UsiMachine`）を直接呼ばず、それを替えても残る取得の入口から呼ぶ。
        /// 期待値は `tests/fixtures/usi/<記録>.probe.json`。違いを受け入れるかは
        /// `docs/MIGRATION.md` の「受け入れる違いの一覧」の E1〜E6 で決める
        #[tokio::test]
        async fn recorded_engines_probe_to_the_same_screen_values() {
            let fixtures =
                std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/usi");
            for record in ["yaneuraou-v830", "yaneuraou-v900", "zermelo"] {
                let dir = test_support::dir::temp_dir("probe-recorded");
                std::fs::copy(
                    fixtures.join(format!("{record}.usi.txt")),
                    dir.join("usi.txt"),
                )
                .expect("記録を置けない");
                let path = place(&dir, "recorded.sh", REPLAYS_RECORD).await;
                let _ = std::fs::remove_file(dir.join("received"));
                let registry = Arc::new(EngineRegistry::new());
                let prober = EngineProber::new(Arc::clone(&registry));

                let outcome = prober
                    .probe(path_of(&path), 1, &fixed())
                    .await
                    .unwrap_or_else(|e| panic!("{record}: 取れない: {e:?}"));

                let mut actual = serde_json::to_value(&outcome).expect("JSON にできる");
                let fields = actual.as_object_mut().expect("欄の並び");
                fields.remove("token");
                fields.remove("enginePath");
                let expected: serde_json::Value = serde_json::from_str(
                    &std::fs::read_to_string(fixtures.join(format!("{record}.probe.json")))
                        .expect("期待値が読めない"),
                )
                .expect("期待値が JSON でない");
                assert_eq!(actual, expected, "{record}: 画面へ返す値が違う");

                assert!(
                    registry.ids().await.is_empty(),
                    "{record}: 取った後もプロセスが残っている"
                );
                let received = std::fs::read_to_string(dir.join("received")).unwrap_or_default();
                assert_eq!(
                    received.lines().collect::<Vec<_>>(),
                    ["usi", "quit"],
                    "{record}: エンジンが受けた行の順が違う"
                );
                let _ = std::fs::remove_dir_all(&dir);
            }
        }

        /// 起こせなければ、起動の失敗と同じ種類で返す
        #[tokio::test]
        async fn a_missing_engine_is_a_spawn_failure() {
            let prober = EngineProber::new(Arc::new(EngineRegistry::new()));
            let failed = prober.probe("/nonexistent/engine", 1, &[]).await;
            assert!(
                matches!(&failed, Err(f) if f.kind == StartFailureKind::SpawnFailed),
                "{failed:?}"
            );
        }
    }
}
