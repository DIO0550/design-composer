import ts from "typescript";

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

export function compoundIfViolation(node) {
  if (!ts.isIfStatement(node)) {
    return undefined;
  }
  const condition = unwrapCondition(node.expression);
  if (!ts.isBinaryExpression(condition)) {
    return undefined;
  }
  const operator = condition.operatorToken;
  const isCompound =
    operator.kind === ts.SyntaxKind.AmpersandAmpersandToken || operator.kind === ts.SyntaxKind.BarBarToken;
  return isCompound
    ? { node: operator, message: "if の複合条件には名前を付けてください。" }
    : undefined;
}
