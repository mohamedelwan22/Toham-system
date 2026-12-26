/**
 * عدّاد المتابعات الإلزامية الباقية، جنب عدّاد الـ72 ساعة.
 *
 * عدّادان منفصلان: المهلة تُقاس من وقت الإرسال ومش بتتصفّر مع المتابعة،
 * والمتابعات ليها عدّادها لوحده. الاتنين بيقفوا لما العرض يتعمّد أو يترفض.
 */
type MandatoryChipProps = {
  status: string;
  mandatoryRemaining: number | null | undefined;
};

const DECIDED = ['approved', 'rejected'];

export default function MandatoryChip({ status, mandatoryRemaining }: MandatoryChipProps) {
  if (DECIDED.includes(status)) return null;
  if (mandatoryRemaining === null || mandatoryRemaining === undefined) return null;

  const remaining = Math.max(0, mandatoryRemaining);
  const text =
    remaining === 0
      ? 'اكتملت المتابعات'
      : remaining === 1
        ? 'متبقية واحدة'
        : remaining === 2
          ? 'متبقية 2'
          : `متبقية ${remaining} متابعات`;
  const tone = remaining === 0 ? 't-badge t-badge-done' : 't-badge';

  return <span className={tone}>{text}</span>;
}
