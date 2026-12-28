import initWasm from "oxshogi";

/** `oxshogi` の WebAssembly を読み込む。`oxshogi` の他の関数は、この関数が完了した後だけ呼び出せる。 */
export async function loadOxshogi(): Promise<void> {
  await initWasm();
}
