import ts from "typescript";
import { runTypeScriptSyntaxCheck } from "./lib/typescript-syntax-check.mjs";

const MaxParams = 3;

function firstExcessParameter(parameters) {
  const first = parameters[0];
  const startsWithThis = first !== undefined && ts.isIdentifier(first.name) && first.name.text === "this";
  return parameters[MaxParams + Number(startsWithThis)];
}

function maxParamsViolation(node) {
  const isSignature =
    ts.isFunctionLike(node) && !ts.isIndexSignatureDeclaration(node) && !ts.isJSDocFunctionType(node);
  if (!isSignature) {
    return undefined;
  }
  const excess = firstExcessParameter(node.parameters);
  if (excess === undefined) {
    return undefined;
  }
  return { node: excess, message: `仮引数は最大 ${MaxParams} つまでです。` };
}

export function checkWithMaxParams(...additionalRules) {
  return runTypeScriptSyntaxCheck(
    [maxParamsViolation, ...additionalRules],
    "仮引数の検査に失敗しました",
  );
}

if (import.meta.main) {
  process.exitCode = checkWithMaxParams();
}
