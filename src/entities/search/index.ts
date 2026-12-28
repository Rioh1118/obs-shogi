export type { CursorLite, PositionHit } from "@/shared/api/wire.gen";

export { cursorFromLite } from "@/entities/search/lib/cursorAdapter";

export { indexHealth } from "@/entities/search/lib/indexHealth";
export { pickWarns } from "@/entities/search/lib/pickWarns";
export type { IndexHealth } from "@/entities/search/lib/indexHealth";

export { PositionSearchProvider } from "@/entities/search/model/provider";
export { usePositionSearch } from "@/entities/search/model/usePositionSearch";

export type { IndexWarnPayload } from "@/shared/api/wire.gen";
export type { IndexUiState } from "@/entities/search/model/types";
