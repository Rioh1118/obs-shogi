//! 使用していないエンジンのプロセスを待機させて、同じ設定で借りる側に貸す。貸せるかどうかの比較、待機の上限、
//! 設定の再送を隠蔽する。プロセスは起動しない。

use std::future::Future;
use std::pin::Pin;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Weak};
use std::time::{Duration, Instant, SystemTime};

use tokio::sync::Mutex;
use tokio_util::sync::CancellationToken;

use super::ascii_path::prefer_ascii;
use super::binding::{self, EvalTarget};
use super::registry::{EngineProcess, EngineRegistry};
use super::setup;
use super::types::*;

const LOGT: &str = "obs_shogi::engine::pool";

/// 待機させる時間の上限。超えたプロセスは終了させる
pub const PARK_LIMIT: Duration = Duration::from_secs(60);

/// 待機させるプロセスの数の上限。超えた場合は、先に待機させたプロセスを終了させる
pub const MAX_PARKED: usize = 2;

/// プロセスを借りる機能
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Role {
    Mate,
    Game,
    Analysis,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct Stamp {
    path: String,
    meta: Option<(bool, u64, Option<SystemTime>)>,
}

async fn stamp(path: &str, limit: Duration) -> Stamp {
    let meta = match tokio::time::timeout(limit, tokio::fs::metadata(path)).await {
        Ok(Ok(meta)) => Some((meta.is_dir(), meta.len(), meta.modified().ok())),
        _ => None,
    };
    Stamp {
        path: path.to_string(),
        meta,
    }
}

/// 起動の方法。実行ファイル、作業フォルダ、評価関数と定跡のパス、サイズ、更新時刻が同じ場合だけ、等しい
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Origin {
    engine_path: String,
    work_dir: Option<String>,
    eval: Option<Stamp>,
    eval_sent_path: Option<String>,
    book: Option<(Stamp, bool)>,
}

impl Origin {
    /// ディスクを確認して作成する。`limit` は、1つのファイルを確認する時間の上限である。確認できないファイルは、
    /// エラーにしない。
    pub async fn read(
        engine_path: &str,
        work_dir: Option<&str>,
        eval_path: Option<&str>,
        book: Option<&BookChoice>,
        limit: Duration,
    ) -> Self {
        let (eval, eval_sent_path) = match eval_path {
            Some(path) => {
                let started = Instant::now();
                let eval = stamp(path, limit).await;
                let sent_path = match eval.meta {
                    Some(_) => {
                        Some(prefer_ascii(path, limit.saturating_sub(started.elapsed())).await)
                    }
                    None => None,
                };
                (Some(eval), sent_path)
            }
            None => (None, None),
        };
        let book = match book {
            Some(book) => Some((stamp(&book.path, limit).await, book.use_in_analysis)),
            None => None,
        };
        Self {
            engine_path: engine_path.to_string(),
            work_dir: work_dir.map(str::to_string),
            eval,
            eval_sent_path,
            book,
        }
    }

    /// 送る評価関数のパスを返す。ディスクで確認できない場合は、ファイルとして返す。
    pub fn eval_target(&self) -> Option<EvalTarget> {
        let eval = self.eval.as_ref()?;
        let path = self
            .eval_sent_path
            .clone()
            .unwrap_or_else(|| eval.path.clone());
        Some(match eval.meta {
            Some((true, _, _)) => EvalTarget::Dir(path),
            _ => EvalTarget::File(path),
        })
    }
}

/// プロセスに送った値と、起動した時点の確認の結果
#[derive(Debug, Clone, Default)]
pub struct Applied {
    /// 送った値。`setup::check_book_path_support` が送った値は含まない
    pub sent: Vec<SetOptionValue>,
    /// 起動した時点の確認の結果。設定の再送では確認し直さない
    pub book_path_support: BookPathSupport,
    /// 起動した時点の、定跡の読み込みの警告。2回目の `isready` では、エンジンが定跡の行を出力しないので、もう
    /// 一度確認しない
    pub load_warnings: Vec<StartWarning>,
}

/// 待機しているプロセス、または借りたプロセスと、その設定
pub struct Parked {
    pub process: Arc<EngineProcess>,
    pub origin: Origin,
    /// 最後に借りた機能
    pub role: Role,
    pub applied: Applied,
    /// 最後の用途が対局であったかどうか
    pub after_game: bool,
}

impl std::fmt::Debug for Parked {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Parked")
            .field("id", &self.process.id)
            .field("role", &self.role)
            .field("after_game", &self.after_game)
            .finish()
    }
}

