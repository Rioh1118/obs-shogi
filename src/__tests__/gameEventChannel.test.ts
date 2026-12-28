import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { rustFile, SRC } from "@/__tests__/walk";

const RUST_SITE = rustFile("engine", "commands", "game.rs");
const TS_SITE = join(SRC, "entities", "game-session", "api", "events.ts");

function channelIn(path: string): string {
  const source = readFileSync(path, "utf8");
  const hit = source.match(/GAME_EVENT[^=]*=\s*"([^"]+)"/);

  expect(hit, `${path} に GAME_EVENT の定義が見つからない`).not.toBeNull();
  return hit![1];
}

describe("game-event のチャンネル名", () => {
  it("Rust と TS で同じ綴りを使っている", () => {
    const rust = channelIn(RUST_SITE);
    const ts = channelIn(TS_SITE);

    expect(rust, "Rust 側の綴りを読めていない").not.toBe("");
    expect(ts, `綴りが食い違うと、対局は何も届かないまま進む（Rust: ${rust}）`).toBe(rust);
  });
});
