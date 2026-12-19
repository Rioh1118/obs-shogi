import { readFileSync } from "node:fs";
import { relative } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { REPO_ROOT, SRC, tsFiles } from "@/__tests__/walk";

/**
 * キーのハンドラの書き方（`docs/spec/features/keybindings.md` の「受けない条件」と第1の刻み）。
 *
 * レジストリの割り当ては `useKeybindingReceiver` が `window` で泡立ち（bubble）の最後に受け、
 * 部品が受けたキーは `defaultPrevented` で見分けて降りる。これが成り立つには3つが要る。
 *
 * 1. **キーのハンドラは `stopPropagation()` を呼ばない。** 呼ぶと `document` にも `window` にも
 *    届かず、`Modal` の Esc も、文字の欄の中でも効くはずのレジストリの操作（⌘, など）も止まる。
 *    消費したいときは `e.preventDefault()`。消費しないなら何もしない。
 *    `useKeybindingReceiver` だけは除く。続けて打つキーの続きを待つ間は、`window` で捕捉して部品より先に受け、
 *    続きのキーと Esc を部品に渡さない（仕様の「続けて打つキー」）
 * 2. **`window` で keydown を聞くのは `useKeybindingReceiver` だけ。** `window` で聞く部品は
 *    登録した順に走るので、`useKeybindingReceiver` より後に走る保証が無い。部品は自分の要素か `document` で聞く
 * 3. **`document` で聞く Escape のハンドラは `defaultPrevented` と日本語入力の変換中を見る。** 見ないと、
 *    ツリーの名前の欄で取り消した Esc で付箋まで閉じる（AC-K68）。変換を取り消す Esc は欄が受けずに上げるので、
 *    `defaultPrevented` だけでは止まらない
 *
 * Escape のハンドラは `"Escape"` の字面で見つける。定数や関数で判定するハンドラは3の検査から外れる
 *
 * **本体の切り出しは TypeScript の parser に任せる。** 自前で字句を数えると、
 * 文字列・テンプレート・正規表現・JSX の `</` を1つずつ手当てすることになり、
 * 落とした1つが「その範囲のハンドラが黙って走査から外れる」形で効く。
 * 偽陰性は件数が増えないだけなので、下限のガードでも拾えない。
 */

/** `window` で keydown と keyup を聞いてよいファイル */
const WINDOW_KEY_LISTENER = "src/entities/keybinding/model/useKeybindingReceiver.ts";

const KEY_EVENTS = new Set(["keydown", "keyup", "keypress"]);
const KEY_ATTRIBUTES = /^onKey(Down|Up|Press)(Capture)?$/;

function parse(file: string, source: string): ts.SourceFile {
  return ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
}

function walk(root: ts.Node, visit: (node: ts.Node) => void) {
  const step = (node: ts.Node) => {
    visit(node);
    ts.forEachChild(node, step);
  };
  step(root);
}

type FunctionWithBody = ts.FunctionLikeDeclaration & { body: ts.Node };

function hasBody(node: ts.Node): node is FunctionWithBody {
  return ts.isFunctionLike(node) && (node as ts.FunctionLikeDeclaration).body !== undefined;
}

/**
 * 式が指す関数。その場の関数か、同じファイルで宣言した名前（`useCallback` で包んだものも）。
 *
 * 別のファイルから props で受け取ったハンドラは辿れない。そちらは宣言の側の型
 * （`KeyboardEvent` を受ける）で拾う
 */
function functionOf(expression: ts.Expression, root: ts.SourceFile): FunctionWithBody | null {
  if (hasBody(expression)) return expression;
  if (ts.isCallExpression(expression)) {
    const first = expression.arguments[0];
    return first && hasBody(first) ? first : null;
  }
  if (!ts.isIdentifier(expression)) return null;

  // 内側の区画から外へ辿る。同じファイルに同じ名前のハンドラが2つあっても（`Modal` は
  // 閉じ込めと Esc の両方を `onKeyDown` と呼ぶ）、呼んだ所から見える方を取る
  for (let scope: ts.Node | undefined = expression.parent; scope; scope = scope.parent) {
    if (!ts.isBlock(scope) && !ts.isSourceFile(scope)) continue;
    for (const statement of scope.statements) {
      if (
        ts.isFunctionDeclaration(statement) &&
        statement.name?.text === expression.text &&
        statement.body
      ) {
        return statement as FunctionWithBody;
      }
      if (!ts.isVariableStatement(statement)) continue;
      for (const declaration of statement.declarationList.declarations) {
        if (
          ts.isIdentifier(declaration.name) &&
          declaration.name.text === expression.text &&
          declaration.initializer
        ) {
          return functionOf(declaration.initializer, root);
        }
      }
    }
  }
  return null;
}

