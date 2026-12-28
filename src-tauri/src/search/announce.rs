//! 索引の状態と、索引の警告の発行。
//!
//! 処理の結果から `EVT_INDEX_STATE` のペイロードを作成する規則と、走査の失敗、読み取れない場所、
//! 構築の失敗について画面に表示する文を隠蔽する。棋譜を読み取れない理由の文は `read` が作成する。

use std::collections::HashSet;
use std::sync::Arc;

use tauri::AppHandle;

use crate::search::emit::emit;

use crate::search::message::{for_screen, ScreenMessage};
use crate::search::read::fs_scan::ScanError;
use crate::search::store::index_store::IndexStore;
use crate::search::types::{
    IndexState, IndexStatePayload, IndexWarnPayload, EVT_INDEX_STATE, EVT_INDEX_WARN,
};

/// 索引の進行のイベントを発行する最小の間隔。全件の構築と、差分の取り込みで同じ値を使用する。
pub const EMIT_INTERVAL: std::time::Duration = std::time::Duration::from_millis(100);

/// 差分の取り込みの結果。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[must_use = "結末を捨てると、旗を知らない側が `Ready` を伏せた旗で塗り潰す（`announce_state` に `IndexAnnouncement::Rescanned` で渡すこと）"]
pub enum RescanOutcome {
    /// 走査が完了して、走査の結果を保存した。差分がある場合は、索引に書き込んだ
    Committed {
        /// 走査で読み取れなかった場所があるかどうか
        partially_unreadable: bool,
    },
    /// 取り込みの間に、ワークスペースが開き直された。状態のイベントを発行しない
    Superseded,
    /// 走査が失敗した。索引は変更していないので、検索には、最後に走査できた時点の索引を使用できる
    ScanFailed,
}

/// 処理が完了した後の索引の状態を、`EVT_INDEX_STATE` で発行する。棋譜の数は、索引から取得する。
///
/// 索引の `epoch` が一致しない場合と、`state` が `RescanOutcome::Superseded` の場合は、発行しない。
/// `epoch` には、処理を開始した時点の値を渡す。索引から取得し直した値を渡すと、開き直しを検出できない。
pub fn announce_state(
    app: &AppHandle,
    store: &Arc<IndexStore>,
    epoch: u64,
    state: IndexAnnouncement,
) {
    let Some(snap) = store.snapshot_if_epoch(epoch) else {
        return;
    };
    let live = snap.file_table.live_len() as u32;
    let indexed = snap.file_table.indexed_len() as u32;
    let Some(payload) = state.into_payload(live, indexed) else {
        return;
    };
    emit(app, EVT_INDEX_STATE, payload);
}

/// 実行中の処理の進行を、`EVT_INDEX_STATE` で発行する。索引の `epoch` が一致しない場合は、発行しない。
pub fn announce_progress(
    app: &AppHandle,
    store: &Arc<IndexStore>,
    epoch: u64,
    progress: IndexProgress,
) {
    let Some(snap) = store.snapshot_if_epoch(epoch) else {
        return;
    };
    let indexed = snap.file_table.indexed_len() as u32;
    emit(app, EVT_INDEX_STATE, progress.into_payload(indexed));
}

/// 実行中の処理の種類と件数。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum IndexProgress {
    /// キャッシュから復元している
    Restoring,
    /// 復元が完了して、差分を取り込んでいる。画面には `Updating` を発行する
    Restored { files: u32 },
    Building {
        total: u32,
        /// 索引を作成できた棋譜の数。作成できなかった棋譜は含めない
        indexed: u32,
        partially_unreadable: bool,
    },
    Updating {
        total: u32,
        /// 走査で検出した差分の数
        dirty: u32,
        partially_unreadable: bool,
    },
}

impl IndexProgress {
    fn into_payload(self, indexed: u32) -> IndexStatePayload {
        match self {
            Self::Restoring => IndexStatePayload::of(IndexState::Restoring, 0),
            Self::Restored { files } => {
                IndexStatePayload::of(IndexState::Updating, files).indexed(indexed)
            }
            Self::Building {
                total,
                indexed,
                partially_unreadable,
            } => IndexStatePayload::of(IndexState::Building, total)
                .indexed(indexed)
                .partially_unreadable(partially_unreadable),
            Self::Updating {
                total,
                dirty,
                partially_unreadable,
            } => IndexStatePayload::of(IndexState::Updating, total)
                .indexed(indexed)
                .dirty(dirty)
                .partially_unreadable(partially_unreadable),
        }
    }
}

