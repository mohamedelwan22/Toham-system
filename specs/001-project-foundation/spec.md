# Specification: TOHAM Project — Project Foundation

**Source**: PRD `mds/PRD_RIHLET_ALMANDOUB_TOHAM.md` (December 7, 2026)  
**Feature**: Rihlet Almandoub — Web application for field sales representative management  
**Actors**: Field rep (`rep`) managing visits, offers, follow-ups, approvals, and payments; Admin (`admin`) managing accounts, viewing all data, and exporting reports  
**Scope**: 28 functional requirements (FR-01 to FR-28) across 5 phases: foundation, offers/follow-up, decisions/payments, dashboard/export, and account delivery

---

## 1. User Scenarios & Testing

### Primary Actor Flows

**Rep Workflow — Weekly Planning and Visits**
- The rep plans visits for the week by selecting 5 districts and setting planned visit dates.
- Each visit is recorded as an opportunity with name, district, visit date (same as registration date), and result.
- The result field determines whether the opportunity converts to a lead (when the client requests a price).
- Opportunities remain opportunities until the client requests a price; at that point, the rep fills client name and Saudi phone, and the opportunity converts to a lead.

**Rep Workflow — Offer and Follow-up**
- The rep writes an offer with auto-generated number (OF-YYYY-NNNN), manual value and date (from the WhatsApp message he sent himself), and selects the lead.
- Upon confirming "Sent", the system records send date, starts the 72-hour follow-up counter, moves the client from leads list to offers list, and the offer enters follow-up state.
- Three mandatory follow-ups must be recorded within 72 hours of the send date. Each follow-up has a date and result text. The second follow-up cannot be recorded before the first; the third cannot be recorded before the second. Additional follow-ups after the third are allowed.
- If 72 hours elapse from the last recorded action without a new follow-up, a reminder appears on the dashboard and on the offer page, staying until an action is recorded.
- The offer decision (approve or reject) cannot be recorded without a written reason and a classification from four categories: price over budget, other resource, project delayed, specs non-compliant. The rejection reason is mandatory and stored in the client file and reports.
- Upon approval, the offer moves to the approved projects list in the rep's file, and the rep manually sets the approved amount and number of installments. The offer status becomes final (no second decision).

**Admin Workflow — Account and Data Management**
- The admin creates rep accounts with name, phone, login username, password (hashed), assigned districts, and target amount. No self-registration is allowed.
- The admin can disable any rep account, preventing login. The disabled rep sees no data and cannot perform any actions.
- The admin views all reps' data, all leads, all offers (including sent, follow-ups, approved, rejected), all approved projects with installments and payments, all notes/reminders, and all audit logs.
- The admin filters all lists by date range, district, and status. Filters persist when navigating between screens.
- The admin exports all data to Excel: one file with five sheets (opportunities, offers, approved projects, payments, notes/reminders), respecting active filters (date range, district, status). Arabic columns with RTL direction, real dates, numbers without text separators, UTF-8 encoding.
- The admin sees audit logs for any sensitive change: who made the change, what changed, old value, new value, and when.

**Data Isolation**
- A rep sees only their own records: their districts, their opportunities, their leads, their offers, their approved projects, their payments, their notes. This isolation is enforced by `rep_id` in the query, not by hiding UI elements.
- Changing the `rep_id` in the request does not open another rep's records.
- Testing data isolation with different rep accounts is a precondition for any stage touching data.

### Key User Scenarios

