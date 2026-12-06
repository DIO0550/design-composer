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
  if (wrapsCondition(expression)) {
    return unwrapCondition(expression.expression);
  }
  const isNegation = ts.isPrefixUnaryExpression(expression) && expression.operator === ts.SyntaxKind.ExclamationToken;
  if (isNegation) {
    return unwrapCondition(expression.operand);
  }
  return expression;
}

function forEachLogicalOperator(expression, visit) {
  const condition = unwrapCondition(expression);
  if (!ts.isBinaryExpression(condition)) {
    return;
  }
  const operator = condition.operatorToken;
  const isLogical =
    operator.kind === ts.SyntaxKind.AmpersandAmpersandToken || operator.kind === ts.SyntaxKind.BarBarToken;
  if (!isLogical) {
    return;
  }
  forEachLogicalOperator(condition.left, visit);
  visit(operator);
  forEachLogicalOperator(condition.right, visit);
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
  let operatorCount = 0;
  forEachLogicalOperator(node.expression, (operator) => {
    operatorCount += 1;
    if (operatorCount === MaxInlineOperators + 1) {
      report(operator, `if に直書きする && / || は合計 ${MaxInlineOperators} 個までです。条件に名前を付けてください。`);
    }
  });
}