/// 完了した処理と、その結果。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum IndexAnnouncement {
    /// 全件の構築が完了した
    Built {
        /// 走査で読み取れなかった場所があるかどうか
        partially_unreadable: bool,
    },
    /// 差分の取り込みが終了した
    Rescanned(RescanOutcome),
    /// 全件の構築を開始できなかった。索引は空である。
    ///
    /// 画面には、`Ready` ではなく、`scan_failed` を付けた `Empty` を発行する。
    /// `Ready` にすると、画面が、前の索引が残っている状態と区別できない。
    BuildFailed,
}

impl IndexAnnouncement {
    fn into_payload(self, live: u32, indexed: u32) -> Option<IndexStatePayload> {
        Some(match self {
            Self::Rescanned(RescanOutcome::Superseded) => return None,
            Self::BuildFailed => IndexStatePayload::of(IndexState::Empty, 0).scan_failed(true),
            Self::Built {
                partially_unreadable,
            } => IndexStatePayload::of(IndexState::Ready, live)
                .indexed(indexed)
                .partially_unreadable(partially_unreadable),
            Self::Rescanned(outcome) => IndexStatePayload::of(IndexState::Ready, live)
                .indexed(indexed)
                .scan_failed(outcome == RescanOutcome::ScanFailed)
                .partially_unreadable(matches!(
                    outcome,
                    RescanOutcome::Committed {
                        partially_unreadable: true
                    }
                )),
        })
    }
}

/// 走査の失敗の理由を、`EVT_INDEX_WARN` で発行する。
///
/// 索引の `epoch` が一致しない場合は、発行しない。開いていないワークスペースのパスを表示しないためである。
pub fn warn_scan_failed(
    app: &AppHandle,
    store: &Arc<IndexStore>,
    epoch: u64,
    root: &std::path::Path,
    reason: &ScanError,
    survival: IndexSurvival,
) {
    if store.snapshot_if_epoch(epoch).is_none() {
        return;
    }
    emit(
        app,
        EVT_INDEX_WARN,
        IndexWarnPayload::place(root.to_string_lossy(), scan_failure(reason, survival)),
    );
}

/// 全件の構築を開始できなかったことを、`EVT_INDEX_WARN` で発行する。
///
/// `epoch` を照合しない。`root` が現在のワークスペースであることを確認してから呼び出す。
pub fn warn_build_not_started(app: &AppHandle, root: &std::path::Path) {
    emit(
        app,
        EVT_INDEX_WARN,
        IndexWarnPayload::place(root.to_string_lossy(), warn_build_not_started_message()),
    );
}

pub(crate) fn warn_build_not_started_message() -> ScreenMessage {
    for_screen(
        &"索引の作成を始められませんでした。いま検索しても0件になります。\
          ワークスペースを開き直してください",
    )
}

/// 走査で読み取れなかった場所を、`EVT_INDEX_WARN` で発行する。索引の `epoch` が一致しない場合は、発行しない。
///
/// `carried_places` は、`unreadable` のうち、前の走査の結果を引き継いだ場所である。
/// 引き継いだ場所の棋譜は検索の結果に残り、その他の場所の棋譜は残らないので、別の警告にする。
/// `unknown_gaps` が `true` の場合は、場所が分からない失敗の警告を、空のパスで発行する。
pub fn warn_unreadable(
    app: &AppHandle,
    store: &Arc<IndexStore>,
    epoch: u64,
    unreadable: &[String],
    unknown_gaps: bool,
    carried_places: &HashSet<String>,
    survival: IndexSurvival,
) {
    if store.snapshot_if_epoch(epoch).is_none() {
        return;
    }
    for w in unreadable_warnings(unreadable, unknown_gaps, carried_places, survival) {
        emit(app, EVT_INDEX_WARN, w);
    }
}

