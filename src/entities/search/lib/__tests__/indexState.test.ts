import { describe, expect, it } from "vitest";

import { isIndexBusy } from "@/entities/search/lib/indexState";

describe("isIndexBusy", () => {
  it.each(["Restoring", "Building", "Updating"] as const)("%s は動いている", (state) => {
    expect(isIndexBusy(state)).toBe(true);
  });

  it.each(["Empty", "Ready"] as const)("%s は動いていない", (state) => {
    expect(isIndexBusy(state)).toBe(false);
  });
});
