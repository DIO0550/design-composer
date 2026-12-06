import { MaxParamsFailureLabel, maxParamsViolation } from "./lib/max-params-violations.mjs";
import { runTypeScriptSyntaxCheck } from "./lib/typescript-syntax-check.mjs";

process.exitCode = runTypeScriptSyntaxCheck([maxParamsViolation], MaxParamsFailureLabel);