fn unreadable_warnings(
    unreadable: &[String],
    unknown_gaps: bool,
    carried_places: &HashSet<String>,
    survival: IndexSurvival,
) -> Vec<IndexWarnPayload> {
    let (carried, lost): (Vec<&String>, Vec<&String>) = unreadable
        .iter()
        .partition(|u| carried_places.contains(u.trim_end_matches('/')));

    let mut out = Vec::new();
    for (places, carried_over) in [(&lost, false), (&carried, true)] {
        if let Some(first) = places.first() {
            out.push(IndexWarnPayload::place(
                (*first).clone(),
                unreadable_places(places.len(), carried_over),
            ));
        }
    }
    if unknown_gaps {
        out.push(IndexWarnPayload::place(
            String::new(),
            unreadable_gaps(survival),
        ));
    }
    out
}

/// 走査が失敗した時点で、前の索引が残っているかどうか。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum IndexSurvival {
    /// 残っている。差分だけを適用していない
    Kept,
    /// 残っていない。検索の結果は0件になる
    Gone,
}

/// 走査の失敗について、画面に表示する文を返す。`reason` の `Display` の文字列は含めない。
pub(crate) fn scan_failure(reason: &ScanError, survival: IndexSurvival) -> ScreenMessage {
    let what = match reason {
        ScanError::RootNotFound(_) => "ワークスペースが見つかりません",
        ScanError::RootUnreadable(_) => "ワークスペースを読む権限がありません",
        ScanError::Io(_) => "ワークスペースを読めませんでした",
    };
    let how = match reason {
        ScanError::RootNotFound(_) => {
            "つないでいるディスクや共有フォルダを確認するか、設定からワークスペースを選択し直してください"
        }
        ScanError::RootUnreadable(_) => {
            "フォルダの権限を確認するか、設定からワークスペースを選択し直してください"
        }
        ScanError::Io(_) => "ディスクやネットワークの接続を確認してください",
    };
    let lost = match survival {
        IndexSurvival::Kept => "索引は最後に読めたときのままで、新しくなっていません",
        IndexSurvival::Gone => "索引を作成できていないので、いま検索しても0件になります",
    };
    for_screen(&format_args!("{what}。{lost}。{how}"))
}

pub(crate) fn unreadable_places(count: usize, carried_over: bool) -> ScreenMessage {
    let more = if count > 1 {
        format!("（ほか {} 件）", count - 1)
    } else {
        String::new()
    };
    let lost = if carried_over {
        "中の棋譜は前回の索引のまま残ります。ここでの追加・変更は反映されません"
    } else {
        "中の棋譜は索引に入っていないので、検索に出ません"
    };
    for_screen(&format_args!(
        "この場所を読めません{more}。{lost}。権限を確認してください"
    ))
}

pub(crate) fn unreadable_gaps(survival: IndexSurvival) -> ScreenMessage {
    let lost = match survival {
        IndexSurvival::Kept => "どの場所かは分からないので、この回の削除は索引に反映していません",
        IndexSurvival::Gone => "どの場所かは分からないので、索引に入っていない棋譜があります",
    };
    for_screen(&format_args!(
        "ワークスペースの一部を読み取れませんでした。{lost}。\
         ディスクやネットワークの接続を確認してください（次に変更があれば取り直します）"
    ))
}

