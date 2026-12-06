import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { findPackageJSON } from "node:module";
import { dirname, resolve } from "node:path";

function oxlintEntry() {
  const manifest = findPackageJSON("oxlint", import.meta.url);
  if (manifest === undefined) {
    throw new Error("oxlint の package.json が見つかりません。");
  }
  const { bin } = JSON.parse(readFileSync(manifest, "utf8"));
  return resolve(dirname(manifest), bin.oxlint);
}

async function main(args) {
  const result = spawnSync(process.execPath, [oxlintEntry(), ...args], { stdio: "inherit" });
  if (result.error !== undefined) {
    throw result.error;
  }
  if (result.status !== 0) {
    process.exitCode = result.status ?? 1;
    return;
  }
  const { runTypeScriptSyntaxCheck } = await import("./lib/typescript-syntax-check.mjs");
  const { MaxParamsFailureLabel, reportMaxParamsViolation } = await import("./lib/max-params-violations.mjs");
  const { reportCompoundIfViolation } = await import("./lib/compound-if-violations.mjs");
  process.exitCode = runTypeScriptSyntaxCheck(
    [reportMaxParamsViolation, reportCompoundIfViolation],
    MaxParamsFailureLabel,
  );
}

await main(process.argv.slice(2)).catch((error) => {
  console.error(`lint の起動に失敗しました: ${error.message}`);
  process.exitCode = 1;
});