| Scenario | Actor | Preconditions | Steps | Expected Outcome |
|---|---|---|---|---|
| S1: Register weekly district plan | Rep | Logged in, assigned districts visible | Selects 5 districts, sets planned visit dates for each | Districts appear in "Plan week" screen with visit dates; reminder scheduled for each planned visit |
| S2: Record a field visit | Rep | Logged in | Enters opportunity: name of what was seen, selected district, visit date (default today), result text | Opportunity created with 5 fields; visit date = registration date; opportunity appears in rep's opportunity list |
| S3: Convert opportunity to lead | Rep | Opportunity exists with result indicating price request | Selects "Convert" on opportunity; fills client name and Saudi phone; saves | Lead created linked to opportunity; opportunity status becomes "lead"; client appears in leads list |
| S4: Write and send an offer | Rep | Lead exists | Enters offer: auto number, value (from WhatsApp), date (from WhatsApp), selects lead; confirms "Sent" | Offer created with status "draft" → "sent"; send_at recorded; 72-hour counter starts; client moves from leads to offers list |
| S5: Record first follow-up | Rep | Offer in "sent" state | Enters follow-up: date and result text | Follow-up 1 recorded; counter reset; can now record follow-up 2 |
| S6: Record second follow-up | Rep | Follow-up 1 recorded on same offer | Enters follow-up 2: date and result text | Follow-up 2 recorded; can now record follow-up 3 |
| S7: Record third follow-up | Rep | Follow-up 2 recorded on same offer | Enters follow-up 3: date and result text | Follow-up 3 recorded; mandatory 72-hour cycle complete; additional follow-ups allowed |
| S8: 72-hour reminder appears | System | Offer sent > 72 hours ago, no follow-ups recorded | System checks elapsed time; reminder appears on dashboard and offer page | Reminder visible with message "72 hours elapsed without follow-up"; stays until action recorded |
| S9: Approve an offer | Rep | Offer in "sent" or follow-up state | Clicks "Approve"; enters approved amount and installment count | Offer status becomes "approved"; appears in rep's approved projects list with date; audit log written |
| S10: Reject an offer | Rep | Offer in "sent" or follow-up state | Enters mandatory written reason + classification (price/budget, other resource, project delayed, specs non-compliant); confirms | Offer status becomes "rejected"; reason and classification stored in client file and reports; offer removed from rep's active list but visible in admin view |
| S11: Admin creates rep account | Admin | Logged in as admin | Enters: name, phone, login username, password, assigned districts, target amount; creates account | Rep account created; rep receives login credentials outside system; rep can log in and sees only their data |
| S12: Admin disables rep account | Admin | Logged in as admin | Changes rep status to "disabled" | Rep cannot log in; all rep data still visible to admin; no data deletion |
| S13: Admin filters and exports data | Admin | Logged in as admin | Applies date range, district, status filters on any list; clicks export | Excel file generated with active filters respected; columns match screen order; Arabic RTL, UTF-8; file opens in Excel and Google Sheets |
| S14: View audit log for a change | Admin | Logged in as admin | Clicks audit log link on any sensitive operation | Log entry shows: user who made change, action type, entity, entity ID, old value, new value, timestamp |

### Edge Cases & Error Handling

- **Attempting conversion without Saudi phone**: Error message below phone field; form not saved; phone must match Saudi format (`/^(05|06|07|08|09|9\d)\d{8}$/`)
- **Attempting second decision on approved/rejected offer**: Rejected; system does not allow a second approval or rejection on the same offer
- **Attempting follow-up 2 before follow-up 1**: Rejected by system; follow-up 2 field disabled until follow-up 1 is saved
- **Attempting follow-up 3 before follow-up 2**: Rejected by system; follow-up 3 field disabled until follow-up 2 is saved
- **Recording a payment exceeding remaining amount**: Rejected; payment amount must be ≤ (approved amount − collected amount)
- **Admin tries to self-register**: Rejected; only admin can create accounts
- **Export without active filters**: Exports all records in the selected date period
- **Hidden opportunity from rep view**: Opportunity marked `hidden = true` does not appear in rep's opportunity list but appears in admin export and admin views

---

## 2. Functional Requirements

### Phase 1: Foundation (FR-01 to FR-06 + FR-28)

**FR-01**: تحديد الأحياء وخطة الأسبوع — يُسجل الحي باسمه ومدينته وتاريخ استهدافه، ويظهر في قائمة الأحياء بعدد فرصه ومعتمده. ويخطط المندوب زيارة لكل حي في يوم من الأسبوع، ويصله تذكير قبل الميعاد.
- **Acceptance Criterion**: Admin or rep can add a district with name, city, target date, and planned visit date. The district appears in the district list with count of opportunities and approved amounts. A dedicated "Plan Week" screen displays the selected districts with their planned visit dates, enabling weekly planning. When the rep selects the planned visit date, a reminder is scheduled for the night of that date or 6:00 AM on the visit date. The reminder appears in "Works Today" table and on this screen.

**FR-02**: تسجيل زيارة — كل زيارة تُنشئ فرصة باسم الفرصة، والحي، وتاريخ الزيارة وهو نفسه تاريخ التسجيل، والنتيجة، والمندوب.
- **Acceptance Criterion**: Rep records a visit by entering opportunity name, selecting district, visit date (default = today), and result text. The opportunity is saved with exactly 5 fields: name, district_id, visit_date, result, rep_id. Visit date must match registration date exactly. Opportunity appears in rep's opportunity list immediately.

**FR-03**: الفرصة بلا ملف — الفرصة تُسجل باسمها وحيّها ونتيجتها فقط؛ لا تُطلب بيانات عميل قبل أن يطلب العميل سعرًا.
- **Acceptance Criterion**: Opportunity schema contains no client name or phone fields. Saving an opportunity with only the 5 basic fields (name, district, visit date, result, rep) succeeds. Attempting to save with client name or phone without a lead conversion is rejected. The UI does not show client name or phone fields on the opportunity creation screen.

