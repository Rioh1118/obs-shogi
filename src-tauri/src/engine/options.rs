//! 選択した評価関数、定跡、利用者の値から、送る `setoption` を決定する純粋関数と、送る値の検査。エンジンごとの
//! オプションの名前の違いと、送る値の上限を隠蔽する。ディスクとプロセスは操作しない。

use std::collections::HashMap;
use std::path::Path;

use super::error::EngineError;
use super::logging::shown;
use super::wire::{BookChoice, EngineOption, EngineOptionType, SetOptionValue, StartWarning};

const EVAL_NAMES: [(&str, EvalShape); 3] = [
    ("EvalFile", EvalShape::File),
    ("EvalDir", EvalShape::Folder),
    ("Eval_Dir", EvalShape::Folder),
];
const BOOK_FILE_NAMES: [&str; 2] = ["BookFile", "Book_File"];
const BOOK_DIR_NAME: &str = "BookDir";
const OWN_BOOK_NAMES: [&str; 2] = ["USI_OwnBook", "OwnBook"];
const NO_BOOK: &str = "no_book";

// やねうら王の `IgnoreBookPly` が `false` の場合は、局面の手数も一致する定跡の行だけを使用する。手数が 0 の
// 定跡は、使用されない。
const SENT_WITH_BOOK: [(&str, &str); 1] = [("IgnoreBookPly", "true")];

/// `setoption` の名前と値、対局の開始局面の長さの上限（バイト）
pub const MAX_WIRE_FIELD: usize = 8 * 1024;

const MAX_SENT_OPTIONS: usize = 128;

const MAX_NAME_IN_ERROR: usize = 40;

/// USI の行を分割する文字（LF、CR）または NUL を含むかどうかを返す。
///
/// USI は1行が1つのコマンドなので、改行を含む値を送ると、エンジンは別のコマンドとして処理する。
pub fn breaks_usi_line(text: &str) -> bool {
    text.contains(['\n', '\r', '\0'])
}

/// 利用者が選択した値、評価関数、定跡を、`validate` と同じ条件で検査する。
///
/// # エラー
///
/// `validate` と同じである。評価関数の名前は `(evaluation)`、定跡の名前は `(book)` になる。
pub fn validate_selection(
    values: &[SetOptionValue],
    eval_path: Option<&str>,
    book: Option<&BookChoice>,
) -> Result<(), EngineError> {
    let path = |name: &str, path: &str| SetOptionValue {
        name: name.to_string(),
        value: path.to_string(),
    };
    let mut all = values.to_vec();
    all.extend(eval_path.map(|eval| path("(evaluation)", eval)));
    all.extend(book.map(|book| path("(book)", &book.path)));
    validate(&all)
}

/// 1回に送る値の件数、長さ、USI の行を分割する文字を検査する。
///
/// # エラー
///
/// 条件を満たさない値がある場合に `EngineError::InvalidState` を返す。
pub fn validate(options: &[SetOptionValue]) -> Result<(), EngineError> {
    if options.len() > MAX_SENT_OPTIONS {
        return Err(EngineError::InvalidState(format!(
            "{} options; the limit is {MAX_SENT_OPTIONS}",
            options.len()
        )));
    }
    for SetOptionValue { name, value } in options {
        let why = if name.len() > MAX_WIRE_FIELD || value.len() > MAX_WIRE_FIELD {
            format!("is longer than {MAX_WIRE_FIELD} bytes")
        } else if breaks_usi_line(name) || breaks_usi_line(value) {
            "contains a forbidden control character".to_string()
        } else {
            continue;
        };
        let name = shown(name, MAX_NAME_IN_ERROR);
        return Err(EngineError::InvalidState(format!("option '{name}' {why}")));
    }
    Ok(())
}

/// 選択した評価関数のパス。ファイルとフォルダの区別は、呼び出し側がディスクで確認する
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum EvalTarget {
    File(String),
    Folder(String),
}

/// 送る値を決定するための、利用者とアプリの選択
#[derive(Debug, Clone, Default)]
pub struct Selection {
    /// 利用者の値
    pub values: Vec<SetOptionValue>,
    pub eval: Option<EvalTarget>,
    pub book: Option<BookChoice>,
    /// アプリが値を固定するオプション。エンジンが定義している名前だけを送る
    pub fixed: Vec<SetOptionValue>,
}

/// 定跡を選択肢から指定するオプションが、選択肢にないパスを受け付けるかどうか。起動したプロセスで確認した
/// 結果である
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum BookPathSupport {
    /// 確認していない。受け付けない場合と同じ処理をする
    #[default]
    Unchecked,
    Accepts,
    Rejects,
    /// 確認の上限の時間まで応答がなかった。受け付けない場合と同じ処理をする
    NoAnswer,
}

/// 送る `setoption` と、警告
#[derive(Debug, Clone, Default)]
pub struct OptionPlan {
    /// 送る順序で並べた値
    pub options: Vec<SetOptionValue>,
    pub warnings: Vec<StartWarning>,
    /// 送った後に、`SentBook::load_warning` で確認する定跡
    pub sent_book: Option<SentBook>,
}

/// 読み込めたかどうかを確認する定跡
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SentBook {
    // エンジンが出力する行に含まれるパス。`.ybb` の定跡では、送った名前の拡張子を `.ybb` に変更したパスである。
    path: String,
    // 定跡を読み込んだことを出力するエンジンであるかどうか。偽の場合は、読み込めなかったことを出力した場合だけ
    // 警告を返す。
    reports_reading: bool,
}

