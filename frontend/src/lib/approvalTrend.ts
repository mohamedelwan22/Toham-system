export type MonthlyApproval = { year: number; month: number; approved: number };

/** A month is shown only if there were approvals; each bar uses the same peak. */
export type ApprovalTrend = {
  latest: MonthlyApproval;
  peak: MonthlyApproval;
  rows: Array<MonthlyApproval & { share: number }>;
};

export function approvalTrend(months: readonly MonthlyApproval[]): ApprovalTrend | null {
  const active = months
    .filter((point) => Number.isFinite(point.approved) && point.approved > 0)
    .sort((a, b) => a.year - b.year || a.month - b.month);
  if (!active.length) return null;

  const peak = active.reduce((best, point) => point.approved >= best.approved ? point : best);
  return {
    latest: active[active.length - 1],
    peak,
    rows: active.map((point) => ({ ...point, share: 100 * (point.approved / peak.approved) })),
  };
}