/// `role` で `options` を使用する前に、設定の再送が必要であるかどうかを返す。
pub fn needs_refit(parked: &Parked, role: Role, options: &[SetOptionValue]) -> bool {
    parked.role != role || parked.after_game || parked.applied.sent != options
}

/// 評価関数と定跡を読み込み直さないで、`options` に変更できるかどうかを返す。`EnginePool::take` の `fits` で使用
/// する。
pub fn keeps_heavy_values(parked: &Parked, options: &[SetOptionValue]) -> bool {
    let declared = &parked.process.info.options;
    binding::heavy_values(declared, &parked.applied.sent)
        == binding::heavy_values(declared, options)
}

/// 使用していないプロセスを対局に貸す、プロセスの所有者。検討が実装する
pub trait Lender: Send + Sync {
    /// `origin` が同じで、`fits` が真を返すプロセスを貸す。貸せない場合は、待たないで `None` を返す。貸した
    /// プロセスは、借りた側が所有する。
    fn lend<'a>(
        self: Arc<Self>,
        origin: &'a Origin,
        fits: &'a (dyn Fn(&Parked) -> bool + Send + Sync),
    ) -> Pin<Box<dyn Future<Output = Option<Parked>> + Send + 'a>>;
}

struct Slot {
    ticket: u64,
    parked: Parked,
}

/// 待機しているプロセスの所有者。借りたプロセスは、借りた側が所有する
pub struct EnginePool {
    registry: Arc<EngineRegistry>,
    slots: Arc<Mutex<Vec<Slot>>>,
    tickets: AtomicU64,
    limit: Duration,
    lender: std::sync::RwLock<Option<Weak<dyn Lender>>>,
}

impl EnginePool {
    pub fn new(registry: Arc<EngineRegistry>) -> Self {
        Self::with_limit(registry, PARK_LIMIT)
    }

    fn with_limit(registry: Arc<EngineRegistry>, limit: Duration) -> Self {
        Self {
            registry,
            slots: Arc::new(Mutex::new(Vec::new())),
            tickets: AtomicU64::new(0),
            limit,
            lender: std::sync::RwLock::new(None),
        }
    }

    /// 待機しているプロセスがない場合に、対局に貸す所有者を登録する。
    pub fn set_lender(&self, lender: Weak<dyn Lender>) {
        *self.lender.write().unwrap_or_else(|e| e.into_inner()) = Some(lender);
    }

    /// 借りる側が、新しいプロセスの起動に使用するレジストリを返す。
    pub fn registry(&self) -> &EngineRegistry {
        &self.registry
    }

    /// プロセスを待機させる。
    ///
    /// 探索しているプロセスと、終了したプロセスは、待機させないで終了させる。呼び出し側は、停止した探索の
    /// `bestmove` を受信してから呼び出す。
    pub async fn park(&self, parked: Parked) {
        if !parked.process.protocol().is_idle() {
            log::info!(target: LOGT, "park: not idle; shutting down {}", parked.process.id);
            self.registry.shutdown(&parked.process.id).await;
            return;
        }
        let ticket = self.tickets.fetch_add(1, Ordering::Relaxed);
        let id = parked.process.id.clone();
        let evicted: Vec<Slot> = {
            let mut slots = self.slots.lock().await;
            slots.push(Slot { ticket, parked });
            let over = slots.len().saturating_sub(MAX_PARKED);
            slots.drain(..over).collect()
        };
        log::debug!(target: LOGT, "park: {id}");
        for slot in evicted {
            log::info!(target: LOGT, "park: over the limit; shutting down {}", slot.parked.process.id);
            self.registry.shutdown(&slot.parked.process.id).await;
        }
        let slots = Arc::clone(&self.slots);
        let registry = Arc::clone(&self.registry);
        let limit = self.limit;
        tokio::spawn(async move {
            tokio::time::sleep(limit).await;
            let expired = {
                let mut slots = slots.lock().await;
                let at = slots.iter().position(|s| s.ticket == ticket);
                at.map(|at| slots.remove(at))
            };
            if let Some(slot) = expired {
                log::info!(target: LOGT, "park: unused for {limit:?}; shutting down {}", slot.parked.process.id);
                registry.shutdown(&slot.parked.process.id).await;
            }
        });
    }

