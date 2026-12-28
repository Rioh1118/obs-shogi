export type { CursorLite, PositionHit } from "@/entities/search/api/ids";

export { cursorFromLite } from "@/entities/search/lib/cursorAdapter";

export { indexHealth } from "@/entities/search/lib/indexHealth";
export { pickWarns } from "@/entities/search/lib/pickWarns";
export type { IndexHealth } from "@/entities/search/lib/indexHealth";

export { PositionSearchProvider } from "@/entities/search/model/provider";
export { usePositionSearch } from "@/entities/search/model/usePositionSearch";

export type { IndexWarnPayload } from "@/entities/search/api/events";
export type { IndexUiState } from "@/entities/search/model/types";
