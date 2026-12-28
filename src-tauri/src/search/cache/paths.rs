//! ワークスペースのパスから、キャッシュの名前を作成する方法を隠蔽する。

use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

/// 現在の時刻を、UNIX エポックからのミリ秒で返す。システムの時計がエポックより前の場合は0を返す。
pub(super) fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

/// ワークスペースのパスのハッシュを返す。キャッシュの内容が、同じワークスペースのものかどうかの照合に使用する。
pub(super) fn root_hash(root_dir: &Path) -> [u8; 32] {
    let s = root_dir.to_string_lossy();
    blake3::hash(s.as_bytes()).into()
}

/// キャッシュの名前を返す。`root_hash` を16進で表記した64文字で、全部の OS でファイル名に使用できる。
pub(super) fn cache_key(root_dir: &Path) -> String {
    hex32(&root_hash(root_dir))
}

fn hex32(h: &[u8; 32]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(64);
    for b in h {
        out.push(HEX[(b >> 4) as usize] as char);
        out.push(HEX[(b & 0x0f) as usize] as char);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn two_projects_never_share_a_key() {
        let a = cache_key(Path::new("/tmp/project-a"));
        let b = cache_key(Path::new("/tmp/project-b"));
        assert_ne!(a, b, "別のプロジェクトが同じ名前になっている");
    }

    #[test]
    fn the_same_project_always_gets_the_same_key() {
        let p = Path::new("/tmp/project-a");
        assert_eq!(cache_key(p), cache_key(p));
    }

    #[test]
    fn a_key_is_safe_as_a_file_name() {
        let k = cache_key(Path::new("/tmp/a b/日本語/../c"));
        assert_eq!(k.len(), 64, "16進64文字でない");
        assert!(
            k.chars().all(|c| c.is_ascii_hexdigit()),
            "16進以外が混ざっている: {k}"
        );
    }
}
