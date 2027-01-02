//! 棋譜を開く、作成する、インポートする、保存する Tauri コマンド。画面から受け取ったパスと名前の検査を隠蔽する。

use std::io::ErrorKind;
use std::path::Path;

use oxshogi::Jkf;
use serde::{Deserialize, Serialize};
use tauri::{command, AppHandle, Runtime};

use crate::kifu::file::{create_new, overwrite, read_text};
use crate::kifu::format::KifuFormat;
use crate::kifu::text::{normalized, to_text, ConversionError};
use crate::workspace::guard::validate_under_root;
use ::fs::error::{FsError, FsErrorCode};
use ::fs::path::{is_kifu_file, validate_new_name, writes_into_kifu_file};

/// 棋譜のファイルの内容を、UTF-8 の文字列で返す。
///
/// # エラー
///
/// `validate_under_root` のエラーに加えて、存在しない場合は `NotFound`、
/// ファイルではない場合は `InvalidType`、棋譜の拡張子ではない場合は `InvalidExtension`、
/// 文字コードを判定できない場合は `KifuParseFailed`、読み取りの処理が異常終了した場合は `Unknown` を返す。
#[command]
pub async fn read_file<R: Runtime>(
    app: AppHandle<R>,
    file_path: String,
) -> Result<String, FsError> {
    tauri::async_runtime::spawn_blocking(move || {
        let check_root = |path: &Path| validate_under_root(&app, path);
        read(check_root, &file_path)
    })
    .await
    .unwrap_or_else(|e| Err(FsError::new(FsErrorCode::Unknown, e.to_string())))
}

fn read(
    check_root: impl Fn(&Path) -> Result<(), FsError>,
    file_path: &str,
) -> Result<String, FsError> {
    let path = Path::new(file_path);
    check_root(path)?;

    let refused = |code, message: &str| Err(FsError::new(code, message).with_path(file_path));
    if !path.exists() {
        return refused(FsErrorCode::NotFound, "file does not exist");
    }
    if !path.is_file() {
        return refused(FsErrorCode::InvalidType, "path is not a file");
    }
    if !is_kifu_file(path) {
        return refused(FsErrorCode::InvalidExtension, "not a kifu file");
    }
    read_text(path)
}

/// `parent_dir` に新しい棋譜を作成して、パスを返す。
///
/// `jkf_data` を正規化してから、`file_name` の拡張子の形式で書き込む。`file_name` の前後の空白は除去する。
///
/// # エラー
///
/// `validate_under_root` と `validate_new_name` のエラーに加えて、
/// `parent_dir` がフォルダではない場合は `NotFound`、棋譜の拡張子ではない場合は `InvalidExtension`、
/// 変換に失敗した場合は `KifuConversionFailed`、同じ名前の項目がある場合は `AlreadyExists` を返す。
#[command]
pub fn create_kifu_file<R: Runtime>(
    app: AppHandle<R>,
    parent_dir: String,
    file_name: String,
    jkf_data: Jkf,
) -> Result<String, FsError> {
    let check_root = |path: &Path| validate_under_root(&app, path);
    create(check_root, &parent_dir, &file_name, &jkf_data)
}

/// `parent_dir` に、インポートした棋譜のファイルを作成して、パスを返す。
///
/// `create_kifu_file` と異なり、`jkf_data` を正規化しない。
///
/// # エラー
///
/// `create_kifu_file` と同じエラーを返す。
#[command]
pub fn import_kifu_file<R: Runtime>(
    app: AppHandle<R>,
    parent_dir: String,
    file_name: String,
    jkf_data: Jkf,
) -> Result<String, FsError> {
    let check_root = |path: &Path| validate_under_root(&app, path);
    import(check_root, &parent_dir, &file_name, &jkf_data)
}

fn create(
    check_root: impl Fn(&Path) -> Result<(), FsError>,
    parent_dir: &str,
    file_name: &str,
    jkf: &Jkf,
) -> Result<String, FsError> {
    create_in(check_root, parent_dir, file_name, |format| {
        to_text(&normalized(jkf)?, format)
    })
}

fn import(
    check_root: impl Fn(&Path) -> Result<(), FsError>,
    parent_dir: &str,
    file_name: &str,
    jkf: &Jkf,
) -> Result<String, FsError> {
    create_in(check_root, parent_dir, file_name, |format| {
        to_text(jkf, format)
    })
}

