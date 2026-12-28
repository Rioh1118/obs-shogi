//! エンジンのフォルダの Tauri コマンド。全部の処理を `spawn_blocking` で実行する。
//!
//! `ai_root` はワークスペースの外にあるので、`validate_under_root` で検査しない。
//! 作成するフォルダの名前は `validate_new_name` で検査する。

use std::path::PathBuf;
use tauri::command;

use ::fs::error::{FsError, FsErrorCode};
use ::fs::path::validate_new_name;

use super::dir::validate_dir;
use super::engines::ENGINES_DIR;
use super::scan::AiRootIndex;
use super::{engines, profile, scan};

/// エンジンのフォルダを読み取って、エンジン、評価関数、定跡の候補を返す。
///
/// # エラー
///
/// `ai_root` がフォルダではない場合と、フォルダを開けない場合に、画面に理由として表示する英語の文を返す。
#[command]
pub async fn scan_ai_root(ai_root: String) -> Result<AiRootIndex, String> {
    tokio::task::spawn_blocking(move || {
        validate_dir("ai_root", &ai_root)?;
        scan::index(ai_root)
    })
    .await
    .map_err(|e| format!("failed to run the scan task: {e}"))?
}

/// `<ai_root>/<name>` に、評価関数と定跡のフォルダを作成して、パスを返す。`name` の前後の空白は除去する。
///
/// 作成が途中で失敗したフォルダがある場合は、不足しているフォルダだけを作成する。
///
/// # エラー
///
/// - `InvalidPath`: `ai_root` がフォルダではない
/// - `InvalidNameEmpty` などの名前のエラー: `name` をフォルダの名前に使用できない。`engines` は、
///   大文字と小文字を区別しないで、`InvalidNameReserved` になる
/// - `AlreadyExists`: 作成済みのフォルダがある
/// - `InvalidType`: `eval` または `book` という名前のファイルがある
#[command]
pub async fn create_ai_profile_dirs(ai_root: String, name: String) -> Result<String, FsError> {
    tokio::task::spawn_blocking(move || {
        validate_dir("ai_root", &ai_root).map_err(|message| {
            FsError::new(FsErrorCode::InvalidPath, message).with_path(&ai_root)
        })?;

        let trimmed = validate_new_name(&name)?;

        if is_engines_dir_name(&trimmed) {
            return Err(FsError::new(
                FsErrorCode::InvalidNameReserved,
                format!("{ENGINES_DIR} is reserved for engine binaries"),
            ));
        }

        let path = PathBuf::from(&ai_root).join(&trimmed);

        if profile::already_made(&path) {
            return Err(
                FsError::new(FsErrorCode::AlreadyExists, "profile already exists")
                    .with_path(path.to_string_lossy().to_string()),
            );
        }

        profile::create_dirs(&path)?;
        Ok(path.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| FsError::new(FsErrorCode::Io, format!("failed to run the task: {e}")))?
}

fn is_engines_dir_name(name: &str) -> bool {
    // macOS の既定のファイルシステム（APFS）は、名前の大文字と小文字を区別しない。
    name.eq_ignore_ascii_case(ENGINES_DIR)
}

/// `<ai_root>/engines` を作成して、パスを返す。存在する場合は、変更しないでパスを返す。
///
/// # エラー
///
/// `ai_root` がフォルダではない場合、`engines` という名前のファイルがある場合、作成に失敗した場合に、
/// 画面に理由として表示する英語の文を返す。
#[command]
pub async fn ensure_engines_dir(ai_root: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        validate_dir("ai_root", &ai_root)?;
        let dir = engines::ensure(&PathBuf::from(&ai_root))?;
        Ok(dir.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| format!("failed to run the task: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::path::{Path, PathBuf};
    use test_support::dir::temp_dir;

    fn temp_ai_root(tag: &str) -> (PathBuf, PathBuf) {
        let base = temp_dir(&format!("ai-{tag}"));
        let root = base.join("ai");
        fs::create_dir_all(&root).expect("作れない");
        (base, root)
    }

    fn block_on<T>(future: impl std::future::Future<Output = T>) -> T {
        tokio::runtime::Runtime::new()
            .expect("ランタイムを作れる")
            .block_on(future)
    }

    fn create(root: &Path, name: &str) -> Result<String, FsError> {
        block_on(create_ai_profile_dirs(
            root.to_string_lossy().to_string(),
            name.to_string(),
        ))
    }

    #[test]
    fn a_profile_name_cannot_climb_out_of_the_ai_root() {
        let (base, root) = temp_ai_root("climb");

        assert!(create(&root, "..").is_err(), "`..` を通している");
        assert!(create(&root, "a/b").is_err(), "区切りを通している");
        assert!(!base.join("eval").exists(), "ai_root の外に作っている");

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn a_rejected_name_carries_a_code() {
        let (base, root) = temp_ai_root("wording");

        let error = create(&root, "a/b").expect_err("通している");
        assert!(
            matches!(error.code, FsErrorCode::InvalidNameSeparator),
            "名前の失敗として返していない: {:?}",
            error.code
        );

        let gone = create(Path::new("/nope/missing"), "suisho").expect_err("通している");
        assert!(
            matches!(gone.code, FsErrorCode::InvalidPath),
            "AI ルートの失敗を名前の失敗にしている: {:?}",
            gone.code
        );

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn the_engines_directory_is_not_a_profile_name() {
        let (base, root) = temp_ai_root("engines");

        for name in [ENGINES_DIR, "Engines", "ENGINES"] {
            assert!(create(&root, name).is_err(), "{name} を通している");
        }
        assert!(!root.join(ENGINES_DIR).exists(), "engines を作っている");

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn an_existing_profile_name_is_rejected_instead_of_merged() {
        let (base, root) = temp_ai_root("dup");

        assert!(create(&root, "suisho").is_ok(), "1つ目を作れない");
        assert!(create(&root, "suisho").is_err(), "同じ名前で通している");

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn a_half_made_profile_can_be_completed() {
        let (base, root) = temp_ai_root("half");
        fs::create_dir_all(root.join("suisho/eval")).expect("作れない");

        assert!(create(&root, "suisho").is_ok(), "作りかけを直せない");
        assert!(root.join("suisho/book").is_dir(), "book を補っていない");

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn an_eval_only_profile_is_not_merged_into() {
        let (base, root) = temp_ai_root("evalonly");
        fs::create_dir_all(root.join("suisho/eval")).expect("作れない");
        fs::write(root.join("suisho/eval/nn.bin"), "").expect("書けない");

        assert!(create(&root, "suisho").is_err(), "既存へ合流している");
        assert!(!root.join("suisho/book").is_dir(), "book を足している");

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn a_blocking_file_is_named_as_such() {
        let (base, root) = temp_ai_root("blocked");
        fs::create_dir_all(root.join("suisho")).expect("作れない");
        fs::write(root.join("suisho/eval"), "").expect("書けない");

        let error = create(&root, "suisho").expect_err("通している");
        assert!(
            matches!(error.code, FsErrorCode::InvalidType),
            "邪魔しているものを名指しできていない: {:?}",
            error.code
        );

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn the_created_path_uses_the_trimmed_name() {
        let (base, root) = temp_ai_root("trimmed");

        let made = create(&root, " suisho ").expect("作れる");

        assert_eq!(PathBuf::from(&made), root.join("suisho"));
        assert!(root.join("suisho/eval").is_dir() && root.join("suisho/book").is_dir());
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn reserved_and_existing_names_carry_their_own_codes() {
        let (base, root) = temp_ai_root("codes");

        let reserved = create(&root, "Engines").expect_err("通している");
        assert!(
            matches!(reserved.code, FsErrorCode::InvalidNameReserved),
            "{:?}",
            reserved.code
        );
        create(&root, "suisho").expect("1つ目を作れない");
        let existing = create(&root, "suisho").expect_err("通している");
        assert!(
            matches!(existing.code, FsErrorCode::AlreadyExists),
            "{:?}",
            existing.code
        );
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn engines_are_not_placed_under_a_missing_ai_root() {
        let (base, root) = temp_ai_root("ensure-missing");
        let gone = root.join("gone");

        assert!(block_on(ensure_engines_dir(gone.to_string_lossy().to_string())).is_err());
        assert!(!gone.exists(), "AI ルートを作り直している");
        let _ = fs::remove_dir_all(&base);
    }
}
