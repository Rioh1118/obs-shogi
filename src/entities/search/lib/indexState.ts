import type { IndexState } from "@/entities/search/api/events";

const BUSY: Record<IndexState, boolean> = {
  Empty: false,
  Restoring: true,
  Building: true,
  Ready: false,
  Updating: true,
};

export const isIndexBusy = (s: IndexState): boolean => BUSY[s];
