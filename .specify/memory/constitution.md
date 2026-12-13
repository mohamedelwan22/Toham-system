<!-- Sync Impact Report: Version change: 1.0.0 → 1.1.0 | Added: XVII. The Tech Stack, XVIII. The 72-Hour Follow-Up Rule is Non-Negotiable, XIX. Representative Data Isolation, XX. Nothing Is Complete Without a Runnable Check | No sections removed | TODO: verify runnable check implementation coverage across all features -->

# دستور مشروع «رحلة المندوب» — Rihlet Almandoub Constitution

نظام ويب عربي لإدارة رحلة مندوب مبيعات ميداني في شركة تُهام للأمن والسلامة.
الدورين اثنان فقط: `admin` و`rep`. المبادئ الآتية ملزمة في كل مواصفة، وأي تعارض معها يوقف التنفيذ ويُسجل قرارًا مفتوحًا بدل ما يُحسم بالتخمين.

## Core Principles

### I. العربية وRTL أولًا، والموبايل أولًا
المندوب يستخدم النظام من الهاتف في الميدان. كل شاشة تُقرأ وتُستخدم على عرض 320px بلا تمرير أفقي. الاتجاه من اليمين لشمال في كل شيء: التخطيط، الأرقام، التواريخ، الأيقونات.

### II. الصلاحيات والعزل في الخادم
كل قراءة وكتابة للمندوب مقيّدة بمعرّف المندوب في الاستعلام نفسه، لا بإخفاء عنصر واجهة. تغيير المعرّف في الطلب لا يفتح سجل مندوب آخر. اختبار العزل بحسابي مندوبين مختلفين شرط قبول لأي مرحلة تمسّ البيانات.

### III. حالات صريحة بانتقالات محددة
الفرصة: `opportunity` ثم `lead` ثم `offer_sent` ثم `approved` أو `rejected`.
العرض: `draft` ثم `sent` ثم `followup_1` ثم `followup_2` ثم `followup_3` ثم `approved` أو `rejected`.
لا تُضاف حالة جديدة مثل `cancelled` قبل اعتماد العميل.

### IV. قاعدة 72 ساعة (NON-NEGOTIBLE)
العدّاد يبدأ من تاريخ الإرسال، ثم من تاريخ آخر إجراء مسجل. المتابعات 1 ثم 2 ثم 3 بلا تخطي، ولا تُفتح التالية قبل تسجيل السابقة. التذكير يظهر على اللوحة وفي صفحة العرض ويبقى حتى يُسجل إجراء. النظام لا يغلق عرضًا تلقائيًا ولا يرسل للعميل شيئًا.

### V. الرفض لا يُغلق بلا سبب
سبب نصي مكتوب بكلمات العميل، مع تصنيف واحد من أربعة: السعر أعلى من الميزانية، مورد آخر، تأجيل المشروع، مواصفات غير مطابقة. زر التأكيد معطّل قبل السبب والتصنيف.

### VI. التعميد والدفعات بقيود مالية صارمة
التعميد لا يُسجل بلا تاريخ ومبلغ معتمد وعدد دفعات. الدفعة لا تتجاوز المتبقي، ولا تُقبل قيمة مالية سالبة. تعديل المبلغ المعتمد يحتاج سببًا وسجل تدقيق.

### VII. سجل تدقيق لكل تعديل حسّاس
كل تعديل على مبلغ أو حالة يُكتب في سجل التدقيق بعد نجاح العملية: من عدّل، وماذا، ومتى، والقيمة قبل وبعد. السجل للقراءة فقط ولا يُعدّل من واجهة المستخدم.

### VIII. التصدير من نفس استعلام الشاشة
التصدير يُبنى من نفس الاستعلام ويحترم نفس الفلاتر. أعمدة عربية بالترتيب الظاهر، وتواريخ حقيقية، وأرقام بلا فواصل نصية، وترميز UTF-8 واتجاه يمين لشمال.

### IX. لا تسجيل ذاتي
الأدمن ينشئ الحسابات ويوقفها ويعيد تعيين كلمة المرور. كلمة المرور تُخزن مجزأة بـbcrypt أو Argon2id ولا تُعرض ولا تُرسل.

### X. لا إرسال ولا تكامل واتساب
المندوب يرسل العرض بنفسه، ويسجل قيمته وتاريخه، ويعلّم الإرسال. النظام لا يرسل شيئًا للعميل.