impl SentBook {
    /// 送った定跡を読み込めたかどうかを、`readyok` までにエンジンが返した `info string` の文から判定して、警告を
    /// 返す。
    pub fn load_warning(&self, lines: &[String]) -> Option<StartWarning> {
        let said = |what: &str, path: &str| {
            lines
                .iter()
                .any(|line| line.to_ascii_lowercase().contains(what) && line.contains(path))
        };
        // やねうら王は、定跡を読み込めない場合も `readyok` を返す。`.ybb` を読み込めない V9.00 は、送った `.db` の
        // パスを出力する。
        let sent_as = db_name(&self.path);
        if said("can't read file", &self.path) || said("can't read file", &sent_as) {
            return Some(StartWarning::BookNotLoaded {
                file: file_name(&self.path),
            });
        }
        if self.reports_reading && !said("read book file", &self.path) {
            return Some(StartWarning::BookLoadUnconfirmed {
                file: file_name(&self.path),
            });
        }
        None
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum EvalShape {
    File,
    Folder,
}

/// 評価関数と定跡を指定するために使用する、エンジンが定義しているオプション
struct Roles<'a> {
    eval: Option<(&'a str, EvalShape)>,
    book_file: Option<&'a EngineOption>,
    has_book_dir: bool,
    own_book: Option<&'a str>,
}

impl<'a> Roles<'a> {
    fn of(declared: &'a [EngineOption]) -> Self {
        let find = |name: &str| declared.iter().find(|o| o.name == name);
        let dnn_model = declared.iter().find(|o| is_dnn_model(&o.name));
        Self {
            eval: dnn_model
                .map(|o| (o.name.as_str(), EvalShape::File))
                .or_else(|| {
                    EVAL_NAMES
                        .iter()
                        .find_map(|(name, shape)| find(name).map(|o| (o.name.as_str(), *shape)))
                }),
            book_file: BOOK_FILE_NAMES.iter().find_map(|name| find(name)),
            has_book_dir: find(BOOK_DIR_NAME).is_some(),
            own_book: OWN_BOOK_NAMES
                .iter()
                .find_map(|name| find(name).map(|o| o.name.as_str())),
        }
    }

    fn eval_options(&self, eval: Option<&EvalTarget>) -> (Vec<SetOptionValue>, Vec<StartWarning>) {
        let value = match (self.eval, eval) {
            (None, None) => return (vec![], vec![]),
            (None, Some(_)) => return (vec![], vec![StartWarning::EvalNotSupported]),
            (Some((name, _)), None) => {
                let name = name.to_string();
                return (vec![], vec![StartWarning::EvalNotChosen { name }]);
            }
            (Some((name, EvalShape::File)), Some(EvalTarget::Folder(_))) => {
                let name = name.to_string();
                return (vec![], vec![StartWarning::EvalNeedsFile { name }]);
            }
            (Some((name, EvalShape::File)), Some(EvalTarget::File(path)))
            | (Some((name, EvalShape::Folder)), Some(EvalTarget::Folder(path))) => set(name, path),
            (Some((name, EvalShape::Folder)), Some(EvalTarget::File(path))) => {
                set(name, folder(path))
            }
        };
        (vec![value], vec![])
    }

    /// 定跡を指定する値と、読み込めたかどうかを確認する定跡を返す。指定できない場合は、理由の警告を返す。
    fn book_options(
        &self,
        path: &str,
        support: BookPathSupport,
    ) -> Result<(Vec<SetOptionValue>, Option<SentBook>), StartWarning> {
        let Some(option) = self.book_file else {
            return Err(StartWarning::BookNotSupported);
        };
        let vars = match &option.option_type {
            EngineOptionType::Combo { vars, .. } if self.has_book_dir => vars,
            EngineOptionType::String { .. } | EngineOptionType::Filename { .. } => {
                let sent = SentBook {
                    path: path.to_string(),
                    reports_reading: false,
                };
                return Ok((vec![set(&option.name, path)], Some(sent)));
            }
            _ => return Err(StartWarning::BookNotSupported),
        };

        let file = file_name(path);
        let send = |value: &str| vec![set(BOOK_DIR_NAME, folder(path)), set(&option.name, value)];
        if let Some(var) = var_for(vars, &file) {
            let sent = is_ybb(&file).then(|| SentBook {
                path: text(&Path::new(&folder(path)).join(Path::new(var).with_extension("ybb"))),
                reports_reading: true,
            });
            return Ok((send(var), sent));
        }
        match support {
            _ if is_ybb(&file) => Err(StartWarning::BookNameNotInVars { file }),
            BookPathSupport::Accepts => {
                let sent = SentBook {
                    path: path.to_string(),
                    reports_reading: true,
                };
                Ok((send(path), Some(sent)))
            }
            BookPathSupport::NoAnswer => Err(StartWarning::BookPathCheckTimedOut { file }),
            BookPathSupport::Unchecked | BookPathSupport::Rejects => {
                Err(StartWarning::BookNameNotInVars { file })
            }
        }
    }

    /// 定跡を使用しない設定にする値を返す。定跡を指定するオプションがあるのに、使用しない設定にできない場合は、
    /// 警告を返す。
    fn book_off(&self) -> (Vec<SetOptionValue>, Option<StartWarning>) {
        let mut options: Vec<_> = self
            .own_book
            .map(|name| set(name, "false"))
            .into_iter()
            .collect();
        if let Some(option) = self.book_file {
            let has_no_book = matches!(&option.option_type,
                EngineOptionType::Combo { vars, .. } if vars.iter().any(|v| v == NO_BOOK));
            if has_no_book {
                options.push(set(&option.name, NO_BOOK));
            }
        }
        let stuck = options.is_empty() && self.book_file.is_some();
        (options, stuck.then_some(StartWarning::BookCannotBeDisabled))
    }
}

/// 送る値を決定する。`declared` は、起動したエンジンが返した定義である。
///
/// 順序は、利用者の値（`declared` の順序）、評価関数、定跡、固定する値である。送れない値は、エラーにしないで、
/// `OptionPlan` の `warnings` に加える。`button` の値は、警告に加えないで、送らない。
pub fn plan(
    declared: &[EngineOption],
    selection: &Selection,
    support: BookPathSupport,
) -> OptionPlan {
    let roles = Roles::of(declared);
    let (eval, mut warnings) = roles.eval_options(selection.eval.as_ref());

    let (mut book, mut sent_book) = (Vec::new(), None);
    let used = selection.book.as_ref().filter(|book| book.use_in_analysis);
    match used.map(|book| roles.book_options(&book.path, support)) {
        Some(Ok((options, sent))) => {
            book.extend(options);
            sent_book = sent;
            book.extend(roles.own_book.map(|name| set(name, "true")));
            book.extend(
                SENT_WITH_BOOK
                    .iter()
                    .filter(|(name, _)| declared.iter().any(|o| o.name == *name))
                    .filter(|(name, _)| !selection.values.iter().any(|v| v.name == *name))
                    .map(|(name, value)| set(name, *value)),
            );
        }
        unused => {
            warnings.extend(unused.and_then(Result::err));
            let (options, warning) = roles.book_off();
            book.extend(options);
            warnings.extend(warning);
        }
    }

    let (mut options, value_warnings) = user_options(declared, selection);
    warnings.extend(value_warnings);
    options.extend(eval);
    options.extend(book);
    options.extend(
        selection
            .fixed
            .iter()
            .filter(|fixed| declared.iter().any(|o| o.name == fixed.name))
            .cloned(),
    );
    OptionPlan {
        options,
        warnings,
        sent_book,
    }
}

fn user_options(
    declared: &[EngineOption],
    selection: &Selection,
) -> (Vec<SetOptionValue>, Vec<StartWarning>) {
    let reserved = reserved_names(declared, &selection.fixed);
    let values: HashMap<&str, &str> = selection
        .values
        .iter()
        .map(|v| (v.name.as_str(), v.value.as_str()))
        .collect();

    let (mut options, mut warnings) = (Vec::new(), Vec::new());
    for option in declared {
        let Some(value) = values.get(option.name.as_str()) else {
            continue;
        };
        if reserved.contains(&option.name) {
            let name = option.name.clone();
            warnings.push(StartWarning::OverriddenByBinding { name });
            continue;
        }
        let (fitted, warning) = fit(option, value);
        options.extend(fitted.map(|value| set(&option.name, value)));
        warnings.extend(warning);
    }
    warnings.extend(
        selection
            .values
            .iter()
            .filter(|v| !declared.iter().any(|o| o.name == v.name))
            .map(|v| StartWarning::NotDeclared {
                name: v.name.clone(),
            }),
    );
    (options, warnings)
}

/// 利用者の値を、オプションの型に合わせる。送る値と、変更した場合または送らない場合の警告を返す。
fn fit(option: &EngineOption, value: &str) -> (Option<String>, Option<StartWarning>) {
    let name = option.name.clone();
    let as_is = value.to_string();
    let invalid = |name, value| (None, Some(StartWarning::InvalidType { name, value }));
    match &option.option_type {
        EngineOptionType::Check { .. } => match value.to_ascii_lowercase().as_str() {
            v @ ("true" | "false") => (Some(v.to_string()), None),
            _ => invalid(name, as_is),
        },
        EngineOptionType::Spin { min, max, .. } => {
            let Ok(number) = value.trim().parse::<i64>() else {
                return invalid(name, as_is);
            };
            let min = min.map_or(i64::MIN, i64::from);
            let max = max.map_or(i64::MAX, i64::from);
            let fitted = number.clamp(min.min(max), max.max(min));
            let value = fitted.to_string();
            let warning = (fitted != number).then(|| StartWarning::Clamped {
                name,
                value: value.clone(),
            });
            (Some(value), warning)
        }
        EngineOptionType::Combo { vars, .. } if vars.iter().any(|v| v == value) => {
            (Some(as_is), None)
        }
        EngineOptionType::Combo { .. } => {
            (None, Some(StartWarning::NotInVars { name, value: as_is }))
        }
        EngineOptionType::Button { .. } => (None, None),
        EngineOptionType::String { .. } | EngineOptionType::Filename { .. } => (Some(as_is), None),
    }
}

/// アプリが値を決定するオプションの名前を、`declared` の順序で返す。評価関数と定跡を選択していない場合も、その
/// オプションの名前を含む。
pub fn reserved_names(declared: &[EngineOption], fixed: &[SetOptionValue]) -> Vec<String> {
    let eval = Roles::of(declared).eval.map(|(name, _)| name);
    declared
        .iter()
        .map(|o| o.name.as_str())
        .filter(|name| {
            Some(*name) == eval
                || is_book_role(name)
                || fixed.iter().any(|fixed| fixed.name == *name)
        })
        .map(str::to_string)
        .collect()
}

/// 定跡を送る場合に、利用者が値を指定していなければ送る値を返す。
pub fn sent_with_book(name: &str) -> Option<&'static str> {
    SENT_WITH_BOOK
        .iter()
        .find(|(sent, _)| *sent == name)
        .map(|(_, value)| *value)
}

/// 定跡のパスを受け付けるかどうかを、起動したプロセスで確認する必要がある場合に、確認するオプションの名前を
/// 返す。
pub fn book_option_to_check(
    declared: &[EngineOption],
    book: Option<&BookChoice>,
) -> Option<String> {
    let book = book.filter(|book| book.use_in_analysis)?;
    let roles = Roles::of(declared);
    let option = roles.book_file.filter(|_| roles.has_book_dir)?;
    let EngineOptionType::Combo { vars, .. } = &option.option_type else {
        return None;
    };
    let file = file_name(&book.path);
    let decided = is_ybb(&file) || var_for(vars, &file).is_some();
    (!decided).then(|| option.name.clone())
}

/// `options` のうち、値が異なるプロセスを共有できないオプションの値を、名前の順に並べて返す。
///
/// 評価関数と定跡のオプション、`string` と `filename` のオプション、既定値がないオプション（`button` を除く）が
/// 該当する。エンジンが読み込みを繰り返すか、元の値に戻せないためである。
pub fn values_needing_restart(
    declared: &[EngineOption],
    options: &[SetOptionValue],
) -> Vec<SetOptionValue> {
    let mut values: Vec<SetOptionValue> = options
        .iter()
        .filter(|v| {
            declared
                .iter()
                .any(|o| o.name == v.name && needs_restart(o))
        })
        .cloned()
        .collect();
    values.sort_by(|a, b| (&a.name, &a.value).cmp(&(&b.name, &b.value)));
    values
}

fn needs_restart(option: &EngineOption) -> bool {
    let is_eval =
        is_dnn_model(&option.name) || EVAL_NAMES.iter().any(|(name, _)| *name == option.name);
    let cannot_reset = match option.option_type {
        EngineOptionType::String { .. } | EngineOptionType::Filename { .. } => true,
        EngineOptionType::Button { .. } => false,
        _ => option.default_value.is_none(),
    };
    is_eval || is_book_role(&option.name) || cannot_reset
}

/// `sent` を送ったプロセスを、起動した直後に `next` を送った場合と同じ状態にする値を返す。
///
/// `sent` にあって `next` にない名前を既定値で送り、その後に `next` を順に送る。既定値がないオプションは変更
/// できないので、呼び出し側が、先に `values_needing_restart` を比較する。
pub fn values_to_resend(
    declared: &[EngineOption],
    sent: &[SetOptionValue],
    next: &[SetOptionValue],
) -> Vec<SetOptionValue> {
    let has = |values: &[SetOptionValue], name: &str| values.iter().any(|v| v.name == name);
    declared
        .iter()
        .filter(|o| has(sent, &o.name) && !has(next, &o.name))
        .filter_map(|o| o.default_value.as_ref().map(|value| set(&o.name, value)))
        .chain(next.iter().cloned())
        .collect()
}

fn is_dnn_model(name: &str) -> bool {
    name.strip_prefix("DNN_Model")
        .is_some_and(|rest| rest.chars().all(|c| c.is_ascii_digit()))
}

fn is_book_role(name: &str) -> bool {
    name == BOOK_DIR_NAME || BOOK_FILE_NAMES.contains(&name) || OWN_BOOK_NAMES.contains(&name)
}

fn is_ybb(file: &str) -> bool {
    Path::new(file)
        .extension()
        .is_some_and(|extension| extension.eq_ignore_ascii_case("ybb"))
}

// やねうら王の `BookFile` の選択肢に、`.ybb` の名前はない。`BookDir` に `.db` のファイルがない場合に、同じ名前の
// `.ybb` のファイルを読み込む。
fn db_name(file: &str) -> String {
    if is_ybb(file) {
        text(&Path::new(file).with_extension("db"))
    } else {
        file.to_string()
    }
}

fn var_for<'a>(vars: &'a [String], file: &str) -> Option<&'a String> {
    let wanted = db_name(file);
    vars.iter()
        .find(|v| **v == wanted)
        .or_else(|| vars.iter().find(|v| v.eq_ignore_ascii_case(&wanted)))
}

