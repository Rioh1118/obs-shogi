//! 使っていないエンジンのプロセスを待機させ、同じ重い鍵の借り手へ貸す。
//!
//! 起こすのに 3.6〜3.9 秒かかるのに対し、生きているプロセスへ設定を送り直して `isready` を通すのは
//! 0.11〜0.30 秒で、評価関数も定跡も読み直さない（`research/engines/usi-measurements.md` の「2回目の `isready`」）。
//!
//! ここが持つのは3つだけ。待機させる（`park`）、合うものを取り出す（`take`）、取り出したプロセスを借り手の
//! 設定へ合わせ直す（`refit`）。**起こし方は持たない**——締切と取り消しが借り手ごとに違う
//! （検討と詰み探索は `analysis::start`、対局は `game::start`）。規則と状態の表は
//! `docs/state-transitions/engine-pool.md`。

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

/// 待機させておく長さ。過ぎたら落とす（詰み探索の `IDLE_LIMIT` と同じ60秒）
pub const PARK_LIMIT: Duration = Duration::from_secs(60);

/// 待機させておく本数の上限（借りられているものは数えない）。超えたら古いものから落とす。
/// エンジン同士の対局で、同じプリセットを両側に選んだ2本を、次の対局まで残せる数
pub const MAX_PARKED: usize = 2;

/// 借り手の役割
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Role {
    Mate,
    Game,
    Analysis,
}

/// ファイルかフォルダの、パス・種類・大きさ・更新時刻。中身が替わったかを見分ける。読めなければ `meta` は `None`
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

/// 重い鍵のうち、プロセスを起こす前に決まる部分。実行ファイル、作業フォルダ、評価関数と定跡のファイル。
///
/// ファイルは**パスだけでなく大きさと更新時刻**まで見る。同じ値を送り直してもエンジンは読み直さないので、
/// 同じパスのまま置き換えたファイルは、使い回すと古い中身のまま指す。
/// 重い鍵の残り（申告から決まる、送る値のうち重い名前の値）は、プロセスの申告が要るので `take` の `fits` で見る
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Origin {
    engine_path: String,
    work_dir: Option<String>,
    eval: Option<Stamp>,
    eval_sent_path: Option<String>,
    book: Option<(Stamp, bool)>,
}

impl Origin {
    /// ディスクを見て組む。1つのファイルを見る上限は `limit`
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

    /// 選んだ評価関数がフォルダかファイルか。**読めなければファイル扱い**（`analysis::start::eval_target` と同じ）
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

/// プロセスに送ってあるものと、起こしたときの検査の結果。2回目の `isready` からは分からないので、起こしたときに残す
#[derive(Debug, Clone, Default)]
pub struct Applied {
    /// 送ってある値（`binding::bind` の出力と、`binding::resend` で戻した既定値）。
    /// **定跡のパスの検査で送った値は入れない**——入れると、次に合わせ直すとき `BookFile` をエンジンの
    /// 既定の定跡へ戻し、読み込みが走る
    pub sent: Vec<SetOptionValue>,
    /// 定跡をパスで受けるかの、起こしたときの検査の結果。検査し直さない
    pub book_path_support: BookPathSupport,
    /// 起こしたときに、定跡を読んだかを検査した結果の警告。2回目の `isready` は定跡の行を出さないので、
    /// 検査し直すと「読めなかった」と誤って出す
    pub load_warnings: Vec<StartWarning>,
}

/// 待機させるプロセスと、それについて分かっていること
pub struct Parked {
    pub process: Arc<EngineProcess>,
    pub origin: Origin,
    /// 最後に借りた役割
    pub role: Role,
    pub applied: Applied,
    /// 最後の用途が対局だったか（`gameover` の後で、`usinewgame` から始め直す要がある）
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

/// 合わせ直す要があるか。役割が変わったとき、前が対局だったとき、送ってある値と違うときだけ。
///
/// **当たらなければ何も送らない。** `isready` は 0.1〜0.3 秒かかり、置換表も消すので、検討で盤を動かすたびや
/// 詰み探索を続けるたびに送ると、今より遅くなる
pub fn needs_refit(parked: &Parked, role: Role, options: &[SetOptionValue]) -> bool {
    parked.role != role || parked.after_game || parked.applied.sent != options
}

/// `options` を送っても、送ってある重い値（評価関数・定跡など、変えると読み直しになる値。`binding::heavy_values`）が
/// 変わらないか。変わらなければ読み直さずに合わせ直せるので、借り手はこれを `take` の `fits` に使う
pub fn keeps_heavy_values(parked: &Parked, options: &[SetOptionValue]) -> bool {
    let declared = &parked.process.info.options;
    binding::heavy_values(declared, &parked.applied.sent)
        == binding::heavy_values(declared, options)
}

/// 待機させていないプロセスを、対局へ貸せる持ち主（検討。`AnalysisCoordinator` が名乗る）。
///
/// **貸すのは対局だけ。** 詰み探索は検討と別のプロセスで動かす（`docs/spec/features/mate-search.md` の AC-M5）。
/// 貸した持ち主は、自分の分を裏で起こし直す
pub trait Lender: Send + Sync {
    /// `origin` が同じで `fits` を満たし、使っていないプロセスを1本貸す。貸せなければ `None`
    fn lend<'a>(
        self: Arc<Self>,
        origin: &'a Origin,
        fits: &'a (dyn Fn(&Parked) -> bool + Send + Sync),
    ) -> Pin<Box<dyn Future<Output = Option<Parked>> + Send + 'a>>;
}

/// 待機しているプロセス1本
struct Slot {
    ticket: u64,
    parked: Parked,
}

/// 待機しているプロセスの持ち主。借りられているプロセスは借り手が持つ
pub struct EnginePool {
    registry: Arc<EngineRegistry>,
    slots: Arc<Mutex<Vec<Slot>>>,
    tickets: AtomicU64,
    limit: Duration,
    /// 待機しているものに合うプロセスが無いとき、対局へ貸してもらう先。持ち主はプールより長く生きないので弱い参照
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

