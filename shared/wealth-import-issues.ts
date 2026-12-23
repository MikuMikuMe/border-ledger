// Remove one matching diagnostic per row so identical portfolio errors survive.
export function portfolioIssues(rowErrors: readonly { error: string | null }[], validationErrors: readonly string[]): string[] {
  const remaining = new Map<string, number>();
  for (const { error } of rowErrors) if (error) remaining.set(error, (remaining.get(error) ?? 0) + 1);
  const portfolioErrors: string[] = [];
  for (const error of validationErrors) {
    const count = remaining.get(error) ?? 0;
    if (count > 0) remaining.set(error, count - 1);
    else portfolioErrors.push(error);
  }
  return portfolioErrors;
}