fn folder(path: &str) -> String {
    Path::new(path).parent().map(text).unwrap_or_default()
}

fn file_name(path: &str) -> String {
    Path::new(path)
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default()
}

fn text(path: &Path) -> String {
    path.to_string_lossy().into_owned()
}

fn set(name: &str, value: impl Into<String>) -> SetOptionValue {
    SetOptionValue {
        name: name.to_string(),
        value: value.into(),
    }
}

#[cfg(test)]
pub mod tests {
    use oxshogi_usi::OptionDefinition;

    use super::*;
    use crate::engine::wire::UsiOptionDef;

    pub const V830: &str = include_str!("../../tests/fixtures/usi/yaneuraou-v830.usi.txt");
    pub const V900: &str = include_str!("../../tests/fixtures/usi/yaneuraou-v900.usi.txt");
    pub const ZERMELO: &str = include_str!("../../tests/fixtures/usi/zermelo.usi.txt");
    const BOOK_LINES: &str = include_str!("../../tests/fixtures/usi/yaneuraou-book-lines.txt");

    pub fn declared(text: &str) -> Vec<EngineOption> {
        text.lines()
            .filter_map(|line| line.parse::<OptionDefinition>().ok())
            .map(EngineOption::from)
            .collect()
    }

    pub fn one(line: &str) -> EngineOption {
        EngineOption::from(line.parse::<OptionDefinition>().expect("option の行"))
    }