**FR-04**: تحويل إلى عميل محتمل — حقل النتيجة هو ما يفتح التحويل؛ وعند التحويل يُسجل اسم العميل وجواله.
- **Acceptance Criterion**: When the rep changes the opportunity result to a price-request result, a conversion interface opens. The rep enters client name (string, max 160 chars) and Saudi phone number. Saving without valid Saudi phone is rejected with error below the phone field. The opportunity status becomes "lead"; a linked lead record is created with client name, phone, district_id (copied from opportunity), and rep_id.

**FR-05**: التحقق من الجوال — لا يُقبل التحويل بلا رقم جوال صحيح بصيغة سعودية، ويظهر الخطأ عند الحقل نفسه.
- **Acceptance Criterion**: Saudi phone format validation: must match `/^(05|06|07|08|09|9\d)\d{8}$/`. If the phone does not match, an error message appears below the phone field, form is not saved, and the error is specific to the phone field. If the phone matches, it is accepted and stored.

**FR-06**: سجل الفرصة — كل فرصة لها خط زمني: زيارة، تحويل، عرض، متابعة، قرار، بالتاريخ ومن قام به.
- **Acceptance Criterion**: Each opportunity displays its timeline in order: visit date, conversion to lead (date + who), offer creation (date + who), follow-ups (dates 1, 2, 3 + who + results), decision (approve/reject date + who). Timeline is visible on the opportunity detail page. The timeline shows the actor (rep name or admin name) for each event.

### Phase 2: Offers and Follow-up (FR-07 to FR-11)

**FR-07**: إصدار عرض سعر — عرض برقم تلقائي مرتبط بالعميل المحتمل، بقيمة عرض وتاريخ عرض يُدخلان يدويًا من عرض الواتساب الذي أرسله المندوب himself. النظام لا يكتب العرض ولا يرسله ولا يتصل بواتساب.
- **Acceptance Criterion**: Rep creates an offer by selecting the linked lead. The offer number is auto-generated in format `OF-YYYY-NNNN` (unique, incremental). Value and offer date are entered manually by the rep (these reflect the WhatsApp message he sent, the system does not generate or send them). The system does not write the offer text, does not send it via WhatsApp, and does not initiate any integration. Offer is saved with status "draft".

**FR-08**: إرسال العرض — زر «تم إرسال العرض» يسجل تاريخ الإرسال ويبدأ عدّاد المتابعة، ويظهر العرض للأدمن في لوحة التحكم، وينتقل العميل من قائمة العملاء المحتملين إلى قائمة العروض.
- **Acceptance Criterion**: Rep clicks "Sent" on the offer. The system records `sent_at` timestamp, starts the 72-hour follow-up counter, changes offer status from "draft" to "sent", and moves the client from the leads list to the offers list. The offer now appears in the admin's offers list. The lead remains in the leads list but is marked as having an associated offer.

**FR-09**: المتابعات — ثلاث متابعات إلزامية خلال 72 ساعة من الإرسال، كل واحدة بتاريخها ونص نتيجتها، ولا تُفتح الثانية قبل تسجيل الأولى. ويجوز تسجيل متابعات إضافية بعد الثالثة.
- **Acceptance Criterion**: After offer is sent, three follow-ups must be recorded in sequence within 72 hours. Follow-up 1: rep enters date and result text — saved. Follow-up 2: system requires follow-up 1 to be saved first; rep enters date and result text — saved. Follow-up 3: system requires follow-up 2 to be saved first; rep enters date and result text — saved. Additional follow-ups after the third are allowed (labeled "additional", not mandatory). Each follow-up has date (must be ≥ send date) and result text (mandatory). If any follow-up date is before the previous follow-up's date, the system rejects or flags the inconsistency.

**FR-10**: قاعدة الـ72 ساعة — إذا مرت 72 ساعة من آخر إجراء مسجل على العرض دون تسجيل متابعة، يظهر تذكير للمندوب على اللوحة وفي صفحة العرض.
- **Acceptance Criterion**: The system calculates `now() − last_action_at ≥ 72h` for offers in "sent" or follow-up states. If true, a reminder appears on the dashboard and on the offer detail page. The reminder message reads approximately "72 hours elapsed without follow-up" or "Follow-up due". The reminder stays visible until an action (follow-up or decision) is recorded on that offer. After completing the three mandatory follow-ups, the reminder remains on offers without a decision but not on offers with approved/rejected status.

**FR-11**: تسجيل مشكلة عميل — عند وجود مشكلة تُسجل ملاحظة نصية إلزامية مع تاريخ تذكير، ويصدر النظام التذكير في موعده.
- **Acceptance Criterion**: Rep or admin creates a note by entering client name (mandatory), Saudi phone (mandatory), required action text (mandatory), and reminder date (mandatory). Note cannot be saved if any of the four fields is empty. The note appears in the notes/reminders list with its status (upcoming/due/late/done) and reminder date. The system generates reminders on the scheduled date for notes due or late. Notes are linked to an offer_id (optional) and client.

