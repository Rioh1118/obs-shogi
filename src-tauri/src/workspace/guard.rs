//! 画面から受け取ったパスが、設定の `root_dir` の中にあるかどうかの検査。設定の読み取りと、
//! 置換文字を含むパスの判定を隠蔽する。

use std::ffi::OsString;
use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager, Runtime};

use ::fs::error::{FsError, FsErrorCode};
use ::fs::path::{canonicalize_for_compare, is_under};

fn load_root_dir<R: Runtime>(app: &AppHandle<R>) -> Result<Option<PathBuf>, FsError> {
    let cfg_path = app
        .path()
        .app_config_dir()
        .map_err(|e| FsError::new(FsErrorCode::InvalidPath, e.to_string()))?
        .join(settings::app::CONFIG_FILE);
    read_root_dir(&cfg_path)
}

fn read_root_dir(cfg_path: &Path) -> Result<Option<PathBuf>, FsError> {
    if !cfg_path.exists() {
        return Ok(None);
    }
    let named = |e: String| {
        FsError::new(FsErrorCode::InvalidPath, e).with_path(cfg_path.to_string_lossy().to_string())
    };
    let data = fs::read_to_string(cfg_path).map_err(|e| named(e.to_string()))?;
    let cfg: settings::app::AppConfig =
        serde_json::from_str(&data).map_err(|e| named(e.to_string()))?;
    Ok(cfg.root_dir.map(PathBuf::from))
}

// TODO(#215): `save_config` が `root_dir` を検査しないので、画面のコードは、
// 任意のフォルダを `root_dir` に設定して、この検査を無効にできる。
/// `target` がワークスペースの中にあることを、シンボリックリンクを解決したパスで検査する。
///
/// `target` が存在するかどうかを確認する前に呼び出す。後に呼び出すと、
/// ワークスペースの外の項目の有無と種類が、エラーの種類で画面に渡る。
///
/// ワークスペースが未設定の場合と、設定ファイルがない場合は、名前だけを検査して、全部のパスに `Ok` を返す。
/// 画面の操作の誤りを検出する検査であり、信頼できないコードがファイルを操作することは防止しない。
///
/// # エラー
///
/// - `UnreadableName`: UTF-8 ではない名前を、置換文字で表したパスである。ワークスペースが未設定の場合も返す
/// - `InvalidPath`: ワークスペースの外である。または、設定ファイルを読み取れない（この場合の `path` は
///   設定ファイルである）
/// - `NotFound`: `target` と親のフォルダの両方が存在しない。または、`root_dir` のフォルダが存在しない
pub fn validate_under_root<R: Runtime>(app: &AppHandle<R>, target: &Path) -> Result<(), FsError> {
    check_under_root(load_root_dir(app)?, target)
}

pub(super) fn check_under_root(root: Option<PathBuf>, target: &Path) -> Result<(), FsError> {
    refuse_unreadable_name(target)?;
    let Some(root) = root else {
        return Ok(());
    };
    let canonical_root = canonicalize_for_compare(&root)?;
    let canonical_target = canonicalize_for_compare(target)?;

    if !is_under(&canonical_root, &canonical_target) {
        return Err(
            FsError::new(FsErrorCode::InvalidPath, "path is outside project root")
                .with_path(target.to_string_lossy().to_string()),
        );
    }
    Ok(())
}

fn refuse_unreadable_name(target: &Path) -> Result<(), FsError> {
    let read_names = |dir: &Path| -> Option<Vec<OsString>> {
        let entries = fs::read_dir(dir).ok()?;
        Some(
            entries
                .filter_map(Result::ok)
                .map(|e| e.file_name())
                .collect(),
        )
    };
    match unreadable_component(target, read_names) {
        Some(garbled) => Err(FsError::new(
            FsErrorCode::UnreadableName,
            format!("name is not valid UTF-8: {}", garbled.display()),
        )
        .with_path(target.to_string_lossy().to_string())),
        None => Ok(()),
    }
}

fn unreadable_component(
    target: &Path,
    read_names: impl Fn(&Path) -> Option<Vec<OsString>>,
) -> Option<PathBuf> {
    let mut walked = PathBuf::new();
    for component in target.components() {
        let parent = walked.clone();
        let shown = component.as_os_str();
        walked.push(shown);
        let shown = shown.to_string_lossy();
        if !shown.contains(char::REPLACEMENT_CHARACTER) {
            continue;
        }
        let names = read_names(&parent)?;
        if names.iter().any(|name| name.to_str() == Some(&*shown)) {
            continue;
        }
        let garbled = names.iter().any(|name| name.to_string_lossy() == shown);
        return garbled.then_some(walked);
    }
    None
}

/// `target` がワークスペースのフォルダそのものであるかどうかを、シンボリックリンクを解決したパスで判定する。
///
/// ワークスペースが未設定の場合は `false` を返す。
///
/// # エラー
///
/// 設定ファイルを読み取れない場合と、`target` または `root_dir` のパスを解決できない場合に返す。
pub fn is_project_root<R: Runtime>(app: &AppHandle<R>, target: &Path) -> Result<bool, FsError> {
    is_root(load_root_dir(app)?, target)
}