    fn choose(
        eval: Option<EvalTarget>,
        book: Option<(&str, bool)>,
        values: &[(&str, &str)],
    ) -> Selection {
        Selection {
            values: values
                .iter()
                .map(|(name, value)| set(name, *value))
                .collect(),
            eval,
            book: book.map(|(path, use_in_analysis)| BookChoice {
                path: path.to_string(),
                use_in_analysis,
            }),
            fixed: vec![set("ConsiderationMode", "true"), set("USI_Ponder", "false")],
        }
    }

    fn file(path: &str) -> Option<EvalTarget> {
        Some(EvalTarget::File(path.to_string()))
    }

    fn dir(path: &str) -> Option<EvalTarget> {
        Some(EvalTarget::Folder(path.to_string()))
    }

    fn with_book(declared: &[EngineOption], path: &str, support: BookPathSupport) -> OptionPlan {
        plan(declared, &choose(None, Some((path, true)), &[]), support)
    }

    fn sent(plan: &OptionPlan) -> Vec<(&str, &str)> {
        plan.options
            .iter()
            .map(|o| (o.name.as_str(), o.value.as_str()))
            .collect()
    }

    fn value<'a>(plan: &'a OptionPlan, name: &str) -> Option<&'a str> {
        let mut found = sent(plan).into_iter().filter(|(n, _)| *n == name);
        let first = found.next().map(|(_, value)| value);
        assert_eq!(found.next(), None, "{name} を2回送っている");
        first
    }

    #[test]
    fn the_count_the_length_and_the_line_breaks_are_limited() {
        let refusal = |options: &[SetOptionValue]| validate(options).map_err(|e| e.to_string());
        let state = "Invalid engine state: ";
        assert_eq!(refusal(&vec![set("A", "1"); 128]), Ok(()));
        assert_eq!(
            refusal(&vec![set("A", "1"); 129]),
            Err(format!("{state}129 options; the limit is 128"))
        );
        let longest = "a".repeat(8_192);
        assert_eq!(refusal(&[set(&longest, longest.as_str())]), Ok(()));
        assert_eq!(
            refusal(&[set("A", format!("{longest}a"))]),
            Err(format!("{state}option 'A' is longer than 8192 bytes"))
        );
        assert!(refusal(&[set(&format!("{longest}a"), "1")]).is_err());
        for code in 0u8..=0x7f {
            let ch = char::from(code);
            let breaks = matches!(ch, '\n' | '\r' | '\0');
            assert_eq!(refusal(&[set("A", format!("a{ch}"))]).is_err(), breaks);
            assert_eq!(refusal(&[set(&format!("a{ch}"), "1")]).is_err(), breaks);
        }
        assert_eq!(
            refusal(&[set("A\nquit", "1")]),
            Err(format!(
                "{state}option 'A\u{fffd}quit' contains a forbidden control character"
            ))
        );
    }

    use BookPathSupport::{Accepts, NoAnswer, Rejects, Unchecked};

    #[test]
    fn the_eval_goes_to_the_option_the_engine_declares() {
        let dnn = [
            one("option name EvalFile type string default x"),
            one("option name DNN_Model1 type string default model.onnx"),
        ];
        let underscore = [one("option name Eval_Dir type string default eval")];
        for (declared, eval, name, expected) in [
            (
                &declared(V900)[..],
                file("/ai/eval/nn.bin"),
                "EvalDir",
                "/ai/eval",
            ),
            (&declared(V900), dir("/ai/eval"), "EvalDir", "/ai/eval"),
            (&underscore, file("/e/nn.bin"), "Eval_Dir", "/e"),
            (
                &declared(ZERMELO),
                file("/z/model.bin"),
                "EvalFile",
                "/z/model.bin",
            ),
            (&dnn, file("/m.onnx"), "DNN_Model1", "/m.onnx"),
        ] {
            let plan = plan(declared, &choose(eval, None, &[]), Unchecked);
            let evals: Vec<_> = sent(&plan)
                .into_iter()
                .filter(|(n, _)| n.starts_with("Eval") || n.starts_with("DNN"))
                .collect();
            assert_eq!(evals, [(name, expected)]);
        }
    }

    #[test]
    fn an_eval_that_is_not_sent_is_a_warning() {
        let name = || "EvalFile".to_string();
        let plain = [one("option name Threads type spin default 1 min 1 max 8")];
        let warnings = |declared: &[EngineOption], eval| {
            plan(declared, &choose(eval, None, &[]), Unchecked).warnings
        };
        let zermelo = declared(ZERMELO);
        assert_eq!(
            warnings(&zermelo, dir("/z")),
            [StartWarning::EvalNeedsFile { name: name() }]
        );
        assert_eq!(
            warnings(&zermelo, None),
            [StartWarning::EvalNotChosen { name: name() }]
        );
        assert_eq!(
            warnings(&plain, file("/nn.bin")),
            [StartWarning::EvalNotSupported]
        );
        assert_eq!(warnings(&plain, None), []);
    }

    #[test]
    fn an_eval_in_the_user_values_is_never_sent() {
        let selection = choose(None, None, &[("EvalFile", "/old/model.bin")]);
        let plan = plan(&declared(ZERMELO), &selection, Unchecked);
        assert_eq!(value(&plan, "EvalFile"), None);
        assert!(plan.warnings.contains(&StartWarning::OverriddenByBinding {
            name: "EvalFile".to_string()
        }));
    }

    #[test]
    fn a_book_in_the_vars_is_sent_in_the_spelling_of_the_engine() {
        let v900 = with_book(&declared(V900), "/ai/book/Standard_Book.db", Unchecked);
        assert_eq!(value(&v900, "BookDir"), Some("/ai/book"));
        assert_eq!(value(&v900, "BookFile"), Some("standard_book.db"));
        assert_eq!(value(&v900, "USI_OwnBook"), Some("true"));
        assert_eq!(value(&v900, "IgnoreBookPly"), Some("true"));
        assert_eq!(
            v900.sent_book, None,
            "選択肢の名前で送った .db は確認しない"
        );

        let both = [
            one("option name BookDir type string default book"),
            one("option name BookFile type combo default a.db var a.db var Book.db var book.db"),
        ];
        let plan = with_book(&both, "/b/book.db", Unchecked);
        assert_eq!(sent(&plan), [("BookDir", "/b"), ("BookFile", "book.db")]);
        let no_folder = with_book(&both[1..], "/b/book.db", Unchecked);
        assert_eq!(sent(&no_folder), []);
        let refused = [
            StartWarning::BookNotSupported,
            StartWarning::BookCannotBeDisabled,
        ];
        assert_eq!(no_folder.warnings, refused);
    }

    #[test]
    fn the_ply_setting_goes_with_a_book_unless_the_user_chose_it() {
        assert_eq!(sent_with_book("IgnoreBookPly"), Some("true"));
        assert_eq!(sent_with_book("BookMoves"), None);

        let user = choose(
            None,
            Some(("/b/user_book1.db", true)),
            &[("IgnoreBookPly", "false")],
        );
        let plan = plan(&declared(V900), &user, Unchecked);
        assert_eq!(value(&plan, "IgnoreBookPly"), Some("false"));
        assert_eq!(plan.warnings.len(), 1, "{:?}", plan.warnings);

        for off in [
            None,
            Some(("/b/user_book1.db", false)),
            Some(("/b/my.db", true)),
        ] {
            let plan = super::plan(&declared(V900), &choose(None, off, &[]), Unchecked);
            assert_eq!(value(&plan, "IgnoreBookPly"), None, "{off:?}");
        }
    }

    #[test]
    fn a_book_that_is_not_used_is_switched_off() {
        for off in [None, Some(("/b/standard_book.db", false))] {
            let plan = plan(&declared(V900), &choose(None, off, &[]), Unchecked);
            assert_eq!(value(&plan, "USI_OwnBook"), Some("false"));
            assert_eq!(value(&plan, "BookFile"), Some("no_book"));
            assert_eq!(value(&plan, "BookDir"), None);
        }
        let combo = [one(
            "option name Book_File type combo default a var a var no_book",
        )];
        let path = [one("option name BookFile type string default book.db")];
        let off = |declared: &[EngineOption]| plan(declared, &Selection::default(), Unchecked);
        assert_eq!(sent(&off(&combo)), [("Book_File", "no_book")]);
        assert_eq!(sent(&off(&path)), []);
        assert_eq!(off(&path).warnings, [StartWarning::BookCannotBeDisabled]);
        assert_eq!(off(&[]).warnings, []);
    }

    #[test]
    fn a_book_outside_the_vars_goes_as_a_path_only_when_the_engine_accepts_it() {
        let file = || "my_book.db".to_string();
        let v900 = declared(V900);
        for (support, warning) in [
            (Unchecked, StartWarning::BookNameNotInVars { file: file() }),
            (Rejects, StartWarning::BookNameNotInVars { file: file() }),
            (
                NoAnswer,
                StartWarning::BookPathCheckTimedOut { file: file() },
            ),
        ] {
            let plan = with_book(&v900, "/b/my_book.db", support);
            assert!(plan.warnings.contains(&warning), "{support:?}");
            assert_eq!(value(&plan, "BookDir"), None);
            assert_eq!(value(&plan, "BookFile"), Some("no_book"));
            assert_eq!(value(&plan, "USI_OwnBook"), Some("false"));
            assert_eq!(plan.sent_book, None);
        }
        let plan = with_book(&v900, "/b/my_book.db", Accepts);
        assert_eq!(value(&plan, "BookDir"), Some("/b"));
        assert_eq!(value(&plan, "BookFile"), Some("/b/my_book.db"));
        assert_eq!(value(&plan, "USI_OwnBook"), Some("true"));
        assert_eq!(
            plan.warnings.len(),
            1,
            "評価関数の警告だけ: {:?}",
            plan.warnings
        );
        assert!(plan.sent_book.is_some_and(|book| book.reports_reading));
    }

    #[test]
    fn a_ybb_book_goes_by_its_db_name_and_never_as_a_path() {
        let v900 = declared(V900);
        let plan = with_book(&v900, "/b/User_Book1.YBB", Unchecked);
        assert_eq!(value(&plan, "BookFile"), Some("user_book1.db"));
        assert_eq!(
            plan.sent_book,
            Some(SentBook {
                path: "/b/user_book1.ybb".to_string(),
                reports_reading: true
            })
        );
        let plan = with_book(&v900, "/b/my_book.ybb", Accepts);
        assert_eq!(value(&plan, "BookFile"), Some("no_book"));
        assert!(plan.warnings.contains(&StartWarning::BookNameNotInVars {
            file: "my_book.ybb".to_string()
        }));
    }

    #[test]
    fn a_path_option_takes_the_path_and_an_engine_without_one_is_switched_off() {
        for line in [
            "option name BookFile type string default book.db",
            "option name Book_File type filename default book.db",
        ] {
            let option = [one(line)];
            let plan = with_book(&option, "/b/b.db", Unchecked);
            assert_eq!(sent(&plan), [(option[0].name.as_str(), "/b/b.db")]);
            assert!(plan.sent_book.is_some_and(|book| !book.reports_reading));
        }
        let own_book = [one("option name OwnBook type check default true")];
        let plan = with_book(&own_book, "/b/b.db", Unchecked);
        assert_eq!(sent(&plan), [("OwnBook", "false")]);
        assert_eq!(plan.warnings, [StartWarning::BookNotSupported]);
    }

    #[test]
    fn of_two_names_for_one_role_the_same_one_is_used_in_any_order() {
        let mut options = vec![
            one("option name Book_File type string default a"),
            one("option name OwnBook type check default true"),
            one("option name BookFile type string default a"),
            one("option name USI_OwnBook type check default true"),
        ];
        for _ in 0..2 {
            let plan = with_book(&options, "/b/b.db", Unchecked);
            assert_eq!(
                sent(&plan),
                [("BookFile", "/b/b.db"), ("USI_OwnBook", "true")]
            );
            options.reverse();
        }
    }

    #[test]
    fn the_path_check_is_needed_only_for_a_db_outside_the_vars() {
        let check = |declared: &[EngineOption], path: &str, use_in_analysis| {
            let book = BookChoice {
                path: path.to_string(),
                use_in_analysis,
            };
            book_option_to_check(declared, Some(&book))
        };
        let v900 = declared(V900);
        assert_eq!(check(&v900, "/b/my.db", true).as_deref(), Some("BookFile"));
        assert_eq!(check(&v900, "/b/my.db", false), None);
        assert_eq!(check(&v900, "/b/User_Book1.db", true), None);
        assert_eq!(check(&v900, "/b/my.ybb", true), None);
        assert_eq!(check(&declared(ZERMELO), "/b/my.db", true), None);
        let no_dir = [one("option name BookFile type combo default a.db var a.db")];
        assert_eq!(check(&no_dir, "/b/my.db", true), None);
        assert_eq!(book_option_to_check(&v900, None), None);
    }

    #[test]
    fn the_lines_of_the_real_engine_tell_whether_the_book_was_loaded() {
        let lines: Vec<String> = BOOK_LINES.lines().map(str::to_string).collect();
        let warning = |line: usize, path: &str, reports_reading| {
            let book = SentBook {
                path: path.to_string(),
                reports_reading,
            };
            book.load_warning(&lines[line..=line])
        };
        let li = "/Users/me/test_shogi_engine/li/book";
        let ybb = "/Users/me/ShogiAi/TuyouraOu11Plus-20261031/book/user_book1.ybb";
        let aoba = "/Users/me/ShogiAi/AobaNNUE/book/user_book1.ybb";
        let only = "/Users/me/ShogiAi/YbbOnly/book/user_book1.ybb";
        let standard = || "standard_book.db".to_string();
        let user = || "user_book1.ybb".to_string();
        assert_eq!(warning(2, &format!("{li}/user_book1.db"), true), None);
        assert_eq!(
            warning(3, &format!("{li}/standard_book.db"), false),
            Some(StartWarning::BookNotLoaded { file: standard() })
        );
        assert_eq!(
            warning(2, &format!("{li}/standard_book.db"), true),
            Some(StartWarning::BookLoadUnconfirmed { file: standard() })
        );
        assert_eq!(warning(2, &format!("{li}/standard_book.db"), false), None);
        assert_eq!(warning(5, ybb, true), None);
        assert_eq!(
            warning(6, aoba, true),
            Some(StartWarning::BookLoadUnconfirmed { file: user() }),
            "同じ名前の .db を読み込んだ"
        );
        assert_eq!(
            warning(8, only, true),
            Some(StartWarning::BookNotLoaded { file: user() }),
            "V9.00 は .db のパスで失敗を返す"
        );
    }

    #[test]
    fn both_versions_of_the_standard_engine_declare_the_book_alike() {
        let lines = |text: &'static str| -> Vec<&str> {
            text.lines()
                .filter(|l| l.contains("name BookDir ") || l.contains("name BookFile "))
                .collect()
        };
        assert_eq!(lines(V830).len(), 2);
        assert_eq!(lines(V830), lines(V900));
    }

    #[test]
    fn values_of_the_app_win_and_go_only_to_declared_options() {
        let user = [
            ("USI_Ponder", "true"),
            ("EvalDir", "/old"),
            ("BookFile", "yaneura_book1.db"),
            ("BookDir", "/old/book"),
        ];
        let plan = plan(
            &declared(V900),
            &choose(file("/ai/nn.bin"), None, &user),
            Unchecked,
        );
        assert_eq!(value(&plan, "USI_Ponder"), Some("false"));
        assert_eq!(value(&plan, "ConsiderationMode"), Some("true"));
        assert_eq!(value(&plan, "EvalDir"), Some("/ai"));
        assert_eq!(value(&plan, "BookFile"), Some("no_book"));
        assert_eq!(value(&plan, "BookDir"), None);
        for (name, _) in user {
            let name = name.to_string();
            assert!(plan
                .warnings
                .contains(&StartWarning::OverriddenByBinding { name }));
        }
        let zermelo = super::plan(&declared(ZERMELO), &choose(None, None, &[]), Unchecked);
        assert_eq!(sent(&zermelo), [("USI_Ponder", "false")]);
    }

    #[test]
    fn user_values_follow_the_table_shared_with_the_frontend() {
        let cases: Vec<serde_json::Value> =
            serde_json::from_str(include_str!("../../tests/fixtures/option_fit_cases.json"))
                .expect("表");
        assert!(cases.len() >= 10);
        for case in cases {
            let option = one(case["line"].as_str().expect("line"));
            assert_eq!(
                serde_json::to_value(UsiOptionDef::from(&option)).expect("def"),
                case["def"],
                "{case}"
            );
            let got = match fit(&option, case["value"].as_str().expect("value")) {
                (Some(sent), None) => serde_json::json!({ "sent": sent }),
                (Some(sent), Some(_)) => serde_json::json!({ "clamped": sent }),
                (None, None) => serde_json::json!({ "dropped": "button" }),
                (None, Some(warning)) => {
                    let warning = serde_json::to_value(warning).expect("warning");
                    serde_json::json!({ "dropped": warning["kind"] })
                }
            };
            assert_eq!(got, case["expect"], "{case}");
        }
    }

    #[test]
    fn a_name_the_engine_does_not_declare_and_a_button_are_not_sent() {
        let options = [one("option name Clear_Hash type button")];
        let user = choose(None, None, &[("Clear_Hash", ""), ("Nope", "1")]);
        let plan = plan(&options, &user, Unchecked);
        assert_eq!(sent(&plan), []);
        let name = "Nope".to_string();
        assert_eq!(plan.warnings, [StartWarning::NotDeclared { name }]);
    }

    #[test]
    fn the_order_is_user_values_then_eval_then_book_then_fixed() {
        let user = [("MultiPV", "2"), ("Threads", "4")];
        let selection = choose(file("/ai/nn.bin"), Some(("/b/user_book1.db", true)), &user);
        let plan = plan(&declared(V900), &selection, Unchecked);
        let names: Vec<_> = sent(&plan).into_iter().map(|(name, _)| name).collect();
        let expected = "Threads MultiPV EvalDir BookDir BookFile USI_OwnBook IgnoreBookPly \
                        ConsiderationMode USI_Ponder";
        assert_eq!(names, expected.split_whitespace().collect::<Vec<_>>());
    }

    #[test]
    fn reserved_names_are_the_options_the_app_decides() {
        let fixed = choose(None, None, &[]).fixed;
        let names = reserved_names(&declared(V900), &fixed);
        for name in [
            "EvalDir",
            "BookDir",
            "BookFile",
            "USI_OwnBook",
            "ConsiderationMode",
        ] {
            assert!(names.iter().any(|n| n == name), "{name}");
        }
        assert!(!names.iter().any(|n| n == "Threads"));
        assert_eq!(
            reserved_names(&declared(ZERMELO), &fixed),
            ["USI_Ponder", "EvalFile"]
        );
    }

    #[test]
    fn loading_options_and_options_without_a_default_need_a_restart() {
        let needs = |line: &str| needs_restart(&one(line));
        for line in [
            "option name EvalDir type string default eval",
            "option name EvalFile type string default nn.bin",
            "option name BookFile type combo default a var a",
            "option name BookDir type string default book",
            "option name USI_OwnBook type check default true",
            "option name DebugLogFile type filename default x",
            "option name Depth type spin min 1 max 8",
        ] {
            assert!(needs(line), "{line}");
        }
        for line in [
            "option name MultiPV type spin default 1 min 1 max 600",
            "option name ConsiderationMode type check default false",
            "option name USI_Ponder type check default false",
            "option name Clear type button",
        ] {
            assert!(!needs(line), "{line}");
        }
    }

    #[test]
    fn values_needing_a_restart_ignore_the_rest_and_the_order() {
        let v900 = declared(V900);
        let values = |list: &[(&str, &str)]| {
            let list: Vec<_> = list.iter().map(|(name, value)| set(name, *value)).collect();
            values_needing_restart(&v900, &list)
        };
        let base = values(&[("EvalDir", "/a"), ("BookFile", "no_book"), ("Threads", "1")]);
        assert_eq!(base.len(), 2);
        let other = values(&[("Nope", "1"), ("BookFile", "no_book"), ("EvalDir", "/a")]);
        assert_eq!(base, other);
        assert_ne!(base, values(&[("EvalDir", "/b"), ("BookFile", "no_book")]));
        for (name, needs) in [("DNN_Model1", true), ("EvalFile", true), ("Style", false)] {
            let line = format!("option name {name} type combo default a var a var b");
            let values = values_needing_restart(&[one(&line)], &[set(name, "b")]);
            assert_eq!(values.len(), usize::from(needs), "{name}");
        }
    }

    #[test]
    fn resending_resets_only_the_dropped_names_first() {
        let v900 = declared(V900);
        let old = [set("ConsiderationMode", "true"), set("MultiPV", "3")];
        let next = [set("MultiPV", "5")];
        assert_eq!(
            values_to_resend(&v900, &old, &next),
            [set("ConsiderationMode", "false"), set("MultiPV", "5")]
        );
        assert_eq!(values_to_resend(&v900, &old, &old), old);
    }
}
