import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { initSync } from "oxshogi";

// テストでは `fetch` で .wasm を取れないので、バイト列を渡して同期で読み込む
const wasmPath = createRequire(import.meta.url).resolve("oxshogi/oxshogi_wasm_bg.wasm");
initSync({ module: readFileSync(wasmPath) });
