export type { CursorLite, IndexWarnPayload, PositionHit } from "@/shared/api/wire.gen";

export { cursorFromLite } from "@/entities/search/lib/cursorAdapter";
export { indexHealth, type IndexHealth } from "@/entities/search/lib/indexHealth";
export { pickWarns } from "@/entities/search/lib/pickWarns";

export { PositionSearchProvider } from "@/entities/search/model/provider";
export type { IndexUiState } from "@/entities/search/model/types";
export { usePositionSearch } from "@/entities/search/model/usePositionSearch";
