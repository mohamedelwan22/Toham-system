/**
 * شبكة أمان أخيرة: أي رفض Promise أو استثناء ما اتلقّطش بيتسجل بدل ما يقع
 * السيرفر بصمت. بعد التسجيل العملية بتقف عمدًا (حالة غير معروفة)، والـ
 * supervisor هو اللي يعيد تشغيلها.
 */
export function installProcessErrorHandlers(): void {
  process.on('unhandledRejection', (reason) => {
    console.error('[api] unhandledRejection', reason);
  });

  process.on('uncaughtException', (err) => {
    console.error('[api] uncaughtException', err);
    process.exit(1);
  });
}