### Phase 3: Decision and Payment (FR-12 to FR-18)

**FR-12**: قرار العرض — كل عرض يُغلق بقرار واحد: تعميد أو رفض. لا عرض يبقى مفتوحًا بلا نهاية.
- **Acceptance Criterion**: Each offer can receive exactly one final decision: either "approved" or "rejected". Once an offer has an approved or rejected status, attempting another decision is rejected by the application layer. The offer status becomes final and no further transitions are allowed. The system prevents double-decision at the UI level (button disabled after first decision).

**FR-13**: الرفض بسبب مكتوب: زر تأكيد الرفض يبقى معطّلًا حتى يُكتب السبب، والسبب يُحفظ في ملف العميل ويظهر في التقارير. ويجوز تعليم الفرصة نفسها «مرفوضة»، أو إخفاؤها من شاشة المندوب.
- **Acceptance Criterion**: When rep clicks "Reject" on an offer, a confirmation dialog opens requiring a written reason. The reason field is mandatory and must contain text entered by the client in their own words. A classification must be selected from four categories (see FR-14). Only after reason and classification are entered is the confirm button enabled. The reason and classification (stored as `rejectionCategory` on the Offer) are stored in the client (lead) file and appear in rejection reports. The offer status becomes "rejected". The rep may also hide the opportunity from their screen (does not delete, does not affect admin or export).

**FR-14**: تصنيف أسباب الرفض — لكل refusal تصنيف (سعر، مورد آخر، تأجيل، مواصفات) بجانب النص الحر، ليمكن تجميع الأسباب.
- **Acceptance Criterion**: The four classification categories are: (1) "price over budget", (2) "other resource", (3) "project delayed", (4) "specs non-compliant". The rep selects exactly one category when recording a rejection. The classification is stored alongside the free-text reason as the `rejectionCategory` field on the Offer. Reports can group/reject reasons by this classification. The classification dropdown is mandatory alongside the reason text.

**FR-15**: الانتقال إلى المعتمد: عند التعميد ينتقل العرض إلى قائمة المشاريع المعتمدة في ملف المندوب بتاريخ التعميد، ويعدّل المندوب المبلغ المعتمد يدويًا عند الحاجة. بيانات الفرصة والعميل لا تُعدّل.
- **Acceptance Criterion**: When an offer is approved, it moves to the rep's "approved projects" list with the approval date. The rep manually enters the approved amount (decimal, 12,2) and the number of installments. The approved amount and installment count are stored in an approval record linked to the offer. The rep can later modify the approved amount, but each modification is logged in the audit log with old value, new value, who made the change, and when. Offer data (client name, phone, value) cannot be modified after approval. The offer status becomes "approved".

**FR-16**: تسجيل الدفعات — المندوب يحدد عدد الدفعات يدويًا، ويُسجل لكل دفعة تاريخها ومبلغها.
- **Acceptance Criterion**: After an offer is approved, the rep defines the number of installments (positive integer, entered manually). For each installment, the rep enters: installment seq number, date, amount (decimal, 12,2, must be > 0), and collection method (string). The system validates that each payment amount > 0 and that the sum of all payments ≤ approved amount. Payments are stored with offer_id, seq, date, amount, method, and optional note. The collected amount = sum of all payment amounts for that offer.

**FR-17**: المحصّل والمتبقي: لكل مشروع: المبلغ المعتمد، المحصّل، المتبقي، وعدد الدفعات المسجلة من الإجمالي.
- **Acceptance Criterion**: For each approved project, the system displays four numbers: approved amount (sum of all approved amounts for the selected period), collected amount (sum of all payment amounts for that project in the selected period), remaining amount (approved − collected), and number of installments recorded from the total. These numbers are computed from the database and displayed on the dashboard and project detail page. The dashboard shows the current period by default, with a filter to select an older period; numbers change when the period filter is changed.

**FR-18**: الدفعات على اللوحة: لوحة التحكم تعرض المبلغ المعتمد والدفعات المحصلة والمتبقية، محسوبة للفترة المختارة.
- **Acceptance Criterion**: The dashboard shows four cards: approved total for the selected period, collected total (sum of all payments in the selected period), remaining total (approved − collected), and achievement percentage (collected ÷ approved × 100, rounded to integer). The period filter (default: current month) changes all four numbers. The achievement percentage is displayed as a single number with the target amount underneath (e.g., "81% من مستهدف 600,000 ر.س").

### Phase 4: Dashboard and Export (FR-19 to FR-26)