fn is_root(root: Option<PathBuf>, target: &Path) -> Result<bool, FsError> {
    let Some(root) = root else {
        return Ok(false);
    };
    Ok(canonicalize_for_compare(&root)? == canonicalize_for_compare(target)?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use test_support::dir::temp_dir;

    #[test]
    fn the_root_comes_from_the_config_file_and_is_unset_without_one() {
        let dir = temp_dir("guard-config");
        let cfg = dir.join(settings::app::CONFIG_FILE);
        assert_eq!(read_root_dir(&cfg).expect("無いのは失敗でない"), None);

        fs::write(&cfg, r#"{"root_dir":"/ws"}"#).expect("書けない");
        assert_eq!(
            read_root_dir(&cfg).expect("読めること"),
            Some(PathBuf::from("/ws"))
        );

        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_broken_config_names_the_config_file() {
        let dir = temp_dir("guard-broken");
        let cfg = dir.join(settings::app::CONFIG_FILE);
        fs::write(&cfg, "{").expect("書けない");

        let err = read_root_dir(&cfg).expect_err("壊れた設定を読めたことにした");
        assert!(
            matches!(err.code, FsErrorCode::InvalidPath),
            "{:?}",
            err.code
        );
        assert_eq!(err.path, Some(cfg.to_string_lossy().to_string()));

        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn only_paths_under_the_root_pass() {
        let base = temp_dir("guard-under");
        let ws = base.join("ws");
        fs::create_dir_all(&ws).expect("作れない");
        fs::create_dir_all(base.join("outside")).expect("作れない");

        check_under_root(Some(ws.clone()), &ws).expect("root 自身は通す");
        check_under_root(Some(ws.clone()), &ws.join("新規.kif")).expect("まだ無いパスも通す");

        let outside = base.join("outside").join("a.kif");
        let err = check_under_root(Some(ws.clone()), &outside).expect_err("外を通した");
        assert!(
            matches!(err.code, FsErrorCode::InvalidPath),
            "{:?}",
            err.code
        );
        assert_eq!(err.path, Some(outside.to_string_lossy().to_string()));

        check_under_root(None, &outside).expect("未設定なら通す");

        fs::remove_dir_all(&base).ok();
    }

    #[cfg(unix)]
    #[test]
    fn a_name_that_is_not_utf8_is_found_through_its_replacement_characters() {
        use std::os::unix::ffi::OsStringExt;

        let sjis = OsString::from_vec(b"\x8a\xfb\x95\x88.kif".to_vec());
        let shown = sjis.to_string_lossy().to_string();
        let literal = "\u{FFFD}.kif";
        let ws = PathBuf::from("/ws");
        let names = |dir: &Path| -> Option<Vec<OsString>> {
            (dir == ws).then(|| vec![sjis.clone(), OsString::from(literal), "a.kif".into()])
        };

        assert_eq!(
            unreadable_component(&ws.join(&shown), names),
            Some(ws.join(&shown))
        );
        assert_eq!(
            unreadable_component(&ws.join(&shown).join("a.kif"), names),
            Some(ws.join(&shown)),
            "化けたフォルダの下も、そのフォルダを返す"
        );
        assert_eq!(unreadable_component(&ws.join(literal), names), None);
        assert_eq!(
            unreadable_component(&ws.join("\u{FFFD}\u{FFFD}.kif"), names),
            None
        );
        let never_listed = |_: &Path| -> Option<Vec<OsString>> { panic!("一覧を読んだ") };
        assert_eq!(
            unreadable_component(&ws.join("a.kif"), never_listed),
            None,
            "置き換え文字の無いパスで、フォルダの一覧を読まない"
        );
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn a_path_garbled_by_the_tree_is_refused_as_unreadable() {
        use std::os::unix::ffi::OsStringExt;

        let ws = temp_dir("guard-unreadable");
        let sjis = OsString::from_vec(b"\x8a\xfb\x95\x88.kif".to_vec());
        fs::write(ws.join(&sjis), "").expect("書けない");
        let sent_back = ws.join(&*sjis.to_string_lossy());

        let err = check_under_root(Some(ws.clone()), &sent_back).expect_err("通した");
        assert!(
            matches!(err.code, FsErrorCode::UnreadableName),
            "{:?}",
            err.code
        );
        assert!(ws.join(&sjis).exists(), "ファイルに触れた");

        fs::remove_dir_all(&ws).ok();
    }

    #[test]
    fn only_the_root_itself_is_the_root() {
        let ws = temp_dir("guard-root");
        fs::create_dir_all(ws.join("sub")).expect("作れない");

        assert!(is_root(Some(ws.clone()), &ws).expect("判定できる"));
        assert!(!is_root(Some(ws.clone()), &ws.join("sub")).expect("判定できる"));
        assert!(!is_root(None, &ws).expect("判定できる"));

        fs::remove_dir_all(&ws).ok();
    }
}
