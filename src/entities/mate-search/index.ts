export { MateSearchProvider } from "@/entities/mate-search/model/provider";
export { useMateSearch } from "@/entities/mate-search/model/useMateSearch";
export { isRunning as isMateSearchRunning } from "@/entities/mate-search/model/reducer";
export type {
  MateOutcome,
  MateSearchAvailability,
  MateSearchState,
} from "@/entities/mate-search/model/types";
export { MATE_SEARCH_LIMITS, resolveMateSearchLimit } from "@/entities/mate-search/lib/limit";
