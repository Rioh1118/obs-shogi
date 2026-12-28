//! 選択した評価関数、定跡、利用者の値から、送る `setoption` を決定する純粋関数。エンジンごとのオプションの
//! 名前の違いを隠蔽する。ディスクとプロセスは操作しない。

use std::collections::{HashMap, HashSet};
use std::path::Path;

use crate::engine::types::{
    BookChoice, BookPathSupport, EngineOption, EngineOptionType, SetOptionValue, StartWarning,
};

/// 選択した評価関数のパス。ファイルとフォルダの区別は、呼び出し側がディスクで確認する
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum EvalTarget {
    File(String),
    Dir(String),
}

/// `bind` の入力
#[derive(Debug, Clone, Default)]
pub struct BindingInput {
    /// 利用者の値
    pub values: Vec<SetOptionValue>,
    pub eval: Option<EvalTarget>,
    pub book: Option<BookChoice>,
    /// 呼び出し側が値を固定するオプション。エンジンが定義している名前だけを送る
    pub fixed: Vec<SetOptionValue>,
    pub book_path_support: BookPathSupport,
}

/// 送る `setoption` と、警告
#[derive(Debug, Clone, Default)]
pub struct Bound {
    /// 送る順序で並べた値
    pub options: Vec<SetOptionValue>,
    pub warnings: Vec<StartWarning>,
    /// 送った後に、`book_load_warning` で確認する定跡
    pub book_path_sent: Option<SentBookPath>,
}

/// 読み込めたかどうかを確認する定跡
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SentBookPath {
    /// エンジンが出力する行に含まれるパス。`.ybb` の定跡では、送った名前の拡張子を `.ybb` に変更したパスである
    pub path: String,
    /// 定跡を読み込んだことを出力するエンジンであるかどうか。偽の場合は、読み込めなかったことを出力した場合だけ
    /// 警告を返す
    pub expect_read_line: bool,
}

enum EvalShape {
    File,
    Dir,
}

fn eval_option(declared: &[EngineOption]) -> Option<(&str, EvalShape)> {
    let is_dnn_model = |name: &str| {
        name.strip_prefix("DNN_Model")
            .is_some_and(|rest| rest.chars().all(|c| c.is_ascii_digit()))
    };
    if let Some(o) = declared.iter().find(|o| is_dnn_model(&o.name)) {
        return Some((&o.name, EvalShape::File));
    }
    for (name, shape) in [
        ("EvalFile", EvalShape::File),
        ("EvalDir", EvalShape::Dir),
        ("Eval_Dir", EvalShape::Dir),
    ] {
        if let Some(o) = declared.iter().find(|o| o.name == name) {
            return Some((&o.name, shape));
        }
    }
    None
}

fn parent_of(path: &str) -> String {
    Path::new(path)
        .parent()
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_default()
}

fn file_name_of(path: &str) -> String {
    Path::new(path)
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default()
}

fn set(name: &str, value: impl Into<String>) -> SetOptionValue {
    SetOptionValue {
        name: name.to_string(),
        value: value.into(),
    }
}

fn bind_eval(
    declared: &[EngineOption],
    eval: Option<&EvalTarget>,
    out: &mut Vec<SetOptionValue>,
    warnings: &mut Vec<StartWarning>,
) {
    let Some(eval) = eval else {
        if let Some((name, _)) = eval_option(declared) {
            warnings.push(StartWarning::EvalNotChosen {
                name: name.to_string(),
            });
        }
        return;
    };
    match (eval_option(declared), eval) {
        (None, _) => warnings.push(StartWarning::EvalNotSupported),
        (Some((name, EvalShape::File)), EvalTarget::File(path)) => out.push(set(name, path)),
        (Some((name, EvalShape::File)), EvalTarget::Dir(_)) => {
            warnings.push(StartWarning::EvalNeedsFile {
                name: name.to_string(),
            })
        }
        (Some((name, EvalShape::Dir)), EvalTarget::File(path)) => {
            out.push(set(name, parent_of(path)))
        }
        (Some((name, EvalShape::Dir)), EvalTarget::Dir(path)) => out.push(set(name, path)),
    }
}

const BOOK_FILE_NAMES: [&str; 2] = ["BookFile", "Book_File"];

const BOOK_DIR_NAME: &str = "BookDir";

const OWN_BOOK_NAMES: [&str; 2] = ["USI_OwnBook", "OwnBook"];

// やねうら王の `IgnoreBookPly` が `false` の場合は、局面の手数も一致する定跡の行だけを使用する。手数が 0 の
// 定跡は、使用されない。
const SENT_WITH_BOOK: [(&str, &str); 1] = [("IgnoreBookPly", "true")];

/// 定跡を送る場合に、利用者が値を指定していなければ送る値を返す。
pub fn sent_with_book(name: &str) -> Option<&'static str> {
    SENT_WITH_BOOK
        .into_iter()
        .find(|(sent, _)| *sent == name)
        .map(|(_, value)| value)
}

fn book_file_option(declared: &[EngineOption]) -> Option<&EngineOption> {
    BOOK_FILE_NAMES
        .into_iter()
        .find_map(|name| declared.iter().find(|o| o.name == name))
}

fn is_ybb(file: &str) -> bool {
    Path::new(file)
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("ybb"))
}

// やねうら王の `BookFile` の選択肢に、`.ybb` の名前はない。`BookDir` に `.db` のファイルがない場合に、同じ名前の
// `.ybb` のファイルを読み込む。
fn name_to_look_up(file: &str) -> String {
    if is_ybb(file) {
        Path::new(file)
            .with_extension("db")
            .to_string_lossy()
            .into_owned()
    } else {
        file.to_string()
    }
}

fn declares_book_dir(declared: &[EngineOption]) -> bool {
    declared.iter().any(|o| o.name == BOOK_DIR_NAME)
}

fn own_book_option(declared: &[EngineOption]) -> Option<&str> {
    OWN_BOOK_NAMES
        .into_iter()
        .find(|name| declared.iter().any(|o| o.name == *name))
}