fn create_in(
    check_root: impl Fn(&Path) -> Result<(), FsError>,
    parent_dir: &str,
    file_name: &str,
    text_in: impl FnOnce(KifuFormat) -> Result<String, ConversionError>,
) -> Result<String, FsError> {
    let parent = Path::new(parent_dir);
    check_root(parent)?;
    if !parent.is_dir() {
        return Err(
            FsError::new(FsErrorCode::NotFound, "parent directory does not exist")
                .with_path(parent_dir),
        );
    }

    let path = parent.join(validate_new_name(file_name)?);
    let shown = path.to_string_lossy().into_owned();
    let Some(format) = KifuFormat::of_path(&path) else {
        return Err(
            FsError::new(FsErrorCode::InvalidExtension, "not a kifu file extension")
                .with_path(shown),
        );
    };
    check_root(&path)?;

    create_new(&path, &text_in(format)?)?;
    Ok(shown)
}

/// `write_kifu_to_file` の引数。
#[derive(Deserialize, ts_rs::TS)]
pub struct WriteKifuRequest {
    #[ts(type = "unknown")]
    pub jkf: Jkf,
    pub file_path: String,
    /// 書き込む形式。`file_path` の拡張子と一致するかどうかを検査しない。
    pub format: KifuFormat,
}

/// `write_kifu_to_file` の結果。
#[derive(Serialize, ts_rs::TS)]
pub struct WriteKifuResponse {
    pub success: bool,
    /// 失敗の理由。日本語の文と、OS のエラーなどの英語の文がある。成功した場合は `None` になる。
    #[ts(optional = nullable)]
    pub error: Option<String>,
}

impl From<Result<(), String>> for WriteKifuResponse {
    fn from(saved: Result<(), String>) -> Self {
        Self {
            success: saved.is_ok(),
            error: saved.err(),
        }
    }
}

// TODO(#1091): 保存の失敗を `FsError` で返す。現在は、OS のエラーの英語の文を、そのまま画面に渡している。
/// 棋譜を `format` の形式に変換して、`file_path` のファイルを置き換える。棋譜を正規化しない。
///
/// `file_path` が棋譜の拡張子ではない場合と、ワークスペースの外である場合は、書き込まないで失敗を返す。
/// シンボリックリンクの場合は、リンク先も棋譜の拡張子である必要がある。ワークスペースが未設定の場合は、
/// 範囲を検査しない。読み取り専用のファイルは置き換えない。どの失敗でも、既存のファイルは変更しない。
#[command]
pub async fn write_kifu_to_file<R: Runtime>(
    app: AppHandle<R>,
    request: WriteKifuRequest,
) -> WriteKifuResponse {
    let check_root = |path: &Path| validate_under_root(&app, path);
    save(check_root, &request).into()
}

const NOT_WRITABLE: &str =
    "棋譜のファイルに書き込めません。ファイルが読み取り専用かどうかと、書き込みの権限を確認してください";

