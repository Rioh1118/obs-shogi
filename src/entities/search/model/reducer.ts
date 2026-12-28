import type { IndexWarnPayload } from "@/entities/search/api/events";
import type { FilePathEntry, RequestId } from "@/entities/search/api/ids";
import type {
  Action,
  FilePathById,
  SearchSession,
  SearchState,
} from "@/entities/search/model/types";

export type DropSearchAction = Extract<Action, { type: "open_start" | "clear_search" }>;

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

function sessionOrNew(sessions: SearchState["sessions"], requestId: RequestId): SearchSession {
  return sessions[requestId] ?? { requestId, stale: false, isDone: false, error: null, chunks: [] };
}

function finishSession(
  state: SearchState,
  requestId: RequestId,
  error: string | null,
): SearchState {
  const session = state.sessions[requestId];
  if (!session) return state;
  return {
    ...state,
    sessions: {
      ...state.sessions,
      [requestId]: { ...session, isDone: true, error: error ?? session.error },
    },
  };
}

function mergeFiles(base: FilePathById, files: FilePathEntry[]): FilePathById {
  if (!files.length) return base;

  let next: FilePathById | null = null;

  for (const f of files) {
    const prev = base[f.fileId];
    if (prev !== f.absPath) {
      if (!next) next = { ...base };
      next[f.fileId] = f.absPath;
    }
  }

  return next ?? base;
}

const WARNS_KEPT = 200;

const PLACE_KEPT = 20;

function warnKey(w: IndexWarnPayload) {
  return `${w.kind}\u0000${w.path}\u0000${w.message}`;
}

function appendWarn(warns: IndexWarnPayload[], next: IndexWarnPayload) {
  const key = warnKey(next);
  const withoutDup = warns.filter((w) => warnKey(w) !== key);
  const grown = [...withoutDup, next];
  if (grown.length <= WARNS_KEPT) return grown;

  const allPlaces = grown.filter((w) => w.kind === "place");
  const places = allPlaces.slice(Math.max(0, allPlaces.length - PLACE_KEPT));

  const allFiles = grown.filter((w) => w.kind !== "place");
  const fileSlots = Math.max(0, WARNS_KEPT - places.length);
  const files = allFiles.slice(Math.max(0, allFiles.length - fileSlots));

  const keep = new Set([...places, ...files]);
  return grown.filter((w) => keep.has(w));
}

export function reducer(state: SearchState, action: Action): SearchState {
  switch (action.type) {
    case "index_state": {
      const p = action.payload;
      const isReady = p.state === "Ready";
      return {
        ...state,
        index: {
          ...state.index,
          state: p.state,
          dirtyCount: p.dirtyCount,
          scanFailed: p.scanFailed,
          partiallyUnreadable: p.partiallyUnreadable,
          indexedFiles: p.indexedFiles,
          totalFiles: p.totalFiles,
          doneFiles: isReady ? p.totalFiles : Math.min(state.index.doneFiles, p.totalFiles),
        },
      };
    }

    case "index_progress": {
      const p = action.payload;
      return {
        ...state,
        index: {
          ...state.index,
          currentPath: p.currentPath || state.index.currentPath,
          doneFiles: p.doneFiles,
          totalFiles: state.index.totalFiles > 0 ? state.index.totalFiles : p.totalFiles,
        },
      };
    }

    case "index_warn":
      return { ...state, warns: appendWarn(state.warns, action.payload) };

    case "clear_warns":
      return { ...state, warns: [] };

    case "open_start":
      return { ...state, openError: null, filePathById: {}, sessions: {}, warns: [] };

    case "open_error":
      return { ...state, openError: action.payload.message };

    case "search_begin": {
      const { requestId, stale } = action.payload;
      const session = sessionOrNew(state.sessions, requestId);
      return {
        ...state,
        sessions: {
          ...state.sessions,
          [requestId]: { ...session, stale, isDone: false, error: null },
        },
      };
    }

    case "search_chunks": {
      const { requestId, chunks, files } = action.payload;
      const session = sessionOrNew(state.sessions, requestId);
      return {
        ...state,
        filePathById: mergeFiles(state.filePathById, files),
        sessions: {
          ...state.sessions,
          [requestId]: { ...session, chunks: [...session.chunks, ...chunks] },
        },
      };
    }

    case "search_requested": {
      const { requestId } = action.payload;
      return {
        ...state,
        sessions: { ...state.sessions, [requestId]: sessionOrNew(state.sessions, requestId) },
      };
    }

    case "search_end":
      return finishSession(state, action.payload.requestId, null);

    case "search_error":
      return finishSession(state, action.payload.requestId, action.payload.message);

    case "clear_search": {
      const rid = action.payload.requestId;
      if (!state.sessions[rid]) return state;

      const sessions = { ...state.sessions };
      delete sessions[rid];
      return { ...state, sessions };
    }
  }
}
