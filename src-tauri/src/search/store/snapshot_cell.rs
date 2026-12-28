//! 複数のスレッドが共有する値の、読み取りと置き換えのロックを隠蔽する。

use std::sync::Arc;

use parking_lot::RwLock;

/// 全体を置き換える、共有の値。
///
/// 読み取る側は `Arc` を受け取るので、その後の置き換えの影響を受けない。
#[derive(Debug, Default)]
pub struct SnapshotCell<T> {
    inner: RwLock<Arc<T>>,
}

impl<T> SnapshotCell<T> {
    pub fn new(value: T) -> Self {
        Self {
            inner: RwLock::new(Arc::new(value)),
        }
    }

    /// 現在の値を返す。`update` または `update_checked` の実行中に呼び出した場合は、完了するまでブロックする。
    pub fn snapshot(&self) -> Arc<T> {
        self.inner.read().clone()
    }

    /// 現在の値を、`value` に置き換える。
    pub fn replace(&self, value: T) {
        *self.inner.write() = Arc::new(value);
    }

    /// 現在の値を `f` に渡して、`f` の戻り値に置き換える。
    ///
    /// `f` は、書き込みのロックを取得した状態で実行する。`f` の実行中は `snapshot` がブロックする。
    /// `f` の中で同じ `SnapshotCell` のメソッドを呼び出すと、デッドロックする。
    pub fn update(&self, f: impl FnOnce(&T) -> T) {
        let mut guard = self.inner.write();
        *guard = Arc::new(f(&guard));
    }

    /// 現在の値を `f` に渡して、`f` が `Some` を返した場合だけ、その値に置き換える。置き換えた場合は `true` を返す。
    ///
    /// 判定と置き換えの間に、別のスレッドは値を置き換えない。`f` の制約は `update` と同じである。
    pub fn update_checked(&self, f: impl FnOnce(&T) -> Option<T>) -> bool {
        let mut guard = self.inner.write();
        match f(&guard) {
            Some(next) => {
                *guard = Arc::new(next);
                true
            }
            None => false,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_snapshot_taken_before_a_write_does_not_see_it() {
        let cell = SnapshotCell::new(vec![1u32]);
        let before = cell.snapshot();

        cell.replace(vec![9, 9]);

        assert_eq!(*before, vec![1], "持ち出した値が書き換えで動いた");
        assert_eq!(*cell.snapshot(), vec![9, 9]);
    }

    #[test]
    fn update_builds_the_next_value_from_the_current_one() {
        let cell = SnapshotCell::new(vec![1u32, 2]);
        let before = cell.snapshot();

        cell.update(|v| {
            let mut next = v.clone();
            next.push(3);
            next
        });

        assert_eq!(*before, vec![1, 2], "持ち出した値が update で動いた");
        assert_eq!(*cell.snapshot(), vec![1, 2, 3]);
    }
}