fn switch_book_off(
    declared: &[EngineOption],
    book_file: Option<&EngineOption>,
    out: &mut Vec<SetOptionValue>,
    warnings: &mut Vec<StartWarning>,
) {
    let mut switched = false;
    if let Some(name) = own_book_option(declared) {
        out.push(set(name, "false"));
        switched = true;
    }
    if let Some(o) = book_file {
        if let EngineOptionType::Combo { vars, .. } = &o.option_type {
            if let Some(no_book) = vars.iter().find(|v| *v == "no_book") {
                out.push(set(&o.name, no_book.clone()));
                switched = true;
            }
        }
    }
    if !switched && book_file.is_some() {
        warnings.push(StartWarning::BookCannotBeDisabled);
    }
}

fn bind_book(
    declared: &[EngineOption],
    book: Option<&BookChoice>,
    book_path_support: BookPathSupport,
    user_values: &[SetOptionValue],
    out: &mut Vec<SetOptionValue>,
    warnings: &mut Vec<StartWarning>,
) -> Option<SentBookPath> {
    let book_file = book_file_option(declared);

    let Some(book) = book.filter(|b| b.use_in_analysis) else {
        switch_book_off(declared, book_file, out, warnings);
        return None;
    };
    let mut path_sent = None;

    let has_book_dir = declares_book_dir(declared);
    let sent = match book_file.map(|o| (o.name.as_str(), &o.option_type)) {
        Some((name, EngineOptionType::Combo { vars, .. })) if has_book_dir => {
            let file = file_name_of(&book.path);
            let wanted = name_to_look_up(&file);
            let var = vars
                .iter()
                .find(|v| **v == wanted)
                .or_else(|| vars.iter().find(|v| v.eq_ignore_ascii_case(&wanted)));
            match var {
                Some(var) => {
                    out.push(set(BOOK_DIR_NAME, parent_of(&book.path)));
                    out.push(set(name, var.clone()));
                    if is_ybb(&file) {
                        path_sent = Some(SentBookPath {
                            path: Path::new(&parent_of(&book.path))
                                .join(Path::new(var).with_extension("ybb"))
                                .to_string_lossy()
                                .into_owned(),
                            expect_read_line: true,
                        });
                    }
                    true
                }
                None if is_ybb(&file) => {
                    warnings.push(StartWarning::BookNameNotInVars { file });
                    false
                }
                None if book_path_support == BookPathSupport::Accepts => {
                    out.push(set(BOOK_DIR_NAME, parent_of(&book.path)));
                    out.push(set(name, book.path.clone()));
                    path_sent = Some(SentBookPath {
                        path: book.path.clone(),
                        expect_read_line: true,
                    });
                    true
                }
                None if book_path_support == BookPathSupport::NoAnswer => {
                    warnings.push(StartWarning::BookPathCheckTimedOut { file });
                    false
                }
                None => {
                    warnings.push(StartWarning::BookNameNotInVars { file });
                    false
                }
            }
        }
        Some((name, EngineOptionType::String { .. } | EngineOptionType::Filename { .. })) => {
            out.push(set(name, book.path.clone()));
            path_sent = Some(SentBookPath {
                path: book.path.clone(),
                expect_read_line: false,
            });
            true
        }
        _ => {
            warnings.push(StartWarning::BookNotSupported);
            false
        }
    };
    if sent {
        if let Some(name) = own_book_option(declared) {
            out.push(set(name, "true"));
        }
        for (name, value) in SENT_WITH_BOOK {
            let user_chose = user_values.iter().any(|v| v.name == name);
            if !user_chose && declared.iter().any(|o| o.name == name) {
                out.push(set(name, value));
            }
        }
    } else {
        switch_book_off(declared, book_file, out, warnings);
    }
    path_sent
}

/// 送った定跡を読み込めたかどうかを、`readyok` までにエンジンが返した `info string` の文から判定して、警告を
/// 返す。
pub fn book_load_warning(lines: &[String], sent: &SentBookPath) -> Option<StartWarning> {
    let file = file_name_of(&sent.path);
    let mentions = |line: &String, what: &str, path: &str| {
        line.to_ascii_lowercase().contains(what) && line.contains(path)
    };
    let sent_as = name_to_look_up(&sent.path);
    // やねうら王は、定跡を読み込めない場合も `readyok` を返す。`.ybb` を読み込めない V9.00 は、送った `.db` の
    // パスを出力する。
    if lines.iter().any(|l| {
        mentions(l, "can't read file", &sent.path) || mentions(l, "can't read file", &sent_as)
    }) {
        return Some(StartWarning::BookNotLoaded { file });
    }
    if sent.expect_read_line
        && !lines
            .iter()
            .any(|l| mentions(l, "read book file", &sent.path))
    {
        return Some(StartWarning::BookLoadUnconfirmed { file });
    }
    None
}

/// アプリが値を決定するオプションの名前を、`declared` の順序で返す。評価関数と定跡を選択していない場合も、その
/// オプションの名前を含む。
pub fn reserved_names(declared: &[EngineOption], fixed: &[SetOptionValue]) -> Vec<String> {
    let eval = eval_option(declared).map(|(name, _)| name);
    declared
        .iter()
        .map(|o| o.name.as_str())
        .filter(|name| {
            Some(*name) == eval
                || BOOK_FILE_NAMES.contains(name)
                || *name == BOOK_DIR_NAME
                || OWN_BOOK_NAMES.contains(name)
                || fixed.iter().any(|f| f.name == *name)
        })
        .map(str::to_string)
        .collect()
}

/// 定跡のパスを受け付けるかどうかを確認する必要がある場合に、確認するオプションの名前を返す。確認は、
/// 呼び出し側が `setup::check_book_path_support` で実行する。
pub fn book_path_check_name(
    declared: &[EngineOption],
    book: Option<&BookChoice>,
) -> Option<String> {
    let book = book.filter(|b| b.use_in_analysis)?;
    if !declares_book_dir(declared) {
        return None;
    }
    let option = book_file_option(declared)?;
    let EngineOptionType::Combo { vars, .. } = &option.option_type else {
        return None;
    };
    let file = file_name_of(&book.path);
    if is_ybb(&file) || vars.iter().any(|v| v.eq_ignore_ascii_case(&file)) {
        return None;
    }
    Some(option.name.clone())
}

