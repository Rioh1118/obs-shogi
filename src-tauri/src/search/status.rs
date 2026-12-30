//! 画面に発行する索引の状態。処理の段階と結果から、`EVT_INDEX_STATE` のペイロードを作成する規則を隠蔽する。

use serde::Serialize;

use crate::search::store::file_table::FileCounts;
use crate::search::types::IndexState;

/// `EVT_INDEX_STATE` のペイロード。`IndexStatus::payload` だけが作成する。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct IndexStatePayload {
    state: IndexState,
    dirty_count: u32,
    /// 索引を作成できた棋譜の数。
    ///
    /// `total_files` との差が、検索の結果に含まれない棋譜の数になるのは、`state` が `Ready` の場合だけである。
    /// `Building` と `Updating` では、差にまだ処理していない棋譜を含む。
    indexed_files: u32,
    total_files: u32,
    /// 最後の走査が失敗したかどうか。`true` の場合、`dirty_count` の0は差分がないことを意味しない。
    scan_failed: bool,
    /// 走査は完了したが、読み取れなかった場所があるかどうか
    partially_unreadable: bool,
}

/// 索引を準備する処理の、段階または結果。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum IndexStatus {
    /// キャッシュから復元している
    Restoring,
    /// 復元が完了した。差分を取り込むまでは最新ではないので、画面には `Updating` を発行する
    Restored { total: u32 },
    /// 全件を構築している
    Building {
        total: u32,
        /// 索引を作成できた棋譜の数。索引への書き込みを待っている棋譜を含む
        indexed: u32,
        partially_unreadable: bool,
    },
    /// 全件の構築が完了した
    Built { partially_unreadable: bool },
    /// 全件の構築を開始できなかった。索引は空である。
    ///
    /// 画面には、`Ready` ではなく、`scan_failed` を付けた `Empty` を発行する。
    /// `Ready` にすると、画面が、前の索引が残っている状態と区別できない。
    BuildFailed,
    /// 差分を取り込んでいる
    Updating {
        total: u32,
        /// 走査で検出した差分の数
        dirty: u32,
        partially_unreadable: bool,
    },
    /// 差分の取り込みが完了した。差分がない場合も含む
    Updated { partially_unreadable: bool },
    /// 差分を取り込む前の走査が失敗した。検索には、最後に走査できた時点の索引を使用できる
    UpdateFailed,
}

impl IndexStatus {
    /// 画面に発行する値を返す。`counts` は、現在の索引にある棋譜の数である。
    pub fn payload(self, counts: FileCounts) -> IndexStatePayload {
        let running = |state, total_files, indexed_files| IndexStatePayload {
            state,
            dirty_count: 0,
            indexed_files: at_most_total(indexed_files, total_files),
            total_files,
            scan_failed: false,
            partially_unreadable: false,
        };
        let ready = || running(IndexState::Ready, counts.live, counts.indexed);
        match self {
            Self::Restoring => running(IndexState::Restoring, 0, 0),
            Self::Restored { total } => running(IndexState::Updating, total, counts.indexed),
            Self::Building {
                total,
                indexed,
                partially_unreadable,
            } => IndexStatePayload {
                partially_unreadable,
                ..running(IndexState::Building, total, indexed)
            },
            Self::Updating {
                total,
                dirty,
                partially_unreadable,
            } => IndexStatePayload {
                dirty_count: dirty,
                partially_unreadable,
                ..running(IndexState::Updating, total, counts.indexed)
            },
            Self::Built {
                partially_unreadable,
            }
            | Self::Updated {
                partially_unreadable,
            } => IndexStatePayload {
                partially_unreadable,
                ..ready()
            },
            Self::UpdateFailed => IndexStatePayload {
                scan_failed: true,
                ..ready()
            },
            Self::BuildFailed => IndexStatePayload {
                scan_failed: true,
                ..running(IndexState::Empty, 0, 0)
            },
        }
    }
}

