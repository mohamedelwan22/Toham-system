const LABELS: Record<string, string> = {
  opportunity: 'فرصة',
  lead: 'عميل محتمل',
  offer_sent: 'عرض مُرسل',
  approved: 'معتمد',
  rejected: 'مرفوض',
  draft: 'مسودة',
  sent: 'مُرسل',
  followup_1: 'متابعة ١',
  followup_2: 'متابعة ٢',
  followup_3: 'متابعة ٣',
  late: 'متأخرة',
  due: 'مستحقة',
  done: 'منجزة',
  upcoming: 'قادمة',
};

export default function StatusBadge({ status }: { status: string }) {
  const cls = `badge b-${status}`;
  return (
    <span className={cls}>
      <i />
      {LABELS[status] ?? status}
    </span>
  );
}
