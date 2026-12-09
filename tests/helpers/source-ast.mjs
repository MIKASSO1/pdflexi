// AST-based source assertions. Tests that used to regex the concatenated
// provider/modal text now query the TypeScript AST, so formatting, line
// breaks, whitespace and file order no longer decide whether they pass.
// The only dependency is the `typescript` package already in node_modules.
import ts from "typescript";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));

export function collapse(text) {
  return text.replace(/\s+/g, "");
}

function parseFile(file) {
  const text = readFileSync(file, "utf8");
  const sf = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    /*setParentNodes*/ true,
    file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  return { file, text, sf };
}

// Load one file (relative to the repo root) or every .ts/.tsx under a folder,
// sorted, so file order never matters.
export function loadSource(relPathOrDir) {
  const abs = join(repoRoot, relPathOrDir);
  if (statSync(abs).isDirectory()) {
    const out = [];
    for (const name of readdirSync(abs).sort()) {
      const child = join(abs, name);
      if (statSync(child).isDirectory())
        out.push(...loadSource(join(relPathOrDir, name)));
      else if (/\.(ts|tsx)$/.test(name)) out.push(parseFile(child));
    }
    return out;
  }
  return [parseFile(abs)];
}

function enclosingFunction(node) {
  let cur = node.parent;
  while (
    cur &&
    !ts.isFunctionDeclaration(cur) &&
    !ts.isFunctionExpression(cur) &&
    !ts.isArrowFunction(cur) &&
    !ts.isMethodDeclaration(cur)
  )
    cur = cur.parent;
  return cur;
}

export function walk(units, visit) {
  for (const unit of units) {
    unit.sf.forEachChild(function go(node) {
      visit(node, unit);
      node.forEachChild(go);
    });
  }
}

// Dotted callee name of a call, e.g. "client.auth.setSession" or "previewActivity".
export function callName(call) {
  let expr = call.expression;
  const parts = [];
  while (ts.isPropertyAccessExpression(expr)) {
    parts.unshift(expr.name.text);
    expr = expr.expression;
  }
  if (ts.isIdentifier(expr)) parts.unshift(expr.text);
  else return null;
  return parts.join(".");
}

export function isCall(node, dottedName) {
  return (
    ts.isCallExpression(node) &&
    (dottedName === null ? true : callName(node) === dottedName)
  );
}

// Every call whose dotted name ends with the given suffix, e.g. ".rpc".
export function callsEndingWith(units, suffix) {
  const found = [];
  walk(units, (node, unit) => {
    if (!ts.isCallExpression(node)) return;
    const name = callName(node);
    if (name && name.endsWith(suffix)) found.push({ node, unit, name });
  });
  return found;
}

export function callsNamed(units, dottedName) {
  const found = [];
  walk(units, (node, unit) => {
    if (isCall(node, dottedName)) found.push({ node, unit });
  });
  return found;
}

export function findWhere(units, pred) {
  const found = [];
  walk(units, (node, unit) => {
    if (pred(node, unit)) found.push({ node, unit });
  });
  return found;
}

export function callsMatching(units, pred) {
  const found = [];
  walk(units, (node, unit) => {
    if (ts.isCallExpression(node) && pred(node)) found.push({ node, unit });
  });
  return found;
}

// Object-literal property (or shorthand) by name.
export function propOf(objectNode, name) {
  if (!objectNode || !ts.isObjectLiteralExpression(objectNode)) return null;
  for (const prop of objectNode.properties) {
    if (
      ts.isPropertyAssignment(prop) &&
      ts.isIdentifier(prop.name) &&
      prop.name.text === name
    )
      return prop;
    if (ts.isShorthandPropertyAssignment(prop) && prop.name.text === name)
      return prop;
  }
  return null;
}

// The initializer expression of `const/let/var NAME = ...`.
export function findVarInit(units, name) {
  let found = null;
  walk(units, (node) => {
    if (
      found ||
      !ts.isVariableDeclaration(node) ||
      !ts.isIdentifier(node.name) ||
      node.name.text !== name
    )
      return;
    if (node.initializer) found = node.initializer;
  });
  return found;
}

// The whole VariableStatement (`const NAME = ...;`) as text, for multi-declarators.
export function findVarStatement(units, name) {
  let found = null;
  walk(units, (node) => {
    if (found || !ts.isVariableDeclarationList(node)) return;
    for (const decl of node.declarations) {
      if (ts.isIdentifier(decl.name) && decl.name.text === name) {
        found = node.parent;
        return;
      }
    }
  });
  return found;
}

// First argument of a call as a node (null when absent).
export function argOf(call, index) {
  return call.node ? (call.node.arguments[index] ?? null) : null;
}

function functionOf(node) {
  return enclosingFunction(node);
}

// True when both nodes sit in the same enclosing function and posA comes first.
export function orderedInSameFunction(nodeA, nodeB) {
  const fnA = enclosingFunction(nodeA);
  const fnB = enclosingFunction(nodeB);
  return (
    fnA !== undefined && fnA === fnB && nodeA.getStart() < nodeB.getStart()
  );
}

// True when B runs inside a function nested in A's function (or the same one),
// and A is written before that nested function — so A executes first.
export function orderedBeforeNested(nodeA, nodeB) {
  let fnB = enclosingFunction(nodeB);
  const fnA = enclosingFunction(nodeA);
  while (fnB && fnB !== fnA) fnB = enclosingFunction(fnB);
  if (!fnB || fnB !== fnA) return false;
  return nodeA.getStart() < nodeB.getStart();
}

// Structural equality against expected source text, whitespace-insensitive:
// line breaks, indentation and spacing cannot flip the result.
export function sameCode(node, expected) {
  if (!node) return false;
  return collapse(node.getText()) === collapse(expected);
}

// Same, but only requires the expected text to appear in order inside the
// node (for long expressions where exact equality would over-constrain).
export function containsCode(node, expected) {
  if (!node) return false;
  return collapse(node.getText()).includes(collapse(expected));
}

// A parameter typed `name: Type` in any signature.
export function hasParamTyped(units, paramName, typeName) {
  let found = false;
  walk(units, (node) => {
    if (
      found ||
      !ts.isParameter(node) ||
      !ts.isIdentifier(node.name) ||
      node.name.text !== paramName
    )
      return;
    if (node.type && collapse(node.type.getText()) === collapse(typeName))
      found = true;
  });
  return found;
}

// Object literal property inside a call argument: call -> arg -> property text.
export function callArgProp(call, argIndex, propName) {
  const arg = call.node.arguments[argIndex];
  if (!arg) return null;
  const prop = propOf(ts.isObjectLiteralExpression(arg) ? arg : null, propName);
  return prop ? (prop.initializer ?? prop) : null;
}