fn at_most_total(indexed: u32, total: u32) -> u32 {
    if indexed > total {
        log::error!("[index] 索引済みの数 {indexed} が、対象の数 {total} より大きい");
    }
    indexed.min(total)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn payload(status: IndexStatus, live: u32, indexed: u32) -> IndexStatePayload {
        status.payload(FileCounts { live, indexed })
    }

    fn building(partially_unreadable: bool) -> IndexStatus {
        IndexStatus::Building {
            total: 100,
            indexed: 40,
            partially_unreadable,
        }
    }

    fn updating(partially_unreadable: bool) -> IndexStatus {
        IndexStatus::Updating {
            total: 5000,
            dirty: 12,
            partially_unreadable,
        }
    }

    #[test]
    fn no_progress_state_claims_the_scan_failed() {
        for status in [
            IndexStatus::Restoring,
            IndexStatus::Restored { total: 3 },
            building(false),
            updating(false),
        ] {
            let out = payload(status, 0, 0);
            assert!(
                !out.scan_failed,
                "進行中に「更新できていません」を立てている: {status:?} -> {out:?}"
            );
            assert!(
                !out.partially_unreadable,
                "入力が伏せているのに旗が立っている: {status:?} -> {out:?}"
            );
        }
    }

    #[test]
    fn restoring_claims_no_files() {
        let out = payload(IndexStatus::Restoring, 9, 9);
        assert_eq!(out.state, IndexState::Restoring);
        assert_eq!((out.total_files, out.indexed_files), (0, 0));
        assert_eq!(out.dirty_count, 0, "当てる差分をまだ知らない");
    }

    #[test]
    fn a_restored_index_is_still_updating() {
        let out = payload(IndexStatus::Restored { total: 7 }, 7, 7);
        assert_eq!(out.state, IndexState::Updating);
        assert_eq!((out.total_files, out.indexed_files), (7, 7));
    }

    #[test]
    fn updating_keeps_showing_what_the_index_already_has() {
        let out = payload(updating(false), 4900, 4800);
        assert_eq!(out.state, IndexState::Updating);
        assert_eq!(out.indexed_files, 4800, "据わっている索引の数を伏せている");
        assert_eq!((out.total_files, out.dirty_count), (5000, 12));
    }

    #[test]
    fn building_keeps_indexed_apart_from_total() {
        let out = payload(building(true), 3, 3);
        assert_eq!(out.state, IndexState::Building);
        assert_eq!((out.indexed_files, out.total_files), (40, 100));
        assert!(out.partially_unreadable, "読めない場所の旗が落ちている");
        assert_eq!(out.dirty_count, 0, "全件構築に「未同期」は無い");
    }

    #[test]
    fn a_count_larger_than_the_total_is_clamped() {
        let out = payload(IndexStatus::Restored { total: 4500 }, 5000, 5000);
        assert_eq!(
            out.indexed_files, 4500,
            "対象を超えた数をそのまま出している"
        );
    }

    #[test]
    fn both_running_states_carry_the_unreadable_flag() {
        for status in [building(true), updating(true)] {
            let out = payload(status, 0, 0);
            assert!(
                out.partially_unreadable && !out.scan_failed,
                "旗が経路によって落ちる: {out:?}"
            );
        }
    }

    #[test]
    fn a_failed_build_is_empty_and_never_ready() {
        let out = payload(IndexStatus::BuildFailed, 0, 0);
        assert_eq!(out.state, IndexState::Empty);
        assert!(out.scan_failed, "作れなかったことが旗に出ていない");
        assert_eq!(out.total_files, 0);
    }

    #[test]
    fn a_failed_scan_stays_ready_but_flags_that_nothing_was_applied() {
        let out = payload(IndexStatus::UpdateFailed, 5, 5);
        assert_eq!(out.state, IndexState::Ready);
        assert!(out.scan_failed);
        assert!(
            !out.partially_unreadable,
            "走査が失敗した回に「一部を読めなかった」まで立てると、利用者は別のことを直しに行く"
        );
        assert_eq!(out.total_files, 5, "件数は生きている分");
    }

    #[test]
    fn a_finished_run_reports_what_the_index_holds() {
        for flag in [false, true] {
            for status in [
                IndexStatus::Built {
                    partially_unreadable: flag,
                },
                IndexStatus::Updated {
                    partially_unreadable: flag,
                },
            ] {
                let out = payload(status, 1000, 800);
                assert_eq!(out.state, IndexState::Ready);
                assert_eq!(out.partially_unreadable, flag, "{status:?}");
                assert!(
                    !out.scan_failed,
                    "完走しているのに「更新できていない」と言っている: {status:?}"
                );
                assert_eq!(
                    out.indexed_files, 800,
                    "組めなかった200本を「入れた」ことにしている: {status:?}"
                );
                assert_eq!((out.total_files, out.dirty_count), (1000, 0));
            }
        }
    }
}
