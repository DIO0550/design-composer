import { readdirSync } from "node:fs";
import { extname, join, relative, resolve, sep } from "node:path";
import ts from "typescript";

const MaxParams = 3;
const TypeScriptExtensions = new Set([".ts", ".tsx", ".mts", ".cts"]);

function sourcePaths() {
  const entries = readdirSync(resolve("src"), { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && TypeScriptExtensions.has(extname(entry.name)))
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
}

function diagnosticAt(source, position, message) {
  const path = relative(process.cwd(), source.fileName).split(sep).join("/");
  const { line, character } = source.getLineAndCharacterOfPosition(position);
  return `${path}:${line + 1}:${character + 1}: ${message}`;
}

function syntaxError(diagnostic) {
  const details = ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n");
  const message = `構文エラー TS${diagnostic.code}: ${details}`;
  const hasPosition = diagnostic.file !== undefined && diagnostic.start !== undefined;
  return hasPosition ? diagnosticAt(diagnostic.file, diagnostic.start, message) : message;
}

function firstExcessParameter(parameters) {
  const first = parameters[0];
  const startsWithThis = first !== undefined && ts.isIdentifier(first.name) && first.name.text === "this";
  return parameters[MaxParams + Number(startsWithThis)];
}

function parameterViolations(source) {
  const violations = [];
  function visit(node) {
    const isSignature = ts.isFunctionLike(node) && !ts.isIndexSignatureDeclaration(node) && !ts.isJSDocFunctionType(node);
    if (isSignature) {
      const excess = firstExcessParameter(node.parameters);
      if (excess !== undefined) {
        violations.push(diagnosticAt(source, excess.getStart(source), `仮引数は最大 ${MaxParams} つまでです。`));
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return violations;
}

function main() {
  const rootNames = sourcePaths();
  if (rootNames.length === 0) {
    throw new Error("src に検査対象の TypeScript ファイルがありません。");
  }
  const program = ts.createProgram({
    rootNames,
    options: { noResolve: true, noLib: true, types: [], target: ts.ScriptTarget.Latest, jsx: ts.JsxEmit.Preserve },
  });
  const sources = rootNames.map((path) => {
    const source = program.getSourceFile(path);
    if (source === undefined) {
      throw new Error(`ソースを読み込めません: ${path}`);
    }
    return source;
  });
  const syntaxErrors = program.getSyntacticDiagnostics().map(syntaxError);
  if (syntaxErrors.length > 0) {
    console.error(syntaxErrors.join("\n"));
    return 2;
  }
  const violations = sources.flatMap(parameterViolations);
  if (violations.length > 0) {
    console.error(violations.join("\n"));
    return 1;
  }
  return 0;
}

try {
  process.exitCode = main();
} catch (error) {
  console.error(`仮引数の検査に失敗しました: ${error.message}`);
  process.exitCode = 2;
}
