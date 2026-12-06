import ts from "typescript";

const MaxInlineOperators = 1;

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

function unwrapCondition(expression) {
  let condition = expression;
  while (true) {
    if (wrapsCondition(condition)) {
      condition = condition.expression;
      continue;
    }
    const isNegation = ts.isPrefixUnaryExpression(condition) && condition.operator === ts.SyntaxKind.ExclamationToken;
    if (!isNegation) {
      return condition;
    }
    condition = condition.operand;
  }
}

function isLogicalJoin(operator) {
  return operator.kind === ts.SyntaxKind.AmpersandAmpersandToken || operator.kind === ts.SyntaxKind.BarBarToken;
}

function reportExcessLogicalJoin(expression, report) {
  const pending = [expression];
  let operatorCount = 0;
  while (pending.length > 0) {
    const node = pending.pop();
    if (isLogicalJoin(node)) {
      operatorCount += 1;
      if (operatorCount === MaxInlineOperators + 1) {
        report(node, `if に直書きする && / || は合計 ${MaxInlineOperators} 個までです。条件に名前を付けてください。`);
        return;
      }
      continue;
    }
    const condition = unwrapCondition(node);
    if (!ts.isBinaryExpression(condition)) {
      continue;
    }
    const operator = condition.operatorToken;
    if (isLogicalJoin(operator)) {
      pending.push(condition.right, operator, condition.left);
    }
  }
}

export function reportIfStatementViolation(node, report, parent) {
  if (!ts.isIfStatement(node)) {
    return;
  }
  const isElseIf =
    parent !== undefined && ts.isIfStatement(parent) && parent.elseStatement === node;
  if (isElseIf) {
    report(node, "else if は使わないでください。");
    return;
  }
  reportExcessLogicalJoin(node.expression, report);
}