/// 1つの棋譜の索引を作成する処理が異常終了したことについて、画面に表示する文を返す。
pub(crate) fn build_failure() -> ScreenMessage {
    for_screen(
        &"この棋譜を索引に入れられませんでした。検索には出ません。\
          開き直しても直らないときは、ファイルが壊れていないか確認してください",
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::search::types::IndexWarnKind;

    fn payload(state: IndexAnnouncement, live: u32) -> Option<IndexStatePayload> {
        state.into_payload(live, live)
    }

    fn payload_with(
        state: IndexAnnouncement,
        live: u32,
        indexed: u32,
    ) -> Option<IndexStatePayload> {
        state.into_payload(live, indexed)
    }

    #[test]
    fn the_message_says_what_was_lost() {
        let known = unreadable_places(2, false);
        assert!(
            known.to_string().contains("検索に出ません"),
            "何が失われたかが無い: {known}"
        );
        assert!(
            known.to_string().contains("ほか 1 件"),
            "件数が出ていない: {known}"
        );

        let unknown = unreadable_gaps(IndexSurvival::Kept);
        assert!(
            unknown.to_string().contains("削除は索引に反映していません"),
            "抑止したことを言っていない: {unknown}"
        );
    }

    #[test]
    fn carried_over_files_are_not_described_as_gone() {
        let carried = unreadable_places(1, true);
        assert!(
            !carried.to_string().contains("検索に出ません"),
            "引き継いだ棋譜を「出ない」と言っている: {carried}"
        );
        assert!(
            carried.to_string().contains("前回の索引のまま残ります"),
            "何が起きたかを言っていない: {carried}"
        );
    }

    #[test]
    fn no_user_message_carries_internal_words() {
        let messages = [
            unreadable_places(1, false),
            unreadable_gaps(IndexSurvival::Kept),
            unreadable_gaps(IndexSurvival::Gone),
            warn_build_not_started_message(),
            scan_failure(&ScanError::RootNotFound("/w".into()), IndexSurvival::Kept),
            scan_failure(&ScanError::RootUnreadable("/w".into()), IndexSurvival::Kept),
            scan_failure(
                &ScanError::Io(std::io::Error::other("x")),
                IndexSurvival::Gone,
            ),
            build_failure(),
        ];
        for m in messages {
            for internal in [
                "io error",
                "root directory",
                "panicked",
                "spawn_blocking",
                "join",
                "read_dir",
                "unknown_gaps",
                "Err",
            ] {
                assert!(
                    !m.to_string().contains(internal),
                    "内部の識別子が画面に出る（{internal}）: {m}"
                );
            }
            assert!(
                m.to_string().contains("ください"),
                "次に何をすればよいかが無い: {m}"
            );
        }
    }

    fn places(v: &[&str]) -> HashSet<String> {
        v.iter().map(|s| (*s).to_string()).collect()
    }

    #[test]
    fn each_place_is_told_what_actually_happened_to_it() {
        let unreadable = vec!["/w/新規".to_string(), "/w/既存".to_string()];
        let ws = unreadable_warnings(
            &unreadable,
            false,
            &places(&["/w/既存"]),
            IndexSurvival::Kept,
        );

        let lost = ws
            .iter()
            .find(|w| w.path == "/w/新規")
            .expect("引き継げなかった場所の警告が無い");
        assert!(
            lost.message.to_string().contains("検索に出ません"),
            "索引に入っていない場所を「残る」と言っている: {}",
            lost.message
        );

        let kept = ws
            .iter()
            .find(|w| w.path == "/w/既存")
            .expect("引き継げた場所の警告が無い");
        assert!(
            kept.message
                .to_string()
                .contains("前回の索引のまま残ります"),
            "引き継げた棋譜を「出ない」と言っている: {}",
            kept.message
        );

        for w in [lost, kept] {
            assert!(
                !w.message.to_string().contains("ほか"),
                "1件しか無い組が他の組の件数を数えている: {}",
                w.message
            );
        }
    }

    #[test]
    fn the_count_belongs_to_its_own_group() {
        let unreadable = vec!["/w/a".to_string(), "/w/b".to_string(), "/w/c".to_string()];
        let ws = unreadable_warnings(&unreadable, false, &places(&["/w/c"]), IndexSurvival::Kept);

        let lost = ws.iter().find(|w| w.path == "/w/a").expect("組が無い");
        assert!(
            lost.message.to_string().contains("ほか 1 件"),
            "2件の組が自分の件数を言っていない: {}",
            lost.message
        );
        let kept = ws.iter().find(|w| w.path == "/w/c").expect("組が無い");
        assert!(
            !kept.message.to_string().contains("ほか"),
            "1件の組が他の組まで数えている: {}",
            kept.message
        );
    }

    #[test]
    fn warnings_about_places_say_they_are_about_places() {
        let ws = unreadable_warnings(
            &["/w/a".to_string()],
            true,
            &HashSet::new(),
            IndexSurvival::Kept,
        );
        assert_eq!(ws.len(), 2, "場所の分からない失敗が別の1件になっていない");
        for w in &ws {
            assert_eq!(w.kind, IndexWarnKind::Place, "種類が place でない: {w:?}");
        }
    }

    #[test]
    fn nothing_unreadable_says_nothing() {
        assert!(unreadable_warnings(&[], false, &HashSet::new(), IndexSurvival::Kept).is_empty());
    }

    #[test]
    fn a_thrown_away_index_is_not_described_as_intact() {
        let e = ScanError::RootNotFound("/w".into());
        let kept = scan_failure(&e, IndexSurvival::Kept);
        assert!(
            kept.to_string().contains("最後に読めたときのまま"),
            "{kept}"
        );

        let gone = scan_failure(&e, IndexSurvival::Gone);
        assert!(
            !gone.to_string().contains("最後に読めたときのまま"),
            "捨てた索引を「残っている」と言っている: {gone}"
        );
        assert!(
            gone.to_string().contains("0件"),
            "何が起きるかを言っていない: {gone}"
        );
    }

    fn progress(p: IndexProgress) -> IndexStatePayload {
        p.into_payload(0)
    }

    fn progress_with(p: IndexProgress, indexed: u32) -> IndexStatePayload {
        p.into_payload(indexed)
    }

    #[test]
    fn no_progress_state_claims_the_scan_failed() {
        for p in [
            IndexProgress::Restoring,
            IndexProgress::Restored { files: 3 },
            IndexProgress::Building {
                total: 5,
                indexed: 2,
                partially_unreadable: false,
            },
            IndexProgress::Updating {
                total: 5,
                dirty: 2,
                partially_unreadable: false,
            },
        ] {
            let out = progress(p);
            assert!(
                !out.scan_failed,
                "進行中に「更新できていません」を立てている: {p:?} -> {out:?}"
            );
            assert!(
                !out.partially_unreadable,
                "入力が伏せているのに旗が立っている: {p:?} -> {out:?}"
            );
        }
    }

    #[test]
    fn restoring_claims_no_files() {
        let out = progress(IndexProgress::Restoring);
        assert_eq!(out.state, IndexState::Restoring);
        assert_eq!((out.total_files, out.indexed_files), (0, 0));
        assert_eq!(out.dirty_count, 0, "当てる差分をまだ知らない");
    }

    #[test]
    fn a_restored_index_is_still_updating() {
        let out = progress_with(IndexProgress::Restored { files: 7 }, 7);
        assert_eq!(out.state, IndexState::Updating);
        assert_eq!((out.total_files, out.indexed_files), (7, 7));
    }

    #[test]
    fn updating_keeps_showing_what_the_index_already_has() {
        let out = progress_with(
            IndexProgress::Updating {
                total: 5000,
                dirty: 1,
                partially_unreadable: false,
            },
            4800,
        );
        assert_eq!(out.indexed_files, 4800, "据わっている索引の数を伏せている");
        assert_eq!(out.total_files, 5000);
    }

    #[test]
    fn building_keeps_indexed_apart_from_total() {
        let out = progress(IndexProgress::Building {
            total: 100,
            indexed: 40,
            partially_unreadable: true,
        });
        assert_eq!(out.state, IndexState::Building);
        assert_eq!((out.indexed_files, out.total_files), (40, 100));
        assert!(out.partially_unreadable, "読めない場所の旗が落ちている");
        assert_eq!(out.dirty_count, 0, "全件構築に「未同期」は無い");
    }

    #[test]
    fn updating_does_not_swap_total_and_dirty() {
        let out = progress(IndexProgress::Updating {
            total: 5000,
            dirty: 12,
            partially_unreadable: false,
        });
        assert_eq!(out.state, IndexState::Updating);
        assert_eq!(out.total_files, 5000);
        assert_eq!(out.dirty_count, 12);
    }

    #[test]
    fn a_count_larger_than_the_total_is_clamped() {
        let p = IndexStatePayload::of(IndexState::Updating, 4500).indexed(5000);
        assert_eq!(p.indexed_files, 4500, "対象を超えた数をそのまま出している");
    }

    #[test]
    fn both_running_states_carry_the_unreadable_flag() {
        let building = progress(IndexProgress::Building {
            total: 5,
            indexed: 1,
            partially_unreadable: true,
        });
        let updating = progress(IndexProgress::Updating {
            total: 5,
            dirty: 1,
            partially_unreadable: true,
        });
        assert!(
            building.partially_unreadable && updating.partially_unreadable,
            "旗が経路によって落ちる: building={building:?} updating={updating:?}"
        );
    }

    #[test]
    fn a_failed_build_is_empty_and_never_ready() {
        let p = payload(IndexAnnouncement::BuildFailed, 0).expect("構築失敗は画面へ出す");
        assert_eq!(p.state, IndexState::Empty);
        assert!(p.scan_failed, "作れなかったことが旗に出ていない");
        assert_eq!(p.total_files, 0);
    }

    #[test]
    fn a_superseded_rescan_says_nothing() {
        assert_eq!(
            payload(IndexAnnouncement::Rescanned(RescanOutcome::Superseded), 7),
            None
        );
    }

    #[test]
    fn a_failed_scan_stays_ready_but_flags_that_nothing_was_applied() {
        let p = payload(IndexAnnouncement::Rescanned(RescanOutcome::ScanFailed), 5)
            .expect("走査の失敗は画面へ出す");
        assert_eq!(p.state, IndexState::Ready);
        assert!(p.scan_failed);
        assert!(
            !p.partially_unreadable,
            "走査が失敗した回に「一部を読めなかった」まで立てると、利用者は別のことを直しに行く"
        );
        assert_eq!(p.total_files, 5, "件数は生きている分");
    }

    #[test]
    fn unreadable_places_survive_into_the_state() {
        let p = payload(
            IndexAnnouncement::Rescanned(RescanOutcome::Committed {
                partially_unreadable: true,
            }),
            5,
        )
        .expect("完走した回は画面へ出す");
        assert_eq!(p.state, IndexState::Ready);
        assert!(p.partially_unreadable);
        assert!(
            !p.scan_failed,
            "完走しているのに「更新できていない」と言っている"
        );
    }

    #[test]
    fn a_rescan_does_not_erase_what_the_build_could_not_index() {
        let p = payload_with(
            IndexAnnouncement::Rescanned(RescanOutcome::Committed {
                partially_unreadable: false,
            }),
            1000,
            800,
        )
        .expect("完走した回は画面へ出す");
        assert_eq!(
            p.indexed_files, 800,
            "再走査が組めなかった200本を「入れた」ことにしている"
        );
        assert_eq!(p.total_files, 1000);
    }

    #[test]
    fn a_clean_rescan_raises_no_flag() {
        let p = payload(
            IndexAnnouncement::Rescanned(RescanOutcome::Committed {
                partially_unreadable: false,
            }),
            5,
        )
        .expect("完走した回は画面へ出す");
        assert!(!p.scan_failed && !p.partially_unreadable);
        assert_eq!(p.indexed_files, 5);
    }

    #[test]
    fn a_full_build_carries_the_unreadable_flag() {
        let p = payload(
            IndexAnnouncement::Built {
                partially_unreadable: true,
            },
            3,
        )
        .expect("構築の完了は画面へ出す");
        assert_eq!(p.state, IndexState::Ready);
        assert!(p.partially_unreadable);
        assert!(
            !p.scan_failed,
            "完走した構築を「更新できていません」と言っている"
        );
        assert_eq!((p.indexed_files, p.total_files), (3, 3));
    }

    #[test]
    fn a_clean_full_build_raises_no_flag() {
        let p = payload(
            IndexAnnouncement::Built {
                partially_unreadable: false,
            },
            3,
        )
        .expect("構築の完了は画面へ出す");
        assert_eq!(p.state, IndexState::Ready);
        assert!(
            !p.scan_failed && !p.partially_unreadable,
            "何も起きていない構築で旗が立っている: {p:?}"
        );
    }

    #[test]
    fn files_that_could_not_be_indexed_are_not_counted_as_indexed() {
        let p = payload_with(
            IndexAnnouncement::Built {
                partially_unreadable: false,
            },
            1000,
            800,
        )
        .expect("構築の完了は画面へ出す");
        assert_eq!(p.indexed_files, 800, "組めなかった200本を数に入れている");
        assert_eq!(p.total_files, 1000);
    }
}