    /// `origin` が同じで、`fits` が真を返すプロセスを1つ返す。最後に待機させたプロセスから検索する。
    ///
    /// 返したプロセスは待機の対象ではなくなるので、呼び出し側が、`park` で返すか、終了させる。`role` が `Role::Game`
    /// の場合だけ、待機しているプロセスがないときに、`set_lender` で登録した所有者から借りる。
    pub async fn take(
        &self,
        role: Role,
        origin: &Origin,
        fits: impl Fn(&Parked) -> bool + Send + Sync,
    ) -> Option<Parked> {
        let (taken, ended) = {
            let mut slots = self.slots.lock().await;
            let (alive, ended): (Vec<Slot>, Vec<Slot>) = std::mem::take(&mut *slots)
                .into_iter()
                .partition(|s| s.parked.process.protocol().is_idle());
            *slots = alive;
            let at = slots
                .iter()
                .rposition(|s| s.parked.origin == *origin && fits(&s.parked));
            (at.map(|at| slots.remove(at).parked), ended)
        };
        for slot in ended {
            log::info!(target: LOGT, "take: {} ended while parked", slot.parked.process.id);
            self.registry.shutdown(&slot.parked.process.id).await;
        }
        let taken = match taken {
            None if role == Role::Game => self.borrow_from_lender(origin, &fits).await,
            taken => taken,
        };
        if let Some(parked) = &taken {
            log::debug!(target: LOGT, "take: {} for {role:?}", parked.process.id);
        }
        taken
    }

    async fn borrow_from_lender(
        &self,
        origin: &Origin,
        fits: &(dyn Fn(&Parked) -> bool + Send + Sync),
    ) -> Option<Parked> {
        let lender = self
            .lender
            .read()
            .unwrap_or_else(|e| e.into_inner())
            .as_ref()?
            .upgrade()?;
        lender.lend(origin, fits).await
    }

    /// `take` が返したプロセスに、`role` で使用する `options` を送る。`needs_refit` が偽の場合は、何も送らない。
    /// 送る場合は、`isready` と `usinewgame` も送る。
    ///
    /// # エラー
    ///
    /// 送信の失敗と、`deadline` の超過では、プロセスを終了させてから返す。`cancel` で取り消した場合は、
    /// `EngineError::Cancelled` を返して、プロセスは `readyok` を受信した後に待機させる。
    pub async fn refit(
        self: &Arc<Self>,
        mut parked: Parked,
        role: Role,
        options: Vec<SetOptionValue>,
        deadline: Option<Instant>,
        cancel: &CancellationToken,
    ) -> Result<Parked, EngineError> {
        if !needs_refit(&parked, role, &options) {
            return Ok(parked);
        }
        let send = binding::resend(&parked.process.info.options, &parked.applied.sent, &options);
        let process = Arc::clone(&parked.process);
        let mut task = tokio::spawn(async move {
            let protocol = process.protocol();
            setup::checked_prepare(&protocol, &send, deadline, None).await?;
            protocol.new_game().await
        });
        parked.role = role;
        parked.after_game = false;
        parked.applied.sent = options;
        let finished = tokio::select! {
            biased;
            _ = cancel.cancelled() => None,
            finished = &mut task => Some(finished),
        };
        let Some(finished) = finished else {
            let pool = Arc::clone(self);
            tokio::spawn(async move {
                match task.await {
                    Ok(Ok(())) => pool.park(parked).await,
                    _ => pool.registry.kill(&parked.process.id).await,
                }
            });
            return Err(EngineError::Cancelled(
                "the engine start was cancelled".to_string(),
            ));
        };
        match finished {
            Ok(Ok(())) => Ok(parked),
            Ok(Err(e)) => {
                log::warn!(target: LOGT, "refit: {} failed: {e}", parked.process.id);
                self.registry.kill(&parked.process.id).await;
                Err(e)
            }
            Err(join) => {
                self.registry.kill(&parked.process.id).await;
                Err(EngineError::InvalidState(format!(
                    "the refit task ended without an answer: {join}"
                )))
            }
        }
    }

    #[cfg(unix)]
    #[cfg(test)]
    pub async fn parked_count(&self) -> usize {
        self.slots.lock().await.len()
    }
}

#[cfg(windows)]
#[cfg(test)]
mod windows_tests {
    use super::*;
    use crate::engine::ascii_path::windows_japanese_eval::Fixture;

