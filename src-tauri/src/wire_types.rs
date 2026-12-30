//! Rust の型、イベントの名前、上限の値から、TypeScript の宣言を生成する。
//!
//! `npm run wire:types` が、環境変数 `WIRE_TYPES_OUT` のファイルに書き込んで、`src/shared/api/wire.gen.ts` にする。

use std::collections::BTreeMap;
use std::fmt::Write as _;

use ts_rs::{Config, TypeVisitor, TS};

use crate::book::error::BookError;
use crate::book::types::{
    BookHandleInput, BookInfo, BookLine, BookMove, LookupBookMovesInput, OpenBookInput,
    WalkBookLinesInput,
};
use crate::engine::commands as engine_events;
use crate::engine::game::types::{
    GameEvent, GameSettings, GameSnapshot, MAX_NAME_BYTES, MAX_TIME_MS,
};
use crate::engine::wire::{
    AnalysisUpdate, EngineAnswered, EngineExited, EngineUnresponsive, MateSearchFinished,
    MateSearchUpdate, MateStartFailure, ProbeOutcome, StartFailure, StartOutcome, StopOutcome,
};
use crate::engine_files::index::EngineFilesIndex;
use crate::kifu::commands::file::{WriteKifuRequest, WriteKifuResponse};
use crate::kifu::commands::headers::HeaderRequest;
use crate::kifu::headers::HeaderRead;
use crate::search::status::IndexStatePayload;
use crate::search::types as search;
use crate::search::warnings::IndexWarnPayload;
use crate::workspace::events::{EVT_WORKSPACE_CHANGED, EVT_WORKSPACE_WATCH_CHANGED};
use crate::workspace::types::FileTreeNode;
use crate::workspace::watch::WatchStatus;

struct Declarations {
    config: Config,
    by_name: BTreeMap<String, String>,
}

impl TypeVisitor for Declarations {
    fn visit<T: TS + 'static + ?Sized>(&mut self) {
        // `String` や `Vec` など、ts-rs が定義した型は、宣言がない。
        if T::output_path().is_none() {
            return;
        }
        let name = T::ident(&self.config);
        if self.by_name.contains_key(&name) {
            return;
        }
        let declaration = format!(
            "{}export {}\n",
            T::docs().unwrap_or_default(),
            T::decl(&self.config)
        );
        self.by_name.insert(name, declaration);
        T::visit_dependencies(self);
    }
}

/// Tauri コマンドとイベントが直接使用する型を渡す。フィールドの型は、自動で宣言に含める。
macro_rules! declarations_of {
    ($($root:ty),+ $(,)?) => {{
        let mut found = Declarations {
            config: Config::default().with_large_int("number"),
            by_name: BTreeMap::new(),
        };
        $( found.visit::<$root>(); )+
        found.by_name
    }};
}

fn declarations() -> BTreeMap<String, String> {
    declarations_of![
        ::fs::error::FsError,
        settings::keybindings::edit::KeybindingsEdit,
        settings::keybindings::edit::SaveOutcome,
        settings::presets::types::LoadedPresets,
        settings::presets::types::SaveFailure,
        settings::updater::UpdaterState,
        EngineFilesIndex,
        BookError,
        BookHandleInput,
        BookInfo,
        BookLine,
        BookMove,
        LookupBookMovesInput,
        OpenBookInput,
        WalkBookLinesInput,
        AnalysisUpdate,
        EngineAnswered,
        EngineExited,
        EngineUnresponsive,
        GameEvent,
        GameSettings,
        GameSnapshot,
        MateSearchFinished,
        MateSearchUpdate,
        MateStartFailure,
        ProbeOutcome,
        StartFailure,
        StartOutcome,
        StopOutcome,
        WriteKifuRequest,
        WriteKifuResponse,
        search::CancelSearchInput,
        search::IndexProgressPayload,
        IndexStatePayload,
        IndexWarnPayload,
        search::OpenProjectInput,
        search::OpenProjectOutput,
        search::SearchBeginPayload,
        search::SearchChunkPayload,
        search::SearchEndPayload,
        search::SearchErrorPayload,
        search::SearchPositionInput,
        search::SearchPositionOutput,
        FileTreeNode,
        HeaderRead,
        HeaderRequest,
        WatchStatus,
    ]
}

/// 名前と、TypeScript の式で表した値。
fn constants() -> Vec<(&'static str, String)> {
    macro_rules! literal {
        ($($name:ident),+ $(,)?) => {
            vec![$( (stringify!($name), format!("{:?}", $name)) ),+]
        };
    }
    use engine_events::{
        EVT_ANALYSIS_COMPLETE, EVT_ANALYSIS_UPDATE, EVT_ENGINE_ANSWERED, EVT_ENGINE_EXITED,
        EVT_ENGINE_UNRESPONSIVE, EVT_GAME, EVT_MATE_SEARCH_ENGINE_ENDED, EVT_MATE_SEARCH_FINISHED,
        EVT_MATE_SEARCH_UPDATE,
    };
    use search::{
        EVT_INDEX_PROGRESS, EVT_INDEX_STATE, EVT_INDEX_WARN, EVT_SEARCH_BEGIN, EVT_SEARCH_CHUNK,
        EVT_SEARCH_END, EVT_SEARCH_ERROR,
    };
    literal![
        EVT_ANALYSIS_COMPLETE,
        EVT_ANALYSIS_UPDATE,
        EVT_ENGINE_ANSWERED,
        EVT_ENGINE_EXITED,
        EVT_ENGINE_UNRESPONSIVE,
        EVT_GAME,
        EVT_INDEX_PROGRESS,
        EVT_INDEX_STATE,
        EVT_INDEX_WARN,
        EVT_MATE_SEARCH_ENGINE_ENDED,
        EVT_MATE_SEARCH_FINISHED,
        EVT_MATE_SEARCH_UPDATE,
        EVT_SEARCH_BEGIN,
        EVT_SEARCH_CHUNK,
        EVT_SEARCH_END,
        EVT_SEARCH_ERROR,
        EVT_WORKSPACE_CHANGED,
        EVT_WORKSPACE_WATCH_CHANGED,
        MAX_NAME_BYTES,
        MAX_TIME_MS,
    ]
}

fn typescript() -> String {
    let mut out = String::from(
        "// `npm run wire:types` が Rust の宣言から生成する。手作業で変更しない。\n\
         // 説明の `None` は `null` を示す。列挙型の値ごとの説明は、Rust の宣言にある。\n\n",
    );
    for (name, value) in constants() {
        writeln!(out, "export const {name} = {value};").expect("String への書き込み");
    }
    for declaration in declarations().values() {
        write!(out, "\n{declaration}").expect("String への書き込み");
    }
    out
}

#[test]
fn the_declarations_are_written_for_the_frontend() {
    let source = typescript();
    assert!(source.contains("export type FsErrorCode ="));

    if let Some(path) = std::env::var_os("WIRE_TYPES_OUT") {
        std::fs::write(path, source).expect("WIRE_TYPES_OUT に書き込めない");
    }
}