/** `x.addEventListener("keydown", f)` の `x` と `f`。キーでない出来事なら `null` */
function keyListenerCall(
  node: ts.Node,
): { target: string; event: string; handler: ts.Expression } | null {
  if (
    !ts.isCallExpression(node) ||
    !ts.isPropertyAccessExpression(node.expression) ||
    node.expression.name.text !== "addEventListener"
  ) {
    return null;
  }
  const [event, handler] = node.arguments;
  if (!event || !handler || !ts.isStringLiteral(event) || !KEY_EVENTS.has(event.text)) return null;
  return { target: node.expression.expression.getText(), event: event.text, handler };
}

/**
 * Lexical の `editor.registerCommand(KEY_ENTER_COMMAND, fn)` の `fn`。引数の型を書かなくても
 * キーの出来事を受けるので、型では拾えない
 */
function lexicalKeyCommandHandler(node: ts.Node): ts.Expression | null {
  if (
    !ts.isCallExpression(node) ||
    !ts.isPropertyAccessExpression(node.expression) ||
    node.expression.name.text !== "registerCommand"
  ) {
    return null;
  }
  const [command, handler] = node.arguments;
  if (!command || !handler || !/^KEY_\w+_COMMAND$/.test(command.getText())) return null;
  return handler;
}

/** 引数か宣言の型が `KeyboardEvent` の関数 */
function takesKeyboardEvent(node: ts.Node): boolean {
  if (!hasBody(node)) return false;
  const declaredType =
    ts.isVariableDeclaration(node.parent) && node.parent.type ? node.parent.type.getText() : "";
  const parameterType = node.parameters[0]?.type?.getText() ?? "";
  return /Keyboard(Event|EventHandler)\b/.test(`${declaredType} ${parameterType}`);
}

/**
 * ファイルの中のキーのハンドラ。次のどれかに当たる関数の本体
 *
 * - JSX の `onKeyDown` などに渡した関数
 * - `addEventListener("keydown", …)` などに渡した関数
 * - 引数か宣言の型が `KeyboardEvent` の関数
 */
function keyHandlers(root: ts.SourceFile): FunctionWithBody[] {
  const found = new Set<FunctionWithBody>();
  const add = (fn: FunctionWithBody | null) => {
    if (fn) found.add(fn);
  };

  walk(root, (node) => {
    if (
      ts.isJsxAttribute(node) &&
      KEY_ATTRIBUTES.test(node.name.getText()) &&
      node.initializer &&
      ts.isJsxExpression(node.initializer) &&
      node.initializer.expression
    ) {
      add(functionOf(node.initializer.expression, root));
    }
    const listener = keyListenerCall(node);
    if (listener) add(functionOf(listener.handler, root));
    const command = lexicalKeyCommandHandler(node);
    if (command) add(functionOf(command, root));
    if (takesKeyboardEvent(node)) add(node as FunctionWithBody);
  });

  return [...found];
}

/** `document.addEventListener("keydown", f)` の `f` のうち、`"Escape"` を扱うもの */
function documentEscapeHandlers(root: ts.SourceFile): FunctionWithBody[] {
  const found: FunctionWithBody[] = [];
  walk(root, (node) => {
    const listener = keyListenerCall(node);
    if (listener?.target !== "document" || listener.event !== "keydown") return;
    const fn = functionOf(listener.handler, root);
    if (fn && mentionsEscape(fn.body)) found.push(fn);
  });
  return found;
}

/** `window.addEventListener("keydown" | "keyup" | "keypress", …)` の呼び出し */
function windowKeyListeners(root: ts.SourceFile): ts.Node[] {
  const found: ts.Node[] = [];
  walk(root, (node) => {
    const listener = keyListenerCall(node);
    if (listener && /^(window|globalThis|self)$/.test(listener.target)) found.push(node);
  });
  return found;
}

/** `"Escape"` そのもの。コメントや識別子の中の言及は parser が除く */
function mentionsEscape(body: ts.Node): boolean {
  let found = false;
  walk(body, (node) => {
    if (ts.isStringLiteral(node) && node.text === "Escape") found = true;
  });
  return found;
}

/**
 * `x.stopPropagation()` か `x.stopImmediatePropagation()` を呼んでいるか。
 *
 * **字面で探さない。** 本体の字面にはコメントが含まれるので、
 * 「`stopPropagation()` にすると上位が死ぬので使わない」と**理由を書いた**
 * ハンドラが違反として挙がる。実際にこの検査を parser へ移した時点で、
 * 規約どおりに書かれた2件が偽陽性になった
 */
function callsStopPropagation(body: ts.Node): boolean {
  let found = false;
  walk(body, (node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      STOPS_PROPAGATION.has(node.expression.name.text)
    ) {
      found = true;
    }
  });
  return found;
}

