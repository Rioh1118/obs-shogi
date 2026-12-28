import { readFileSync } from "node:fs";
import { relative } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { REPO_ROOT, SRC, tsFiles } from "@/__tests__/walk";

const MIN_FILES = 300;

function isColorValue(node: ts.Expression): boolean {
  if (ts.isIdentifier(node)) return node.text === "color";
  return ts.isPropertyAccessExpression(node) && node.name.text === "color";
}

function isShortCircuit(kind: ts.SyntaxKind): boolean {
  return kind === ts.SyntaxKind.BarBarToken || kind === ts.SyntaxKind.AmpersandAmpersandToken;
}

function truthinessOperand(node: ts.Node): ts.Expression | undefined {
  if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken) {
    return node.operand;
  }
  if (ts.isBinaryExpression(node) && isShortCircuit(node.operatorToken.kind)) return node.left;
  if (ts.isConditionalExpression(node)) return node.condition;
  if (ts.isIfStatement(node) || ts.isWhileStatement(node) || ts.isDoStatement(node)) {
    return node.expression;
  }
  if (ts.isForStatement(node)) return node.condition;
  return undefined;
}

function truthinessLeaves(node: ts.Expression): ts.Expression[] {
  if (ts.isParenthesizedExpression(node)) return truthinessLeaves(node.expression);
  if (
    ts.isBinaryExpression(node) &&
    (isShortCircuit(node.operatorToken.kind) ||
      node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken)
  ) {
    return [...truthinessLeaves(node.left), ...truthinessLeaves(node.right)];
  }
  if (ts.isConditionalExpression(node)) {
    return [...truthinessLeaves(node.whenTrue), ...truthinessLeaves(node.whenFalse)];
  }
  return [node];
}

function colorTruthinessLines(file: string, body: string): number[] {
  const kind = file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const source = ts.createSourceFile(file, body, ts.ScriptTarget.Latest, true, kind);
  const reads = new Set<ts.Expression>();

  const visit = (node: ts.Node): void => {
    const operand = truthinessOperand(node);
    for (const leaf of operand ? truthinessLeaves(operand) : []) {
      if (isColorValue(leaf)) reads.add(leaf);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);

  return [...reads].map((read) => source.getLineAndCharacterOfPosition(read.getStart()).line + 1);
}

const linesOf = (source: string): number[] => colorTruthinessLines("sample.tsx", source);

describe("走査の部品", () => {
  it("手番の色を真偽で読む形を拾う", () => {
    expect(linesOf(`const a = !move.color;`)).toEqual([1]);
    expect(linesOf(`const a = move.color || fallback;`)).toEqual([1]);
    expect(linesOf(`const a = color && f();`)).toEqual([1]);
    expect(linesOf(`const a = color ? 1 : 2;`)).toEqual([1]);
    expect(linesOf(`if (piece.color) f();`)).toEqual([1]);
  });

  it("条件式の中の右辺も手番の色として拾う", () => {
    expect(linesOf(`if (fallback || move.color) f();`)).toEqual([1]);
    expect(linesOf(`if (ready && color) f();`)).toEqual([1]);
    expect(linesOf(`if (a || (b && color)) f();`)).toEqual([1]);
    expect(linesOf(`if (a ?? color) f();`)).toEqual([1]);
    expect(linesOf(`if (a ? color : b) f();`)).toEqual([1]);
    expect(linesOf(`const a = !(fallback || move.color);`)).toEqual([1]);
    expect(linesOf(`const a = (fallback || color) ? 1 : 2;`)).toEqual([1]);
    expect(linesOf(`const a = (fallback || color) || other;`)).toEqual([1]);
    expect(linesOf(`while (fallback || color) f();`)).toEqual([1]);
    expect(linesOf(`do f(); while (fallback || color);`)).toEqual([1]);
    expect(linesOf(`for (; fallback || color; ) f();`)).toEqual([1]);
  });

  it("1つの読みを条件の入れ子で重ねて数えない", () => {
    expect(linesOf(`if (!color) f();`)).toEqual([1]);
    expect(linesOf(`if (color || other) f();`)).toEqual([1]);
    expect(linesOf(`if (!(color && other)) f();`)).toEqual([1]);
  });

  it("手番の色の比較と欠けの判定は拾わない", () => {
    expect(linesOf(`const a = color === Color.Black ? 1 : 2;`)).toEqual([]);
    expect(linesOf(`if (move.color === undefined) f();`)).toEqual([]);
    expect(linesOf(`const a = move.color ?? turn;`)).toEqual([]);
    expect(linesOf(`const a = fallback || move.color;`)).toEqual([]);
    expect(linesOf(`const a = ready && color;`)).toEqual([]);
    expect(linesOf(`const a = ready ? color : other;`)).toEqual([]);
    expect(linesOf(`if (f(a || color)) g();`)).toEqual([]);
    expect(linesOf(`if (a || color === Color.Black) f();`)).toEqual([]);
    expect(linesOf(`if (a && move.color !== undefined) f();`)).toEqual([]);
  });
});

describe("手番の色", () => {
  const files = tsFiles(SRC, { includeTests: false }).filter(
    (file) => !file.endsWith(".d.ts") && !file.includes(".test."),
  );

  it("走査が空振りしていない", () => {
    expect(files.length).toBeGreaterThan(MIN_FILES);
  });

  it("手番の色を真偽で読まない", () => {
    const found = files.flatMap((file) =>
      colorTruthinessLines(file, readFileSync(file, "utf8")).map(
        (line) => `${relative(REPO_ROOT, file)}:${line}`,
      ),
    );

    expect(
      found,
      "`Color.Black` は 0 なので先手だけが偽になる。`=== undefined` か `=== Color.Black` で比べる（R-TST-4）",
    ).toEqual([]);
  });
});
