// 引数なしなら作業ディレクトリ配下のハーネス全体、--file <パス> なら編集したファイルだけを検査する。
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const HarnessRoots = [".claude/hooks", ".github/scripts", "harness"];
const GitHook = "harness/githooks/pre-push";
const PythonChecker = fileURLToPath(new URL("./lib/python-limits.py", import.meta.url));

function isHarnessScript(path) {
  if (path === GitHook) {
    return true;
  }
  return /\.(py|sh)$/.test(path) && HarnessRoots.some((root) => path.startsWith(root + "/"));
}

function scriptsUnder(root) {
  const entries = readdirSync(root, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).split(sep).join("/"))
    .filter(isHarnessScript);
}

function checkPython(paths) {
  if (paths.length === 0) {
    return 0;
  }
  const result = spawnSync("python3", [PythonChecker, ...paths], { stdio: "inherit" });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0 && result.status !== 1) {
    return 2;
  }
  return result.status;
}

const BlockStarts = new Map([
  ["IfClause", "position"],
  ["ForClause", "forPos"],
  ["WhileClause", "whilePos"],
  ["CaseClause", "case"],
]);

// sh-syntax は elif と else も直前の IfClause の else に IfClause として格納する。
function* shellViolations(node, context, key) {
  if (node === null || typeof node !== "object") {
    return;
  }
  const inFunction = node.type === "FuncDecl" || context.inFunction;
  let depth = node.type === "FuncDecl" ? 0 : context.depth;
  const start = BlockStarts.get(node.type);
  if (start && key !== "else") {
    depth += 1;
    if (depth > 3) {
      yield [node[start].line, "ブロックのネストは最大 3 段までです。"];
    }
  }
  if (inFunction && node.type === "ParamExp") {
    const position = node.param.value;
    if (/^\d+$/.test(position) && Number(position) > 3) {
      yield [node.dollar.line, "仮引数は最大 3 つまでです。"];
    }
  }
  for (const [name, child] of Object.entries(node)) {
    yield* shellViolations(child, { depth, inFunction }, name);
  }
}

async function checkShell(paths) {
  if (paths.length === 0) {
    return 0;
  }
  const { parse } = await import("sh-syntax");
  let status = 0;
  for (const path of paths) {
    try {
      const tree = await parse(readFileSync(path, "utf8"));
      for (const [line, message] of shellViolations(tree, { depth: 0, inFunction: false })) {
        console.error(`${path}:${line}: ${message}`);
        status = 1;
      }
    } catch (error) {
      console.error(`${path}: ${error.message}`);
      return 2;
    }
  }
  return status;
}

async function checkScripts(paths) {
  const python = checkPython(paths.filter((path) => path.endsWith(".py")));
  const shell = await checkShell(paths.filter((path) => !path.endsWith(".py")));
  return Math.max(python, shell);
}

async function main(args) {
  if (args.length === 0) {
    return checkScripts(HarnessRoots.flatMap(scriptsUnder));
  }
  if (args.length !== 2 || args[0] !== "--file") {
    throw new Error("使い方: check-harness-limits.mjs [--file <パス>]");
  }
  const path = relative(process.cwd(), args[1]).split(sep).join("/");
  if (/^src\/.*\.(?:[cm]?ts|tsx)$/.test(path)) {
    const { runTypeScriptSyntaxCheck } = await import("./lib/typescript-syntax-check.mjs");
    const { MaxParamsFailureLabel, reportMaxParamsViolation } = await import("./lib/max-params-violations.mjs");
    return runTypeScriptSyntaxCheck([reportMaxParamsViolation], MaxParamsFailureLabel, [resolve(path)]);
  }
  return checkScripts(isHarnessScript(path) ? [path] : []);
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  console.error("ネスト・仮引数の検査に失敗しました", error.message);
  process.exitCode = 2;
}