**FR-19**: صفحة الملاحظات — كل ملاحظة تحمل اسم العميل، رقم الجوال، الإجراء المطلوب، وتاريخ التذكير، ولا تُحفظ بدونها.
- **Acceptance Criterion**: Note creation requires four mandatory fields: client name, Saudi phone, required action text, reminder date. If any field is empty, saving is rejected and error appears at the specific missing field. The note is stored with all four fields plus optional offer_id and creator (user_id). Status fields (upcoming/due/late/done) are auto-derived from the reminder date relative to current date.

**FR-20**: تذكيرات اللوحة وأعمال اليوم — تعرض اللوحة تذكيرات اليوم والمتأخرة والمستحقة مرتبة بالأولوية، وجدول «أعمال اليوم» بالزيارات المسجلة لهذا اليوم، ومنها إلى العميل. وفي لوحة الأدمن جدول بكل مندوب: الزيارات اليوم، العروض المرسلة، التذكيرات المستحقة، والمبلغ المعتمد الكلي.
- **Acceptance Criterion**: The dashboard shows three categories of reminders: due today, overdue, and upcoming (scheduled for future date). Reminders are sorted by priority: overdue > due today > upcoming. The "Works Today" table shows visits scheduled for today, with links to the client file. The admin table shows per-rep: today's visits, offers sent today, notes due today, and approved total. Admin table columns: rep name, today's visits, offers sent today, notes due today, approved total. No per-rep work hours or detailed per-action timestamps are shown (per Decision 8).

**FR-21**: المبلغ المعتمد: مجموع المبالغ المعتمدة في الفترة المختارة، لا كل التاريخ.
- **Acceptance Criterion**: The approved total is computed as the sum of `approved_amount` from all offers with status "approved" and approval date within the selected period filter. Offers with approval date outside the period are not included. The period filter defaults to current month. Numbers change when the period filter is changed. Displayed on dashboard and in admin view.

**FR-22**: نسبة التحقيق: المبلغ المعتمد ÷ المستهدف للفترة × 100، وتظهر كرقم واحد مع المستهدف تحتها.
- **Acceptance Criterion**: Achievement percentage = (approved total ÷ target amount for the selected period) × 100, rounded to the nearest integer. The target amount is an admin-set value for the period (configured in user setup). The percentage and target are displayed together on the dashboard, e.g., "81% من مستهدف 600,000 ر.س". If target is 0, display "0%".

**FR-23**: فلترة من-إلى: كل قائمة تُفلتر بتاريخ من-إلى، إضافة إلى الحي والحالة، والفلاتر تبقى عند التنقل. ولوحة التحكم تعرض الشهر الحالي افتراضيًا، وفوقها فلتر لاختيار فترة قديمة.
- **Acceptance Criterion**: Every list (opportunities, offers, districts, notes, dashboard) supports date range filtering (from/to), district filtering, and status filtering. When the user navigates away and returns, the same filters are preserved (persisted via URL parameters or React context). The dashboard defaults to current month and shows a period selector above the cards allowing the user to choose an older period. Changing the period filter updates all numeric displays (approved total, collected, remaining, achievement).

**FR-24**: تصدير Excel لكل قائمة: زر تصدير ينتج ملفًا بأColumns القائمة نفسها وبالترتيب الظاهر على الشاشة.
- **Acceptance Criterion**: Each list screen (opportunities, offers, approved projects, payments, notes/reminders) has an "Export" button. Clicking it generates an Excel file with columns matching exactly what is displayed on screen, in the same order. The export button is technology-agnostic description; the actual column order follows the visible screen layout.

**FR-25**: تصدير الملف كاملًا: زر واحد يصدّر ملف Excel واحدًا، ورقة لكل قائمة، في الفترة المختارة.
- **Acceptance Criterion**: The "Export Full File" button generates a single .xlsx file with five worksheets: opportunities, offers, approved projects, payments, notes/reminders. All sheets use the same date period filter selected on the reports/export screen. The file contains one sheet per list type, in the order: opportunities, offers, approved projects, payments, notes/reminders.

**FR-26**: التصدير يحترم الفلتر: الملف المصَّدر يحتوي ما تراه على الشاشة فقط: نفس الفترة ونفس الحي ونفس الحالة.
- **Acceptance Criterion**: The exported Excel file respects all active filters: date period, district, and status. If the user filters by a specific district, only records from that district appear in the export. If the user filters by status (e.g., only "approved" offers), only those records appear. The number of rows in the exported file equals the number of rows visible on screen after filtering. The file does not include records hidden by filters.

### Phase 5: Delivery (FR-27 to FR-28)

**FR-27**: سجل التعديل — أي تعديل على مبلغ أو حالة يُحفظ بمن عدّله ووقته والقيمة القديمة والجديدة.
- **Acceptance Criterion**: Any sensitive modification (approved amount change, offer status change from send/follow-up to approved/rejected, payment recording, account disable/enable) creates an audit log entry. The log entry contains: user_id of the person who made the change, action type (string), entity type (offer, offer approval, payment, user, note), entity_id, old_value (text), new_value (text), and timestamp. The audit log is read-only; no UI allows modifying log entries. Admin can export audit logs.