fn save(
    check_root: impl Fn(&Path) -> Result<(), FsError>,
    request: &WriteKifuRequest,
) -> Result<(), String> {
    let path = Path::new(&request.file_path);
    if !writes_into_kifu_file(path) {
        return Err("棋譜ファイルではありません".to_owned());
    }
    check_root(path).map_err(|e| e.message)?;
    let text = to_text(&request.jkf, request.format).map_err(|e| e.to_string())?;
    overwrite(path, &text).map_err(|e| match e.kind() {
        ErrorKind::PermissionDenied => NOT_WRITABLE.to_owned(),
        _ => e.to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::kifu::text::reading::read_back;
    use oxshogi::JkfColor as Color;
    use std::cell::RefCell;
    use std::fs;
    use test_support::dir::temp_dir;

    fn anywhere(_: &Path) -> Result<(), FsError> {
        Ok(())
    }

    fn outside(path: &Path) -> Result<(), FsError> {
        Err(FsError::new(FsErrorCode::InvalidPath, "outside").with_path(path.to_string_lossy()))
    }

    fn request(path: &Path, jkf: &Jkf, format: &str) -> WriteKifuRequest {
        serde_json::from_value(serde_json::json!({
            "jkf": jkf,
            "file_path": path,
            "format": format,
        }))
        .expect("保存の要求として読めない")
    }

    fn saved(dir: &Path, jkf: &Jkf, format: &str) -> String {
        let path = dir.join(format!("saved.{format}"));
        save(anywhere, &request(&path, jkf, format))
            .unwrap_or_else(|e| panic!("{format} で保存できない: {e}"));
        fs::read_to_string(&path).expect("読み取り")
    }

    fn created(dir: &Path, jkf: &Jkf, ext: &str) -> String {
        let path = create(
            anywhere,
            &dir.to_string_lossy(),
            &format!("created.{ext}"),
            jkf,
        )
        .unwrap_or_else(|e| panic!("{ext} で作成できない: {e:?}"));
        fs::read_to_string(path).expect("読み取り")
    }

    fn imported(dir: &Path, jkf: &Jkf, ext: &str) -> String {
        let path = import(
            anywhere,
            &dir.to_string_lossy(),
            &format!("imported.{ext}"),
            jkf,
        )
        .unwrap_or_else(|e| panic!("{ext} でインポートできない: {e:?}"));
        fs::read_to_string(path).expect("読み取り")
    }

    fn hirate() -> Jkf {
        serde_json::from_value(serde_json::json!({ "header": {}, "moves": [{}] })).expect("JKF")
    }

    fn unwritable() -> Jkf {
        serde_json::from_value(serde_json::json!({
            "header": {}, "initial": { "preset": "OTHER" }, "moves": [{}]
        }))
        .expect("JKF")
    }

    #[test]
    fn the_write_response_carries_only_the_outcome() {
        let json = |saved: Result<(), String>| {
            serde_json::to_value(WriteKifuResponse::from(saved)).expect("JSON にできる")
        };
        assert_eq!(
            json(Ok(())),
            serde_json::json!({ "success": true, "error": null })
        );
        assert_eq!(
            json(Err("x".into())),
            serde_json::json!({ "success": false, "error": "x" })
        );
    }

    #[test]
    fn a_refused_read_says_why_and_never_probes_outside_the_workspace() {
        let dir = temp_dir("read-refused");
        let kifu = dir.join("a.kif");
        let text = dir.join("a.txt");
        fs::write(&kifu, "本文").expect("書けること");
        fs::write(&text, "本文").expect("書けること");
        let missing = dir.join("missing.kif");
        let read_at = |check: fn(&Path) -> Result<(), FsError>, path: &Path| {
            read(check, &path.to_string_lossy()).map_err(|e| e.code)
        };

        assert_eq!(read_at(anywhere, &kifu).expect("読めること"), "本文");
        for (check, path, expected) in [
            (anywhere as fn(&Path) -> _, &missing, FsErrorCode::NotFound),
            (anywhere, &dir, FsErrorCode::InvalidType),
            (anywhere, &text, FsErrorCode::InvalidExtension),
            (outside, &kifu, FsErrorCode::InvalidPath),
            (outside, &missing, FsErrorCode::InvalidPath),
        ] {
            let code = read_at(check, path).expect_err("読めてしまった");
            assert_eq!(
                format!("{code:?}"),
                format!("{expected:?}"),
                "{}",
                path.display()
            );
        }

        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_read_only_kifu_is_not_replaced() {
        let dir = temp_dir("save-read-only");
        let path = dir.join("a.kif");
        fs::write(&path, "keep").expect("書けること");
        let mut permissions = fs::metadata(&path).expect("読めること").permissions();
        permissions.set_readonly(true);
        fs::set_permissions(&path, permissions.clone()).expect("変更できること");

        let refused = save(anywhere, &request(&path, &hirate(), "kif"));

        assert_eq!(refused, Err(NOT_WRITABLE.to_owned()));
        assert_eq!(fs::read_to_string(&path).expect("読めること"), "keep");
        assert_eq!(
            fs::metadata(&path).expect("読めること").permissions(),
            permissions
        );
        assert!(!dir.join("a.kif.tmp").exists());
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_kifu_is_not_created_outside_the_workspace() {
        let dir = temp_dir("create-outside");
        for parent in [dir.clone(), dir.join("missing")] {
            let err = create(outside, &parent.to_string_lossy(), "a.kif", &hirate())
                .expect_err("ワークスペースの外に作成した");
            assert!(
                matches!(err.code, FsErrorCode::InvalidPath),
                "フォルダの有無が、範囲の検査より先に画面に渡る: {err:?}"
            );
        }
        assert!(!dir.join("a.kif").exists());
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn both_the_folder_and_the_new_path_are_checked() {
        let dir = temp_dir("create-checks");
        let checked = RefCell::new(Vec::new());
        create(
            |path| {
                checked.borrow_mut().push(path.to_path_buf());
                Ok(())
            },
            &dir.to_string_lossy(),
            " a.kif ",
            &hirate(),
        )
        .expect("作成できること");
        assert_eq!(*checked.borrow(), [dir.clone(), dir.join("a.kif")]);
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_refused_creation_says_why_and_leaves_no_file() {
        let dir = temp_dir("create-refused");
        fs::write(dir.join("exists.kif"), "keep").expect("書けること");
        let code_of = |parent: &Path, name: &str, jkf: &Jkf| {
            let err = import(anywhere, &parent.to_string_lossy(), name, jkf).expect_err("作成した");
            serde_json::to_value(err.code).expect("種類の名前")
        };
        let (good, bad) = (hirate(), unwritable());

        assert_eq!(code_of(&dir.join("none"), "a.kif", &good), "not_found");
        assert_eq!(
            code_of(&dir.join("exists.kif"), "a.kif", &good),
            "not_found"
        );
        assert_eq!(code_of(&dir, "  ", &good), "invalid_name_empty");
        assert_eq!(code_of(&dir, "a.xxx", &good), "invalid_extension");
        assert_eq!(code_of(&dir, "a.kif", &bad), "kifu_conversion_failed");
        assert_eq!(code_of(&dir, "exists.kif", &good), "already_exists");

        let left: Vec<_> = fs::read_dir(&dir)
            .expect("一覧を読めること")
            .map(|entry| entry.expect("項目を読めること").file_name())
            .collect();
        assert_eq!(left, ["exists.kif"]);
        assert_eq!(
            fs::read_to_string(dir.join("exists.kif")).expect("読めること"),
            "keep"
        );
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_failed_save_says_why_and_keeps_the_file() {
        let dir = temp_dir("save-refused");
        let kifu = dir.join("a.kif");
        fs::write(&kifu, "keep").expect("書けること");
        fs::write(dir.join("a.txt"), "keep").expect("書けること");
        fs::create_dir(dir.join("folder.kif")).expect("フォルダを置けない");
        let good = hirate();

        assert_eq!(
            save(anywhere, &request(&dir.join("a.txt"), &good, "kif")),
            Err("棋譜ファイルではありません".to_owned())
        );
        assert_eq!(
            save(outside, &request(&kifu, &good, "kif")),
            Err("outside".to_owned())
        );
        assert_eq!(
            save(anywhere, &request(&kifu, &unwritable(), "kif")),
            Err("initial: preset OTHER has no board".to_owned())
        );
        save(anywhere, &request(&dir.join("folder.kif"), &good, "kif"))
            .expect_err("書けなかったのに Ok");

        for name in ["a.kif", "a.txt"] {
            assert_eq!(
                fs::read_to_string(dir.join(name)).expect("読めること"),
                "keep",
                "{name}"
            );
        }
        fs::remove_dir_all(&dir).ok();
    }

    const GOTE_START_KIF: &str = "\
後手の持駒：なし
  ９ ８ ７ ６ ５ ４ ３ ２ １
+---------------------------+
| ・ ・ ・ ・ ・ ・ ・ ・v玉|一
| ・ ・ ・ ・ ・ ・ ・ ・ ・|二
| ・ ・ ・ ・v歩 ・ ・ ・ ・|三
| ・ ・ ・ ・ 歩 ・ ・ ・ ・|四
| ・ ・ ・ ・ ・ ・ ・ ・ ・|五
| ・ ・ ・ ・ ・ ・ ・ ・ ・|六
| ・ ・ ・ ・ ・ ・ ・ ・ ・|七
| ・ ・ ・ ・ ・ ・ ・ ・ ・|八
| 玉 ・ ・ ・ ・ ・ ・ ・ ・|九
+---------------------------+
先手の持駒：なし
後手番
手数----指手---------消費時間--
   1 ５四歩(53)   ( 0:01/00:00:01)
";

    const PROMOTION_KIF: &str = "\
手合割：平手
手数----指手---------消費時間--
   1 ７六歩(77)   ( 0:01/00:00:01)
   2 ３四歩(33)   ( 0:01/00:00:02)
   3 ２二角成(88)   ( 0:01/00:00:03)
   4 同　銀(31)   ( 0:01/00:00:04)
";

    fn initial_color(jkf: &Jkf) -> Option<Color> {
        jkf.initial.as_ref()?.data.as_ref().map(|d| d.color)
    }

    #[test]
    fn only_creation_normalizes_and_the_json_shows_it() {
        let dir = temp_dir("write");

        let source = read_back(GOTE_START_KIF, "kif").expect("後手番の KIF が読めること");
        let mut stripped = source.clone();
        let mut dropped = 0;
        for mf in stripped.moves.iter_mut().skip(1) {
            if let Some(mv) = &mut mf.recorded_move {
                dropped += usize::from(mv.capture.is_some());
                mv.same = None;
                mv.promote = None;
                mv.capture = None;
                mv.relative = None;
            }
        }
        assert!(dropped > 0, "落とす欄が1つも埋まっていない");

        let on_disk = saved(&dir, &stripped, "jkf");
        assert!(
            on_disk.contains("\"moves\""),
            "JSON に中身が無い:\n{on_disk}"
        );
        assert!(
            !on_disk.contains("capture"),
            "書き込み経路が正規化している:\n{on_disk}"
        );

        assert!(
            !imported(&dir, &stripped, "jkf").contains("capture"),
            "インポートが正規化している"
        );

        let created = created(&dir, &stripped, "jkf");
        assert!(
            created.contains("capture"),
            "正規化する側が埋め直していない:\n{created}"
        );

        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_dropped_promotion_changes_the_move_that_is_written() {
        let dir = temp_dir("dropped-promotion");

        let source = read_back(PROMOTION_KIF, "kif").expect("成る手のある KIF が読めること");
        let promoted = source
            .moves
            .iter()
            .filter(|mf| {
                mf.recorded_move
                    .as_ref()
                    .is_some_and(|mv| mv.promote == Some(true))
            })
            .count();
        assert!(promoted > 0, "成る手が題材に入っていない");

        let mut stripped = source.clone();
        for mf in stripped.moves.iter_mut().skip(1) {
            if let Some(mv) = &mut mf.recorded_move {
                mv.promote = None;
            }
        }

        let kept = saved(&dir, &source, "kif");
        assert!(kept.contains('成'), "元の棋譜に成が無い:\n{kept}");

        let dropped = saved(&dir, &stripped, "kif");
        assert!(
            !dropped.contains('成'),
            "promote を落としても成が残った。書き出しが局面から作り直すようになったので、\
             このテストと doc の表を見直すこと:\n{dropped}"
        );

        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn what_the_write_path_puts_on_disk_can_be_read_back() {
        let dir = temp_dir("write-roundtrip");
        let source = read_back(GOTE_START_KIF, "kif").expect("後手番の KIF が読めること");
        let moves = source.moves.len();

        for ext in ["kif", "ki2", "csa", "jkf"] {
            let written = saved(&dir, &source, ext);
            let back = read_back(&written, ext).unwrap_or_else(|e| panic!("{ext} の読み戻し: {e}"));
            assert_eq!(initial_color(&back), Some(Color::White), "{ext} の手番");
            assert_eq!(back.moves.len(), moves, "{ext} の指し手が落ちた");
        }

        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn every_csa_path_writes_comments_the_viewer_reads() {
        let mut source = read_back("V2.2\nPI\n+\n+7776FU\n", "csa").expect("CSA が読めること");
        source.moves[0].comments = Some(vec!["初期局面".to_owned()]);
        source.moves[1].comments = Some(vec![
            "* 30 -3334FU".to_owned(),
            "1行目\n\n2行目\r3行目".to_owned(),
        ]);
        let expected = [
            "'*初期局面",
            "'** 30 -3334FU",
            "'*1行目",
            "'*2行目",
            "'*3行目",
        ];
        let comment_lines = |content: &str| -> Vec<String> {
            content
                .lines()
                .filter(|l| l.starts_with('\''))
                .map(str::to_owned)
                .collect()
        };

        let dir = temp_dir("csa-comments");
        for (path, written) in [
            ("保存", saved(&dir, &source, "csa")),
            ("作成", created(&dir, &source, "csa")),
            ("インポート", imported(&dir, &source, "csa")),
        ] {
            assert_eq!(comment_lines(&written), expected, "{path}");
        }

        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn every_special_move_a_game_ends_with_survives_a_round_trip() {
        let dir = temp_dir("special-round-trip");
        const SPECIALS: [&str; 7] = [
            "TORYO",
            "TIME_UP",
            "TSUMI",
            "SENNICHITE",
            "JISHOGI",
            "KACHI",
            "CHUDAN",
        ];
        const FIRST_MOVE: &str =
            r#"{"move":{"from":{"x":7,"y":7},"to":{"x":7,"y":6},"piece":"FU","color":0}},"#;

        for special in SPECIALS {
            for before in [FIRST_MOVE, ""] {
                let text = format!(
                    r#"{{"header":{{}},"moves":[{{}},{before}{{"special":"{special}"}}]}}"#
                );
                let source =
                    read_back(&text, "jkf").unwrap_or_else(|e| panic!("{special} の JKF: {e}"));
                let expected = source.moves.last().and_then(|mf| mf.special.clone());
                assert!(expected.is_some(), "{special} が特殊な手として読めない");

                for ext in ["kif", "csa", "jkf"] {
                    let written = saved(&dir, &source, ext);
                    let back = read_back(&written, ext).unwrap_or_else(|e| {
                        panic!("{special} の {ext} の読み戻し: {e}\n{written}")
                    });

                    assert_eq!(
                        back.moves.len(),
                        source.moves.len(),
                        "{special} の {ext} で手の数が変わった\n{written}"
                    );
                    assert_eq!(
                        back.moves.last().and_then(|mf| mf.special.clone()),
                        expected,
                        "{special} の {ext} で最後の手が変わった\n{written}"
                    );
                }
            }
        }

        fs::remove_dir_all(&dir).ok();
    }

    fn comparable(format: &str, content: &str) -> (Vec<String>, Vec<String>, serde_json::Value) {
        if format == "jkf" {
            let value = serde_json::from_str(content).expect("書いた jkf が JSON でない");
            return (Vec::new(), Vec::new(), value);
        }
        let lines: Vec<String> = content.lines().map(str::to_owned).collect();
        let split = if format == "csa" {
            0
        } else {
            lines.iter().take_while(|line| line.contains('：')).count()
        };
        let mut header = lines[..split].to_vec();
        header.sort_unstable();
        (header, lines[split..].to_vec(), serde_json::Value::Null)
    }

    #[test]
    fn saved_files_match_the_shared_round_trip() {
        let path =
            Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/kifu_save_round_trip.json");
        let fixture: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(&path).expect("fixture が読めない"))
                .expect("fixture が JSON でない");
        let dir = temp_dir("save-round-trip");

        let opened = fixture["opened"].as_object().expect("opened が無い");
        let edits = fixture["edits"].as_object().expect("edits が無い");
        let cases = opened
            .iter()
            .map(|(format, case)| (format!("opened.{format}"), format.as_str(), case))
            .chain(
                edits
                    .iter()
                    .map(|(name, case)| (format!("edits.{name}"), "kif", case)),
            );

        let mut seen = 0;
        for (label, format, case) in cases {
            let jkf: Jkf = serde_json::from_value(case["jkf"].clone()).expect("jkf が読めない");
            let written = saved(&dir, &jkf, format);
            let expected: Vec<&str> = case["saved"]
                .as_array()
                .expect("saved が配列でない")
                .iter()
                .map(|line| line.as_str().expect("行が文字列でない"))
                .collect();
            assert_eq!(
                comparable(format, &written),
                comparable(format, &expected.join("\n")),
                "{label}: 保存した本文が fixture の saved と違う。saved を作り直したら、\
                 `npm run test` で kifuSaveRoundTrip.check.test.ts が通る（画面が同じ JKF に読み戻す）ことを確認する\n{written}"
            );
            seen += 1;
        }
        assert_eq!(seen, 4 + edits.len(), "opened は4形式を並べる");

        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn added_samples_match_the_shared_round_trip() {
        let path =
            Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/kifu_save_round_trip.json");
        let fixture: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(&path).expect("fixture が読めない"))
                .expect("fixture が JSON でない");
        let samples = fixture["samples"].as_object().expect("samples が無い");
        let dir = temp_dir("save-round-trip-samples");

        for (name, case) in samples {
            let format = case["format"].as_str().expect("format が無い");
            let jkf: Jkf = serde_json::from_value(case["jkf"].clone()).expect("jkf が読めない");
            let written = saved(&dir, &jkf, format);
            let expected: Vec<&str> = case["saved"]
                .as_array()
                .expect("saved が配列でない")
                .iter()
                .map(|line| line.as_str().expect("行が文字列でない"))
                .collect();
            assert_eq!(
                comparable(format, &written),
                comparable(format, &expected.join("\n")),
                "{name}: 保存した本文が fixture の saved と違う\n{written}"
            );
        }
        assert_eq!(samples.len(), 7, "題材の数が変わった");

        fs::remove_dir_all(&dir).ok();
    }
}