const STOPS_PROPAGATION = new Set(["stopPropagation", "stopImmediatePropagation"]);

/**
 * 日本語入力の変換中を見ているか。`isImeComposing(e)` を呼ぶか、`keyCode` を 229 と比べる。
 * `isComposing` だけでは足りない（変換を終えるキーは keyCode 229 で、`isComposing` が偽のまま届くことがある）
 */
function readsImeState(body: ts.Node): boolean {
  let found = false;
  walk(body, (node) => {
    if (ts.isCallExpression(node) && node.expression.getText() === "isImeComposing") found = true;
    if (
      ts.isBinaryExpression(node) &&
      [node.left, node.right].some((side) => side.getText().endsWith(".keyCode")) &&
      [node.left, node.right].some((side) => side.getText() === "229")
    ) {
      found = true;
    }
  });
  return found;
}

function readsDefaultPrevented(body: ts.Node): boolean {
  let found = false;
  walk(body, (node) => {
    if (ts.isPropertyAccessExpression(node) && node.name.text === "defaultPrevented") found = true;
  });
  return found;
}

function where(root: ts.SourceFile, node: ts.Node): string {
  const { line } = root.getLineAndCharacterOfPosition(node.getStart());
  return `${root.fileName}:${line + 1}`;
}

function sources(): ts.SourceFile[] {
  const files = tsFiles(SRC, { includeTests: false });
  expect(files.length, "走査できていない").toBeGreaterThan(100);
  return files.map((file) => parse(relative(REPO_ROOT, file), readFileSync(file, "utf8")));
}