fn user_value(
    option: &EngineOption,
    value: &str,
    warnings: &mut Vec<StartWarning>,
) -> Option<String> {
    let name = &option.name;
    let invalid = |warnings: &mut Vec<StartWarning>| {
        warnings.push(StartWarning::InvalidType {
            name: name.clone(),
            value: value.to_string(),
        });
        None
    };
    match &option.option_type {
        EngineOptionType::Check { .. } => match value.to_ascii_lowercase().as_str() {
            v @ ("true" | "false") => Some(v.to_string()),
            _ => invalid(warnings),
        },
        EngineOptionType::Spin { min, max, .. } => {
            let Ok(parsed) = value.trim().parse::<i64>() else {
                return invalid(warnings);
            };
            let lo = min.map_or(i64::MIN, i64::from);
            let hi = max.map_or(i64::MAX, i64::from);
            let clamped = parsed.clamp(lo.min(hi), hi.max(lo));
            if clamped != parsed {
                warnings.push(StartWarning::Clamped {
                    name: name.clone(),
                    value: clamped.to_string(),
                });
            }
            Some(clamped.to_string())
        }
        EngineOptionType::Combo { vars, .. } => {
            if vars.iter().any(|v| v == value) {
                Some(value.to_string())
            } else {
                warnings.push(StartWarning::NotInVars {
                    name: name.clone(),
                    value: value.to_string(),
                });
                None
            }
        }
        EngineOptionType::Button { .. } => None,
        EngineOptionType::String { .. } | EngineOptionType::Filename { .. } => {
            Some(value.to_string())
        }
    }
}

/// 送る値を決定する。`declared` は、起動したエンジンが返した定義である。
///
/// 順序は、利用者の値（`declared` の順序）、評価関数、定跡、固定する値である。送れない値は、エラーにしないで、
/// `Bound` の `warnings` に加える。`button` の値は、警告に加えないで、送らない。
pub fn bind(declared: &[EngineOption], input: &BindingInput) -> Bound {
    let mut warnings = Vec::new();
    let mut bound = Vec::new();
    bind_eval(declared, input.eval.as_ref(), &mut bound, &mut warnings);
    let book_path_sent = bind_book(
        declared,
        input.book.as_ref(),
        input.book_path_support,
        &input.values,
        &mut bound,
        &mut warnings,
    );
    for fixed in &input.fixed {
        if declared.iter().any(|o| o.name == fixed.name) {
            bound.push(fixed.clone());
        }
    }

    let reserved = reserved_names(declared, &input.fixed);
    let taken: HashSet<&str> = reserved.iter().map(String::as_str).collect();
    let values: HashMap<&str, &str> = input
        .values
        .iter()
        .map(|v| (v.name.as_str(), v.value.as_str()))
        .collect();

    let mut options = Vec::new();
    for option in declared {
        let Some(value) = values.get(option.name.as_str()) else {
            continue;
        };
        if taken.contains(option.name.as_str()) {
            warnings.push(StartWarning::OverriddenByBinding {
                name: option.name.clone(),
            });
            continue;
        }
        if let Some(value) = user_value(option, value, &mut warnings) {
            options.push(set(&option.name, value));
        }
    }
    let declared_names: HashSet<&str> = declared.iter().map(|o| o.name.as_str()).collect();
    for value in &input.values {
        if !declared_names.contains(value.name.as_str()) {
            warnings.push(StartWarning::NotDeclared {
                name: value.name.clone(),
            });
        }
    }

    options.extend(bound);
    Bound {
        options,
        warnings,
        book_path_sent,
    }
}

/// 値が異なる場合に、プロセスを共有しないで起動し直すオプションであるかどうかを返す。評価関数と定跡のオプション、
/// `string` と `filename` のオプション、既定値がないオプション（`button` を除く）が該当する。
pub fn is_heavy(option: &EngineOption) -> bool {
    let loads = eval_option(std::slice::from_ref(option)).is_some()
        || BOOK_FILE_NAMES.contains(&option.name.as_str())
        || option.name == BOOK_DIR_NAME
        || OWN_BOOK_NAMES.contains(&option.name.as_str());
    let path_like = matches!(
        option.option_type,
        EngineOptionType::String { .. } | EngineOptionType::Filename { .. }
    );
    let unresettable = option.default_value.is_none()
        && !matches!(option.option_type, EngineOptionType::Button { .. });
    loads || path_like || unresettable
}

/// `options` のうち、`is_heavy` が真を返すオプションの値を、名前の順に並べて返す。
pub fn heavy_values(declared: &[EngineOption], options: &[SetOptionValue]) -> Vec<SetOptionValue> {
    let mut heavy: Vec<SetOptionValue> = options
        .iter()
        .filter(|v| declared.iter().any(|o| o.name == v.name && is_heavy(o)))
        .cloned()
        .collect();
    heavy.sort_by(|a, b| a.name.cmp(&b.name).then_with(|| a.value.cmp(&b.value)));
    heavy
}

/// `sent` を送ったプロセスを、起動した直後に `next` を送った場合と同じ状態にする値を返す。
///
/// `sent` にあって `next` にない名前を既定値で送り、その後に `next` を順に送る。既定値がないオプションは変更
/// できないので、呼び出し側が、先に `heavy_values` を比較する。
pub fn resend(
    declared: &[EngineOption],
    sent: &[SetOptionValue],
    next: &[SetOptionValue],
) -> Vec<SetOptionValue> {
    let dropped: HashSet<&str> = sent
        .iter()
        .map(|v| v.name.as_str())
        .filter(|name| !next.iter().any(|v| v.name == *name))
        .collect();
    let mut options: Vec<SetOptionValue> = declared
        .iter()
        .filter(|o| dropped.contains(o.name.as_str()))
        .filter_map(|o| {
            o.default_value
                .as_ref()
                .map(|value| set(&o.name, value.clone()))
        })
        .collect();
    options.extend_from_slice(next);
    options
}

#[cfg(test)]
mod tests {
    use super::*;
    use oxshogi_usi::OptionDefinition;

    const V830: &str = include_str!("../../tests/fixtures/usi/yaneuraou-v830.usi.txt");
    const V900: &str = include_str!("../../tests/fixtures/usi/yaneuraou-v900.usi.txt");
    const ZERMELO: &str = include_str!("../../tests/fixtures/usi/zermelo.usi.txt");

