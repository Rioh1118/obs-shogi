import type { FileTreeAction, FileTreeNode, FileTreeState } from "@/entities/file-tree/model/types";
import { findNode } from "@/entities/file-tree/lib/findNodeChain";

export const initialState: FileTreeState = {
  fileTree: null,
  selectedNode: null,
  activeKifuPath: null,
  jkfData: null,
  kifuFormat: null,
  expandedNodes: new Set<string>(),
  isLoading: false,
  menu: null,
  renamingPath: null,
  creatingDirParentPath: null,
  error: null,
  kifuError: null,
  conflict: null,
};

export function reducer(state: FileTreeState, action: FileTreeAction): FileTreeState {
  switch (action.type) {
    case "loading":
      return { ...state, isLoading: true, error: null };

    case "kifu_loading":
      return { ...state, kifuError: null };

    case "tree_loaded":
      return {
        ...state,
        fileTree: action.payload,
        renamingPath: listedOrNull(action.payload, state.renamingPath),
        isLoading: false,
        error: null,
      };

    case "tree_refreshed":
      return {
        ...state,
        fileTree: action.payload,
        renamingPath: listedOrNull(action.payload, state.renamingPath),
        menu: carryMenu(state, action.payload),
      };

    case "refresh_failed":
      if (state.error) return state;
      return { ...state, error: { from: "reload", error: action.payload } };

    case "node_selected":
      return {
        ...state,
        selectedNode: action.payload,
      };

    case "kifu_opened":
      return {
        ...state,
        activeKifuPath: action.payload.path,
        jkfData: action.payload.jkfData,
        kifuFormat: action.payload.format,
        isLoading: false,
        kifuError: null,
        error: null,
      };

    case "kifu_closed":
      return {
        ...state,
        activeKifuPath: null,
        jkfData: null,
        kifuFormat: null,
      };

    case "node_expanded":
      return {
        ...state,
        expandedNodes: new Set([...state.expandedNodes, action.payload]),
      };

    case "node_collapsed": {
      const next = new Set(state.expandedNodes);
      next.delete(action.payload);
      return { ...state, expandedNodes: next };
    }

    case "menu_opened":
      return { ...state, menu: action.payload };

    case "menu_closed":
      return { ...state, menu: null };

    case "rename_started":
      return { ...state, renamingPath: action.payload };

    case "rename_ended":
      return { ...state, renamingPath: null };

    case "create_dir_started":
      return { ...state, creatingDirParentPath: action.payload };

    case "create_dir_ended":
      return { ...state, creatingDirParentPath: null };

    case "nodes_expanded":
      return {
        ...state,
        expandedNodes: new Set([...state.expandedNodes, ...action.payload]),
      };

    case "selected_node_reconciled":
      return {
        ...state,
        selectedNode: action.payload,
      };

    case "active_kifu_reconciled":
      return {
        ...state,
        activeKifuPath: action.payload.path,
        jkfData: action.payload.path === null ? null : state.jkfData,
        kifuFormat: action.payload.path === null ? null : state.kifuFormat,
      };

    case "error":
      if (state.conflict) {
        return { ...state, isLoading: false };
      }
      return {
        ...state,
        isLoading: false,
        menu: null,
        renamingPath: null,
        creatingDirParentPath: null,
        error: { from: "operation", error: action.payload },
      };

    case "reload_failed":
      return { ...state, isLoading: false, error: { from: "reload", error: action.payload } };

    case "load_superseded":
      return { ...state, isLoading: false };

    case "error_cleared":
      return { ...state, error: null };

    case "kifu_error":
      return { ...state, kifuError: action.payload };

    case "kifu_error_cleared":
      return { ...state, kifuError: null };

    case "conflict_opened":
      return {
        ...state,
        isLoading: false,
        menu: null,
        renamingPath: null,
        creatingDirParentPath: null,
        conflict: action.payload,
      };

    case "conflict_closed":
      return {
        ...state,
        menu: null,
        renamingPath: null,
        creatingDirParentPath: null,
        conflict: null,
      };

    default:
      throw new Error("Unknown action type");
  }
}

function listedOrNull(nextTree: FileTreeNode, path: string | null): string | null {
  return path !== null && findNode(nextTree, path) ? path : null;
}

function carryMenu(state: FileTreeState, nextTree: FileTreeNode): FileTreeState["menu"] {
  if (!state.menu) return null;
  const node = findNode(nextTree, state.menu.node.path);
  return node ? { ...state.menu, node } : null;
}