    /// 対局へ貸してもらう先を登録する
    pub fn set_lender(&self, lender: Weak<dyn Lender>) {
        *self.lender.write().unwrap_or_else(|e| e.into_inner()) = Some(lender);
    }

    /// 起こすのに使うレジストリ（借り手が新しく起こすときも同じものを使う）
    pub fn registry(&self) -> &EngineRegistry {
        &self.registry
    }

    /// 待機させる。**探索中か閉じたプロセスは待機させずに落とす**（`stop` に `bestmove` を返していないプロセスを返す側は、
    /// 返すまで自分で持つ）。上限を超えたら古いものから落とし、`PARK_LIMIT` の間借りられなければ落とす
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

    /// `role` の借り手へ、`origin` が同じで `fits` を満たすプロセスを1本取り出す。新しく待機させたものから見る。
    /// **役割は問わない。** 最後に借りた役割と違えば、`refit` が前の役割で送った値を既定値へ戻して `isready` を通す。
    /// 待機している間に終わったプロセスは、ここで表から外して落とす。
    /// 対局の借り手には、待機しているものに合うものが無ければ、登録した持ち主（`set_lender`）から借りる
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

    /// 取り出したプロセスを、`role` で `options` を送った状態にする。要らなければ何も送らない（`needs_refit`）。
    ///
    /// 送るのは `binding::resend` の並びで、`isready` と `usinewgame` まで通す。
    ///
    /// **取り消されても落とさない。** 状態機械は `readyok` を待ったまま残り、来れば待機へ移る
    /// （`UsiProtocol::prepare`）。裏で送り終えるのを待ち、通れば待機させ直す。盤を速く動かすほど
    /// 起こし直しが増える形を避ける。**失敗したら落とす**（`deadline` を越えたときを含む）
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

    /// 待機しているプロセスの数
    #[cfg(unix)]
    #[cfg(test)]
    pub async fn parked_count(&self) -> usize {
        self.slots.lock().await.len()
    }
}

/// 評価関数を日本語のフォルダに置いても、起こし方の鍵から送るパスは ASCII だけ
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

    /// 受けた行を `seen.log` に残す台本。申告は `MultiPV`（既定 1）と `EvalDir`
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

        /// 起こして `sent` を送り、`role` で待機させる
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
            // `usinewgame` には返す行が無いので、台本がファイルに書き終えるまで待つ（後の行の数え始めをずらさない）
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

    /// 同じ役割と同じ起こし方なら、待機させたプロセスをそのまま貸す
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

    /// 借り手が `fits` に渡す判定。重い値（ここでは `EvalDir`）が違う設定には貸さず、軽い値だけが違うなら貸す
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

    /// 役割が違っても貸す。合わせ直すと、前の役割で送った値を既定値へ戻してから `isready` を通す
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

    /// 待機しているものが無いときに持ち主へ頼むのは対局だけ。詰み探索は検討と別のプロセスで動かす（AC-M5）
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

    /// 起こし方が違えば貸さない。評価関数のファイルを置き換えたときも違うと読む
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

    /// 上限を超えたら古いものから落とす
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

    /// 借りられないまま上限の時間が過ぎたら落とす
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

    /// 送ってある値と同じなら、何も送らず `isready` も送らない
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

    /// 値が違えば、送ってあって次に送らない名前を既定値へ戻し、次の値を送って `isready` と `usinewgame` を通す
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

    /// 前が対局だったときと、役割が変わったときは、値が同じでも `isready` と `usinewgame` を通す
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

    /// 合わせ直しの途中で取り消されてもプロセスは落とさず、送り終えたら待機させ直す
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

    /// 待機している間に終わったプロセスは貸さない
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