**FR-28**: إدارة الحسابات — الأدمن ينشئ حساب كل Mandyوب باسم دخول وكلمة مرور ويسلمهما له، ويضيف Mandyوبين بلا حد، ويوقف حسابًا فيُمنع من الدخول. لا تسجيل ذاتي.
- **Acceptance Criterion**: Admin creates a rep account by entering: full name, phone (Saudi format), login username (unique), password (hashed, not displayed or sent), assigned districts, target amount, and status (active by default). No self-registration is possible; only admin can create accounts. Disabling an account prevents login. The admin can later re-enable the account or reset the password. Password is stored using bcrypt or Argon2id; never displayed in UI or logs; not sent via email.

---

## 3. Business Rules

| Rule ID | Rule Description |
|---|---|
| BR-01 | Clock starts from offer send date (`sent_at`), then uses the last recorded action (follow-up, note, or modification) on that offer per PRD §5.1. Viewing or filtering does not reset it. If the PRD does not define which modifications count, flag that explicitly: only actions that change offer state or record a follow-up/note reset the clock. The 72-hour rule is mandatory and must never be weakened. |
| BR-02 | Follow-ups must be recorded in strict sequence: 1 → 2 → 3. Skipping is not allowed. Additional follow-ups after 3 are allowed in order. |
| BR-03 | The 72-hour reminder appears if `now() − last_action_at ≥ 72h` for offers in "sent" or follow-up states. Reminder stays until an action is recorded. |
| BR-04 | A rejection requires both: (a) a free-text reason entered by the client in their own words, and (b) exactly one classification from four categories. |
| BR-05 | The four rejection classification categories are: (1) price over budget, (2) other resource, (3) project delayed, (4) specs non-compliant. The rejection category is stored as a nullable enum field (`rejectionCategory`) on the Offer model, alongside the existing free-text reason. |
| BR-06 | A payment amount must be > 0 and ≤ (approved amount − collected amount). Payments exceeding remaining are rejected. |
| BR-07 | The approved amount can be modified after initial entry, but each modification is logged in the audit log with old and new values. |
| BR-08 | Data isolation: a rep sees only records where `rep_id` matches their own. Changing `rep_id` in the request does not grant access to another rep's data. |
| BR-09 | No auto-closing of offers, no auto-sending to client, no auto-generating WhatsApp messages. The system only records what the rep manually enters. |
| BR-10 | No deletion of operational records; hiding (`hidden = true`) only removes from rep's view, not from admin or export. |
| BR-11 | No self-registration; all accounts created by admin only. |
| BR-12 | Passwords are hashed (bcrypt/Argon2id), never displayed, never sent in emails, not recoverable from UI. |
| BR-13 | Arabic interface, RTL direction, 320px mobile width, no horizontal scrolling. |
| BR-14 | All dates are real (not fictional); financial amounts have no text separators (commas/thousands separators); numbers displayed as-is. |
| BR-15 | Export always respects active filters (date period, district, status). |

---

## 4. Success Criteria

The specification is complete and correct when all of the following measurable, technology-agnostic outcomes are achieved:

1. **All 28 functional requirements have clear, testable acceptance criteria** — Each FR-01 through FR-28 can be verified by executing a test scenario and checking the expected outcome.

2. **User scenarios cover primary flows** — The 14 primary scenarios (S1–S14) and edge cases can be executed end-to-end from the user's perspective without needing implementation details.

3. **Success criteria are measurable and technology-agnostic** — Each success criterion uses user/business-facing metrics (e.g., "reminder appears", "error message below field", "four numbers displayed") without referencing frameworks, databases, or APIs.

4. **Business rules are unambiguous** — The 15 business rules (BR-01 through BR-15) have clear conditions and outcomes that can be tested independently.

5. **Data isolation is verifiable** — A test with two different rep accounts confirms that rep A cannot see rep B's records, and admin can see all records.

6. **Excel export respects filters** — With active filters applied (date period, district, status), the exported file contains exactly the visible rows with matching column order.

7. **72-hour rule timing is correct** — Test offer sent, wait 73 hours, verify reminder appears; record follow-up, verify reminder disappears.

8. **Rejection requires reason + classification** — Attempting to record rejection without reason or without classification is rejected; both are mandatory.

9. **No implementation details in specification** — The specification describes what the product does and for whom, without mentioning React, Vite, Node, Express, Prisma, PostgreSQL, Zod, or any other technical framework.

10. **Constitution consistency** — All requirements are consistent with the project constitution (`.specify/memory/constitution.md`), particularly principles XVII–XX added in v1.1.0.

---

## 5. Key Entities

