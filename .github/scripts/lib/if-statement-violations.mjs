import ts from "typescript";

export const CompoundConditionMessage =
  "if の判定に && / || / 三項演算子で組んだ条件を直接書かないでください。何を判定しているかを関数で表して呼んでください（帰属先の型のメソッドを優先し、型の絞り込みが要るなら型述語にする）。各条件が既に名前の付いた判定（Option.isSome 等）のとき、または前提を確かめてからその値の性質を見るときは、成り立たない側を 1 つずつ早期 return（ループなら continue）で抜けられるなら if を分けてください。抜けられず if の入れ子や続きの処理の重複になるなら関数にしてください。変数で受けるなら、条件の言い換えではなく何を判定しているかの名前にしてください。";
export const ElseIfMessage =
  "else if は使わないでください。前の if で return して if を並べるか、値の種類で分けるなら switch にしてください。";

function wrapsCondition(expression) {
  return (
    ts.isParenthesizedExpression(expression) ||
    ts.isAsExpression(expression) ||
    ts.isTypeAssertionExpression(expression) ||
    ts.isNonNullExpression(expression) ||
    ts.isSatisfiesExpression(expression) ||
    ts.isExpressionWithTypeArguments(expression)
  );
}

function isNegation(expression) {
  return ts.isPrefixUnaryExpression(expression) && expression.operator === ts.SyntaxKind.ExclamationToken;
}

/** 真偽を変えずに条件を包むだけの構文（括弧・否定・型だけのラッパー）か。 */
function isConditionShell(expression) {
  return wrapsCondition(expression) || isNegation(expression);
}

/** 包みを外した中身。深く重なっても止まらないよう、再帰せずに外す。 */
function unwrapCondition(expression) {
  let condition = expression;
  while (isConditionShell(condition)) {
    condition = isNegation(condition) ? condition.operand : condition.expression;
  }
  return condition;
}

function isLogicalJoin(expression) {
  if (!ts.isBinaryExpression(expression)) {
    return false;
  }
  const operator = expression.operatorToken.kind;
  return operator === ts.SyntaxKind.AmpersandAmpersandToken || operator === ts.SyntaxKind.BarBarToken;
}

/** 条件を組む構文（&& / || と三項式）か。 */
function joinsConditions(expression) {
  return isLogicalJoin(expression) || ts.isConditionalExpression(expression);
}

/** 組んだ構文の演算子のうち、ソース順で先に来るもの（三項式なら ?）。 */
function joiningToken(join) {
  return isLogicalJoin(join) ? join.operatorToken : join.questionToken;
}

/** 組んだ構文のうち、演算子より前に書かれる枝（&& / || なら左、三項式なら条件）。 */
function leadingBranch(join) {
  return isLogicalJoin(join) ? join.left : join.condition;
}

/**
 * 判定部の最上位で条件を組んでいる演算子のうち、ソース順で最初のもの。前に書かれる枝を
 * 下りきった先が最初になる。比較・呼び出し・?? の内側は値の式なので見ない。
 */
function firstJoiningOperator(expression) {
  let condition = unwrapCondition(expression);
  let first;
  while (joinsConditions(condition)) {
    first = joiningToken(condition);
    condition = unwrapCondition(leadingBranch(condition));
  }
  return first;
}

export function reportIfStatementViolation(node, report, parent) {
  if (!ts.isIfStatement(node)) {
    return;
  }
  const isElseIf = parent !== undefined && ts.isIfStatement(parent) && parent.elseStatement === node;
  if (isElseIf) {
    report(node, ElseIfMessage);
    return;
  }
  const operator = firstJoiningOperator(node.expression);
  if (operator !== undefined) {
    report(operator, CompoundConditionMessage);
  }
}
