import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { initSync } from "oxshogi";

// oxshogi の既定の初期化は、`fetch` で `.wasm` を取得する。Node.js では、`.wasm` を読み込んで `initSync` に渡す
// （oxshogi の npm のパッケージの README）。
const wasmPath = createRequire(import.meta.url).resolve("oxshogi/oxshogi_wasm_bg.wasm");
initSync({ module: readFileSync(wasmPath) });