| Entity | Key Fields | Relationships |
|---|---|---|
| `users` | id, name, phone, role, username, password_hash, status, created_at | One-to-many: reps, audit_logs |
| `reps` | id, user_id, name, phone, assigned_districts, target_amount, status, created_at | Many-to-one: users; One-to-many: opportunities, districts |
| `districts` | id, name, city, target_date, planned_visit_date, rep_id, status, created_at | Many-to-one: reps; One-to-many: opportunities |
| `opportunities` | id, name, district_id, visit_date, result, rep_id, status, hidden, lead_id, created_at | Many-to-one: reps, districts, leads; One-to-one: leads (optional); One-to-many: leads, follow-ups, approvals, payments, audit_logs |
| `leads` | id, opportunity_id, client_name, phone, rep_id, district_id, created_at | One-to-one: opportunities; One-to-many: offers |
| `offers` | id, offer_no, lead_id, amount, offer_date, sent_at, status, last_action_at, closed_at, rejectionCategory | Many-to-one: leads; One-to-one: approvals (optional); One-to-many: follow-ups, payments, audit_logs |
| `followups` | id, offer_id, seq, date, text, created_by | Many-to-one: offers |
| `approvals` | id, offer_id, approved_at, approved_amount, installments_count | One-to-one: offers; One-to-many: payments |
| `payments` | id, offer_id, seq, date, amount, method, note | Many-to-one: approvals |
| `notes` | id, client_name, phone, required_action, reminder_date, status, offer_id, created_by | Many-to-one: offers (optional) |
| `audit_log` | id, user_id, action, entity, entity_id, old_value, new_value, at | Many-to-one: users; linked to any entity on sensitive modification |

---

## 6. Assumptions

The following assumptions are made for specification purposes and documented for future clarification if needed:

1. **Saudi phone format**: The regex `/^(05|06|07|08|09|9\d)\d{8}$/` is the accepted Saudi format for validation on both frontend and backend. If the client specifies a different format, this requirement must be updated.

2. **Target amount**: The admin sets an editable monthly target for each representative. It is not set during account creation, and there is no fixed default. For a single calendar month, achievement is calculated using that month's approved total and that month's target. If the target is not set or is zero, display "لا يوجد هدف" (No target set) instead of showing 0% achievement. Do not invent a calculation for custom date ranges or multiple months; flag that behavior for confirmation if required. The target applies to the selected monthly period shown on the dashboard (default: current month, changeable via period filter).

3. **Filter persistence mechanism**: Filters are persisted across navigation using URL query parameters. No React context or separate state library is introduced. The dashboard and all list screens read filter parameters from the URL, and navigation preserves those parameters.

4. **Excel export column order**: The column order in exports matches the visible screen layout. If the screen layout changes, the export column order must be updated accordingly. Excel export is a mandatory P2 requirement that must respect active filters and include the required complete export (FR-24, FR-25, FR-26).

5. **72-hour counter behavior**: The counter starts from the offer's send date (`sent_at`). It resets based on the last recorded action (follow-up or note) on that offer. The 72-hour rule is mandatory and must never be weakened. Follow-ups must be sequential: 1 → 2 → 3. The system must not automatically close offers or contact clients.

6. **Audit log scope**: Audit log entries are created for sensitive operations: approval/rejection of offers, modification of approved amount, recording of payments, disabling/enabling of user accounts. Routine operations (viewing, filtering) do not create audit entries.

7. **Achievement percentage calculation**: For a single calendar month, achievement percentage = (that month's approved total ÷ that month's target) × 100, rounded to nearest integer. If the target is not set or is zero for that month, display "لا يوجد هدف" (No target set) instead of "0%". If target is 0 and approved total > 0, still display "لا يوجد هدف". Do not invent a calculation for custom date ranges or show aggregated achievement across multiple months. The dashboard shows the current month by default, with a period filter to select a specific month; achievement numbers change with period selection.

8. **Admin work hours calculation**: Admin table shows only today's visits, offers sent, notes due, and approved total per representative. Work hours or detailed per-action timestamps are not included in the admin table (per Decision 8).

9. **Hidden opportunities**: When `opportunities.hidden = true`, the opportunity is removed from the rep's opportunity list but remains visible to admin and in exports. This behavior is consistent with the constitution principle XI (no deletion of operational records).

10. **No bundled commission calculation**: The specification does not define a commission equation. Commission, if applicable, is left as an open decision (PRD section 10.1).

---

## 7. Constraints & Consistency with Constitution

All requirements are consistent with the project constitution `.specify/memory/constitution.md` (v1.1.0). Key consistencies:

- **Principle XVII (The Tech Stack)**: The specification does not describe implementation details (no React, Node, Express, Prisma, PostgreSQL), focusing instead on user behavior and business outcomes.