describe("キーのハンドラ", () => {
  it("stopPropagation でキーを握り潰していない", () => {
    const offenders: string[] = [];
    let handlers = 0;

    for (const root of sources()) {
      for (const fn of keyHandlers(root)) {
        handlers += 1;
        if (root.fileName === WINDOW_KEY_LISTENER) continue;
        if (callsStopPropagation(fn.body)) offenders.push(where(root, fn));
      }
    }

    // 切り出しが壊れると0件で緑になる。**下限は壊れ検出**なので現在値と
    // 一致させない。一致させると、ハンドラを正当に減らしたときにここが落ちる
    expect(handlers, `キーのハンドラを ${handlers} 件しか拾えていない`).toBeGreaterThanOrEqual(20);

    expect(
      offenders,
      [
        "キーのハンドラで stopPropagation() を呼んでいる。",
        "document にも window にも届かないので、モーダルの Esc もレジストリの割り当ても止まる。",
        "消費するなら preventDefault()、しないなら何もしないこと。",
        ...offenders,
      ].join("\n"),
    ).toEqual([]);
  });

  it("window でキーを聞くのは useKeybindingReceiver だけ", () => {
    const offenders: string[] = [];
    let receiver = 0;

    for (const root of sources()) {
      for (const call of windowKeyListeners(root)) {
        if (root.fileName === WINDOW_KEY_LISTENER) receiver += 1;
        else offenders.push(where(root, call));
      }
    }

    expect(
      receiver,
      "useKeybindingReceiver が window で聞いていない（走査が壊れている）",
    ).toBeGreaterThan(0);
    expect(
      offenders,
      [
        "window でキーを聞いている。登録した順に走るので、useKeybindingReceiver より後に走る保証が無い。",
        "部品は自分の要素か document で聞き、受けたキーは preventDefault() すること。",
        ...offenders,
      ].join("\n"),
    ).toEqual([]);
  });

  it("document で聞く Escape のハンドラは defaultPrevented と変換中を見る", () => {
    const offenders: string[] = [];
    let handlers = 0;

    for (const root of sources()) {
      for (const fn of documentEscapeHandlers(root)) {
        handlers += 1;
        if (!readsDefaultPrevented(fn.body)) offenders.push(`${where(root, fn)} defaultPrevented`);
        if (!readsImeState(fn.body)) offenders.push(`${where(root, fn)} 変換中`);
      }
    }

    expect(handlers, `Escape のハンドラを ${handlers} 件しか拾えていない`).toBeGreaterThanOrEqual(
      5,
    );
    expect(
      offenders,
      [
        "document で聞く Escape のハンドラが defaultPrevented か変換中（isImeComposing）を見ていない。",
        "内側の部品（ツリーの名前の欄など）が受けた Esc や、変換を取り消す Esc でも閉じてしまう。",
        ...offenders,
      ].join("\n"),
    ).toEqual([]);
  });

  /**
   * 切り出しが壊れると、件数は増えたまま違反だけが消える。既知の違反の形を
   * 直に渡して拾えることを見る。
   *
   * 並べたのは、自前の字句解析で1つずつ落ちていった形（文字列の中の `}`、正規表現の中の
   * 引用符、JSX の `</`）と、ハンドラの渡し方（名前で渡す、`useCallback` で包む、型で示す）。
   */
  it("リテラルや JSX の字面で切り口がずれず、渡し方を問わずハンドラを拾う", () => {
    const source = [
      "function Row() {",
      "  const handleKeyDown = (e) => {",
      '    const brace = "}";',
      '    const escaped = path.replace(/\\\\/g, "x").replace(/"/g, \'y\');',
      "    e.stopPropagation();",
      "  };",
      "  const wrapped = useCallback((e) => { e.stopPropagation(); }, []);",
      "  const typed = (e: KeyboardEvent<HTMLInputElement>) => { e.stopPropagation(); };",
      "  function declared(e) { e.stopPropagation(); }",
      '  document.addEventListener("keydown", declared);',
      "  const notKey = (e: MouseEvent) => { e.stopPropagation(); };",
      "  const immediate = (e: KeyboardEvent) => { e.stopImmediatePropagation(); };",
      "  editor.registerCommand(KEY_ESCAPE_COMMAND, (event) => { event?.stopPropagation(); return true; }, 1);",
      "  return <div onKeyDown={handleKeyDown} onKeyUpCapture={wrapped} onClick={notKey} />;",
      "}",
    ].join("\n");

    const root = parse("sample.tsx", source);
    const handlers = keyHandlers(root);

    expect(handlers.length, "キーのハンドラを拾えていない").toBe(6);
    expect(handlers.every((fn) => callsStopPropagation(fn.body))).toBe(true);
  });

  /** コメントに書いた `stopPropagation()` を呼び出しと数えない */
  it("理由として書かれた stopPropagation を違反にしない", () => {
    const source = [
      "const handleKeyDown = (e: KeyboardEvent) => {",
      "  // stopPropagation() にすると document まで届かないので使わない",
      '  if (e.key === "Escape") e.preventDefault();',
      "};",
    ].join("\n");

    const [handler] = keyHandlers(parse("sample.ts", source));

    expect(handler).toBeDefined();
    expect(callsStopPropagation(handler.body)).toBe(false);
  });

  it("window で聞く形と、document の Escape のハンドラを拾う", () => {
    const source = [
      "const onKey = (e: KeyboardEvent) => {",
      '  if (e.key === "Escape") close();',
      "};",
      'window.addEventListener("keydown", onKey);',
      'document.addEventListener("keydown", onKey);',
      'document.addEventListener("keydown", (e) => { if (e.defaultPrevented) return; if (e.key === "Escape") close(); });',
      'window.addEventListener("resize", onKey);',
    ].join("\n");

    const root = parse("sample.ts", source);
    const escapes = documentEscapeHandlers(root);

    expect(windowKeyListeners(root)).toHaveLength(1);
    expect(escapes.map((fn) => readsDefaultPrevented(fn.body))).toEqual([false, true]);
    expect(escapes.map((fn) => readsImeState(fn.body))).toEqual([false, false]);
    const guarded = parse(
      "sample.ts",
      [
        'document.addEventListener("keydown", (e) => { if (isImeComposing(e)) return; if (e.key === "Escape") close(); });',
        'document.addEventListener("keydown", (e) => { if (e.keyCode === 229) return; if (e.key === "Escape") close(); });',
        // 229 と比べない keyCode は、変換中を見たことにならない
        'document.addEventListener("keydown", (e) => { if (e.keyCode === 27 && e.key === "Escape") close(); });',
      ].join("\n"),
    );
    expect(documentEscapeHandlers(guarded).map((fn) => readsImeState(fn.body))).toEqual([
      true,
      true,
      false,
    ]);
  });

  /** 同じ名前のハンドラが2つあるとき、呼んだ所から見える方を取る（`Modal` の形） */
  it("同じ名前のハンドラは、登録した所から見える方を取る", () => {
    const source = [
      "useEffect(() => {",
      '  const onKeyDown = (e: KeyboardEvent) => { if (e.key !== "Tab") return; };',
      '  card.addEventListener("keydown", onKeyDown);',
      "});",
      "useEffect(() => {",
      '  const onKeyDown = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };',
      '  document.addEventListener("keydown", onKeyDown);',
      "});",
    ].join("\n");

    expect(documentEscapeHandlers(parse("sample.ts", source))).toHaveLength(1);
  });

  it("useKeybindingReceiver のファイルが実在する", () => {
    const files = new Set(tsFiles(SRC).map((file) => relative(REPO_ROOT, file)));
    expect(files.has(WINDOW_KEY_LISTENER), `${WINDOW_KEY_LISTENER} が無い`).toBe(true);
  });
});
