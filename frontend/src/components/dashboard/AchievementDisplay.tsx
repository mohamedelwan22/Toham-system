const money = (n: number) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(n);

type Props = { targetAmount: number | null; achievement: number | null };

export default function AchievementDisplay({ targetAmount, achievement }: Props) {
  const hasTarget = targetAmount !== null && targetAmount > 0;
  const pct = hasTarget && achievement !== null ? achievement : null;

  return (
    <div className="kpi">
      <div className="kpi-label">نسبة الإنجاز</div>
      <div className="kpi-value">
        {pct !== null ? (
          <>
            {pct.toFixed(1)}
            <small>%</small>
          </>
        ) : (
          '—'
        )}
      </div>
      {pct !== null && (
        <div className="track">
          <i style={{ width: `${Math.min(100, pct)}%` }} />
        </div>
      )}
      <div className="kpi-sub">
        {pct !== null && targetAmount !== null
          ? `من مستهدف ${money(targetAmount)} ر.س`
          : 'لا يوجد مستهدف'}
      </div>
    </div>
  );
}