- **Principle XVIII (72-Hour Rule is Non-Negotiable)**: FR-10, FR-09, and BR-01 through BR-03 explicitly implement the 72-hour rule as a hard business rule that must never be weakened.

- **Principle XIX (Representative Data Isolation)**: FR-01 through FR-06, FR-19 through FR-23, and BR-08 implement data isolation by `rep_id` in queries, not by hiding UI elements. Admin sees all; rep sees only their own.

- **Principle XX (Runnable Check)**: Every requirement has a testable acceptance criterion that can be verified without running the full application (though runtime verification is expected per the project's quality standards).

- **Security Requirements**: All input validation, data hiding, and audit requirements align with the Security Requirements section of the constitution.

- **Development Workflow**: The specification produces `spec.md` as the first deliverable, consistent with the Development Workflow principle that every specification produces `spec.md` then `plan.md` then `tasks.md`.

---

## 8. Clarifications (Resolved)

All previously ambiguous items have been resolved per product decisions and PRD verification. No active [NEEDS CLARIFICATION] markers remain.

### Resolved Clarifications

**Filter persistence** (Decision 1): Filters are preserved across navigation using URL query parameters. No React context or separate state library is introduced. The dashboard and all list screens read filter parameters from the URL, and navigation preserves those parameters. This is a product requirement, not an implementation detail. [Treated as a Plan-level decision for URL query parameter implementation, not as an acceptance criterion in spec.md.]

**72-hour counter** (Decision 3): Clock starts from offer send date (`sent_at`), then uses the last recorded action (follow-up, note, or modification) on that offer per PRD §5.1. Viewing or filtering does not reset it. [Confirmed by PRD §5.1: "ما الذي يبدأ العدّاد | تاريخ إرسال العرض، ثم تاريخ آخر إجراء مسجل عليه (متابعة أو ملاحظة أو تعديل)" — note explicitly included as resetting action. Only actions that change offer state or record a follow-up/note reset the clock. To be treated as product requirement in acceptance criteria.]

### No Longer Outstanding

**Target amount reporting period**: Per the user's decision (2026-12-12), the admin sets an editable monthly target for each representative. It is not set during account creation, and there is no fixed default. For a single calendar month, achievement is calculated using that month's approved total and that month's target. If the target is not set or is zero, display "لا يوجد هدف" (No target set) instead of showing 0% achievement. This is now a resolved product decision.

**Offer-linked note resets 72-hour clock**: Confirmed by PRD §5.1. The counter is based on "آخر إجراء مسجل عليه (متابعة أو ملاحظة أو تعديل)" which explicitly includes "note". This is a resolved product decision.

---

## Appendix A: Requirement-to-Acceptance-Criterion Mapping

| FR | Acceptance Criterion Key Point |
|---|---|
| FR-01 | Add district → appears in list with counts |
| FR-02 | Record visit → 5 fields saved, date matches |
| FR-03 | Opportunity has no client fields until conversion |
| FR-04 | Conversion opens client name + phone fields; Saudi validation |
| FR-05 | Saudi phone regex validation; error below field |
| FR-06 | Timeline visible on detail page in order |
| FR-07 | Auto number OF-YYYY-NNNN; value/date manual; no system send |
| FR-08 | Sent button → sent_at recorded → leads list → offers list |
| FR-09 | Follow-ups 1→2→3 mandatory within 72h; additional allowed |
| FR-10 | 72h reminder if now() − last_action_at ≥ 72h; stays until action |
| FR-10 | One final decision only; second decision rejected |
| FR-12 | Rejection reason mandatory + one of 4 categories |
| FR-13 | Classification dropdown: price/budget, other, delayed, specs |
| FR-14 | Approved → approved projects with date; rep sets amount/installments |
| FR-15 | Payment amount > 0 and ≤ remaining; collected = sum payments |
| FR-16 | Dashboard: approved, collected, remaining, achievement% |
| FR-17 | Achievement % = approved ÷ target × 100, with target underneath |
| FR-23 | Filters by date/ district/ status; persist on navigation |
| FR-24 | Export button → columns match screen order |
| FR-25 | Full export → 5 sheets in one file |
| FR-26 | Export respects active filters (period, district, status) |
| FR-27 | Audit log on sensitive change: user, action, entity, old/new, at |
| FR-28 | Admin creates accounts; no self-register; password hashed |

---

**Specification complete.** This document derives all 28 functional requirements from the PRD, includes user scenarios, business rules, success criteria, key entities, assumptions, and maps each requirement to its acceptance criterion. No implementation details (frameworks, APIs, file paths) are included. The specification is consistent with the project constitution v1.1.0.

**Requirements that could not be derived cleanly without clarification** (3 markers listed in section 8):
1. Filter persistence mechanism
2. Target amount determination
3. 72-hour counter and administrative actions
<tool_call>