    #[tokio::test]
    async fn an_eval_in_a_japanese_folder_is_sent_by_its_short_name() {
        let fixture = Fixture::new("pool-origin-ascii");
        let origin = Origin::read(
            "engine.exe",
            None,
            Some(&fixture.dir()),
            None,
            Duration::from_secs(5),
        )
        .await;
        match origin.eval_target() {
            Some(EvalTarget::Dir(sent)) => assert!(sent.is_ascii(), "{sent}"),
            other => panic!("フォルダで送らない: {other:?}"),
        }
    }
}

#[cfg(unix)]
#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine::registry::script::place_script;
    use std::path::{Path, PathBuf};

    const ENGINE: &str = r#"while read line; do
  echo "$line" >> seen.log
  case "$line" in
    usi) printf 'id name Pool\noption name MultiPV type spin default 1 min 1 max 600\noption name ConsiderationMode type check default false\noption name EvalDir type string default eval\nusiok\n' ;;
    isready) echo readyok ;;
    quit) exit 0 ;;
  esac
done"#;

    struct Setup {
        pool: Arc<EnginePool>,
        registry: Arc<EngineRegistry>,
        engine: String,
        dir: PathBuf,
    }

    async fn setup(name: &str, limit: Duration) -> Setup {
        let dir = test_support::dir::temp_dir(name);
        let path = place_script(&dir, "engine.sh", ENGINE).await;
        let registry = Arc::new(EngineRegistry::new());
        Setup {
            pool: Arc::new(EnginePool::with_limit(Arc::clone(&registry), limit)),
            registry,
            engine: path.to_str().expect("パス").to_string(),
            dir,
        }
    }

    fn value(name: &str, value: &str) -> SetOptionValue {
        SetOptionValue {
            name: name.to_string(),
            value: value.to_string(),
        }
    }

    impl Setup {
        async fn origin(&self) -> Origin {
            Origin::read(&self.engine, None, None, None, Duration::from_secs(1)).await
        }

        async fn park_new(&self, role: Role, sent: Vec<SetOptionValue>) -> String {
            let process = self
                .registry
                .spawn(
                    &self.engine,
                    None,
                    Duration::from_secs(5),
                    Duration::from_secs(5),
                )
                .await
                .expect("起きる");
            let protocol = process.protocol();
            let games = count(&self.seen(), "usinewgame");
            setup::checked_prepare(&protocol, &sent, None, None)
                .await
                .expect("準備できる");
            protocol.new_game().await.expect("usinewgame");
            wait_until("usinewgame が届く", async || {
                count(&self.seen(), "usinewgame") > games
            })
            .await;
            let id = process.id.clone();
            self.pool
                .park(Parked {
                    process,
                    origin: self.origin().await,
                    role,
                    applied: Applied {
                        sent,
                        ..Applied::default()
                    },
                    after_game: false,
                })
                .await;
            id
        }

        async fn take(&self, role: Role) -> Option<Parked> {
            self.pool.take(role, &self.origin().await, |_| true).await
        }

        fn seen(&self) -> Vec<String> {
            seen(&self.dir)
        }

        fn close(self) {
            let _ = std::fs::remove_dir_all(&self.dir);
        }
    }

    fn seen(dir: &Path) -> Vec<String> {
        std::fs::read_to_string(dir.join("seen.log"))
            .unwrap_or_default()
            .lines()
            .map(str::to_string)
            .collect()
    }

    fn count(lines: &[String], line: &str) -> usize {
        lines.iter().filter(|l| *l == line).count()
    }

    async fn wait_until(what: &str, condition: impl AsyncFn() -> bool) {
        for _ in 0..500 {
            if condition().await {
                return;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        panic!("上限内に起きない: {what}");
    }

    #[tokio::test]
    async fn a_parked_engine_is_lent_to_the_same_role() {
        let s = setup("pool-lend", PARK_LIMIT).await;
        let id = s.park_new(Role::Mate, vec![value("MultiPV", "3")]).await;
        let taken = s.take(Role::Mate).await.expect("貸す");
        assert_eq!(taken.process.id, id);
        assert!(
            s.take(Role::Mate).await.is_none(),
            "同じプロセスを2人に貸した"
        );
        s.close();
    }

    #[tokio::test]
    async fn only_an_engine_with_the_same_heavy_values_fits() {
        let s = setup("pool-heavy", PARK_LIMIT).await;
        s.park_new(Role::Mate, vec![value("EvalDir", "a")]).await;
        let origin = s.origin().await;

        let other_eval = vec![value("EvalDir", "b")];
        assert!(
            s.pool
                .take(Role::Mate, &origin, |p| keeps_heavy_values(p, &other_eval))
                .await
                .is_none(),
            "評価関数の違う設定に貸した"
        );
        let other_multipv = vec![value("EvalDir", "a"), value("MultiPV", "5")];
        assert!(
            s.pool
                .take(Role::Mate, &origin, |p| keeps_heavy_values(
                    p,
                    &other_multipv
                ))
                .await
                .is_some(),
            "軽い値だけが違う設定に貸さなかった"
        );
        s.close();
    }

    #[tokio::test]
    async fn a_parked_engine_is_lent_across_roles_with_the_old_values_reset() {
        let s = setup("pool-roles", PARK_LIMIT).await;
        let id = s.park_new(Role::Mate, vec![value("MultiPV", "3")]).await;
        let taken = s.take(Role::Game).await.expect("役割が違っても貸す");
        assert_eq!(taken.process.id, id);
        let parked = s
            .pool
            .refit(taken, Role::Game, vec![], None, &CancellationToken::new())
            .await
            .expect("合わせ直せる");
        assert_eq!(parked.role, Role::Game);
        let seen = s.seen();
        let reset = seen
            .iter()
            .position(|l| l == "setoption name MultiPV value 1")
            .expect("前の役割の値が残っている");
        assert!(
            seen[reset..].iter().any(|l| l == "isready"),
            "戻す前に isready を送った: {seen:?}"
        );
        s.close();
    }

    #[tokio::test]
    async fn only_a_game_borrows_from_the_lender() {
        struct Counting(std::sync::atomic::AtomicUsize);
        impl Lender for Counting {
            fn lend<'a>(
                self: Arc<Self>,
                _origin: &'a Origin,
                _fits: &'a (dyn Fn(&Parked) -> bool + Send + Sync),
            ) -> Pin<Box<dyn Future<Output = Option<Parked>> + Send + 'a>> {
                self.0.fetch_add(1, Ordering::Relaxed);
                Box::pin(async { None })
            }
        }
        let s = setup("pool-lender", PARK_LIMIT).await;
        let lender = Arc::new(Counting(std::sync::atomic::AtomicUsize::new(0)));
        let as_lender: Arc<dyn Lender> = Arc::clone(&lender) as Arc<dyn Lender>;
        s.pool.set_lender(Arc::downgrade(&as_lender));
        assert!(s.take(Role::Mate).await.is_none());
        assert!(s.take(Role::Analysis).await.is_none());
        assert_eq!(
            lender.0.load(Ordering::Relaxed),
            0,
            "対局でない借り手が持ち主に頼んだ"
        );
        assert!(s.take(Role::Game).await.is_none());
        assert_eq!(
            lender.0.load(Ordering::Relaxed),
            1,
            "対局が持ち主に頼んでいない"
        );
        s.close();
    }

    #[tokio::test]
    async fn a_different_origin_or_a_replaced_file_is_not_lent() {
        let s = setup("pool-origin", PARK_LIMIT).await;
        let eval = s.dir.join("nn.bin");
        std::fs::write(&eval, b"old").expect("書ける");
        let eval = eval.to_str().expect("パス").to_string();
        let origin = |eval: String| {
            let engine = s.engine.clone();
            async move { Origin::read(&engine, None, Some(&eval), None, Duration::from_secs(1)).await }
        };
        let process = s
            .registry
            .spawn(
                &s.engine,
                None,
                Duration::from_secs(5),
                Duration::from_secs(5),
            )
            .await
            .expect("起きる");
        s.pool
            .park(Parked {
                process,
                origin: origin(eval.clone()).await,
                role: Role::Mate,
                applied: Applied::default(),
                after_game: false,
            })
            .await;
        assert!(
            s.take(Role::Mate).await.is_none(),
            "評価関数の無い起こし方に貸した"
        );
        std::fs::write(&eval, b"replaced").expect("書ける");
        assert!(
            s.pool
                .take(Role::Mate, &origin(eval.clone()).await, |_| true)
                .await
                .is_none(),
            "置き換えたファイルのまま貸した"
        );
        s.close();
    }

    #[tokio::test]
    async fn the_oldest_parked_engine_is_shut_down_over_the_limit() {
        let s = setup("pool-cap", PARK_LIMIT).await;
        let first = s.park_new(Role::Mate, vec![]).await;
        s.park_new(Role::Mate, vec![]).await;
        s.park_new(Role::Mate, vec![]).await;
        assert_eq!(s.pool.parked_count().await, MAX_PARKED);
        assert!(
            s.registry.get(&first).await.is_none(),
            "古いものが残っている"
        );
        s.close();
    }

    #[tokio::test]
    async fn an_unused_parked_engine_is_shut_down_after_the_limit() {
        let s = setup("pool-expire", Duration::from_millis(100)).await;
        let id = s.park_new(Role::Mate, vec![]).await;
        wait_until("待機の上限で落ちる", async || {
            s.registry.get(&id).await.is_none()
        })
        .await;
        assert_eq!(s.pool.parked_count().await, 0);
        s.close();
    }

    #[tokio::test]
    async fn refitting_to_the_same_values_sends_nothing() {
        let s = setup("pool-same", PARK_LIMIT).await;
        s.park_new(Role::Mate, vec![value("MultiPV", "3")]).await;
        let before = s.seen();
        let parked = s.take(Role::Mate).await.expect("貸す");
        s.pool
            .refit(
                parked,
                Role::Mate,
                vec![value("MultiPV", "3")],
                None,
                &CancellationToken::new(),
            )
            .await
            .expect("合わせ直せる");
        assert_eq!(s.seen(), before, "送らなくてよいものを送った");
        s.close();
    }

    #[tokio::test]
    async fn refitting_resets_dropped_values_and_sends_ready_and_new_game() {
        let s = setup("pool-refit", PARK_LIMIT).await;
        s.park_new(
            Role::Mate,
            vec![value("ConsiderationMode", "true"), value("MultiPV", "3")],
        )
        .await;
        let before = s.seen().len();
        let parked = s.take(Role::Mate).await.expect("貸す");
        let parked = s
            .pool
            .refit(
                parked,
                Role::Mate,
                vec![value("MultiPV", "5")],
                None,
                &CancellationToken::new(),
            )
            .await
            .expect("合わせ直せる");
        wait_until("usinewgame が届く", async || {
            s.seen().len() >= before + 4
        })
        .await;
        assert_eq!(
            s.seen()[before..],
            [
                "setoption name ConsiderationMode value false",
                "setoption name MultiPV value 5",
                "isready",
                "usinewgame",
            ]
        );
        assert_eq!(parked.applied.sent, vec![value("MultiPV", "5")]);
        s.close();
    }

    #[tokio::test]
    async fn refitting_after_a_game_or_another_role_sends_ready_again() {
        let s = setup("pool-after-game", PARK_LIMIT).await;
        s.park_new(Role::Game, vec![]).await;
        let mut parked = s.take(Role::Game).await.expect("貸す");
        parked.after_game = true;
        let parked = s
            .pool
            .refit(parked, Role::Game, vec![], None, &CancellationToken::new())
            .await
            .expect("合わせ直せる");
        assert_eq!(count(&s.seen(), "isready"), 2);
        assert!(!parked.after_game);
        let parked = s
            .pool
            .refit(parked, Role::Mate, vec![], None, &CancellationToken::new())
            .await
            .expect("合わせ直せる");
        assert_eq!(count(&s.seen(), "isready"), 3);
        assert_eq!(parked.role, Role::Mate);
        s.close();
    }

    #[tokio::test]
    async fn a_cancelled_refit_parks_the_engine_once_it_is_ready() {
        let s = setup("pool-cancel", PARK_LIMIT).await;
        let id = s.park_new(Role::Mate, vec![]).await;
        let parked = s.take(Role::Mate).await.expect("貸す");
        let cancel = CancellationToken::new();
        cancel.cancel();
        let refit = s
            .pool
            .refit(
                parked,
                Role::Mate,
                vec![value("MultiPV", "2")],
                None,
                &cancel,
            )
            .await;
        assert!(matches!(refit, Err(EngineError::Cancelled(_))), "{refit:?}");
        wait_until("待機させ直す", async || {
            s.pool.parked_count().await == 1
        })
        .await;
        assert!(s.registry.get(&id).await.is_some(), "落とした");
        let again = s.take(Role::Mate).await.expect("貸す");
        assert_eq!(again.applied.sent, vec![value("MultiPV", "2")]);
        s.close();
    }

    #[tokio::test]
    async fn an_engine_that_ended_while_parked_is_not_lent() {
        let s = setup("pool-ended", PARK_LIMIT).await;
        let id = s.park_new(Role::Mate, vec![]).await;
        s.registry.kill(&id).await;
        assert!(s.take(Role::Mate).await.is_none());
        assert_eq!(s.pool.parked_count().await, 0);
        s.close();
    }
}
