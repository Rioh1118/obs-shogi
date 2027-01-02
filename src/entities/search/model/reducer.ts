import type { RequestId } from "@/entities/search/api/ids";
import type { SearchSession, SearchState } from "@/entities/search/model/types";
import { appendWarn } from "@/entities/search/model/warns";
import type {
  FilePathEntry,
  IndexProgressPayload,
  IndexStatePayload,
  IndexWarnPayload,
  PositionHit,
  SearchBeginPayload,
  SearchEndPayload,
  SearchErrorPayload,
} from "@/shared/api/wire.gen";

export type Action =
  | { type: "index_state"; payload: IndexStatePayload }
  | { type: "index_progress"; payload: IndexProgressPayload }
  | { type: "index_warn"; payload: IndexWarnPayload }
  | { type: "clear_warns" }
  | { type: "open_start" }
  | { type: "open_error"; payload: { message: string } }
  | { type: "search_requested"; payload: { requestId: RequestId } }
  | { type: "search_begin"; payload: SearchBeginPayload }
  | {
      type: "search_hits";
      payload: { requestId: RequestId; hits: PositionHit[]; files: FilePathEntry[] };
    }
  | { type: "search_end"; payload: SearchEndPayload }
  | { type: "search_error"; payload: SearchErrorPayload }
  | { type: "clear_search"; payload: { requestId: RequestId } };

export const NO_HITS: PositionHit[] = [];

export const initialState: SearchState = {
  index: {
    state: "Empty",
    dirtyCount: 0,
    scanFailed: false,
    partiallyUnreadable: false,
    indexedFiles: 0,
    totalFiles: 0,
    doneFiles: 0,
    currentPath: null,
  },
  warns: [],
  filePathById: {},
  openError: null,
  sessions: {},
};

export function reducer(state: SearchState, action: Action): SearchState {
  switch (action.type) {
    case "index_state": {
      const { payload } = action;
      const { currentPath } = state.index;
      const isNewUpdate = state.index.state === "Ready" && payload.state === "Updating";
      const doneFiles = isNewUpdate ? 0 : state.index.doneFiles;
      return {
        ...state,
        index: {
          ...payload,
          currentPath,
          doneFiles:
            payload.state === "Ready"
              ? payload.totalFiles
              : Math.min(doneFiles, payload.totalFiles),
        },
      };
    }

    case "index_progress": {
      const { currentPath, doneFiles, totalFiles } = action.payload;
      return {
        ...state,
        index: {
          ...state.index,
          currentPath: currentPath || state.index.currentPath,
          doneFiles,
          totalFiles: state.index.totalFiles || totalFiles,
        },
      };
    }

    case "index_warn":
      return { ...state, warns: appendWarn(state.warns, action.payload) };

    case "clear_warns":
      return { ...state, warns: [] };

    case "open_start":
      return { ...initialState, index: state.index };

    case "open_error":
      return { ...state, openError: action.payload.message };

    case "search_requested":
      return withSession(state, action.payload.requestId, {});

    case "search_begin": {
      const { requestId, stale } = action.payload;
      return withSession(state, requestId, { stale, isDone: false, error: null });
    }

    case "search_hits": {
      const { requestId, hits, files } = action.payload;
      const before = state.sessions[requestId]?.hits ?? NO_HITS;
      return {
        ...withSession(state, requestId, { hits: [...before, ...hits] }),
        filePathById: withPaths(state.filePathById, files),
      };
    }

    case "search_end": {
      const { requestId } = action.payload;
      if (!state.sessions[requestId]) return state;
      return withSession(state, requestId, { isDone: true });
    }

    case "search_error": {
      const { requestId, message } = action.payload;
      if (!state.sessions[requestId]) return state;
      return withSession(state, requestId, { isDone: true, error: message });
    }

    case "clear_search": {
      const { requestId } = action.payload;
      if (!state.sessions[requestId]) return state;
      const { [requestId]: _, ...sessions } = state.sessions;
      return { ...state, sessions };
    }
  }
}

function withSession(
  state: SearchState,
  requestId: RequestId,
  changed: Partial<Omit<SearchSession, "requestId">>,
): SearchState {
  const session = state.sessions[requestId] ?? {
    requestId,
    stale: false,
    isDone: false,
    error: null,
    hits: NO_HITS,
  };
  return { ...state, sessions: { ...state.sessions, [requestId]: { ...session, ...changed } } };
}

function withPaths(
  paths: SearchState["filePathById"],
  files: FilePathEntry[],
): SearchState["filePathById"] {
  const changed = files.filter((f) => paths[f.fileId] !== f.absPath);
  if (changed.length === 0) return paths;
  return { ...paths, ...Object.fromEntries(changed.map((f) => [f.fileId, f.absPath])) };
}