### XI.لا حذف فعلي للسجلات التشغيلية
الإخفاء أرشفة تخص شاشة المندوب فقط، ولا يغيّر الأرقام ولا يخفي السجل عن الأدمن ولا عن تصديره.

### XII.لا أرقام تجارية بالتخمين
العملة والمستهدف ومعادلة العمولة تبقى إعدادات أو قرارات معلّقة حتى اعتماد العميل.

### XIII. الهوية ملزمة
#C60000 هو الأحمر الأساسي، و#C7002A ثانوي فقط، وخط Almarai. لا يُستخدم اللون وحده للدلالة على حالة. تباين مقروء، وfocus ظاهر، وأهداف لمس 44px.

### XIV. كل شاشة تعالج كل حالاتها
التحميل والفراغ والخطأ والنجاح. وتؤكد العمليات الحساسة: الرفض، التعميد، إيقاف حساب، تعديل مبلغ.

### XV. كل سلوك مرتبط بمعرّف متطلب
لكل سلوك معرّف متRequire من الوثيقة ومعيار قبول قابل للتنفيذ على بيانات تجريبية. المرحلة لا تُقفل قبل نجاح اختبارات القبول.

### XVI. لا أسرار ولا تفاصيل داخلية
لا ملفات بيئة ولا أسرار في المستودع. لا stack traces في رسائل الخطأ. معاملات قاعدة بيانات في كل عملية متعددة الخطوات.

### XVII. The Tech Stack
The stack is React + Vite frontend, Node + Express + Prisma + PostgreSQL backend. The stack is fixed and must not be replaced or rearranged without a governance amendment.

### XVIII. The 72-Hour Follow-Up Rule is Non-Negotiable
The 72-hour follow-up rule is a hard business rule and must never be weakened. The counter starts from the send date, then from the last recorded action. Follow-ups 1→2→3 without skipping. The reminder appears on the dashboard and on the page and stays until an action is recorded. The system does not auto-close any offer nor send anything to the client.

### XIX. Representative Data Isolation
A rep sees only their own records; admin sees all. Any rep query is filtered by rep ID in the query itself, not by hiding UI elements. Changing the rep identifier in the request does not open another rep's records. Testing isolation with different rep accounts is a precondition for any stage touching data.

### XX. Nothing Is Complete Without a Runnable Check
Code existing is not completion. Every feature must have a runnable check: a passing test, a runnable command, or a verified execution path in the environment. A feature without a verified runnable state is considered incomplete.

## Security Requirements

- كل المدخلات تُتحقق على الخادم بـZod قبل أي استعلام أو كتابة.
- لا أسرار في المستودع: `.env` مستثنى، والمفاتيح تُدار خارج الكود.
- رسائل error عربية ومفهومة، ولا تكشف بنية الجداول أو المسارات الداخلية.
- معاملات قاعدة بيانات في كل عملية Multiple steps (إنشاء عميل محتمل، تحديث الفرصة، تسجيل تعميد، تسجيل دفعة).
- قيود قاعدة بيانات (uniqueness، foreign keys، check) تُطبق إلى جانب تحقق التطبيق، لا代わり عنه.

## Development Workflow

- الستاك ثابت ولا يُستبدل: React + TypeScript + Vite + TanStack Query + react-hook-form + Zod، وExpress + Prisma + PostgreSQL، وVitest.
- الاختبارات قبل الإغلاق: أي قاعدة عمل جديدة تُغطى باختبار، وأي مسار يمسّ الصلاحيات يُختبر بحسابين مختلفين.
- لا يُعلن بند "منجز" بلا دليل: مسار ملف، وأمر يُشغّل، ومخرج حقيقي.
- كل مواصفة تنتج `spec.md` ثم `plan.md` ثم `tasks.md`، والتنفيذ يمشي على `tasks.md` بالترتيب.

## Governance

- هذا الدستور يعلو على أي ممارسة أخرى. أي تعارض بينه وبين مواصفة أو خطة يُحل لصالح الدستور أو يُسجل قرارًا مفتوحًا.
- التعديل يحتاج سببًا مكتوبًا وموافقة صاحب المشروع، ويُسجل في هذا الملف بتاريخه.
- المراجعة عند كل مواصفة جديدة: هل تخالف أي مبدأ؟ إنخالفت، تُوقف قبل التنفيذ.

**Version**: 1.1.0 | **Ratified**: 2026-12-11 | **Last Amended**: 2026-12-12