    fn declared(text: &str) -> Vec<EngineOption> {
        text.lines()
            .filter_map(|line| line.parse::<OptionDefinition>().ok())
            .map(EngineOption::from)
            .collect()
    }

    fn one(line: &str) -> EngineOption {
        EngineOption::from(line.parse::<OptionDefinition>().expect("option 行"))
    }

    fn value(name: &str, value: &str) -> SetOptionValue {
        set(name, value)
    }

    fn sent(bound: &Bound) -> Vec<(String, String)> {
        bound
            .options
            .iter()
            .map(|o| (o.name.clone(), o.value.clone()))
            .collect()
    }

    fn lookup<'a>(bound: &'a Bound, name: &str) -> Option<&'a str> {
        bound
            .options
            .iter()
            .find(|o| o.name == name)
            .map(|o| o.value.as_str())
    }

    fn book(path: &str, use_in_analysis: bool) -> Option<BookChoice> {
        Some(BookChoice {
            path: path.to_string(),
            use_in_analysis,
        })
    }

    fn file(path: &str) -> Option<EvalTarget> {
        Some(EvalTarget::File(path.to_string()))
    }

    fn analysis_fixed() -> Vec<SetOptionValue> {
        vec![
            value("ConsiderationMode", "true"),
            value("USI_Ponder", "false"),
        ]
    }

    #[test]
    fn yaneuraou_takes_the_eval_folder() {
        for (eval, expected) in [
            (file("/ai/suisho/eval/nn.bin"), "/ai/suisho/eval"),
            (
                Some(EvalTarget::Dir("/ai/suisho/eval".to_string())),
                "/ai/suisho/eval",
            ),
        ] {
            let input = BindingInput {
                eval,
                ..Default::default()
            };
            let bound = bind(&declared(V900), &input);
            assert_eq!(lookup(&bound, "EvalDir"), Some(expected));
            assert_eq!(lookup(&bound, "EvalFile"), None);
        }
    }

    #[test]
    fn eval_dir_with_an_underscore_takes_the_folder() {
        let decl = vec![one("option name Eval_Dir type string default eval")];
        let input = BindingInput {
            eval: file("/e/nn.bin"),
            ..Default::default()
        };
        assert_eq!(
            sent(&bind(&decl, &input)),
            [("Eval_Dir".to_string(), "/e".to_string())]
        );
    }

    #[test]
    fn zermelo_takes_the_eval_file() {
        let input = BindingInput {
            eval: file("/ai/zermelo/eval/model.bin"),
            ..Default::default()
        };
        let bound = bind(&declared(ZERMELO), &input);
        assert_eq!(
            lookup(&bound, "EvalFile"),
            Some("/ai/zermelo/eval/model.bin")
        );
        assert_eq!(lookup(&bound, "EvalDir"), None);
    }

    #[test]
    fn a_dnn_model_wins_over_eval_file() {
        let decl = vec![
            one("option name EvalFile type string default x"),
            one("option name DNN_Model1 type string default model.onnx"),
        ];
        let input = BindingInput {
            eval: file("/m.onnx"),
            ..Default::default()
        };
        assert_eq!(
            sent(&bind(&decl, &input)),
            [("DNN_Model1".to_string(), "/m.onnx".to_string())]
        );
    }

    #[test]
    fn an_eval_that_cannot_be_sent_is_a_warning() {
        let input = BindingInput {
            eval: Some(EvalTarget::Dir("/ai/zermelo/eval".to_string())),
            ..Default::default()
        };
        let bound = bind(&declared(ZERMELO), &input);
        assert_eq!(lookup(&bound, "EvalFile"), None);
        assert!(bound.warnings.contains(&StartWarning::EvalNeedsFile {
            name: "EvalFile".to_string()
        }));

        let bound = bind(
            &[one("option name Threads type spin default 1 min 1 max 8")],
            &BindingInput {
                eval: file("/nn.bin"),
                ..Default::default()
            },
        );
        assert_eq!(bound.warnings, [StartWarning::EvalNotSupported]);
    }

    #[test]
    fn an_eval_not_chosen_is_a_warning_when_the_engine_takes_one() {
        let bound = bind(&declared(V900), &BindingInput::default());
        assert!(bound.warnings.contains(&StartWarning::EvalNotChosen {
            name: "EvalDir".to_string()
        }));
        let bound = bind(
            &[one("option name Threads type spin default 1 min 1 max 8")],
            &BindingInput::default(),
        );
        assert!(bound.warnings.is_empty(), "{:?}", bound.warnings);
    }

    #[test]
    fn a_book_name_in_the_vars_goes_by_name() {
        let input = BindingInput {
            book: book("/ai/suisho/book/Standard_Book.db", true),
            ..Default::default()
        };
        let bound = bind(&declared(V900), &input);
        assert_eq!(lookup(&bound, "BookDir"), Some("/ai/suisho/book"));
        assert_eq!(lookup(&bound, "BookFile"), Some("standard_book.db"));
        assert_eq!(lookup(&bound, "USI_OwnBook"), Some("true"));
    }

    #[test]
    fn a_sent_book_is_looked_up_without_its_ply() {
        let input = BindingInput {
            book: book("/ai/suisho/book/user_book1.db", true),
            ..Default::default()
        };
        let bound = bind(&declared(V900), &input);
        assert_eq!(lookup(&bound, "IgnoreBookPly"), Some("true"));
    }

    #[test]
    fn the_value_shown_for_a_book_is_the_value_sent() {
        assert_eq!(sent_with_book("IgnoreBookPly"), Some("true"));
        assert_eq!(sent_with_book("BookMoves"), None);
        let input = BindingInput {
            book: book("/ai/suisho/book/user_book1.db", true),
            ..Default::default()
        };
        let bound = bind(&declared(V900), &input);
        for (name, value) in SENT_WITH_BOOK {
            assert_eq!(lookup(&bound, name), sent_with_book(name));
            assert_eq!(sent_with_book(name), Some(value));
        }
    }

    #[test]
    fn the_users_ignore_book_ply_wins() {
        let input = BindingInput {
            values: vec![value("IgnoreBookPly", "false")],
            book: book("/ai/suisho/book/user_book1.db", true),
            ..Default::default()
        };
        let bound = bind(&declared(V900), &input);
        let ply: Vec<_> = sent(&bound)
            .into_iter()
            .filter(|(name, _)| name == "IgnoreBookPly")
            .collect();
        assert_eq!(ply, [("IgnoreBookPly".to_string(), "false".to_string())]);
        assert!(!bound
            .warnings
            .iter()
            .any(|w| matches!(w, StartWarning::OverriddenByBinding { .. })));
    }

    #[test]
    fn ignore_book_ply_is_sent_only_with_a_book() {
        for book_choice in [
            None,
            book("/ai/suisho/book/user_book1.db", false),
            book("/ai/suisho/book/my_book.db", true),
        ] {
            let input = BindingInput {
                book: book_choice,
                ..Default::default()
            };
            assert_eq!(
                lookup(&bind(&declared(V900), &input), "IgnoreBookPly"),
                None
            );
        }

        let decl = vec![
            one("option name BookDir type string default book"),
            one("option name BookFile type combo default a.db var a.db"),
        ];
        let input = BindingInput {
            book: book("/b/a.db", true),
            ..Default::default()
        };
        assert_eq!(lookup(&bind(&decl, &input), "IgnoreBookPly"), None);
    }

    #[test]
    fn an_exact_book_name_wins_over_a_case_insensitive_one() {
        let decl = vec![
            one("option name BookDir type string default book"),
            one("option name BookFile type combo default a.db var a.db var Book.db var book.db"),
        ];
        let input = BindingInput {
            book: book("/b/book.db", true),
            ..Default::default()
        };
        assert_eq!(lookup(&bind(&decl, &input), "BookFile"), Some("book.db"));
    }

    #[test]
    fn a_book_name_outside_the_vars_is_not_sent_and_the_book_is_switched_off() {
        let input = BindingInput {
            book: book("/ai/suisho/book/my_book.db", true),
            ..Default::default()
        };
        let bound = bind(&declared(V900), &input);
        assert_eq!(lookup(&bound, "BookDir"), None);
        assert_eq!(lookup(&bound, "USI_OwnBook"), Some("false"));
        assert_eq!(lookup(&bound, "BookFile"), Some("no_book"));
        assert!(bound.warnings.contains(&StartWarning::BookNameNotInVars {
            file: "my_book.db".to_string()
        }));
    }

    #[test]
    fn a_ybb_book_goes_by_its_db_name_and_is_confirmed_by_its_own_path() {
        let input = BindingInput {
            book: book("/ai/suisho/book/User_Book1.YBB", true),
            ..Default::default()
        };
        let bound = bind(&declared(V900), &input);
        assert_eq!(lookup(&bound, "BookDir"), Some("/ai/suisho/book"));
        assert_eq!(lookup(&bound, "BookFile"), Some("user_book1.db"));
        assert_eq!(lookup(&bound, "USI_OwnBook"), Some("true"));
        assert_eq!(
            bound.book_path_sent,
            Some(SentBookPath {
                path: "/ai/suisho/book/user_book1.ybb".to_string(),
                expect_read_line: true,
            })
        );
        assert!(
            !bound.warnings.iter().any(|w| matches!(
                w,
                StartWarning::BookNameNotInVars { .. } | StartWarning::BookPathCheckTimedOut { .. }
            )),
            "{:?}",
            bound.warnings
        );

        let outside = book("/ai/suisho/book/my_book.ybb", true);
        assert_eq!(
            book_path_check_name(&declared(V900), outside.as_ref()),
            None
        );
        let bound = bind(
            &declared(V900),
            &BindingInput {
                book: outside,
                book_path_support: BookPathSupport::Accepts,
                ..Default::default()
            },
        );
        assert_eq!(lookup(&bound, "BookDir"), None);
        assert_eq!(lookup(&bound, "BookFile"), Some("no_book"));
        assert_eq!(bound.book_path_sent, None);
        assert!(bound.warnings.contains(&StartWarning::BookNameNotInVars {
            file: "my_book.ybb".to_string()
        }));
    }

    #[test]
    fn a_db_book_sent_by_name_is_not_confirmed() {
        let input = BindingInput {
            book: book("/ai/suisho/book/user_book1.db", true),
            ..Default::default()
        };
        assert_eq!(bind(&declared(V900), &input).book_path_sent, None);
    }

    #[test]
    fn a_book_path_goes_to_a_path_option_or_is_switched_off() {
        for line in [
            "option name BookFile type string default book.db",
            "option name Book_File type filename default book.db",
        ] {
            let decl = vec![one(line)];
            let name = decl[0].name.clone();
            let input = BindingInput {
                book: book("/books/b.db", true),
                ..Default::default()
            };
            assert_eq!(
                sent(&bind(&decl, &input)),
                [(name, "/books/b.db".to_string())]
            );
        }

        let decl = vec![one("option name OwnBook type check default true")];
        let input = BindingInput {
            book: book("/books/b.db", true),
            ..Default::default()
        };
        let bound = bind(&decl, &input);
        assert!(bound.warnings.contains(&StartWarning::BookNotSupported));
        assert_eq!(lookup(&bound, "OwnBook"), Some("false"));
    }

    #[test]
    fn a_book_not_used_in_analysis_is_switched_off() {
        for choice in [book("/ai/b/standard_book.db", false), None] {
            let input = BindingInput {
                book: choice,
                ..Default::default()
            };
            let bound = bind(&declared(V900), &input);
            assert_eq!(lookup(&bound, "USI_OwnBook"), Some("false"));
            assert_eq!(lookup(&bound, "BookFile"), Some("no_book"));
            assert_eq!(lookup(&bound, "BookDir"), None);
        }
    }

    #[test]
    fn switching_off_uses_the_declared_name_or_warns() {
        let decl = vec![one(
            "option name Book_File type combo default a var a var no_book",
        )];
        let bound = bind(&decl, &BindingInput::default());
        assert_eq!(
            sent(&bound),
            [("Book_File".to_string(), "no_book".to_string())]
        );

        let decl = vec![one("option name BookFile type string default book.db")];
        let bound = bind(&decl, &BindingInput::default());
        assert!(bound.options.is_empty());
        assert_eq!(bound.warnings, [StartWarning::BookCannotBeDisabled]);
    }

    #[test]
    fn fixed_values_are_sent_only_when_declared() {
        let input = BindingInput {
            fixed: analysis_fixed(),
            ..Default::default()
        };
        let bound = bind(&declared(V830), &input);
        assert_eq!(lookup(&bound, "ConsiderationMode"), Some("true"));
        assert_eq!(lookup(&bound, "USI_Ponder"), Some("false"));

        let bound = bind(&declared(ZERMELO), &input);
        assert_eq!(lookup(&bound, "ConsiderationMode"), None);
        assert_eq!(lookup(&bound, "USI_Ponder"), Some("false"));
    }

    #[test]
    fn bindings_win_over_user_values() {
        let input = BindingInput {
            values: vec![
                value("USI_Ponder", "true"),
                value("EvalDir", "/stale"),
                value("BookFile", "yaneura_book1.db"),
                value("BookDir", "/stale/book"),
            ],
            eval: file("/ai/e/nn.bin"),
            book: None,
            fixed: analysis_fixed(),
            book_path_support: BookPathSupport::Unchecked,
        };
        let bound = bind(&declared(V900), &input);
        assert_eq!(lookup(&bound, "USI_Ponder"), Some("false"));
        assert_eq!(lookup(&bound, "EvalDir"), Some("/ai/e"));
        assert_eq!(lookup(&bound, "BookFile"), Some("no_book"));
        assert_eq!(
            lookup(&bound, "BookDir"),
            None,
            "定跡を切る回に利用者の BookDir を送っている"
        );
        for name in ["EvalDir", "BookFile"] {
            assert_eq!(
                bound.options.iter().filter(|o| o.name == name).count(),
                1,
                "{name} を2回送っている"
            );
        }
        assert!(bound.warnings.contains(&StartWarning::OverriddenByBinding {
            name: "USI_Ponder".to_string()
        }));
    }

    #[test]
    fn user_values_are_fitted_to_the_declaration() {
        let decl = vec![
            one("option name Threads type spin default 1 min 1 max 8"),
            one("option name Mode type combo default a var a var b"),
        ];
        let input = BindingInput {
            values: vec![
                value("Threads", "64"),
                value("Mode", "c"),
                value("Unknown", "1"),
            ],
            ..Default::default()
        };
        let bound = bind(&decl, &input);
        assert_eq!(sent(&bound), [("Threads".to_string(), "8".to_string())]);
        assert!(bound.warnings.contains(&StartWarning::Clamped {
            name: "Threads".to_string(),
            value: "8".to_string()
        }));
        assert!(bound.warnings.contains(&StartWarning::NotInVars {
            name: "Mode".to_string(),
            value: "c".to_string()
        }));
        assert!(bound.warnings.contains(&StartWarning::NotDeclared {
            name: "Unknown".to_string()
        }));
    }

    #[test]
    fn a_value_of_the_wrong_type_is_not_sent() {
        let decl = vec![
            one("option name USI_Hash type spin default 256 min 1 max 1024"),
            one("option name Flag type check default false"),
            one("option name Other type check default false"),
        ];
        let input = BindingInput {
            values: vec![
                value("USI_Hash", "lots"),
                value("Flag", "yes"),
                value("Other", "True"),
            ],
            ..Default::default()
        };
        let bound = bind(&decl, &input);
        assert_eq!(sent(&bound), [("Other".to_string(), "true".to_string())]);
        for (name, bad) in [("USI_Hash", "lots"), ("Flag", "yes")] {
            assert!(bound.warnings.contains(&StartWarning::InvalidType {
                name: name.to_string(),
                value: bad.to_string()
            }));
        }
    }

    #[test]
    fn a_button_is_never_sent() {
        let decl = vec![one("option name Clear Hash type button")];
        let input = BindingInput {
            values: vec![value("Clear Hash", "1")],
            ..Default::default()
        };
        assert!(bind(&decl, &input).options.is_empty());
    }

    #[test]
    fn the_order_is_declaration_then_bindings_then_fixed() {
        let input = BindingInput {
            values: vec![value("MultiPV", "3"), value("Threads", "4")],
            eval: file("/ai/e/nn.bin"),
            book: book("/ai/b/standard_book.db", true),
            fixed: analysis_fixed(),
            book_path_support: BookPathSupport::Unchecked,
        };
        let bound = bind(&declared(V900), &input);
        let names: Vec<&str> = bound.options.iter().map(|o| o.name.as_str()).collect();
        let at = |n: &str| names.iter().position(|x| *x == n).expect(n);
        assert!(
            at("Threads") < at("MultiPV"),
            "申告の順になっていない: {names:?}"
        );
        assert!(at("MultiPV") < at("EvalDir"));
        assert!(at("EvalDir") < at("BookDir"));
        assert!(at("BookFile") < at("ConsiderationMode"));
    }

    #[test]
    fn every_start_warning_goes_on_the_wire_as_camel_case() {
        let n = || "x".to_string();
        let samples = [
            ("NotDeclared", StartWarning::NotDeclared { name: n() }),
            (
                "OverriddenByBinding",
                StartWarning::OverriddenByBinding { name: n() },
            ),
            (
                "Clamped",
                StartWarning::Clamped {
                    name: n(),
                    value: n(),
                },
            ),
            (
                "NotInVars",
                StartWarning::NotInVars {
                    name: n(),
                    value: n(),
                },
            ),
            ("EvalNotSupported", StartWarning::EvalNotSupported),
            ("EvalNeedsFile", StartWarning::EvalNeedsFile { name: n() }),
            ("BookNotSupported", StartWarning::BookNotSupported),
            (
                "BookNameNotInVars",
                StartWarning::BookNameNotInVars { file: n() },
            ),
            ("EvalNotChosen", StartWarning::EvalNotChosen { name: n() }),
            ("BookCannotBeDisabled", StartWarning::BookCannotBeDisabled),
            (
                "BookPathCheckTimedOut",
                StartWarning::BookPathCheckTimedOut { file: n() },
            ),
            ("BookNotLoaded", StartWarning::BookNotLoaded { file: n() }),
            (
                "BookLoadUnconfirmed",
                StartWarning::BookLoadUnconfirmed { file: n() },
            ),
            (
                "InvalidType",
                StartWarning::InvalidType {
                    name: n(),
                    value: n(),
                },
            ),
        ];
        let source = include_str!("types.rs");
        let body = source
            .split_once("pub enum StartWarning {")
            .expect("宣言が無い")
            .1;
        let declared: Vec<&str> = body
            .lines()
            .take_while(|line| *line != "}")
            .map(str::trim)
            .filter(|line| line.starts_with(char::is_uppercase))
            .filter_map(|line| line.split([' ', ',', '{']).next())
            .collect();
        assert_eq!(
            declared.len(),
            samples.len(),
            "見本に無い種類がある: {declared:?}"
        );
        for (name, warning) in &samples {
            assert!(declared.contains(name), "{name} が宣言に無い");
            let wire = serde_json::to_value(warning).expect("直列化できる");
            let mut chars = name.chars();
            let camel = chars
                .next()
                .map(|c| c.to_lowercase().collect::<String>() + chars.as_str())
                .unwrap_or_default();
            assert_eq!(wire["kind"], camel, "{name} の線の綴りが違う");
        }
    }

    #[test]
    fn reserved_names_are_what_the_fields_own() {
        let fixed = [
            value("ConsiderationMode", "true"),
            value("USI_Ponder", "false"),
        ];
        let reserved = reserved_names(&declared(V900), &fixed);

        for name in [
            "EvalDir",
            "BookDir",
            "BookFile",
            "USI_OwnBook",
            "ConsiderationMode",
        ] {
            assert!(
                reserved.iter().any(|r| r == name),
                "{name} が無い: {reserved:?}"
            );
        }
        assert!(!reserved.iter().any(|r| r == "Threads"), "{reserved:?}");
        let zermelo = reserved_names(&declared(ZERMELO), &[]);
        assert!(zermelo.iter().any(|r| r == "EvalFile"), "{zermelo:?}");
    }

    #[test]
    fn an_eval_value_is_not_sent_even_without_an_eval() {
        let bound = bind(
            &declared(ZERMELO),
            &BindingInput {
                values: vec![value("EvalFile", "/elsewhere/model.bin")],
                ..BindingInput::default()
            },
        );

        assert_eq!(lookup(&bound, "EvalFile"), None);
        assert!(bound.warnings.contains(&StartWarning::OverriddenByBinding {
            name: "EvalFile".to_string()
        }));
    }

    #[test]
    fn user_values_follow_the_shared_fit_table() {
        use crate::engine::types::UsiOptionDef;

        let cases: Vec<serde_json::Value> =
            serde_json::from_str(include_str!("../../tests/fixtures/option_fit_cases.json"))
                .expect("表を読める");
        assert!(cases.len() >= 10, "表が空に近い: {}", cases.len());

        for case in cases {
            let line = case["line"].as_str().expect("line");
            let option = one(line);
            assert_eq!(
                serde_json::to_value(UsiOptionDef::from(&option)).expect("書ける"),
                case["def"],
                "{line}"
            );

            let value = case["value"].as_str().expect("value");
            let mut warnings = Vec::new();
            let sent = user_value(&option, value, &mut warnings);
            let got = match (sent, warnings.as_slice()) {
                (Some(v), []) => serde_json::json!({ "sent": v }),
                (Some(v), [StartWarning::Clamped { .. }]) => serde_json::json!({ "clamped": v }),
                (None, [StartWarning::InvalidType { .. }]) => {
                    serde_json::json!({ "dropped": "invalidType" })
                }
                (None, [StartWarning::NotInVars { .. }]) => {
                    serde_json::json!({ "dropped": "notInVars" })
                }
                (None, []) => serde_json::json!({ "dropped": "button" }),
                other => panic!("表に無い形: {line} {value:?} → {other:?}"),
            };
            assert_eq!(got, case["expect"], "{line} に {value:?}");
        }
    }

    #[test]
    fn the_path_check_is_asked_only_for_a_name_outside_the_vars() {
        let v900 = declared(V900);
        assert_eq!(
            book_path_check_name(&v900, book("/ai/li/book/mybook.db", true).as_ref()).as_deref(),
            Some("BookFile")
        );
        assert_eq!(
            book_path_check_name(&v900, book("/ai/li/book/USER_BOOK1.db", true).as_ref()),
            None
        );
        assert_eq!(
            book_path_check_name(&v900, book("/ai/li/book/mybook.db", false).as_ref()),
            None
        );
        assert_eq!(book_path_check_name(&v900, None), None);
        assert_eq!(
            book_path_check_name(
                &declared(ZERMELO),
                book("/ai/z/book/mybook.db", true).as_ref()
            ),
            None
        );
        assert_eq!(
            book_path_check_name(
                &[one(
                    "option name BookFile type combo default no_book var no_book var standard_book.db"
                )],
                book("/ai/li/book/mybook.db", true).as_ref()
            ),
            None
        );
    }

    #[test]
    fn of_two_names_for_the_same_role_the_first_one_is_used() {
        let decl = [
            one("option name Book_File type string default book.db"),
            one("option name BookFile type string default book.db"),
            one("option name OwnBook type check default false"),
            one("option name USI_OwnBook type check default false"),
        ];
        let bound = bind(
            &decl,
            &BindingInput {
                book: book("/ai/b/mybook.db", true),
                ..BindingInput::default()
            },
        );
        assert_eq!(
            sent(&bound),
            [
                ("BookFile".to_string(), "/ai/b/mybook.db".to_string()),
                ("USI_OwnBook".to_string(), "true".to_string()),
            ]
        );
    }

    #[test]
    fn a_name_outside_the_vars_goes_as_a_path_when_the_engine_accepts_paths() {
        let bound = bind(
            &declared(V830),
            &BindingInput {
                book: book("/ai/li/book/mybook.db", true),
                book_path_support: BookPathSupport::Accepts,
                ..BindingInput::default()
            },
        );

        assert_eq!(lookup(&bound, "BookFile"), Some("/ai/li/book/mybook.db"));
        assert_eq!(lookup(&bound, "BookDir"), Some("/ai/li/book"));
        assert_eq!(lookup(&bound, "USI_OwnBook"), Some("true"));
        assert!(
            !bound
                .warnings
                .iter()
                .any(|w| matches!(w, StartWarning::BookNameNotInVars { .. })),
            "{:?}",
            bound.warnings
        );
    }

    #[test]
    fn a_sent_book_path_is_checked_against_what_the_engine_said() {
        let real: Vec<String> = include_str!("../../tests/fixtures/usi/yaneuraou-book-lines.txt")
            .lines()
            .filter(|l| !l.starts_with('#'))
            .map(|l| l.trim_start_matches("info string ").to_string())
            .collect();
        let read = real[1].clone();
        let unreadable = real[2].clone();
        let sent = |path: &str, expect_read_line| SentBookPath {
            path: path.to_string(),
            expect_read_line,
        };

        let v830 = sent("/Users/me/test_shogi_engine/li/book/user_book1.db", true);
        assert_eq!(book_load_warning(std::slice::from_ref(&read), &v830), None);
        assert_eq!(
            book_load_warning(&[], &v830),
            Some(StartWarning::BookLoadUnconfirmed {
                file: "user_book1.db".to_string()
            })
        );

        let missing = sent(
            "/Users/me/test_shogi_engine/li/book/standard_book.db",
            false,
        );
        assert_eq!(
            book_load_warning(&[unreadable], &missing),
            Some(StartWarning::BookNotLoaded {
                file: "standard_book.db".to_string()
            })
        );
        assert_eq!(book_load_warning(&[], &missing), None);

        let ybb = sent(
            "/Users/me/ShogiAi/TuyouraOu11Plus-20261031/book/user_book1.ybb",
            true,
        );
        assert_eq!(book_load_warning(&real[3..5], &ybb), None);
        let shadowed = sent("/Users/me/ShogiAi/AobaNNUE/book/user_book1.ybb", true);
        assert_eq!(
            book_load_warning(&real[5..6], &shadowed),
            Some(StartWarning::BookLoadUnconfirmed {
                file: "user_book1.ybb".to_string()
            })
        );
        let unreadable_ybb = sent("/Users/me/ShogiAi/YbbOnly/book/user_book1.ybb", true);
        assert_eq!(
            book_load_warning(&real[6..8], &unreadable_ybb),
            Some(StartWarning::BookNotLoaded {
                file: "user_book1.ybb".to_string()
            })
        );
    }

    #[test]
    fn no_answer_to_the_path_check_switches_the_book_off_with_its_own_warning() {
        let bound = bind(
            &declared(V900),
            &BindingInput {
                book: book("/ai/li/book/mybook.db", true),
                book_path_support: BookPathSupport::NoAnswer,
                ..BindingInput::default()
            },
        );
        assert_eq!(lookup(&bound, "BookFile"), Some("no_book"));
        assert!(bound
            .warnings
            .contains(&StartWarning::BookPathCheckTimedOut {
                file: "mybook.db".to_string()
            }));
        assert!(bound.book_path_sent.is_none());
    }

    #[test]
    fn v830_and_v900_declare_the_book_the_same_way() {
        let book_lines = |text: &str| -> Vec<String> {
            text.lines()
                .filter(|l| l.contains("name BookDir ") || l.contains("name BookFile "))
                .map(str::to_string)
                .collect()
        };
        let v830 = book_lines(V830);
        assert_eq!(v830.len(), 2, "{v830:?}");
        assert_eq!(v830, book_lines(V900));
    }

    #[test]
    fn heavy_names_are_loads_paths_and_values_without_a_default() {
        let v900 = declared(V900);
        let heavy =
            |name: &str| is_heavy(v900.iter().find(|o| o.name == name).expect("申告にある"));
        assert!(heavy("EvalDir"));
        assert!(heavy("BookFile"));
        assert!(heavy("BookDir"));
        assert!(heavy("USI_OwnBook"));
        for light in [
            "MultiPV",
            "Threads",
            "USI_Hash",
            "ConsiderationMode",
            "USI_Ponder",
        ] {
            assert!(!heavy(light), "{light} は送り直せる");
        }
        assert!(is_heavy(&one(
            "option name ModelPath type string default model.bin"
        )));
        assert!(is_heavy(&one(
            "option name Weights type filename default <empty>"
        )));
        assert!(is_heavy(&one(
            "option name Strength type spin min 0 max 10"
        )));
        assert!(!is_heavy(&one("option name Clear Hash type button")));
    }

    #[test]
    fn an_eval_file_declared_as_a_string_is_heavy() {
        let zermelo = declared(ZERMELO);
        let eval = zermelo
            .iter()
            .find(|o| o.name == "EvalFile")
            .expect("申告にある");
        assert!(is_heavy(eval));
    }

    #[test]
    fn heavy_values_ignore_light_values_and_order() {
        let v900 = declared(V900);
        let a = [
            value("MultiPV", "3"),
            value("EvalDir", "/ai/eval"),
            value("BookFile", "user_book1.db"),
        ];
        let b = [
            value("BookFile", "user_book1.db"),
            value("Unknown", "x"),
            value("EvalDir", "/ai/eval"),
            value("MultiPV", "5"),
        ];
        assert_eq!(heavy_values(&v900, &a), heavy_values(&v900, &b));
        let c = [value("EvalDir", "/ai/other")];
        assert_ne!(heavy_values(&v900, &a), heavy_values(&v900, &c));
    }

    #[test]
    fn resending_resets_only_the_dropped_names_then_sends_the_next_values() {
        let v900 = declared(V900);
        let sent = [
            value("ConsiderationMode", "true"),
            value("MultiPV", "3"),
            value("USI_Ponder", "false"),
        ];
        let next = [value("MultiPV", "5"), value("USI_Ponder", "true")];
        let default_of = |name: &str| {
            v900.iter()
                .find(|o| o.name == name)
                .and_then(|o| o.default_value.clone())
                .expect("既定値がある")
        };
        assert_eq!(
            resend(&v900, &sent, &next)
                .iter()
                .map(|o| (o.name.as_str(), o.value.as_str()))
                .collect::<Vec<_>>(),
            vec![
                (
                    "ConsiderationMode",
                    default_of("ConsiderationMode").as_str()
                ),
                ("MultiPV", "5"),
                ("USI_Ponder", "true"),
            ]
        );
        assert_eq!(
            resend(&v900, &next, &next).len(),
            next.len(),
            "同じなら戻さない"
        );
    }
}
