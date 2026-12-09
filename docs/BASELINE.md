# BASELINE — خط الأساس قبل إعادة الهيكلة

> أُنشئ في المهمة 0 (فرع `chore/baseline`) بتاريخ 2026-12-09.
> أساس الفرع: `01f776702d873cb0589de96eb391a2787e132c14` على `main`.
> بيئة القياس: Node v24.23.0، npm 11.21.3. CI مضبوط على Node 22.

غرض هذا الملف: تسجيل «قبل» بدقة كافية لأن تُقاس عليه كل المهام من 1 إلى 7، ولأن يُثبت أن أي تغيير قادم لم يغيّر السلوك المرئي.

## 1. نتائج التشغيل قبل أي تعديل على `src/`

| الخطوة     | الأمر                  | النتيجة                                                               | الزمن |
| ---------- | ---------------------- | --------------------------------------------------------------------- | ----- |
| التثبيت    | `npm ci`               | نجح (exit 0)                                                          | 7s    |
| الأنواع    | `npm run typecheck`    | نجح، بلا أخطاء (exit 0)                                               | 7s    |
| الاختبارات | `npm test`             | 157 اختبارًا: 113 نجح، 0 فشل، 44 متخطّى                               | <1s   |
| البناء     | `npm run build`        | نجح (exit 0)                                                          | 11s   |
| التنسيق    | `npm run format:check` | **فشل** — 71 ملفًا مخالفًا لـ Prettier (دَين قديم، ليس من هذه المهمة) | 3s    |

ملاحظة على التنسيق: الـ 71 ملفًا في قياس الأساس كلها قائمة قبل المهمة 0 (صارت 70 بعد تنسيق `tests/contract.test.mjs`، والباقي دَين قديم لا علاقة له بهذه المهمة)؛ ملفات المهمة الثلاثة (`tests/contract.test.mjs`، `.github/workflows/ci.yml`، `docs/BASELINE.md`) تمرّ `prettier --check`، و`tests/registry.test.mjs` كان مخالفًا أصلًا على `main`. لذلك سُجّلت الملفات السبعون القديمة صراحةً في `.prettierignore`، وكل سطر يُحذف عند تنسيق ملفه: خطوة `format:check` تبقى حاجزة وتفشل لأي ملف جديد أو معدَّل غير منسّق (تحقّقت بملف تجربة)، ولا تفشل بسبب الدَّين القديم. النتيجة هنا مسجّلة كما هي بلا تغيير.

حجم `dist`: 5.5 MB في 201 ملفًا. أكبر المخرجات:

| الحجم  | الملف                                         |
| ------ | --------------------------------------------- |
| 1.0 MB | `dist/assets/pdf.worker.min-*.mjs`            |
| 0.8 MB | `dist/assets/index-*.js`                      |
| 0.5 MB | `dist/assets/Workspace-*.js`                  |
| 0.4 MB | `dist/pdfjs/wasm/openjpeg_nowasm_fallback.js` |
| 0.4 MB | `dist/assets/pdfEngine-*.js`                  |

تحذيرا البناء (قائمان قبل هذه المهمة): حزمة `pdfjs-dist` مستوردة استيرادًا ثابتًا في `src/features/workspace/useWorkspace.ts` ومتحركًا في `src/features/workspace/PdfCanvas.tsx` فلا تُفصل؛ وحزم أكبر من 500 kB بعد التصغير.

### ملفات `format:check` الفاشلة (71)

```
src/App.tsx
src/components/CarouselArrows.tsx
src/components/Header.tsx
src/components/MyFiles.tsx
src/components/Sidebar.tsx
src/core/capabilities/contract.d.mts
src/core/capabilities/contract.mjs
src/core/engines/pdfEngine.ts
src/core/engines/registry.ts
src/core/engines/setup.ts
src/core/providers/types.ts
src/data/authShowcase.ts
src/data/showcase.ts
src/features/account/AccountPages.tsx
src/features/admin/BlockedIdentitiesPage.tsx
src/features/auth/AccountTypeStep.tsx
src/features/auth/AuthModal.tsx
src/features/auth/AuthProvider.tsx
src/features/auth/CompanyComplianceStep.tsx
src/features/auth/EnterpriseIndustryStep.tsx
src/features/auth/OnboardingModal.tsx
src/features/auth/passwordStrength.ts
src/features/auth/PersonalPurposeStep.tsx
src/features/auth/useModalA11y.ts
src/features/chat/ChatModeSelect.tsx
src/features/chat/MicButton.tsx
src/features/chat/useSpeechToText.ts
src/features/home/HomePage.tsx
src/features/home/mergeTool.ts
src/features/pages/HowPage.tsx
src/features/pages/LegalPage.tsx
src/features/pages/PlansPage.tsx
src/features/pages/shared.ts
src/features/pages/WhyPrivatePage.tsx
src/features/shell/RightBar.tsx
src/features/shell/SidebarScrollBar.tsx
src/features/workspace/PdfCanvas.tsx
src/features/workspace/useWorkspace.ts
src/features/workspace/Workspace.tsx
src/features/workspace/WorkspaceChatPanel.tsx
src/features/workspace/WorkspaceComposer.tsx
src/features/workspace/WorkspaceDocumentPanel.tsx
src/features/workspace/WorkspaceQueuePanel.tsx
src/lib/accountData.ts
src/lib/deviceFingerprint.ts
src/lib/guestSession.ts
src/lib/supabaseClient.ts
src/styles/auth.css
src/styles/layout.css
src/styles/mobile-homepage.css
src/styles/mobile-workspace.css
src/styles/pdf-editor.css
src/styles/tokens.css
tests/arabic-blocklist.test.mjs
tests/auth-showcase.test.mjs
tests/company-activity.test.mjs
tests/compliance.test.mjs
tests/contract.test.mjs
tests/core.test.mjs
tests/device-fingerprint.test.mjs
tests/home-composer.test.mjs
tests/onboarding-resume.test.mjs
tests/password-strength.test.mjs
tests/pdf-merge.test.mjs
tests/plans-compare.test.mjs
tests/profiles-api.test.mjs
tests/refusal-memory.test.mjs
tests/registry.test.mjs
tests/settings-pages.test.mjs
PLAN.md
vite.config.ts
Code style issues found in 71 files. Run Prettier with --write to fix.
```

## 2. شجرة `src/` (ثلاثة مستويات)

```
src/
  app/
  assets/
  components/
  core/
    capabilities/
    engines/
    providers/
  data/
  features/
    account/
    admin/
    auth/
    chat/
    home/
    pages/
    shell/
    workspace/
  lib/
  styles/
  ui/
```

ملفات `src` الكلية: 81.

## 3. الملفات الأكبر من 300 سطر

| الأسطر | الملف                                          |
| ------ | ---------------------------------------------- |
| 2294   | `src/features/account/AccountPages.tsx`        |
| 1279   | `src/styles/auth.css`                          |
| 1066   | `src/features/auth/AuthModal.tsx`              |
| 722    | `src/features/auth/AuthProvider.tsx`           |
| 603    | `src/data/capabilities.json`                   |
| 559    | `src/App.tsx`                                  |
| 539    | `src/features/admin/BlockedIdentitiesPage.tsx` |
| 455    | `src/data/copy.ts`                             |
| 393    | `src/features/workspace/useWorkspace.ts`       |
| 345    | `src/features/home/HomePage.tsx`               |
| 303    | `src/styles/layout.css`                        |

## 4. جرد الحالة (state)

العدّ بأسماء `useState` / `useEffect` / `useRef` في كل ملف (مصادر `src/` فقط).

| الملف                                          | useState | useEffect | useRef |
| ---------------------------------------------- | -------- | --------- | ------ |
| `src/features/account/AccountPages.tsx`        | 104      | 21        | 0      |
| `src/features/workspace/useWorkspace.ts`       | 49       | 5         | 8      |
| `src/App.tsx`                                  | 35       | 13        | 7      |
| `src/features/auth/AuthModal.tsx`              | 33       | 4         | 1      |
| `src/features/admin/BlockedIdentitiesPage.tsx` | 15       | 1         | 0      |
| `src/features/auth/OnboardingModal.tsx`        | 13       | 0         | 1      |
| `src/features/auth/AuthProvider.tsx`           | 8        | 3         | 1      |
| `src/features/chat/ChatModeSelect.tsx`         | 4        | 2         | 1      |
| `src/features/pages/PlansPage.tsx`             | 3        | 1         | 0      |
| `src/features/shell/SidebarScrollBar.tsx`      | 2        | 2         | 0      |
| `src/features/workspace/PdfCanvas.tsx`         | 2        | 2         | 2      |
| `src/features/chat/useSpeechToText.ts`         | 2        | 1         | 3      |
| `src/components/Header.tsx`                    | 2        | 0         | 0      |
| `src/features/workspace/Workspace.tsx`         | 1        | 1         | 0      |
| `src/features/auth/EnterpriseIndustryStep.tsx` | 0        | 2         | 2      |
| `src/features/auth/useModalA11y.ts`            | 0        | 2         | 3      |
| `src/components/Dialog.tsx`                    | 0        | 1         | 1      |
| `src/features/auth/CompanyComplianceStep.tsx`  | 0        | 1         | 1      |
| `src/features/auth/InterestsStep.tsx`          | 0        | 1         | 1      |
| `src/features/workspace/WorkspaceComposer.tsx` | 0        | 1         | 1      |
| `src/features/home/HomePage.tsx`               | 0        | 0         | 1      |

`App.tsx`: 35 حالة، وكلها بلا مخزن مشترك. تصنيفها حسب المجال:

- المصادقة auth: `authView`، `accountType`، `profileEdit`، `callbackReturn`
- المظهر theme: `theme`
- التوجيه router: `view`، `activeTool`
- الملفات files: `pendingFile`، `fileName`، `dragOver`، `homePickerLoading`، `recentFileCount`، `showAllPdfs`، `chatAttached`
- القوائم menus: `faqOpen`، `freeOpen`، `proOpen`، `userMenuOpen`، `circleOpen`، `sidebarRecentOpen`، `mobileMenuOpen`، `logoutConfirmOpen`، `showHelpPopup`، `showSettingsPopup`
- الأنيميشن animation: `typedText`، `loopNum`
- الفوترة billing: لا شيء
- مساحة العمل workspace/chat: `chat`، `pendingMsg`، `isDeleting`، `unreadNotifications`، `rightActive`، `rightHover`، `copiedEmail`، `settingsLang`، `settingsNotifications`
- أخرى other: لا شيء
- غير مصنّف: لا شيء (المجموع 35).

## 5. النصوص المكتوبة داخل JSX (كاملة)

الطريقة: لكل ملف `.tsx`، كل قيمة بين علامتي اقتباس في الخاصيات `placeholder/title/aria-label/alt/label`، وكل عقدة نصية بين `>` و`<` على سطر واحد، وكل نص بين `{"..."}`. النصوص الموجودة في ملفات البيانات (`src/data/*.ts`، `capabilities.json`) مستثناة لأنها بيانات لا JSX — وعددها يُذكر أدناه.

المجموع: 228 سلسلة في خاصية + 802 عقدة نصية = 1030 نصًا في 33 ملفًا.

| الملف                                               | العدد |
| --------------------------------------------------- | ----- |
| `src/features/account/AccountPages.tsx`             | 245   |
| `src/features/pages/LegalPage.tsx`                  | 199   |
| `src/features/home/HomePage.tsx`                    | 100   |
| `src/features/workspace/WorkspaceDocumentPanel.tsx` | 98    |
| `src/components/Header.tsx`                         | 44    |
| `src/components/Sidebar.tsx`                        | 44    |
| `src/features/auth/AuthModal.tsx`                   | 40    |
| `src/features/pages/WhyPrivatePage.tsx`             | 40    |
| `src/features/shell/RightBar.tsx`                   | 36    |
| `src/features/pages/PlansPage.tsx`                  | 29    |
| `src/features/admin/BlockedIdentitiesPage.tsx`      | 28    |
| `src/features/workspace/Workspace.tsx`              | 20    |
| `src/features/auth/AuthProvider.tsx`                | 15    |
| `src/App.tsx`                                       | 14    |
| `src/features/auth/EnterpriseIndustryStep.tsx`      | 10    |
| `src/features/workspace/WorkspaceChatPanel.tsx`     | 9     |
| `src/features/workspace/WorkspaceQueuePanel.tsx`    | 9     |
| `src/features/auth/CompanyComplianceStep.tsx`       | 8     |
| `src/features/auth/AccountTypeStep.tsx`             | 7     |
| `src/features/chat/ChatModeSelect.tsx`              | 5     |
| `src/features/workspace/WorkspaceComposer.tsx`      | 5     |
| `src/components/LiveDemo.tsx`                       | 3     |
| `src/features/auth/InterestsStep.tsx`               | 3     |
| `src/features/auth/OnboardingModal.tsx`             | 3     |
| `src/features/pages/HowPage.tsx`                    | 3     |
| `src/components/CarouselArrows.tsx`                 | 2     |
| `src/features/auth/PersonalPurposeStep.tsx`         | 2     |
| `src/components/Dialog.tsx`                         | 2     |
| `src/components/MyFiles.tsx`                        | 2     |
| `src/features/shell/SidebarScrollBar.tsx`           | 2     |
| `src/features/chat/MicButton.tsx`                   | 1     |
| `src/features/auth/AuthAside.tsx`                   | 1     |
| `src/features/workspace/PdfCanvas.tsx`              | 1     |

### السلاسل في الخاصيات

- `src/App.tsx:546` [aria-label] — Confirm log out
- `src/components/CarouselArrows.tsx:21` [aria-label] — Previous cards
- `src/components/CarouselArrows.tsx:22` [aria-label] — Next cards
- `src/components/Header.tsx:46` [aria-label] — Menu
- `src/components/Header.tsx:67` [aria-label] — Notifications
- `src/components/Header.tsx:67` [title] — Notifications
- `src/components/Header.tsx:107` [aria-label] — Sign In
- `src/components/Header.tsx:107` [title] — Sign In
- `src/components/Header.tsx:116` [aria-label] — Tools
- `src/components/Header.tsx:202` [aria-label] — Account
- `src/components/LiveDemo.tsx:14` [aria-label] — Live Canvas
- `src/components/Sidebar.tsx:95` [title] — Learn more about privacy
- `src/components/Sidebar.tsx:101` [title] — Choose the plan that fits you
- `src/features/account/AccountPages.tsx:154` [title] — My Recent Files
- `src/features/account/AccountPages.tsx:154` [title] — The files you processed recently.
- `src/features/account/AccountPages.tsx:157` [placeholder] — Search files…
- `src/features/account/AccountPages.tsx:157` [aria-label] — Search files
- `src/features/account/AccountPages.tsx:158` [aria-label] — Filter by type
- `src/features/account/AccountPages.tsx:216` [title] — Download App
- `src/features/account/AccountPages.tsx:216` [title] — Take PDFlexi with you — the same workspace, on your desktop and phone.
- `src/features/account/AccountPages.tsx:371` [title] — My Profile
- `src/features/account/AccountPages.tsx:371` [title] — The details on your account.
- `src/features/account/AccountPages.tsx:389` [label] — Full name
- `src/features/account/AccountPages.tsx:390` [placeholder] — Your name
- `src/features/account/AccountPages.tsx:392` [label] — Preferred language
- `src/features/account/AccountPages.tsx:401` [label] — Time zone
- `src/features/account/AccountPages.tsx:421` [label] — Files processed
- `src/features/account/AccountPages.tsx:422` [label] — Credits used this month
- `src/features/account/AccountPages.tsx:423` [label] — Account type
- `src/features/account/AccountPages.tsx:438` [placeholder] — DELETE
- `src/features/account/AccountPages.tsx:438` [aria-label] — Type DELETE to confirm
- `src/features/account/AccountPages.tsx:598` [title] — Account Settings
- `src/features/account/AccountPages.tsx:598` [title] — Sign-in, security and notification details.
- `src/features/account/AccountPages.tsx:602` [label] — Current email
- `src/features/account/AccountPages.tsx:605` [label] — New email
- `src/features/account/AccountPages.tsx:606` [placeholder] — you@example.com
- `src/features/account/AccountPages.tsx:618` [label] — New password
- `src/features/account/AccountPages.tsx:619` [placeholder] — At least 8 characters
- `src/features/account/AccountPages.tsx:621` [label] — Repeat new password
- `src/features/account/AccountPages.tsx:677` [label] — Plan
- `src/features/account/AccountPages.tsx:678` [label] — Billing
- `src/features/account/AccountPages.tsx:724` [title] — Billing & Plans
- `src/features/account/AccountPages.tsx:724` [title] — Your credits, usage and the plans available to you.
- `src/features/account/AccountPages.tsx:740` [label] — Credits in plan
- `src/features/account/AccountPages.tsx:741` [label] — Used this period
- `src/features/account/AccountPages.tsx:742` [label] — Renews on
- `src/features/account/AccountPages.tsx:872` [title] — Notifications
- `src/features/account/AccountPages.tsx:1060` [label] — Save changes
- `src/features/account/AccountPages.tsx:1191` [title] — Company profile
- `src/features/account/AccountPages.tsx:1195` [alt] — Company logo
- `src/features/account/AccountPages.tsx:1207` [label] — Company name
- `src/features/account/AccountPages.tsx:1208` [placeholder] — Acme Ltd.
- `src/features/account/AccountPages.tsx:1210` [label] — Website
- `src/features/account/AccountPages.tsx:1211` [placeholder] — acme.com
- `src/features/account/AccountPages.tsx:1213` [label] — Country
- `src/features/account/AccountPages.tsx:1214` [placeholder] — Morocco
- `src/features/account/AccountPages.tsx:1216` [label] — Timezone
- `src/features/account/AccountPages.tsx:1336` [title] — Team members
- `src/features/account/AccountPages.tsx:1351` [label] — Email address
- `src/features/account/AccountPages.tsx:1352` [placeholder] — teammate@company.com
- `src/features/account/AccountPages.tsx:1354` [label] — Role
- `src/features/account/AccountPages.tsx:1410` [title] — Change role
- `src/features/account/AccountPages.tsx:1488` [title] — Current plan
- `src/features/account/AccountPages.tsx:1509` [title] — Payment method
- `src/features/account/AccountPages.tsx:1511` [label] — Billing email
- `src/features/account/AccountPages.tsx:1512` [placeholder] — billing@company.com
- `src/features/account/AccountPages.tsx:1514` [label] — Save billing email
- `src/features/account/AccountPages.tsx:1519` [title] — Invoices history
- `src/features/account/AccountPages.tsx:1584` [title] — Sign-in & authentication
- `src/features/account/AccountPages.tsx:1589` [label] — Email
- `src/features/account/AccountPages.tsx:1590` [label] — Two-factor authentication
- `src/features/account/AccountPages.tsx:1591` [label] — Password
- `src/features/account/AccountPages.tsx:1596` [title] — Workspace access
- `src/features/account/AccountPages.tsx:1601` [label] — Your role
- `src/features/account/AccountPages.tsx:1602` [label] — Admins
- `src/features/account/AccountPages.tsx:1603` [label] — Members
- `src/features/account/AccountPages.tsx:1632` [title] — Credits
- `src/features/account/AccountPages.tsx:1634` [label] — Plan
- `src/features/account/AccountPages.tsx:1635` [label] — Included credits
- `src/features/account/AccountPages.tsx:1636` [label] — Used
- `src/features/account/AccountPages.tsx:1637` [label] — Remaining
- `src/features/account/AccountPages.tsx:1638` [label] — Renews on
- `src/features/account/AccountPages.tsx:1642` [title] — Last 30 days
- `src/features/account/AccountPages.tsx:1647` [title] — Workspace limits
- `src/features/account/AccountPages.tsx:1649` [label] — Files per task
- `src/features/account/AccountPages.tsx:1650` [label] — Maximum file size
- `src/features/account/AccountPages.tsx:1651` [label] — Accepted formats
- `src/features/account/AccountPages.tsx:1652` [label] — Team seats
- `src/features/account/AccountPages.tsx:1665` [title] — Company Settings
- `src/features/account/AccountPages.tsx:1666` [title] — Your company identity, people, billing and access.
- `src/features/account/AccountPages.tsx:1681` [title] — Integrations
- `src/features/account/AccountPages.tsx:1750` [title] — Workspace identity
- `src/features/account/AccountPages.tsx:1760` [label] — Workspace name
- `src/features/account/AccountPages.tsx:1761` [placeholder] — Acme Legal
- `src/features/account/AccountPages.tsx:1763` [label] — Description
- `src/features/account/AccountPages.tsx:1764` [placeholder] — Contracts and invoices for the legal team
- `src/features/account/AccountPages.tsx:1768` [label] — Icon
- `src/features/account/AccountPages.tsx:1782` [aria-label] — Custom icon
- `src/features/account/AccountPages.tsx:1782` [placeholder] — Emoji
- `src/features/account/AccountPages.tsx:1786` [label] — Colour
- `src/features/account/AccountPages.tsx:1798` [aria-label] — Custom colour
- `src/features/account/AccountPages.tsx:1850` [title] — Workspace members
- `src/features/account/AccountPages.tsx:1927` [title] — Defaults
- `src/features/account/AccountPages.tsx:1930` [label] — Default language
- `src/features/account/AccountPages.tsx:1937` [label] — Default export
- `src/features/account/AccountPages.tsx:1944` [label] — OCR quality
- `src/features/account/AccountPages.tsx:1961` [title] — File settings
- `src/features/account/AccountPages.tsx:1966` [label] — Files per task
- `src/features/account/AccountPages.tsx:1967` [label] — Maximum file size
- `src/features/account/AccountPages.tsx:1968` [label] — Accepted formats
- `src/features/account/AccountPages.tsx:1969` [label] — Privacy
- `src/features/account/AccountPages.tsx:2003` [title] — Workspace notifications
- `src/features/account/AccountPages.tsx:2005` [label] — Email notifications
- `src/features/account/AccountPages.tsx:2006` [label] — In-app notifications
- `src/features/account/AccountPages.tsx:2021` [title] — Workspace Settings
- `src/features/account/AccountPages.tsx:2022` [title] — How this workspace looks, who is in it and what it defaults to.
- `src/features/account/AccountPages.tsx:2080` [title] — Team Members
- `src/features/account/AccountPages.tsx:2080` [title] — People with access to this workspace.
- `src/features/account/AccountPages.tsx:2092` [label] — Email address
- `src/features/account/AccountPages.tsx:2093` [placeholder] — teammate@company.com
- `src/features/account/AccountPages.tsx:2095` [label] — Role
- `src/features/account/AccountPages.tsx:2211` [title] — API keys
- `src/features/account/AccountPages.tsx:2218` [label] — Key name
- `src/features/account/AccountPages.tsx:2219` [placeholder] — Production server
- `src/features/account/AccountPages.tsx:2277` [title] — Developer API
- `src/features/account/AccountPages.tsx:2277` [title] — Keys that let your own systems call the workspace.
- `src/features/account/AccountPages.tsx:2285` [title] — Workspace
- `src/features/account/AccountPages.tsx:2285` [title] — This area is for Enterprise workspace admins.
- `src/features/admin/BlockedIdentitiesPage.tsx:320` [title] — Not available
- `src/features/admin/BlockedIdentitiesPage.tsx:320` [title] — This page belongs to the site owner's Super Admin account.
- `src/features/admin/BlockedIdentitiesPage.tsx:341` [title] — TEST_MODE
- `src/features/admin/BlockedIdentitiesPage.tsx:342` [title] — In test mode a rejection is reported to the applicant but nothing is written to the production blocklist.
- `src/features/admin/BlockedIdentitiesPage.tsx:359` [title] — Blocked fingerprints
- `src/features/admin/BlockedIdentitiesPage.tsx:359` [title] — Search by email, domain, phone or reason.
- `src/features/admin/BlockedIdentitiesPage.tsx:365` [placeholder] — owner@example.com, example.com, +15550100, reason…
- `src/features/admin/BlockedIdentitiesPage.tsx:366` [aria-label] — Search blocked identities
- `src/features/admin/BlockedIdentitiesPage.tsx:426` [title] — Owner whitelist
- `src/features/admin/BlockedIdentitiesPage.tsx:426` [title] — Whitelisted emails, domains and phones are never blocked, whatever the industry.
- `src/features/admin/BlockedIdentitiesPage.tsx:456` [placeholder] — Why this identity is trusted
- `src/features/admin/BlockedIdentitiesPage.tsx:499` [title] — Manual review queue
- `src/features/admin/BlockedIdentitiesPage.tsx:499` [title] — Custom classifications wait here. Approving locks the industry and starts the 30-day probation.
- `src/features/auth/AccountTypeStep.tsx:14` [aria-label] — Account type
- `src/features/auth/AccountTypeStep.tsx:62` [placeholder] — Your company workspace
- `src/features/auth/AuthModal.tsx:100` [aria-label] — Sign in
- `src/features/auth/AuthModal.tsx:559` [aria-label] — Close sign in
- `src/features/auth/AuthModal.tsx:596` [alt] — PDFlexi
- `src/features/auth/AuthModal.tsx:621` [alt] — PDFlexi
- `src/features/auth/AuthModal.tsx:646` [aria-label] — Close sign in
- `src/features/auth/AuthModal.tsx:655` [aria-label] — Back to the start
- `src/features/auth/AuthModal.tsx:797` [aria-label] — Close sign in
- `src/features/auth/AuthModal.tsx:842` [alt] — PDFlexi
- `src/features/auth/AuthModal.tsx:926` [aria-label] — Dismiss warning
- `src/features/auth/AuthModal.tsx:946` [placeholder] — Sara Mansour
- `src/features/auth/AuthModal.tsx:968` [placeholder] — you@example.com
- `src/features/auth/CompanyComplianceStep.tsx:55` [placeholder] — Enter your company name
- `src/features/auth/CompanyComplianceStep.tsx:69` [placeholder] — e.g. Textiles, logistics, restaurants
- `src/features/auth/CompanyComplianceStep.tsx:86` [aria-label] — What do you work with most?
- `src/features/auth/CompanyComplianceStep.tsx:119` [placeholder] — e.g. Purchase orders
- `src/features/auth/EnterpriseIndustryStep.tsx:59` [placeholder] — Northwind Legal
- `src/features/auth/EnterpriseIndustryStep.tsx:65` [aria-label] — Industry
- `src/features/auth/EnterpriseIndustryStep.tsx:102` [placeholder] — e.g. Agriculture
- `src/features/auth/EnterpriseIndustryStep.tsx:109` [aria-label] — What do you work with most?
- `src/features/auth/EnterpriseIndustryStep.tsx:145` [placeholder] — e.g. Purchase orders
- `src/features/auth/InterestsStep.tsx:39` [aria-label] — Fields of interest
- `src/features/auth/InterestsStep.tsx:74` [placeholder] — e.g. Agriculture
- `src/features/auth/OnboardingModal.tsx:109` [aria-label] — Close onboarding
- `src/features/auth/PersonalPurposeStep.tsx:47` [aria-label] — What will you use PDFlexi for?
- `src/features/chat/ChatModeSelect.tsx:73` [title] — Workspace mode
- `src/features/chat/MicButton.tsx:21` [aria-label] — Dismiss message
- `src/features/home/HomePage.tsx:101` [aria-label] — Remove attachment
- `src/features/home/HomePage.tsx:103` [title] — Attach file
- `src/features/home/HomePage.tsx:107` [title] — Send
- `src/features/home/HomePage.tsx:107` [aria-label] — Send
- `src/features/home/HomePage.tsx:143` [title] — Add another document
- `src/features/pages/PlansPage.tsx:197` [aria-label] — Compare plans
- `src/features/pages/PlansPage.tsx:202` [aria-label] — Close plans
- `src/features/pages/PlansPage.tsx:233` [aria-label] — How many credits do you need?
- `src/features/shell/RightBar.tsx:80` [title] — Private
- `src/features/shell/RightBar.tsx:86` [title] — Quick actions
- `src/features/shell/RightBar.tsx:92` [title] — Invite
- `src/features/shell/RightBar.tsx:100` [title] — Settings
- `src/features/shell/RightBar.tsx:106` [title] — Help
- `src/features/shell/RightBar.tsx:121` [aria-label] — Close help
- `src/features/shell/RightBar.tsx:153` [aria-label] — Close settings
- `src/features/shell/RightBar.tsx:167` [aria-label] — Toggle notifications
- `src/features/workspace/Workspace.tsx:70` [title] — Manual — edit a word / sentence only
- `src/features/workspace/Workspace.tsx:71` [title] — Undo last action
- `src/features/workspace/Workspace.tsx:71` [title] — Redo
- `src/features/workspace/Workspace.tsx:93` [title] — Type a page number + Enter to jump
- `src/features/workspace/Workspace.tsx:93` [placeholder] — Page
- `src/features/workspace/WorkspaceComposer.tsx:47` [aria-label] — Remove attachment
- `src/features/workspace/WorkspaceComposer.tsx:53` [title] — Attach file
- `src/features/workspace/WorkspaceComposer.tsx:53` [aria-label] — Attach file
- `src/features/workspace/WorkspaceComposer.tsx:57` [title] — Send
- `src/features/workspace/WorkspaceComposer.tsx:57` [aria-label] — Send
- `src/features/workspace/WorkspaceDocumentPanel.tsx:92` [title] — Live preview
- `src/features/workspace/WorkspaceDocumentPanel.tsx:93` [title] — Manual — edit a word / sentence only
- `src/features/workspace/WorkspaceDocumentPanel.tsx:110` [title] — Font — like Canva
- `src/features/workspace/WorkspaceDocumentPanel.tsx:114` [title] — Text color — A
- `src/features/workspace/WorkspaceDocumentPanel.tsx:115` [title] — Bold
- `src/features/workspace/WorkspaceDocumentPanel.tsx:116` [title] — Italic
- `src/features/workspace/WorkspaceDocumentPanel.tsx:117` [title] — Underline
- `src/features/workspace/WorkspaceDocumentPanel.tsx:118` [title] — Strikethrough — S
- `src/features/workspace/WorkspaceDocumentPanel.tsx:119` [title] — aA — UPPERCASE / lowercase
- `src/features/workspace/WorkspaceDocumentPanel.tsx:120` [title] — Align
- `src/features/workspace/WorkspaceDocumentPanel.tsx:121` [title] — Highlight
- `src/features/workspace/WorkspaceDocumentPanel.tsx:135` [title] — Move page down
- `src/features/workspace/WorkspaceDocumentPanel.tsx:136` [title] — Move page up
- `src/features/workspace/WorkspaceDocumentPanel.tsx:139` [title] — Duplicate page
- `src/features/workspace/WorkspaceDocumentPanel.tsx:140` [title] — Delete page
- `src/features/workspace/WorkspaceDocumentPanel.tsx:141` [title] — Add page
- `src/features/workspace/WorkspaceDocumentPanel.tsx:146` [placeholder] — عدّل هاد السطر هنا…
- `src/features/workspace/WorkspaceDocumentPanel.tsx:160` [title] — Move page down
- `src/features/workspace/WorkspaceDocumentPanel.tsx:160` [title] — Move page up
- `src/features/workspace/WorkspaceDocumentPanel.tsx:160` [title] — Duplicate page
- `src/features/workspace/WorkspaceDocumentPanel.tsx:160` [title] — Delete page
- `src/features/workspace/WorkspaceDocumentPanel.tsx:160` [title] — Add page
- `src/features/workspace/WorkspaceDocumentPanel.tsx:172` [placeholder] — عدّل هاد السطر هنا…
- `src/features/workspace/WorkspaceDocumentPanel.tsx:182` [placeholder] — Type the new word / sentence…
- `src/features/workspace/WorkspaceDocumentPanel.tsx:254` [title] — Move page down
- `src/features/workspace/WorkspaceDocumentPanel.tsx:254` [title] — Move page up
- `src/features/workspace/WorkspaceDocumentPanel.tsx:254` [title] — Hide page
- `src/features/workspace/WorkspaceDocumentPanel.tsx:254` [title] — Lock / Unlock page
- `src/features/workspace/WorkspaceDocumentPanel.tsx:254` [title] — Duplicate page
- `src/features/workspace/WorkspaceDocumentPanel.tsx:254` [title] — Delete page
- `src/features/workspace/WorkspaceDocumentPanel.tsx:254` [title] — Add page
- `src/features/workspace/WorkspaceDocumentPanel.tsx:264` [title] — Type a page number + Enter to jump
- `src/features/workspace/WorkspaceDocumentPanel.tsx:264` [placeholder] — Page

### عقد النص

- `src/App.tsx:287` [node] — Ad
- `src/App.tsx:291` [node] — Merge, Split & Compress PDFs in 1 Click
- `src/App.tsx:292` [node] — Trusted by 2M+ users • 100% Free to try
- `src/App.tsx:295` [node] — Try Free →
- `src/App.tsx:390` [node] — PDFlexi © 2026 •
- `src/App.tsx:390` [node] — Privacy
- `src/App.tsx:390` [node] — Terms
- `src/App.tsx:446` [node] — plansModal ?
- `src/App.tsx:455` [node] — Opening the workspace…
- `src/App.tsx:547` [node] — Are you sure you want to log out?
- `src/App.tsx:548` [node] — You will need to sign in again to reach your files and credits.
- `src/App.tsx:550` [node] — Cancel
- `src/App.tsx:551` [node] — Log out
- `src/components/Dialog.tsx:43` [node] — (e.clientX
- `src/components/Dialog.tsx:45` [node] — e.clientY
- `src/components/Header.tsx:53` [node] — Workspace
- `src/components/Header.tsx:55` [node] — How it works
- `src/components/Header.tsx:56` [node] — Plans
- `src/components/Header.tsx:61` [node] — English
- `src/components/Header.tsx:74` [node] — Notifications
- `src/components/Header.tsx:75` [node] — Mark all read
- `src/components/Header.tsx:78` [node] — No notifications yet
- `src/components/Header.tsx:109` [node] — Sign In
- `src/components/Header.tsx:111` [node] — Get Started
- `src/components/Header.tsx:123` [node] — NAVIGATION
- `src/components/Header.tsx:124` [node] — How it works
- `src/components/Header.tsx:125` [node] — Plans
- `src/components/Header.tsx:126` [node] — Help
- `src/components/Header.tsx:128` [node] — LANGUAGE
- `src/components/Header.tsx:129` [node] — English
- `src/components/Header.tsx:131` [node] — DISPLAY
- `src/components/Header.tsx:134` [node] — WORKSPACE
- `src/components/Header.tsx:135` [node] — Private Mode
- `src/components/Header.tsx:136` [node] — Quick Mode
- `src/components/Header.tsx:137` [node] — Invite
- `src/components/Header.tsx:138` [node] — Settings
- `src/components/Header.tsx:214` [node] — Finish account setup
- `src/components/Header.tsx:224` [node] — 📁 My Recent Files
- `src/components/Header.tsx:226` [node] — 🔔 Notifications
- `src/components/Header.tsx:229` [node] — ⬇ Download App
- `src/components/Header.tsx:233` [node] — 🏢 Company Settings
- `src/components/Header.tsx:234` [node] — 🗂 Workspace Settings
- `src/components/Header.tsx:235` [node] — 📁 My Recent Files
- `src/components/Header.tsx:237` [node] — 🔔 Notifications
- `src/components/Header.tsx:240` [node] — ⬇ Download App
- `src/components/Header.tsx:241` [node] — 🎧 Priority Support
- `src/components/Header.tsx:245` [node] — 👤 My Profile
- `src/components/Header.tsx:246` [node] — ⚙ Account Settings
- `src/components/Header.tsx:247` [node] — 📁 My Recent Files
- `src/components/Header.tsx:249` [node] — 🔔 Notifications
- `src/components/Header.tsx:252` [node] — ⬇ Download App
- `src/components/Header.tsx:256` [node] — 🚪 Log out
- `src/components/LiveDemo.tsx:20` [node] — Live Canvas
- `src/components/LiveDemo.tsx:30` [node] — LEXI / SAMPLE
- `src/components/MyFiles.tsx:23` [node] — PDF
- `src/components/MyFiles.tsx:27` [node] — Free: 3 recent • Pro: All recent
- `src/components/Sidebar.tsx:31` [node] — P
- `src/components/Sidebar.tsx:32` [node] — PDFlexi.
- `src/components/Sidebar.tsx:37` [node] — ACCOUNT PREVIEW • PREPARATION ONLY
- `src/components/Sidebar.tsx:39` [node] — Personal
- `src/components/Sidebar.tsx:40` [node] — Professional
- `src/components/Sidebar.tsx:41` [node] — Company
- `src/components/Sidebar.tsx:48` [node] — Ask
- `src/components/Sidebar.tsx:48` [node] — Lexi
- `src/components/Sidebar.tsx:48` [node] — Chat with your PDFs
- `src/components/Sidebar.tsx:49` [node] — Online
- `src/components/Sidebar.tsx:51` [node] — New PDF Task +
- `src/components/Sidebar.tsx:53` [node] — TOOLS
- `src/components/Sidebar.tsx:54` [node] — Free Tools (25)
- `src/components/Sidebar.tsx:56` [node] — Advanced Tools
- `src/components/Sidebar.tsx:57` [node] — PRO
- `src/components/Sidebar.tsx:61` [node] — CLIENT PROJECTS • PREVIEW
- `src/components/Sidebar.tsx:63` [node] — 📁 Client A — Contract
- `src/components/Sidebar.tsx:63` [node] — Private
- `src/components/Sidebar.tsx:64` [node] — 📁 Client B — Invoices
- `src/components/Sidebar.tsx:64` [node] — Private
- `src/components/Sidebar.tsx:71` [node] — COMPANY WORKSPACE • PREVIEW
- `src/components/Sidebar.tsx:72` [node] — 🏢 Acme Law — Shared pool
- `src/components/Sidebar.tsx:74` [node] — 👤 Ahmed — Admin
- `src/components/Sidebar.tsx:74` [node] — ● Online
- `src/components/Sidebar.tsx:75` [node] — 👤 Sara — Member
- `src/components/Sidebar.tsx:75` [node] — Used 120 credits
- `src/components/Sidebar.tsx:76` [node] — Activity log (preview): Sara • Summarize • 10:00 • 1 credit
- `src/components/Sidebar.tsx:83` [node] — Ad
- `src/components/Sidebar.tsx:87` [node] — FREE
- `src/components/Sidebar.tsx:87` [node] — PDF
- `src/components/Sidebar.tsx:87` [node] — DOC
- `src/components/Sidebar.tsx:87` [node] — In 2 Seconds
- `src/components/Sidebar.tsx:88` [node] — PDF to Word in 2 Seconds - Free Online
- `src/components/Sidebar.tsx:89` [node] — Convert your PDFs without losing layout. No sign-up needed.
- `src/components/Sidebar.tsx:90` [node] — pdfconverter-pro.com
- `src/components/Sidebar.tsx:91` [node] — Try Free →
- `src/components/Sidebar.tsx:95` [node] — 100% Private
- `src/components/Sidebar.tsx:95` [node] — LOCAL
- `src/components/Sidebar.tsx:96` [node] — All tools run in your browser. Your files never leave your device, never uploaded to our servers.
- `src/components/Sidebar.tsx:99` [node] — Upgrade
- `src/components/Sidebar.tsx:100` [node] — Choose the plan that fits you — more tasks, more AI tools, more power, no ads.
- `src/components/Sidebar.tsx:101` [node] — See Plans
- `src/features/account/AccountPages.tsx:161` [node] — Open workspace
- `src/features/account/AccountPages.tsx:164` [node] — Loading…
- `src/features/account/AccountPages.tsx:165` [node] — No files yet.
- `src/features/account/AccountPages.tsx:166` [node] — No files match your search.
- `src/features/account/AccountPages.tsx:172` [node] — Name
- `src/features/account/AccountPages.tsx:173` [node] — Type
- `src/features/account/AccountPages.tsx:174` [node] — Size
- `src/features/account/AccountPages.tsx:175` [node] — Processed
- `src/features/account/AccountPages.tsx:176` [node] — Status
- `src/features/account/AccountPages.tsx:190` [node] — Download
- `src/features/account/AccountPages.tsx:191` [node] — Delete
- `src/features/account/AccountPages.tsx:218` [node] — PDFlexi everywhere you work
- `src/features/account/AccountPages.tsx:235` [node] — The web app always works in your browser — no install needed.
- `src/features/account/AccountPages.tsx:239` [node] — Coming very soon
- `src/features/account/AccountPages.tsx:242` [node] — Got it
- `src/features/account/AccountPages.tsx:276` [node] — if (points.length
- `src/features/account/AccountPages.tsx:394` [node] — English
- `src/features/account/AccountPages.tsx:395` [node] — العربية (Arabic)
- `src/features/account/AccountPages.tsx:396` [node] — Français (French)
- `src/features/account/AccountPages.tsx:397` [node] — Español (Spanish)
- `src/features/account/AccountPages.tsx:398` [node] — Deutsch (German)
- `src/features/account/AccountPages.tsx:413` [node] — Saved.
- `src/features/account/AccountPages.tsx:419` [node] — Usage
- `src/features/account/AccountPages.tsx:429` [node] — Danger zone
- `src/features/account/AccountPages.tsx:430` [node] — Deleting your account removes your profile, files, notifications and billing history permanently. This cannot be undone.
- `src/features/account/AccountPages.tsx:431` [node] — Delete account permanently
- `src/features/account/AccountPages.tsx:436` [node] — Delete your account?
- `src/features/account/AccountPages.tsx:437` [node] — This permanently deletes your account and all of your data. Type DELETE to confirm.
- `src/features/account/AccountPages.tsx:441` [node] — Cancel
- `src/features/account/AccountPages.tsx:532` [node] — if (password.length
- `src/features/account/AccountPages.tsx:601` [node] — Email
- `src/features/account/AccountPages.tsx:610` [node] — Confirmation sent — check your new inbox.
- `src/features/account/AccountPages.tsx:617` [node] — Password
- `src/features/account/AccountPages.tsx:626` [node] — Password updated.
- `src/features/account/AccountPages.tsx:634` [node] — Two-factor authentication
- `src/features/account/AccountPages.tsx:635` [node] — An extra code from an authenticator app at every sign-in.
- `src/features/account/AccountPages.tsx:644` [node] — Active sessions
- `src/features/account/AccountPages.tsx:646` [node] — Loading…
- `src/features/account/AccountPages.tsx:651` [node] — End session
- `src/features/account/AccountPages.tsx:658` [node] — Notification preferences
- `src/features/account/AccountPages.tsx:669` [node] — Save preferences
- `src/features/account/AccountPages.tsx:670` [node] — Saved.
- `src/features/account/AccountPages.tsx:678` [node] — Manage billing →
- `src/features/account/AccountPages.tsx:729` [node] — Manage
- `src/features/account/AccountPages.tsx:746` [node] — Credit usage — last 30 days
- `src/features/account/AccountPages.tsx:748` [node] — Loading…
- `src/features/account/AccountPages.tsx:751` [node] — This period
- `src/features/account/AccountPages.tsx:758` [node] — Invoice history
- `src/features/account/AccountPages.tsx:771` [node] — No invoices yet.
- `src/features/account/AccountPages.tsx:776` [node] — Invoice
- `src/features/account/AccountPages.tsx:776` [node] — Amount
- `src/features/account/AccountPages.tsx:776` [node] — Status
- `src/features/account/AccountPages.tsx:776` [node] — Issued
- `src/features/account/AccountPages.tsx:808` [node] — /mo
- `src/features/account/AccountPages.tsx:888` [node] — Mark all as read
- `src/features/account/AccountPages.tsx:891` [node] — No notifications yet.
- `src/features/account/AccountPages.tsx:1066` [node] — Saved.
- `src/features/account/AccountPages.tsx:1202` [node] — Square PNG, JPG, WebP or SVG, up to 2 MB.
- `src/features/account/AccountPages.tsx:1218` [node] — Not set
- `src/features/account/AccountPages.tsx:1343` [node] — Invite Member
- `src/features/account/AccountPages.tsx:1356` [node] — Member
- `src/features/account/AccountPages.tsx:1357` [node] — Admin
- `src/features/account/AccountPages.tsx:1363` [node] — Cancel
- `src/features/account/AccountPages.tsx:1375` [node] — Name
- `src/features/account/AccountPages.tsx:1376` [node] — Email
- `src/features/account/AccountPages.tsx:1377` [node] — Role
- `src/features/account/AccountPages.tsx:1378` [node] — Status
- `src/features/account/AccountPages.tsx:1379` [node] — Last login
- `src/features/account/AccountPages.tsx:1380` [node] — Actions
- `src/features/account/AccountPages.tsx:1387` [node] — Admin
- `src/features/account/AccountPages.tsx:1388` [node] — Active
- `src/features/account/AccountPages.tsx:1389` [node] — This session
- `src/features/account/AccountPages.tsx:1390` [node] — Owner
- `src/features/account/AccountPages.tsx:1416` [node] — Member
- `src/features/account/AccountPages.tsx:1417` [node] — Admin
- `src/features/account/AccountPages.tsx:1420` [node] — Resend Invite
- `src/features/account/AccountPages.tsx:1422` [node] — Remove
- `src/features/account/AccountPages.tsx:1432` [node] — Only you so far. Invite a teammate to share this company.
- `src/features/account/AccountPages.tsx:1490` [node] — Upgrade / Downgrade
- `src/features/account/AccountPages.tsx:1494` [node] — Plan
- `src/features/account/AccountPages.tsx:1498` [node] — Next billing date
- `src/features/account/AccountPages.tsx:1502` [node] — Credits in plan
- `src/features/account/AccountPages.tsx:1524` [node] — Invoice
- `src/features/account/AccountPages.tsx:1525` [node] — Issued
- `src/features/account/AccountPages.tsx:1526` [node] — Amount
- `src/features/account/AccountPages.tsx:1527` [node] — Status
- `src/features/account/AccountPages.tsx:1528` [node] — Action
- `src/features/account/AccountPages.tsx:1539` [node] — Download
- `src/features/account/AccountPages.tsx:1547` [node] — No invoices yet. They appear here after the first billing run.
- `src/features/account/AccountPages.tsx:1586` [node] — Manage sign-in
- `src/features/account/AccountPages.tsx:1598` [node] — Manage team
- `src/features/account/AccountPages.tsx:1682` [node] — No integrations are connected for this company yet.
- `src/features/account/AccountPages.tsx:1756` [node] — Preview
- `src/features/account/AccountPages.tsx:1860` [node] — Owner · Can Edit
- `src/features/account/AccountPages.tsx:1878` [node] — Can Edit
- `src/features/account/AccountPages.tsx:1879` [node] — Can View
- `src/features/account/AccountPages.tsx:1880` [node] — Can Comment
- `src/features/account/AccountPages.tsx:1889` [node] — Nobody else has access yet. Invite teammates first, then set what they can do here.
- `src/features/account/AccountPages.tsx:1890` [node] — Invite from Company Settings
- `src/features/account/AccountPages.tsx:1932` [node] — Arabic
- `src/features/account/AccountPages.tsx:1933` [node] — English
- `src/features/account/AccountPages.tsx:1934` [node] — French
- `src/features/account/AccountPages.tsx:1939` [node] — PDF
- `src/features/account/AccountPages.tsx:1940` [node] — Word
- `src/features/account/AccountPages.tsx:1941` [node] — Excel
- `src/features/account/AccountPages.tsx:1946` [node] — Standard
- `src/features/account/AccountPages.tsx:1947` [node] — High
- `src/features/account/AccountPages.tsx:1963` [node] — Open Default Settings
- `src/features/account/AccountPages.tsx:2085` [node] — Workspace Settings
- `src/features/account/AccountPages.tsx:2086` [node] — Invite member
- `src/features/account/AccountPages.tsx:2097` [node] — Member
- `src/features/account/AccountPages.tsx:2098` [node] — Admin
- `src/features/account/AccountPages.tsx:2103` [node] — Cancel
- `src/features/account/AccountPages.tsx:2115` [node] — Email
- `src/features/account/AccountPages.tsx:2116` [node] — Role
- `src/features/account/AccountPages.tsx:2117` [node] — Status
- `src/features/account/AccountPages.tsx:2118` [node] — Invited
- `src/features/account/AccountPages.tsx:2124` [node] — Admin
- `src/features/account/AccountPages.tsx:2125` [node] — Active
- `src/features/account/AccountPages.tsx:2140` [node] — No team members yet. Invite your first teammate.
- `src/features/account/AccountPages.tsx:2213` [node] — Create new key
- `src/features/account/AccountPages.tsx:2223` [node] — Cancel
- `src/features/account/AccountPages.tsx:2230` [node] — Copy this key now. It will not be shown again.
- `src/features/account/AccountPages.tsx:2244` [node] — Name
- `src/features/account/AccountPages.tsx:2245` [node] — Key
- `src/features/account/AccountPages.tsx:2246` [node] — Created
- `src/features/account/AccountPages.tsx:2247` [node] — Status
- `src/features/account/AccountPages.tsx:2248` [node] — Action
- `src/features/account/AccountPages.tsx:2260` [node] — Revoke
- `src/features/account/AccountPages.tsx:2269` [node] — No API keys yet. Create one to connect your own tools.
- `src/features/admin/BlockedIdentitiesPage.tsx:309` [node] — Blocked identities
- `src/features/admin/BlockedIdentitiesPage.tsx:317` [node] — Checking your access…
- `src/features/admin/BlockedIdentitiesPage.tsx:382` [node] — Kind
- `src/features/admin/BlockedIdentitiesPage.tsx:383` [node] — Identity
- `src/features/admin/BlockedIdentitiesPage.tsx:384` [node] — Reason
- `src/features/admin/BlockedIdentitiesPage.tsx:385` [node] — Date
- `src/features/admin/BlockedIdentitiesPage.tsx:386` [node] — Status
- `src/features/admin/BlockedIdentitiesPage.tsx:430` [node] — Type
- `src/features/admin/BlockedIdentitiesPage.tsx:436` [node] — Email
- `src/features/admin/BlockedIdentitiesPage.tsx:437` [node] — Domain
- `src/features/admin/BlockedIdentitiesPage.tsx:438` [node] — Phone
- `src/features/admin/BlockedIdentitiesPage.tsx:442` [node] — Value
- `src/features/admin/BlockedIdentitiesPage.tsx:451` [node] — Note
- `src/features/admin/BlockedIdentitiesPage.tsx:468` [node] — The whitelist is empty.
- `src/features/admin/BlockedIdentitiesPage.tsx:501` [node] — No applications are waiting for review.
- `src/features/auth/AccountTypeStep.tsx:28` [node] — Personal account
- `src/features/auth/AccountTypeStep.tsx:29` [node] — For everyday documents: contracts, forms and notes.
- `src/features/auth/AccountTypeStep.tsx:48` [node] — Company account
- `src/features/auth/AccountTypeStep.tsx:49` [node] — For teams with shared workspaces and admin controls.
- `src/features/auth/AccountTypeStep.tsx:56` [node] — Workspace name
- `src/features/auth/AuthAside.tsx:7` [node] — What you can do with PDFlexi
- `src/features/auth/AuthModal.tsx:89` [node] — class SheetBoundary extends Component
- `src/features/auth/AuthModal.tsx:102` [node] — Something went wrong
- `src/features/auth/AuthModal.tsx:103` [node] — The sign-in sheet could not be shown. Close it and try again.
- `src/features/auth/AuthModal.tsx:369` [node] — if (companyName.trim().length
- `src/features/auth/AuthModal.tsx:377` [node] — if (activityLength
- `src/features/auth/AuthModal.tsx:518` [node] — if (resendLeft
- `src/features/auth/AuthModal.tsx:564` [node] — We could not open your account
- `src/features/auth/AuthModal.tsx:566` [node] — Try again
- `src/features/auth/AuthModal.tsx:602` [node] — Opening your account. This takes a moment.
- `src/features/auth/AuthModal.tsx:627` [node] — Saving the details you chose. This takes a moment.
- `src/features/auth/AuthModal.tsx:670` [node] — How will you use PDFlexi?
- `src/features/auth/AuthModal.tsx:671` [node] — You can invite people anytime.
- `src/features/auth/AuthModal.tsx:687` [node] — About your company
- `src/features/auth/AuthModal.tsx:688` [node] — Tell us what the company does. This is checked before approval.
- `src/features/auth/AuthModal.tsx:734` [node] — What brings you here?
- `src/features/auth/AuthModal.tsx:735` [node] — We tailor Lexi's help to your goal.
- `src/features/auth/AuthModal.tsx:754` [node] — You can update these answers anytime from your workspace.
- `src/features/auth/AuthModal.tsx:808` [node] — P
- `src/features/auth/AuthModal.tsx:810` [node] — Check your email
- `src/features/auth/AuthModal.tsx:834` [node] — You can update these answers anytime from your workspace.
- `src/features/auth/AuthModal.tsx:849` [node] — PDFlexi account
- `src/features/auth/AuthModal.tsx:855` [node] — to PDFlexi
- `src/features/auth/AuthModal.tsx:889` [node] — OR
- `src/features/auth/AuthModal.tsx:905` [node] — By continuing, you agree to our Terms of Service and Privacy Policy.
- `src/features/auth/AuthModal.tsx:910` [node] — P
- `src/features/auth/AuthModal.tsx:938` [node] — Full name
- `src/features/auth/AuthModal.tsx:959` [node] — Email
- `src/features/auth/AuthModal.tsx:981` [node] — Password
- `src/features/auth/AuthModal.tsx:1050` [node] — By continuing you agree to our Terms and Privacy Policy.
- `src/features/auth/AuthProvider.tsx:106` [node] — Promise
- `src/features/auth/AuthProvider.tsx:107` [node] — Promise
- `src/features/auth/AuthProvider.tsx:108` [node] — Promise
- `src/features/auth/AuthProvider.tsx:109` [node] — Promise
- `src/features/auth/AuthProvider.tsx:110` [node] — Promise
- `src/features/auth/AuthProvider.tsx:111` [node] — Promise
- `src/features/auth/AuthProvider.tsx:112` [node] — Promise
- `src/features/auth/AuthProvider.tsx:114` [node] — Promise
- `src/features/auth/AuthProvider.tsx:115` [node] — Promise
- `src/features/auth/AuthProvider.tsx:116` [node] — Promise
- `src/features/auth/AuthProvider.tsx:117` [node] — updateProfileFields: (fields: Partial
- `src/features/auth/AuthProvider.tsx:117` [node] — Promise
- `src/features/auth/AuthProvider.tsx:197` [node] — let authRedirect: Promise
- `src/features/auth/AuthProvider.tsx:611` [node] — async (fields: Partial
- `src/features/auth/AuthProvider.tsx:719` [node] — if (!ctx) throw new Error("useAuth must be used inside
- `src/features/auth/CompanyComplianceStep.tsx:49` [node] — Company name
- `src/features/auth/CompanyComplianceStep.tsx:63` [node] — Your field of work
- `src/features/auth/CompanyComplianceStep.tsx:87` [node] — What do you work with most?
- `src/features/auth/CompanyComplianceStep.tsx:112` [node] — Your field
- `src/features/auth/EnterpriseIndustryStep.tsx:53` [node] — Company name
- `src/features/auth/EnterpriseIndustryStep.tsx:66` [node] — Industry
- `src/features/auth/EnterpriseIndustryStep.tsx:95` [node] — Your industry
- `src/features/auth/EnterpriseIndustryStep.tsx:110` [node] — What do you work with most?
- `src/features/auth/EnterpriseIndustryStep.tsx:138` [node] — Your field
- `src/features/auth/InterestsStep.tsx:67` [node] — Your field
- `src/features/auth/OnboardingModal.tsx:116` [node] — P
- `src/features/auth/OnboardingModal.tsx:136` [node] — Retry
- `src/features/auth/PersonalPurposeStep.tsx:67` [node] — Remember my preferences so Lexi answers in the right style next time.
- `src/features/chat/ChatModeSelect.tsx:82` [node] — Work locally
- `src/features/chat/ChatModeSelect.tsx:83` [node] — Runs the large model on your device
- `src/features/chat/ChatModeSelect.tsx:86` [node] — Work via server
- `src/features/chat/ChatModeSelect.tsx:87` [node] — Sends your files to Lexi on the server
- `src/features/home/HomePage.tsx:40` [node] — fileRef: React.RefObject
- `src/features/home/HomePage.tsx:41` [node] — chatFileRef: React.RefObject
- `src/features/home/HomePage.tsx:47` [node] — handleFile: (e: React.ChangeEvent
- `src/features/home/HomePage.tsx:92` [node] — 100% Private • Your files never leave your device ↗
- `src/features/home/HomePage.tsx:93` [node] — More Than PDF Tools. A Smarter Way to Work.
- `src/features/home/HomePage.tsx:93` [node] — More Than PDF Tools.
- `src/features/home/HomePage.tsx:94` [node] — Your AI Assistant for Every Document Task.
- `src/features/home/HomePage.tsx:95` [node] — Merge files, extract invoice data, detect document tampering, compare contracts, and much more.
- `src/features/home/HomePage.tsx:96` [node] — For Students • Professionals • Businesses
- `src/features/home/HomePage.tsx:113` [node] — Lexi is online - Try an example below
- `src/features/home/HomePage.tsx:133` [node] — ● Ready to edit with Lexi
- `src/features/home/HomePage.tsx:139` [node] — Click + to choose
- `src/features/home/HomePage.tsx:139` [node] — PDF, Word, Excel
- `src/features/home/HomePage.tsx:146` [node] — PDF, Word, Excel • 20 MB
- `src/features/home/HomePage.tsx:148` [node] — 🔒 Never leaves your device
- `src/features/home/HomePage.tsx:151` [node] — ↓ Scroll to discover more ↓
- `src/features/home/HomePage.tsx:155` [node] — MY FILES
- `src/features/home/HomePage.tsx:159` [node] — No files yet
- `src/features/home/HomePage.tsx:160` [node] — Drop a file above to start, or try an example file.
- `src/features/home/HomePage.tsx:161` [node] — Try an example file →
- `src/features/home/HomePage.tsx:170` [node] — Open
- `src/features/home/HomePage.tsx:176` [node] — Ad
- `src/features/home/HomePage.tsx:176` [node] — Sponsored
- `src/features/home/HomePage.tsx:177` [node] — AI PDF Summarizer - Read 100 Pages in 1 Minute
- `src/features/home/HomePage.tsx:178` [node] — Upload your PDF, get a 3-line summary instantly. Free trial.
- `src/features/home/HomePage.tsx:180` [node] — Try Now
- `src/features/home/HomePage.tsx:187` [node] — Open
- `src/features/home/HomePage.tsx:196` [node] — SECTION 2 • TRY IN ONE CLICK
- `src/features/home/HomePage.tsx:197` [node] — What can Lexi do for you?
- `src/features/home/HomePage.tsx:198` [node] — Click a tool, Lexi opens it for you. No menus, no Acrobat.
- `src/features/home/HomePage.tsx:216` [node] — Try with Lexi →
- `src/features/home/HomePage.tsx:222` [node] — Multi-file mode
- `src/features/home/HomePage.tsx:222` [node] — Drop 2+ PDFs, Lexi will auto-detect: merge, compare, or extract.
- `src/features/home/HomePage.tsx:223` [node] — PDF A
- `src/features/home/HomePage.tsx:223` [node] — PDF B
- `src/features/home/HomePage.tsx:228` [node] — Ad
- `src/features/home/HomePage.tsx:229` [node] — Merge, Split & Compress PDFs in 1 Click
- `src/features/home/HomePage.tsx:230` [node] — Trusted by 2M+ users • No install • 100% Free to try
- `src/features/home/HomePage.tsx:231` [node] — pdftools-pro.com
- `src/features/home/HomePage.tsx:235` [node] — Try Free →
- `src/features/home/HomePage.tsx:240` [node] — SECTION 3 • HOW IT WORKS
- `src/features/home/HomePage.tsx:241` [node] — Your PDF workflow, simplified
- `src/features/home/HomePage.tsx:242` [node] — Three simple steps. No complicated software or menus.
- `src/features/home/HomePage.tsx:246` [node] — Add your files
- `src/features/home/HomePage.tsx:247` [node] — Choose a PDF from your device or drop it into the editor.
- `src/features/home/HomePage.tsx:251` [node] — Tell Lexi what you need
- `src/features/home/HomePage.tsx:252` [node] — Describe the task in everyday language, or choose one of the available tools.
- `src/features/home/HomePage.tsx:256` [node] — Review your result
- `src/features/home/HomePage.tsx:257` [node] — Check the result and download your processed document.
- `src/features/home/HomePage.tsx:260` [node] — See the full guide →
- `src/features/home/HomePage.tsx:264` [node] — SECTION 4 • USE CASES
- `src/features/home/HomePage.tsx:265` [node] — Made for the documents you work with every day
- `src/features/home/HomePage.tsx:266` [node] — From everyday PDF tasks to more demanding document workflows.
- `src/features/home/HomePage.tsx:269` [node] — Legal professionals
- `src/features/home/HomePage.tsx:269` [node] — Summarize contracts, compare agreements, and review clauses that may need closer attention.
- `src/features/home/HomePage.tsx:270` [node] — Businesses & teams
- `src/features/home/HomePage.tsx:270` [node] — Organize invoices, extract document data, and handle batches of PDF files.
- `src/features/home/HomePage.tsx:271` [node] — Students & researchers
- `src/features/home/HomePage.tsx:271` [node] — Combine study materials, extract text, compress documents, and ask questions about PDFs.
- `src/features/home/HomePage.tsx:272` [node] — Freelancers
- `src/features/home/HomePage.tsx:272` [node] — Prepare proposals, manage client documents, and keep files ready to share.
- `src/features/home/HomePage.tsx:273` [node] — Job seekers
- `src/features/home/HomePage.tsx:273` [node] — Work on CVs and supporting documents, and tailor a CV to a job offer.
- `src/features/home/HomePage.tsx:274` [node] — Everyday users
- `src/features/home/HomePage.tsx:274` [node] — Sign, convert, rotate, split, and organize personal documents with less effort.
- `src/features/home/HomePage.tsx:279` [node] — SECTION 5 • WATCH LEXI IN ACTION
- `src/features/home/HomePage.tsx:280` [node] — See how Lexi changes the way you work with PDFs
- `src/features/home/HomePage.tsx:281` [node] — First, hear a real experience. Then, see how simple it is to use.
- `src/features/home/HomePage.tsx:285` [node] — Watch: A user shares her experience, then see how Lexi works
- `src/features/home/HomePage.tsx:286` [node] — Her story • Then 3 simple steps: Drop your PDF → Tell Lexi → Download • 100% Private
- `src/features/home/HomePage.tsx:287` [node] — ▶ Click to play • Video loads only when you play it
- `src/features/home/HomePage.tsx:291` [node] — Part 1 — Her experience with Lexi
- `src/features/home/HomePage.tsx:292` [node] — Part 2 — How Lexi works in 3 steps
- `src/features/home/HomePage.tsx:293` [node] — 100% Private • No upload
- `src/features/home/HomePage.tsx:297` [node] — SECTION 6 • SECURITY & PRIVACY
- `src/features/home/HomePage.tsx:300` [node] — Your documents deserve careful handling
- `src/features/home/HomePage.tsx:301` [node] — PDFlexi is 100% Private. Your files never leave your device. Everything happens in your browser, on your device. No upload. No storage. No one else can see your documents — not even us.
- `src/features/home/HomePage.tsx:302` [node] — Explore privacy & security →
- `src/features/home/HomePage.tsx:305` [node] — 100% Private • LOCAL
- `src/features/home/HomePage.tsx:305` [node] — Your files never leave your device. No upload, no cloud, no storage.
- `src/features/home/HomePage.tsx:306` [node] — Clear & transparent
- `src/features/home/HomePage.tsx:306` [node] — You always know what Lexi is doing with your PDF before you download it.
- `src/features/home/HomePage.tsx:307` [node] — Your control
- `src/features/home/HomePage.tsx:307` [node] — Review what Lexi will do before proceeding. You decide, Lexi executes.
- `src/features/home/HomePage.tsx:312` [node] — SECTION 7 • ABOUT PDFLEXI
- `src/features/home/HomePage.tsx:313` [node] — Everything you need to know about PDFlexi
- `src/features/home/HomePage.tsx:314` [node] — Click a question to see the answer.
- `src/features/home/HomePage.tsx:326` [node] — Ready to try Lexi?
- `src/features/home/HomePage.tsx:327` [node] — Drop your first PDF and see what Lexi can do in 10 seconds. No install, no account needed to try.
- `src/features/home/HomePage.tsx:329` [node] — Start now - It\'s free →
- `src/features/home/HomePage.tsx:330` [node] — See How it works
- `src/features/home/HomePage.tsx:332` [node] — No install • 100% Private • Free forever
- `src/features/home/HomePage.tsx:335` [node] — SPONSORED • Featured
- `src/features/home/HomePage.tsx:335` [node] — Convert Invoice PDF to Excel
- `src/features/home/HomePage.tsx:335` [node] — Try now
- `src/features/pages/HowPage.tsx:14` [node] — How PDFlexi works
- `src/features/pages/HowPage.tsx:15` [node] — No menus. No Acrobat. Just chat with Lexi.
- `src/features/pages/HowPage.tsx:21` [node] — Try Lexi now →
- `src/features/pages/LegalPage.tsx:16` [node] — Last updated: November 10, 2026 • Website: pdflexi • Product: Ask Lexi...
- `src/features/pages/LegalPage.tsx:20` [node] — At pdflexi, your privacy is a fundamental part of how we build our platform.
- `src/features/pages/LegalPage.tsx:20` [node] — We believe that users should have control over their documents, personal information, and how their data is processed.
- `src/features/pages/LegalPage.tsx:20` [node] — This Privacy Policy explains what information we collect, how we use it, how your files are handled, and what choices and rights you have when using pdflexi.
- `src/features/pages/LegalPage.tsx:20` [node] — Our core principle is simple:
- `src/features/pages/LegalPage.tsx:20` [node] — Local Processing First. Cloud Processing Only With Your Prior Consent.
- `src/features/pages/LegalPage.tsx:20` [node] — We aim to minimize data collection, protect your documents, and provide transparency whenever information needs to be processed by external services.
- `src/features/pages/LegalPage.tsx:21` [node] — 1. How We Handle Your Files
- `src/features/pages/LegalPage.tsx:21` [node] — PDFlexi is designed to process documents directly on your device whenever technically possible.
- `src/features/pages/LegalPage.tsx:21` [node] — We do not routinely receive or store documents processed entirely on your device.
- `src/features/pages/LegalPage.tsx:21` [node] — However, certain tasks may require a specialized external service to complete specific tasks that cannot run in your browser.
- `src/features/pages/LegalPage.tsx:21` [node] — In these situations:
- `src/features/pages/LegalPage.tsx:21` [node] — Lexi will inform you before any document or its contents are uploaded.
- `src/features/pages/LegalPage.tsx:21` [node] — Lexi will explain why cloud processing is necessary.
- `src/features/pages/LegalPage.tsx:21` [node] — You will be informed about the information intended to be transmitted and the relevant processing service, where identifiable.
- `src/features/pages/LegalPage.tsx:21` [node] — Your explicit prior approval will be required before the upload takes place.
- `src/features/pages/LegalPage.tsx:21` [node] — No cloud upload will occur without your approval.
- `src/features/pages/LegalPage.tsx:21` [node] — If you decline:
- `src/features/pages/LegalPage.tsx:21` [node] — Your document will not be uploaded.
- `src/features/pages/LegalPage.tsx:21` [node] — The task will remain local if a suitable local alternative is available.
- `src/features/pages/LegalPage.tsx:21` [node] — Otherwise, the task will be cancelled.
- `src/features/pages/LegalPage.tsx:21` [node] — We do not treat silence, inactivity, or continued use of the platform as consent to upload your documents.
- `src/features/pages/LegalPage.tsx:22` [node] — 2. What We Do Not Collect or Use
- `src/features/pages/LegalPage.tsx:22` [node] — We are committed to minimizing access to your personal documents.
- `src/features/pages/LegalPage.tsx:22` [node] — PDFlexi does not routinely collect the contents of documents processed locally in your browser.
- `src/features/pages/LegalPage.tsx:22` [node] — We do not intentionally access, collect, or store the contents of locally processed contracts, invoices, CVs, identity documents, financial statements, medical records, or other personal documents.
- `src/features/pages/LegalPage.tsx:22` [node] — We do not sell your personal information.
- `src/features/pages/LegalPage.tsx:22` [node] — We do not use your documents to train our artificial intelligence models without your explicit consent.
- `src/features/pages/LegalPage.tsx:22` [node] — For cloud-based AI tasks, document content must be processed by the relevant service to provide the requested result. This processing is limited by the applicable task, our agreements with service providers, and the retention practices disclosed to you.
- `src/features/pages/LegalPage.tsx:22` [node] — We do not authorize service providers to use your documents for their own independent purposes or model training unless you have been separately and explicitly informed and have agreed to that use.
- `src/features/pages/LegalPage.tsx:23` [node] — 3. Information We Collect
- `src/features/pages/LegalPage.tsx:23` [node] — We collect only the information reasonably necessary to operate, maintain, secure, and improve pdflexi.
- `src/features/pages/LegalPage.tsx:23` [node] — A. Account Information
- `src/features/pages/LegalPage.tsx:23` [node] — — If you create an account, we may collect: Name or display name, Email address, Account credentials or authentication identifiers, Subscription and account status, Account preferences.
- `src/features/pages/LegalPage.tsx:23` [node] — B. Usage Information
- `src/features/pages/LegalPage.tsx:23` [node] — — We may collect limited information about how the platform is used, including: Which tools and features are used, Number of completed tasks, AI credit consumption, Subscription activity, Basic service interaction records. We aim to keep usage information separate from document contents.
- `src/features/pages/LegalPage.tsx:23` [node] — C. Technical Information
- `src/features/pages/LegalPage.tsx:23` [node] — — For security, troubleshooting, and platform functionality, we may collect: Browser type and version, Device and operating system information, IP address, where required for security or service operation, Diagnostic information and error reports, Session and technical identifiers. Where technically and legally possible, we minimize or anonymize this information.
- `src/features/pages/LegalPage.tsx:23` [node] — D. Payment Information
- `src/features/pages/LegalPage.tsx:23` [node] — — When you purchase a subscription or credits, payment transactions are handled through third-party payment providers. We may receive transaction identifiers, payment status, subscription information, and limited billing details. We do not intend to store complete payment card details on pdflexi servers.
- `src/features/pages/LegalPage.tsx:24` [node] — 4. Local Storage: Projects and Recent Files
- `src/features/pages/LegalPage.tsx:24` [node] — PDFlexi may provide Projects, Recent Files, and other workspace features.
- `src/features/pages/LegalPage.tsx:24` [node] — When these features are implemented using local browser storage, their information is stored on your own device using technologies such as IndexedDB or the Origin Private File System (OPFS).
- `src/features/pages/LegalPage.tsx:24` [node] — This means: Your locally stored projects are not automatically synchronized with our servers. Your projects are generally accessible only through the browser and device where they were created. Clearing browser data or uninstalling certain browser components may delete locally stored information. Local storage may be affected by browser limitations or available device storage.
- `src/features/pages/LegalPage.tsx:24` [node] — Important:
- `src/features/pages/LegalPage.tsx:24` [node] — Local browser storage is not a permanent backup service. We recommend keeping independent copies of important documents.
- `src/features/pages/LegalPage.tsx:25` [node] — 5. AI Credits and Subscription Information
- `src/features/pages/LegalPage.tsx:25` [node] — PDFlexi may use a credit system for advanced AI-powered features. We may maintain records of: Credits purchased, Credits consumed, Remaining credit balances, Credit expiration or reset dates, where applicable, Subscription plans and billing status.
- `src/features/pages/LegalPage.tsx:25` [node] — Free local processing tools, such as Merge, Split, Rotate, and Compress, are intended to operate without requiring AI credits.
- `src/features/pages/LegalPage.tsx:25` [node] — Credit records are used for account management, billing, service delivery, and fraud prevention. Your credit balance does not require us to store the contents of your documents.
- `src/features/pages/LegalPage.tsx:26` [node] — 6. Artificial Intelligence: Local and Cloud Processing
- `src/features/pages/LegalPage.tsx:26` [node] — A. Local AI Processing
- `src/features/pages/LegalPage.tsx:26` [node] — — Where supported, certain AI models may operate directly within your browser or on your device. In these cases, document content is processed locally without being uploaded to external AI servers.
- `src/features/pages/LegalPage.tsx:26` [node] — B. Cloud-Based AI Processing
- `src/features/pages/LegalPage.tsx:26` [node] — — Some tasks may require a specialized external service that cannot run in your browser. Before sending document content to a cloud-based AI service, Lexi must: 1) Identify that cloud processing is required. 2) Inform you about the proposed processing. 3) Explain why the task cannot be completed using the available local functionality. 4) Identify the relevant external processing service where known. 5) Obtain your explicit approval before transmitting any document content. Your approval applies to the processing explained in that request. It does not constitute blanket permission for future uploads or unrelated processing. If you refuse, no upload will take place.
- `src/features/pages/LegalPage.tsx:26` [node] — C. Third-Party AI Providers
- `src/features/pages/LegalPage.tsx:26` [node] — — When an external AI provider is used, the provider may technically process the information necessary to complete your requested task. We aim to work only with providers that offer appropriate security, confidentiality, and data protection commitments. We will not claim that an external provider never retains data unless its actual terms and technical arrangements support that statement.
- `src/features/pages/LegalPage.tsx:26` [node] — D. AI Model Training
- `src/features/pages/LegalPage.tsx:26` [node] — — Your documents are not automatically used to train or improve AI models. Any optional use of document content for model training must be presented separately, with clear information and explicit consent.
- `src/features/pages/LegalPage.tsx:27` [node] — 7. File Retention and Deletion
- `src/features/pages/LegalPage.tsx:27` [node] — Local processing:
- `src/features/pages/LegalPage.tsx:27` [node] — Cloud processing:
- `src/features/pages/LegalPage.tsx:27` [node] — Account information:
- `src/features/pages/LegalPage.tsx:27` [node] — Account and billing records may be retained for as long as necessary to provide the service, maintain account security, meet legal obligations, resolve disputes, and enforce our agreements.
- `src/features/pages/LegalPage.tsx:28` [node] — 8. Cookies, Analytics and Advertising
- `src/features/pages/LegalPage.tsx:28` [node] — A. Essential Cookies
- `src/features/pages/LegalPage.tsx:28` [node] — — These may be necessary for: Account authentication, Session management, Security, Essential platform functionality.
- `src/features/pages/LegalPage.tsx:28` [node] — B. Analytics
- `src/features/pages/LegalPage.tsx:28` [node] — — If analytics services are enabled, they may collect information about platform usage, performance, and technical errors. We aim to avoid collecting document contents through analytics systems.
- `src/features/pages/LegalPage.tsx:28` [node] — C. Advertising
- `src/features/pages/LegalPage.tsx:28` [node] — — PDFlexi may use Google AdSense or other advertising providers. These providers may use cookies, identifiers, or similar technologies to: Display advertisements, Measure advertising performance, Prevent invalid advertising activity, Personalize advertisements where permitted and consented to. Advertising providers operate under their own privacy policies. You may manage your advertising preferences through the available consent settings and relevant provider controls. Where required by applicable law, we will obtain consent before using non-essential cookies or advertising technologies. Advertising technologies are not authorized to access the contents of your documents.
- `src/features/pages/LegalPage.tsx:29` [node] — 9. Third-Party Service Providers
- `src/features/pages/LegalPage.tsx:29` [node] — PDFlexi may rely on carefully selected external service providers to operate certain parts of the platform. These may include: AI processing providers, Payment processors, Advertising providers, Hosting and infrastructure providers, Security and technical monitoring services, Authentication and account management providers.
- `src/features/pages/LegalPage.tsx:29` [node] — These providers receive only the information reasonably necessary to perform their assigned services. Where appropriate, we require contractual safeguards concerning confidentiality, security, permitted processing purposes, and data retention. We do not sell your documents or personal information to these providers. We will update this Policy when significant changes occur in the services or providers involved in processing personal information.
- `src/features/pages/LegalPage.tsx:30` [node] — 10. International Data Transfers
- `src/features/pages/LegalPage.tsx:30` [node] — PDFlexi is designed as a global platform and may use service providers or infrastructure located in different countries. Consequently, certain personal information or documents that you explicitly approve for cloud processing may be transferred outside your country.
- `src/features/pages/LegalPage.tsx:30` [node] — Where such transfers involve personal data, we will apply the safeguards and legal requirements applicable to the transfer, including, where applicable, the GDPR and applicable US privacy laws.
- `src/features/pages/LegalPage.tsx:30` [node] — We will provide relevant information about international processing and transfers where required by law. Your approval of a particular cloud-processing task does not automatically authorize unrelated international transfers or unrelated uses of your information.
- `src/features/pages/LegalPage.tsx:31` [node] — 11. Data Security
- `src/features/pages/LegalPage.tsx:31` [node] — We take reasonable technical and organizational measures to protect information handled by pdflexi. Our security approach may include: Encrypted connections (HTTPS/TLS), Access controls and restricted administrative access, Secure authentication practices, Appropriate safeguards for cloud processing, Monitoring for suspicious activity, Data minimization and limited retention, Security reviews and improvements.
- `src/features/pages/LegalPage.tsx:31` [node] — Local processing reduces the need to transmit documents to external servers, but it does not eliminate every possible security risk. Similarly, cloud processing involves risks associated with internet transmission and external infrastructure. No online service or storage system can guarantee absolute security. We encourage users to maintain their own backups and avoid accessing sensitive documents on untrusted or shared devices.
- `src/features/pages/LegalPage.tsx:32` [node] — 12. Your Privacy Rights
- `src/features/pages/LegalPage.tsx:32` [node] — Depending on your country and applicable privacy laws, you may have the right to: Request access to your personal information, Request correction of inaccurate information, Request deletion of personal information, Request information about how your data is processed, Object to certain processing activities, Request restriction of processing where applicable, Withdraw consent previously provided, Request a copy of certain information in a portable format, Lodge a complaint with the relevant data protection authority.
- `src/features/pages/LegalPage.tsx:32` [node] — Withdrawing consent does not affect the lawfulness of processing that occurred before withdrawal. Some information may need to be retained where required by law or necessary for legitimate legal purposes.
- `src/features/pages/LegalPage.tsx:32` [node] — Local Files and Projects:
- `src/features/pages/LegalPage.tsx:32` [node] — Files stored exclusively in your browser can generally be managed directly through your device and pdflexi workspace settings. Deleting your pdflexi account does not necessarily delete local browser data. You may need to clear that information separately.
- `src/features/pages/LegalPage.tsx:32` [node] — European Economic Area and United Kingdom:
- `src/features/pages/LegalPage.tsx:32` [node] — Where the GDPR or UK GDPR applies, users may exercise the rights provided by those regulations. To submit a privacy request, contact us using the details provided in Section 16.
- `src/features/pages/LegalPage.tsx:33` [node] — PDFlexi is not intended for children below the minimum age permitted to independently use online services under applicable law. We do not knowingly collect personal information from children in violation of applicable legal requirements. Where parental or guardian consent is legally required, we will apply the relevant requirements. If you believe that a child has provided personal information inappropriately, please contact us so that we can investigate and take appropriate action.
- `src/features/pages/LegalPage.tsx:34` [node] — 14. Legal Compliance
- `src/features/pages/LegalPage.tsx:35` [node] — 15. Changes to This Privacy Policy
- `src/features/pages/LegalPage.tsx:35` [node] — We may update this Privacy Policy when: New tools or AI capabilities are introduced, New service providers are integrated, Our data processing practices change, New legal or regulatory requirements apply, Security or privacy improvements are implemented.
- `src/features/pages/LegalPage.tsx:35` [node] — The latest version will always display its updated date at the top. If a significant change affects how your documents or personal information are processed, we will provide appropriate notice before implementing the change where required. Where renewed consent is legally required, we will request it.
- `src/features/pages/LegalPage.tsx:36` [node] — 16. Contact and Privacy Requests
- `src/features/pages/LegalPage.tsx:36` [node] — We believe privacy questions deserve clear and direct answers. If you have questions about this Policy, wish to exercise your privacy rights, or need assistance with your personal information, please contact us.
- `src/features/pages/LegalPage.tsx:36` [node] — Platform:
- `src/features/pages/LegalPage.tsx:36` [node] — pdflexi
- `src/features/pages/LegalPage.tsx:36` [node] — Website:
- `src/features/pages/LegalPage.tsx:36` [node] — https://pdflexi.com
- `src/features/pages/LegalPage.tsx:36` [node] — Privacy Contact:
- `src/features/pages/LegalPage.tsx:36` [node] — [Insert official privacy email address]
- `src/features/pages/LegalPage.tsx:36` [node] — Legal Entity:
- `src/features/pages/LegalPage.tsx:36` [node] — [Insert registered company or responsible legal entity]
- `src/features/pages/LegalPage.tsx:36` [node] — Registered Address:
- `src/features/pages/LegalPage.tsx:36` [node] — [Insert official business address, where applicable]
- `src/features/pages/LegalPage.tsx:36` [node] — We will review and respond to privacy requests within the timeframes required by applicable law.
- `src/features/pages/LegalPage.tsx:37` [node] — Your documents. Your control. Your privacy.
- `src/features/pages/LegalPage.tsx:37` [node] — At pdflexi, we believe that powerful document tools should never require users to give up control over their personal information.
- `src/features/pages/LegalPage.tsx:37` [node] — Local Processing First. Cloud Processing Only With Your Prior Consent.
- `src/features/pages/LegalPage.tsx:37` [node] — Ask Lexi. Stay in Control.
- `src/features/pages/LegalPage.tsx:41` [node] — Welcome to pdflexi.
- `src/features/pages/LegalPage.tsx:41` [node] — PDFlexi provides document processing tools and AI-powered assistance through its platform, including its intelligent assistant, Lexi.
- `src/features/pages/LegalPage.tsx:41` [node] — By accessing or using pdflexi, you agree to these Terms. If you do not agree, you must not use the services. Please read these Terms carefully before using the platform.
- `src/features/pages/LegalPage.tsx:42` [node] — 1. About PDFlexi
- `src/features/pages/LegalPage.tsx:42` [node] — PDFlexi is a digital document platform designed to help individuals, professionals, businesses, and organizations process, manage, understand, and work with PDF documents.
- `src/features/pages/LegalPage.tsx:42` [node] — Our services may include: PDF processing and conversion tools, Document organization and editing features, File compression, merging, splitting, and other document operations, AI-powered document analysis and assistance, Document summarization and information extraction, Contract review assistance and document comparison, Invoice and table data extraction, Other current or future document-related services.
- `src/features/pages/LegalPage.tsx:42` [node] — PDFlexi also provides Lexi, an AI-powered assistant that helps users interact with documents and perform supported tasks through natural language instructions. The availability of specific features may depend on your account, subscription, credits, technical requirements, and the applicable service plan.
- `src/features/pages/LegalPage.tsx:43` [node] — 2. Acceptance of These Terms
- `src/features/pages/LegalPage.tsx:43` [node] — By using pdflexi, you confirm that: You have read and understood these Terms, You agree to comply with applicable laws and regulations, You have the legal capacity to enter into an agreement under the laws applicable to you, You will use the platform only for lawful and authorized purposes. If you use pdflexi on behalf of a company, organization, or another legal entity, you confirm that you are authorized to accept these Terms on its behalf. Your continued use of the platform following an update to these Terms constitutes acceptance where legally permitted. Where explicit renewed acceptance is required, we will request it.
- `src/features/pages/LegalPage.tsx:44` [node] — 3. Eligibility and Age Requirements
- `src/features/pages/LegalPage.tsx:44` [node] — PDFlexi is intended for individuals and organizations legally permitted to use online digital services. You must meet the minimum age required by applicable law to enter into a binding agreement and use the relevant services independently. If you are below the age of legal majority in your jurisdiction, you may use paid services only where permitted and with the required authorization of a parent or legal guardian. PDFlexi is not designed to encourage children to submit personal or sensitive information.
- `src/features/pages/LegalPage.tsx:45` [node] — 4. Account Registration and Security
- `src/features/pages/LegalPage.tsx:45` [node] — Certain features may require you to create an account. When registering, you agree to: Provide accurate and current information, Keep your login credentials confidential, Avoid sharing your account in ways that violate your subscription conditions, Notify us if you suspect unauthorized access, Take reasonable steps to protect your account. You are responsible for activities carried out through your account, except where applicable law provides otherwise or where unauthorized access results from our failure to meet our legal obligations. We reserve the right to restrict or suspend accounts involved in fraud, abuse, security violations, or serious breaches of these Terms.
- `src/features/pages/LegalPage.tsx:46` [node] — 5. PDF Processing and Local Operations
- `src/features/pages/LegalPage.tsx:46` [node] — Files processed entirely through local tools are handled within your browser environment and are not uploaded to pdflexi servers as part of those local operations. You understand that local processing performance may depend on your device, browser, available memory, storage capacity, and the size and complexity of your documents. You are responsible for maintaining backup copies of important files before performing operations that modify or replace document content. PDFlexi does not guarantee that every file format, document structure, or unusually complex PDF will be processed successfully.
- `src/features/pages/LegalPage.tsx:47` [node] — 6. AI Processing and Cloud Services
- `src/features/pages/LegalPage.tsx:47` [node] — PDFlexi offers AI-powered features through Lexi and other supported tools. Some AI operations may run locally on your device, while certain advanced tasks may require cloud-based processing.
- `src/features/pages/LegalPage.tsx:47` [node] — A. Local AI Processing
- `src/features/pages/LegalPage.tsx:47` [node] — — Where supported, AI models may process document content directly within your browser or on your device. Such processing does not require uploading the document to an external AI processing server.
- `src/features/pages/LegalPage.tsx:47` [node] — B. Cloud-Based AI Processing
- `src/features/pages/LegalPage.tsx:47` [node] — — Certain advanced tasks may require external computational resources or third-party AI services. In these situations, Lexi must inform you before any document content is uploaded and explain: Why cloud processing is required, What document or information will be transmitted, The purpose of the processing, The relevant external service provider, where identifiable, Any applicable processing information presented in the approval request. Your explicit prior approval is required before the upload takes place.
- `src/features/pages/LegalPage.tsx:47` [node] — No document upload for cloud processing will occur without your prior approval.
- `src/features/pages/LegalPage.tsx:47` [node] — If you decline: Your document will not be uploaded, A local alternative may be offered where technically supported, Otherwise, the requested task will be cancelled. Approval for one cloud-processing task does not constitute general approval for future uploads or unrelated tasks. Additional information about how your documents and personal information are handled is available in our Privacy Policy.
- `src/features/pages/LegalPage.tsx:48` [node] — 7. Your Documents and Intellectual Property
- `src/features/pages/LegalPage.tsx:48` [node] — You grant pdflexi only the limited, non-exclusive permission necessary to process your documents and provide the services you request. This permission is limited to the relevant technical operations, including processing, transmitting, temporarily handling, and returning documents where required to perform your requested task. It does not grant pdflexi ownership of your documents or a general right to commercialize their contents. Where third-party processing is required and you have approved it, the necessary limited processing permission may extend to the relevant service provider for the requested task. You remain responsible for ensuring that you have the necessary rights and permissions to use the documents you submit.
- `src/features/pages/LegalPage.tsx:49` [node] — 8. Acceptable Use and Prohibited Activities
- `src/features/pages/LegalPage.tsx:49` [node] — PDFlexi is intended for legitimate document processing, productivity, professional assistance, and lawful business activities. You agree not to use the platform to: Commit fraud or facilitate fraudulent activities, Forge, falsify, or unlawfully manipulate official documents, Create or alter documents with the intention of deceiving others, Impersonate individuals, companies, or government institutions, Create fraudulent invoices, contracts, certificates, or identity documents, Circumvent legal, regulatory, or security requirements, Violate intellectual property, privacy, or confidentiality rights, Distribute malicious software or harmful files, Attempt unauthorized access to pdflexi systems or infrastructure, Interfere with the operation, availability, or security of the platform, Reverse engineer, exploit, or abuse the service beyond what applicable law permits, Use automated methods to overload or disrupt the platform, Resell, redistribute, or commercially exploit platform features in violation of applicable licensing or subscription conditions.
- `src/features/pages/LegalPage.tsx:49` [node] — PDFlexi may investigate suspected misuse and take appropriate action, including restricting access or suspending accounts where justified. Nothing in these Terms prevents legitimate activities such as reviewing document authenticity, identifying suspicious alterations, correcting errors, or investigating suspected forgery for lawful purposes.
- `src/features/pages/LegalPage.tsx:50` [node] — 9. AI Assistance and Accuracy Limitations
- `src/features/pages/LegalPage.tsx:50` [node] — Lexi is an artificial intelligence assistant designed to help users work with documents more efficiently. AI-generated responses, summaries, extracted information, comparisons, and recommendations may contain errors, omissions, inaccuracies, or incomplete interpretations. You acknowledge that: AI-generated information is not guaranteed to be completely accurate, Extracted data may require manual verification, Document summaries may omit important details, Contract analysis may fail to identify certain legal risks, AI comparisons may overlook differences or misinterpret document content, Results may vary depending on document quality, formatting, language, and complexity.
- `src/features/pages/LegalPage.tsx:50` [node] — A. Legal and Professional Decisions
- `src/features/pages/LegalPage.tsx:50` [node] — — Lexi is not a law firm, licensed lawyer, accountant, auditor, financial advisor, or other regulated professional. Contract summaries, clause analysis, legal-risk identification, and other document-review features are provided for informational and assistance purposes only. They do not constitute professional legal advice or replace independent professional judgment. Users should consult qualified professionals before making important legal, financial, commercial, or other regulated decisions.
- `src/features/pages/LegalPage.tsx:50` [node] — B. Suspected Forgery and Document Authenticity
- `src/features/pages/LegalPage.tsx:50` [node] — — Certain PDFlexi features may assist users in identifying indicators of possible document alteration, manipulation, or falsification. These tools provide technical observations and indicators for further investigation. They do not establish with certainty that a document is genuine, authentic, forged, or fraudulent. A positive or negative AI assessment should never be treated as definitive proof of authenticity or forgery.
- `src/features/pages/LegalPage.tsx:50` [node] — C. AI-Generated Outputs
- `src/features/pages/LegalPage.tsx:50` [node] — — You are responsible for reviewing AI-generated outputs before relying on them, distributing them, or using them in professional or legal settings.
- `src/features/pages/LegalPage.tsx:51` [node] — 10. Electronic Signatures and Document Validity
- `src/features/pages/LegalPage.tsx:51` [node] — PDFlexi may provide tools that allow users to add signatures or signature-related elements to PDF documents. Unless a specific service expressly states otherwise, these features should not be understood as providing certified electronic signatures, identity verification, digital certificates, or qualified trust services. The legal validity and enforceability of a signed document may depend on: The applicable jurisdiction, The type of signature used, The identity verification process, The relevant legal requirements, The nature of the document and transaction. You are responsible for ensuring that the signature method you choose is legally appropriate for your intended purpose.
- `src/features/pages/LegalPage.tsx:52` [node] — 11. Free Services, Paid Plans, and AI Credits
- `src/features/pages/LegalPage.tsx:52` [node] — A. Free Tools
- `src/features/pages/LegalPage.tsx:52` [node] — — Certain standard PDF operations may be offered free of charge. Their availability, usage limits, and technical capabilities may change as the platform evolves.
- `src/features/pages/LegalPage.tsx:52` [node] — B. Paid Plans
- `src/features/pages/LegalPage.tsx:52` [node] — — Certain advanced features may require an active paid subscription. Each subscription plan will display its applicable features, pricing, limitations, and billing conditions before purchase.
- `src/features/pages/LegalPage.tsx:52` [node] — C. AI Credits
- `src/features/pages/LegalPage.tsx:52` [node] — — Some AI-powered tasks may consume credits. Before completing a paid or credit-consuming operation, the platform should display the applicable credit cost or relevant usage conditions. Credit balances may be subject to expiration, renewal, or reset conditions, provided these are clearly disclosed before purchase or use.
- `src/features/pages/LegalPage.tsx:52` [node] — D. Credit and Subscription Restrictions
- `src/features/pages/LegalPage.tsx:52` [node] — — Unless expressly stated otherwise: Credits are associated with the relevant account, Credits are not transferable between accounts, Credits cannot be exchanged for cash, Credits may not be resold or commercially redistributed, Promotional credits may be subject to additional conditions. We will provide clear information about credit costs and applicable restrictions.
- `src/features/pages/LegalPage.tsx:53` [node] — 12. Payments, Billing, and Renewals
- `src/features/pages/LegalPage.tsx:53` [node] — Paid subscriptions and credit purchases are subject to the prices and conditions displayed at checkout. By completing a purchase, you authorize the relevant payment provider to process the transaction. Where subscriptions automatically renew, the renewal frequency, amount, and cancellation procedure will be disclosed before purchase. You are responsible for maintaining accurate billing information and ensuring that your chosen payment method is valid. Prices, currencies, applicable taxes, and payment methods may vary depending on your location and the available payment provider. If a payment fails, access to paid features may be restricted until the payment issue is resolved.
- `src/features/pages/LegalPage.tsx:54` [node] — 13. Cancellation and Refunds
- `src/features/pages/LegalPage.tsx:54` [node] — Nothing in these Terms removes or restricts any mandatory cancellation, withdrawal, or refund rights that you may have under applicable law.
- `src/features/pages/LegalPage.tsx:54` [node] — Where applicable, statutory rights concerning distance contracts and digital services will take precedence over conflicting contractual provisions.
- `src/features/pages/LegalPage.tsx:55` [node] — 14. Third-Party Services and Integrations
- `src/features/pages/LegalPage.tsx:55` [node] — PDFlexi may integrate with or rely on external services, including: Artificial intelligence providers, Payment processors, Advertising networks, Cloud infrastructure providers, Authentication services, Other technical service providers. These services may operate under their own terms, privacy policies, and technical limitations. PDFlexi is not responsible for independent third-party services beyond the responsibilities imposed on us by applicable law or our contractual obligations. Where a third-party service is necessary for a requested operation, relevant information will be provided where required. Your use of external services may also be subject to their applicable terms.
- `src/features/pages/LegalPage.tsx:56` [node] — 15. Service Availability and Technical Limitations
- `src/features/pages/LegalPage.tsx:56` [node] — We aim to maintain a reliable and accessible platform. However, we do not guarantee that pdflexi will: Be available without interruption, Be free from every technical error, Support every device or browser, Process every document successfully, Produce identical results for every AI request, Remain compatible with every third-party service indefinitely. Maintenance, software updates, infrastructure issues, security incidents, network failures, and external service interruptions may temporarily affect availability. We reserve the right to improve, modify, suspend, or discontinue individual features where reasonably necessary. Where changes materially affect paid services, we will provide appropriate notice and comply with applicable consumer protection requirements.
- `src/features/pages/LegalPage.tsx:57` [node] — 16. Intellectual Property of PDFlexi
- `src/features/pages/LegalPage.tsx:58` [node] — 17. Privacy and Data Protection
- `src/features/pages/LegalPage.tsx:58` [node] — Your use of pdflexi is also governed by our Privacy Policy. The Privacy Policy explains: What personal information we collect, How local document processing works, When cloud-based processing may occur, How AI service providers may process information, How account and usage information is handled, Your applicable privacy rights. In case of any apparent inconsistency between these Terms and the Privacy Policy regarding personal data handling, the Privacy Policy describes our data processing practices, while mandatory applicable law remains controlling. You can access the Privacy Policy through the pdflexi website.
- `src/features/pages/LegalPage.tsx:59` [node] — 18. Suspension and Termination
- `src/features/pages/LegalPage.tsx:59` [node] — We may temporarily restrict or terminate access to all or part of pdflexi where reasonably necessary, including when: You seriously violate these Terms, Your account is involved in fraudulent or illegal activity, Your use threatens platform security or availability, You attempt to exploit or abuse our services, We are legally required to restrict access, Continued service would create a significant security or legal risk. Where reasonably possible and legally permitted, we will provide notice and an opportunity to resolve the issue. You may stop using pdflexi at any time. You may also request account deletion through the available account settings or by contacting support. Termination does not automatically remove locally stored files from your browser or device. You may need to delete those separately. Any outstanding legal, payment, confidentiality, or intellectual property obligations that are intended to survive termination will remain applicable.
- `src/features/pages/LegalPage.tsx:60` [node] — 19. Disclaimer of Warranties
- `src/features/pages/LegalPage.tsx:61` [node] — 20. Limitation of Liability
- `src/features/pages/LegalPage.tsx:61` [node] — To the maximum extent permitted by applicable law, pdflexi will not be liable for indirect, incidental, special, or consequential losses arising from the use or inability to use the platform. This may include loss of profits, business interruption, or loss of data, subject to applicable law. PDFlexi does not assume responsibility for decisions made solely on the basis of AI-generated outputs without appropriate human verification. Nothing in these Terms excludes or limits liability for: Fraud or fraudulent misrepresentation, Intentional misconduct where liability cannot be excluded, Gross negligence where applicable law prohibits exclusion, Death or personal injury caused by negligence where liability cannot be excluded, Any other liability that cannot legally be limited or excluded. Where legally permitted, our liability will be assessed in accordance with the nature of the service, the circumstances of the claim, and applicable law.
- `src/features/pages/LegalPage.tsx:62` [node] — 21. Indemnification
- `src/features/pages/LegalPage.tsx:62` [node] — To the extent permitted by applicable law, you agree to be responsible for losses, claims, and reasonable expenses arising from your unlawful use of pdflexi, infringement of third-party rights, or material violation of these Terms. This obligation does not apply to the extent that a claim results from our own breach of law, negligence, misconduct, or other circumstances for which we are legally responsible. Nothing in this section removes any mandatory consumer protection rights.
- `src/features/pages/LegalPage.tsx:63` [node] — 22. Changes to the Platform and These Terms
- `src/features/pages/LegalPage.tsx:63` [node] — PDFlexi is continuously evolving. We may introduce new tools, AI capabilities, subscription plans, integrations, and technical improvements. We may also update these Terms to reflect changes in our services, business operations, or legal obligations. The latest version will display its updated date. For material changes, we will provide appropriate notice where required. Where a change requires renewed user consent under applicable law, we will obtain that consent before applying the change.
- `src/features/pages/LegalPage.tsx:64` [node] — 23. Governing Law and Dispute Resolution
- `src/features/pages/LegalPage.tsx:64` [node] — These Terms shall be interpreted in accordance with the laws of the State of Delaware, United States, subject to mandatory consumer protection rules and other applicable laws that may apply to users in their respective jurisdictions. We encourage users to contact our support team first to resolve disputes informally and efficiently. If a dispute cannot be resolved informally, it may be submitted to the competent courts or other dispute resolution mechanisms in accordance with applicable law. Nothing in this section deprives consumers of mandatory rights to bring proceedings before courts having jurisdiction under the laws applicable to them.
- `src/features/pages/LegalPage.tsx:65` [node] — 24. Severability
- `src/features/pages/LegalPage.tsx:65` [node] — If any provision of these Terms is found to be invalid, unlawful, or unenforceable, the remaining provisions will continue to apply to the extent legally permitted. The invalid provision will be interpreted or replaced, where legally possible, in a manner that most closely reflects its original purpose without violating applicable law.
- `src/features/pages/LegalPage.tsx:66` [node] — 25. Entire Agreement
- `src/features/pages/LegalPage.tsx:66` [node] — These Terms, together with the Privacy Policy and any additional terms expressly applicable to specific services or purchases, constitute the agreement governing your use of pdflexi. Additional service-specific conditions may apply to certain subscriptions, integrations, or specialized features. In case of conflict, mandatory applicable law will prevail.
- `src/features/pages/LegalPage.tsx:67` [node] — 26. Contact Information
- `src/features/pages/LegalPage.tsx:67` [node] — If you have questions about these Terms, your account, subscriptions, or the use of pdflexi, please contact us.
- `src/features/pages/LegalPage.tsx:67` [node] — Platform:
- `src/features/pages/LegalPage.tsx:67` [node] — pdflexi
- `src/features/pages/LegalPage.tsx:67` [node] — Website:
- `src/features/pages/LegalPage.tsx:67` [node] — https://pdflexi.com
- `src/features/pages/LegalPage.tsx:67` [node] — Support:
- `src/features/pages/LegalPage.tsx:67` [node] — Contact via PDFlexi support
- `src/features/pages/LegalPage.tsx:67` [node] — We aim to provide clear information and fair assistance to all users.
- `src/features/pages/LegalPage.tsx:68` [node] — Your Documents. Your Tools. Your Control.
- `src/features/pages/LegalPage.tsx:68` [node] — PDFlexi is built to make document processing smarter, more accessible, and more secure.
- `src/features/pages/LegalPage.tsx:68` [node] — We believe that powerful AI tools should empower users without taking away their ownership, control, or responsibility.
- `src/features/pages/LegalPage.tsx:68` [node] — Local Processing First. Cloud Processing Only With Your Prior Consent.
- `src/features/pages/LegalPage.tsx:68` [node] — Ask Lexi. Work Smarter.
- `src/features/pages/LegalPage.tsx:71` [node] — ← Back to Workspace
- `src/features/pages/PlansPage.tsx:201` [node] — Compare plans
- `src/features/pages/PlansPage.tsx:208` [node] — Monthly
- `src/features/pages/PlansPage.tsx:209` [node] — Yearly
- `src/features/pages/PlansPage.tsx:212` [node] — Save up to 20% with yearly
- `src/features/pages/PlansPage.tsx:218` [node] — MOST POPULAR
- `src/features/pages/PlansPage.tsx:262` [node] — How credits work — in 3 steps
- `src/features/pages/PlansPage.tsx:264` [node] — 1. Buy credits
- `src/features/pages/PlansPage.tsx:264` [node] — Choose a plan or a token pack. Free tools cost 0.
- `src/features/pages/PlansPage.tsx:265` [node] — 2. Use credits
- `src/features/pages/PlansPage.tsx:266` [node] — 3. See your balance
- `src/features/pages/PlansPage.tsx:266` [node] — Balance is always visible. When it hits 0, wait or upgrade. No silent charge.
- `src/features/pages/PlansPage.tsx:268` [node] — Unused credits expire at the end of your cycle. Free: +3 credits reset every day.
- `src/features/pages/PlansPage.tsx:272` [node] — Good to know
- `src/features/pages/PlansPage.tsx:274` [node] — 100% Private
- `src/features/pages/PlansPage.tsx:274` [node] — Local by default. Cloud only with your explicit consent.
- `src/features/pages/PlansPage.tsx:275` [node] — Cancel anytime
- `src/features/pages/PlansPage.tsx:275` [node] — Keep your plan until the end of your cycle.
- `src/features/pages/PlansPage.tsx:276` [node] — No hidden fees
- `src/features/pages/PlansPage.tsx:276` [node] — No auto-charge when credits run out.
- `src/features/pages/PlansPage.tsx:278` [node] — 100% Private • No credit card for Free • Cancel anytime • 7-day money-back on Pro. By upgrading, you agree to our
- `src/features/pages/PlansPage.tsx:278` [node] — Terms
- `src/features/pages/PlansPage.tsx:278` [node] — Privacy Policy
- `src/features/pages/PlansPage.tsx:281` [node] — Frequently asked questions
- `src/features/pages/PlansPage.tsx:281` [node] — Everything you need to know about credits and billing.
- `src/features/pages/PlansPage.tsx:288` [node] — For additional information, please visit our Help Center.
- `src/features/pages/PlansPage.tsx:288` [node] — Help Center →
- `src/features/pages/WhyPrivatePage.tsx:14` [node] — 🔒 100% Private • LOCAL • No upload
- `src/features/pages/WhyPrivatePage.tsx:15` [node] — Why 100% Private matters.
- `src/features/pages/WhyPrivatePage.tsx:15` [node] — Your files stay on your device by default.
- `src/features/pages/WhyPrivatePage.tsx:16` [node] — Most PDF tools ask you to upload your file to their server before they do anything. PDFlexi does the opposite. By default, everything happens in your browser, on your device. No upload. No storage. No one else can see your documents — not even us. The only exception: if Lexi needs advanced processing that your device cannot do, it will ask for your prior consent first. If you refuse, no upload happens.
- `src/features/pages/WhyPrivatePage.tsx:20` [node] — PDFlexi • LOCAL
- `src/features/pages/WhyPrivatePage.tsx:21` [node] — Your device → Your browser → Done.
- `src/features/pages/WhyPrivatePage.tsx:21` [node] — By default, your file stays in your browser memory. When you close the tab, it is gone. No copy exists anywhere else.
- `src/features/pages/WhyPrivatePage.tsx:26` [node] — Other tools • CLOUD
- `src/features/pages/WhyPrivatePage.tsx:27` [node] — Your device → Their server → Stored → Processed.
- `src/features/pages/WhyPrivatePage.tsx:27` [node] — Your contract, invoice or CV is copied to a server you do not control. You must trust their “we delete after 1 hour” promise.
- `src/features/pages/WhyPrivatePage.tsx:31` [node] — What does 100% Private really mean?
- `src/features/pages/WhyPrivatePage.tsx:33` [node] — 1. No upload by default.
- `src/features/pages/WhyPrivatePage.tsx:33` [node] — When you drop a PDF into PDFlexi, it is not sent to the internet by default. It is opened locally by your browser, exactly like opening a file in a desktop app. Our servers do not receive your file, except if Lexi needs advanced support and you give your prior consent first. If you refuse, no upload happens.
- `src/features/pages/WhyPrivatePage.tsx:34` [node] — 2. No storage.
- `src/features/pages/WhyPrivatePage.tsx:34` [node] — We do not keep a copy of your documents. There is nothing to leak, nothing to hack, nothing to subpoena. If you close the tab, your file is gone from memory. Your Recent Files list is stored only in your own browser, not on our servers.
- `src/features/pages/WhyPrivatePage.tsx:35` [node] — 3. No reading.
- `src/features/pages/WhyPrivatePage.tsx:35` [node] — By default, Lexi processes your file in your browser only. We cannot read your contracts, invoices, medical records or personal data, because they never reach us by default. Even our team cannot see them. Only if you approve an advanced cloud task will the necessary content be sent for that task only.
- `src/features/pages/WhyPrivatePage.tsx:36` [node] — 4. No tracking of content.
- `src/features/pages/WhyPrivatePage.tsx:36` [node] — We only see anonymous usage — for example, how many people used Merge today. We never see what was merged, what was written inside, or who it belongs to.
- `src/features/pages/WhyPrivatePage.tsx:38` [node] — What if Lexi needs advanced processing?
- `src/features/pages/WhyPrivatePage.tsx:40` [node] — In most cases, Lexi works 100% locally. Your file never needs to leave your device.
- `src/features/pages/WhyPrivatePage.tsx:41` [node] — Only exception:
- `src/features/pages/WhyPrivatePage.tsx:41` [node] — if a task needs advanced support that your device cannot provide, Lexi will stop and ask for your prior consent first. It will explain why cloud processing is needed, what will be sent, and for what purpose.
- `src/features/pages/WhyPrivatePage.tsx:42` [node] — You decide.
- `src/features/pages/WhyPrivatePage.tsx:42` [node] — If you approve, only the necessary content for that task is sent. If you refuse, no upload happens — Lexi will try a local alternative if possible, otherwise the task will be cancelled. Silence is not consent.
- `src/features/pages/WhyPrivatePage.tsx:43` [node] — See our
- `src/features/pages/WhyPrivatePage.tsx:43` [node] — Privacy Policy
- `src/features/pages/WhyPrivatePage.tsx:43` [node] — and
- `src/features/pages/WhyPrivatePage.tsx:43` [node] — Terms of Service
- `src/features/pages/WhyPrivatePage.tsx:43` [node] — for full details.
- `src/features/pages/WhyPrivatePage.tsx:45` [node] — PDFlexi vs ChatPDF and other tools
- `src/features/pages/WhyPrivatePage.tsx:61` [node] — PDFlexi
- `src/features/pages/WhyPrivatePage.tsx:61` [node] — Other tools / ChatPDF
- `src/features/pages/WhyPrivatePage.tsx:62` [node] — Who needs this level of privacy?
- `src/features/pages/WhyPrivatePage.tsx:76` [node] — Try it with a real file — nothing leaves your device.
- `src/features/pages/WhyPrivatePage.tsx:77` [node] — Drop a PDF and ask Lexi to merge, split or compress it. Watch it happen locally.
- `src/features/pages/WhyPrivatePage.tsx:78` [node] — Try Lexi now →
- `src/features/pages/WhyPrivatePage.tsx:80` [node] — Read our full
- `src/features/pages/WhyPrivatePage.tsx:80` [node] — Privacy Policy
- `src/features/pages/WhyPrivatePage.tsx:80` [node] — Terms
- `src/features/shell/RightBar.tsx:83` [node] — Private
- `src/features/shell/RightBar.tsx:89` [node] — Quick
- `src/features/shell/RightBar.tsx:95` [node] — Invite
- `src/features/shell/RightBar.tsx:103` [node] — Settings
- `src/features/shell/RightBar.tsx:109` [node] — Help
- `src/features/shell/RightBar.tsx:118` [node] — Help
- `src/features/shell/RightBar.tsx:119` [node] — Need help? We are here.
- `src/features/shell/RightBar.tsx:124` [node] — Contact support
- `src/features/shell/RightBar.tsx:125` [node] — For questions or feedback about the product, your account, or payment, please contact our support at
- `src/features/shell/RightBar.tsx:127` [node] — support@pdflexi.com
- `src/features/shell/RightBar.tsx:129` [node] — Email →
- `src/features/shell/RightBar.tsx:133` [node] — Business inquiries
- `src/features/shell/RightBar.tsx:134` [node] — For business inquiries, please reach out to our founders at
- `src/features/shell/RightBar.tsx:136` [node] — founders@pdflexi.com
- `src/features/shell/RightBar.tsx:138` [node] — Email →
- `src/features/shell/RightBar.tsx:141` [node] — We usually reply within 1 business day.
- `src/features/shell/RightBar.tsx:150` [node] — Settings
- `src/features/shell/RightBar.tsx:151` [node] — Preferences for everyone. No account needed.
- `src/features/shell/RightBar.tsx:156` [node] — Language
- `src/features/shell/RightBar.tsx:160` [node] — Appearance
- `src/features/shell/RightBar.tsx:162` [node] — ☀️ Light
- `src/features/shell/RightBar.tsx:163` [node] — 🌙 Dark
- `src/features/shell/RightBar.tsx:166` [node] — Notifications
- `src/features/shell/RightBar.tsx:166` [node] — Updates about your files and tasks.
- `src/features/shell/RightBar.tsx:170` [node] — Privacy & Terms
- `src/features/shell/RightBar.tsx:172` [node] — Privacy →
- `src/features/shell/RightBar.tsx:173` [node] — Terms →
- `src/features/shell/RightBar.tsx:176` [node] — These settings apply to this device only.
- `src/features/shell/SidebarScrollBar.tsx:12` [node] — if (max
- `src/features/shell/SidebarScrollBar.tsx:32` [node] — Array.from(document.querySelectorAll
- `src/features/workspace/PdfCanvas.tsx:6` [node] — let pdfjsPromise: Promise
- `src/features/workspace/Workspace.tsx:70` [node] — P
- `src/features/workspace/Workspace.tsx:70` [node] — ✏️ Manual
- `src/features/workspace/Workspace.tsx:71` [node] — Export ▾
- `src/features/workspace/Workspace.tsx:71` [node] — 🔒 Local • Your file never leaves your device
- `src/features/workspace/Workspace.tsx:77` [node] — Free Tools • 25 • 0 credits
- `src/features/workspace/Workspace.tsx:80` [node] — Advanced Tools 🔒 ▾
- `src/features/workspace/Workspace.tsx:81` [node] — Advanced Tools • PRO
- `src/features/workspace/Workspace.tsx:81` [node] — 🔒 PRO
- `src/features/workspace/Workspace.tsx:84` [node] — Ask Lexi to edit this file
- `src/features/workspace/Workspace.tsx:84` [node] — Write what you want in plain words.
- `src/features/workspace/Workspace.tsx:84` [node] — Lexi edits it here, you see it live on the right.
- `src/features/workspace/Workspace.tsx:95` [node] — v
- `src/features/workspace/Workspace.tsx:98` [node] — Fit
- `src/features/workspace/Workspace.tsx:102` [node] — 📄 Document
- `src/features/workspace/Workspace.tsx:102` [node] — 💬 Lexi
- `src/features/workspace/WorkspaceChatPanel.tsx:33` [node] — Free Tools • 25 • 0 credits
- `src/features/workspace/WorkspaceChatPanel.tsx:36` [node] — Advanced Tools 🔒 ▾
- `src/features/workspace/WorkspaceChatPanel.tsx:37` [node] — Advanced Tools • PRO
- `src/features/workspace/WorkspaceChatPanel.tsx:37` [node] — 🔒 PRO
- `src/features/workspace/WorkspaceChatPanel.tsx:44` [node] — Ask Lexi to edit this file
- `src/features/workspace/WorkspaceChatPanel.tsx:45` [node] — Write what you want in plain words.
- `src/features/workspace/WorkspaceChatPanel.tsx:45` [node] — Lexi edits it here, you see it live on the right.
- `src/features/workspace/WorkspaceChatPanel.tsx:47` [node] — ✍️ Add signature
- `src/features/workspace/WorkspaceChatPanel.tsx:48` [node] — Compress file
- `src/features/workspace/WorkspaceDocumentPanel.tsx:89` [node] — • Local
- `src/features/workspace/WorkspaceDocumentPanel.tsx:100` [node] — No file selected yet
- `src/features/workspace/WorkspaceDocumentPanel.tsx:101` [node] — Upload a file to edit it here — PDF, Word, Excel • 20 MB
- `src/features/workspace/WorkspaceDocumentPanel.tsx:103` [node] — + Upload a file
- `src/features/workspace/WorkspaceDocumentPanel.tsx:110` [node] — DejaVu Sans
- `src/features/workspace/WorkspaceDocumentPanel.tsx:110` [node] — Inter
- `src/features/workspace/WorkspaceDocumentPanel.tsx:110` [node] — Georgia
- `src/features/workspace/WorkspaceDocumentPanel.tsx:110` [node] — Arial
- `src/features/workspace/WorkspaceDocumentPanel.tsx:110` [node] — Mono
- `src/features/workspace/WorkspaceDocumentPanel.tsx:115` [node] — B
- `src/features/workspace/WorkspaceDocumentPanel.tsx:116` [node] — I
- `src/features/workspace/WorkspaceDocumentPanel.tsx:117` [node] — U
- `src/features/workspace/WorkspaceDocumentPanel.tsx:118` [node] — S
- `src/features/workspace/WorkspaceDocumentPanel.tsx:119` [node] — aA
- `src/features/workspace/WorkspaceDocumentPanel.tsx:120` [node] — ≡ Left
- `src/features/workspace/WorkspaceDocumentPanel.tsx:120` [node] — ≡ Center
- `src/features/workspace/WorkspaceDocumentPanel.tsx:120` [node] — Right ≡
- `src/features/workspace/WorkspaceDocumentPanel.tsx:121` [node] — No highlight
- `src/features/workspace/WorkspaceDocumentPanel.tsx:121` [node] — Yellow
- `src/features/workspace/WorkspaceDocumentPanel.tsx:121` [node] — Green
- `src/features/workspace/WorkspaceDocumentPanel.tsx:121` [node] — Red
- `src/features/workspace/WorkspaceDocumentPanel.tsx:122` [node] — ✏️ Edit in text ↓
- `src/features/workspace/WorkspaceDocumentPanel.tsx:128` [node] — ⏳ Rendering your real PDF — reading all pages…
- `src/features/workspace/WorkspaceDocumentPanel.tsx:145` [node] — New blank page — ask Lexi what to put here.
- `src/features/workspace/WorkspaceDocumentPanel.tsx:146` [node] — Place ✓
- `src/features/workspace/WorkspaceDocumentPanel.tsx:173` [node] — Place ✓
- `src/features/workspace/WorkspaceDocumentPanel.tsx:182` [node] — Place ✓
- `src/features/workspace/WorkspaceDocumentPanel.tsx:193` [node] — الذكاء اللغوي الاجتماعي هو القدرة على استعمال الكلمات بدقة، وفهم ما وراء الكلام، وبناء علاقات إنسانية سليمة عن طريق التواصل. ليس هو أن تعرف الكثير من الكلمات، بل أن تعرف أي كلمة تقولها، ومتى تقولها، وكيف تقولها.
- `src/features/workspace/WorkspaceDocumentPanel.tsx:194` [node] — 1. ما هو الذكاء اللغوي؟
- `src/features/workspace/WorkspaceDocumentPanel.tsx:195` [node] — الذكاء اللغوي لا يعني فقط معرفة قواعد اللغة، بل يعني اختيار الكلمة المناسبة في الوقت المناسب. الشخص الذكي لغويا يعرف كيف يعتذر دون أن يجرح، وكيف يطلب دون أن يفرض، وكيف يختلف دون أن يكسر العلاقة.
- `src/features/workspace/WorkspaceDocumentPanel.tsx:199` [node] — 2. كيف يظهر في حياتنا اليومية؟
- `src/features/workspace/WorkspaceDocumentPanel.tsx:200` [node] — يظهر عندما نستمع قبل أن نجيب، وعندما نفهم مشاعر الآخر من نبرة صوته قبل كلماته، وعندما نعرف أن الصمت أحيانا أبلغ من الكلام. في العمل، في البيت، وفي الصداقة، الكلمة المناسبة تصنع فرقا كبيرا.
- `src/features/workspace/WorkspaceDocumentPanel.tsx:204` [node] — 3. كيف نطوره؟
- `src/features/workspace/WorkspaceDocumentPanel.tsx:205` [node] — نطوره بالقراءة اليومية، وبالاستماع الفعال، وبمراجعة كلامنا قبل أن نقوله. كل مرة نفكر فيها: هل هذه الكلمة ستساعد أم ستجرح؟ نكون قد خطونا خطوة نحو ذكاء لغوي اجتماعي أقوى.
- `src/features/workspace/WorkspaceDocumentPanel.tsx:206` [node] — التوقيع هنا • Signature will appear here
- `src/features/workspace/WorkspaceDocumentPanel.tsx:206` [node] — Place signature
- `src/features/workspace/WorkspaceDocumentPanel.tsx:214` [node] — # app.py — Python file • Line numbers
- `src/features/workspace/WorkspaceDocumentPanel.tsx:215` [node] — def
- `src/features/workspace/WorkspaceDocumentPanel.tsx:215` [node] — main
- `src/features/workspace/WorkspaceDocumentPanel.tsx:216` [node] — print
- `src/features/workspace/WorkspaceDocumentPanel.tsx:216` [node] — "Hello, PDFlexi"
- `src/features/workspace/WorkspaceDocumentPanel.tsx:218` [node] — if
- `src/features/workspace/WorkspaceDocumentPanel.tsx:218` [node] — "**main**"
- `src/features/workspace/WorkspaceDocumentPanel.tsx:223` [node] — Page 2 • Notes
- `src/features/workspace/WorkspaceDocumentPanel.tsx:224` [node] — Upload a .txt / .py file — Lexi reads the real text and shows it here, page after page. Click a page to select it, then ask Lexi to edit that page, or fix it manually.
- `src/features/workspace/WorkspaceDocumentPanel.tsx:232` [node] — Privacy Policy • WORLD-CLASS
- `src/features/workspace/WorkspaceDocumentPanel.tsx:233` [node] — 1. Introduction
- `src/features/workspace/WorkspaceDocumentPanel.tsx:234` [node] — This Privacy Policy describes how RifData collects, uses, and protects your personal information when you use our services. We are committed to keeping your data private, local-first, and under your control. Your files never leave your device unless you explicitly ask for an AI feature that needs a specialized external service.
- `src/features/workspace/WorkspaceDocumentPanel.tsx:237` [node] — Page 2 • Data & Rights
- `src/features/workspace/WorkspaceDocumentPanel.tsx:238` [node] — 2. Purpose of This Privacy Policy
- `src/features/workspace/WorkspaceDocumentPanel.tsx:239` [node] — This Policy is intended to tell you what we collect, why we collect it, and what choices you have. We collect only what is needed to provide the service you asked for.
- `src/features/workspace/WorkspaceDocumentPanel.tsx:240` [node] — 3. Data We Collect
- `src/features/workspace/WorkspaceDocumentPanel.tsx:241` [node] — • Files you upload for editing • Account information you provide • Usage data to improve the service. We do not sell your data.
- `src/features/workspace/WorkspaceDocumentPanel.tsx:244` [node] — Page 3 • Signature
- `src/features/workspace/WorkspaceDocumentPanel.tsx:245` [node] — 4. Your Rights
- `src/features/workspace/WorkspaceDocumentPanel.tsx:246` [node] — You can access, correct, or delete your data at any time. Contact us through the settings in your account. This document is the file you uploaded — ask Lexi in the chat on the left, and the change appears here live, page after page.
- `src/features/workspace/WorkspaceDocumentPanel.tsx:247` [node] — التوقيع هنا • Signature will appear here
- `src/features/workspace/WorkspaceDocumentPanel.tsx:247` [node] — Place signature
- `src/features/workspace/WorkspaceDocumentPanel.tsx:248` [node] — Compress preview — Before: 2.4 MB → After: ~1.1 MB
- `src/features/workspace/WorkspaceDocumentPanel.tsx:255` [node] — New blank page — ask Lexi what to put here.
- `src/features/workspace/WorkspaceDocumentPanel.tsx:260` [node] — + Add page
- `src/features/workspace/WorkspaceDocumentPanel.tsx:261` [node] — Scroll — all pages are here.
- `src/features/workspace/WorkspaceDocumentPanel.tsx:264` [node] — الصفحات
- `src/features/workspace/WorkspaceDocumentPanel.tsx:266` [node] — v
- `src/features/workspace/WorkspaceDocumentPanel.tsx:269` [node] — Fit
- `src/features/workspace/WorkspaceQueuePanel.tsx:28` [node] — 📂 Add files • Queue
- `src/features/workspace/WorkspaceQueuePanel.tsx:29` [node] — Files wait here for their turn. Click one to move it to the editing area.
- `src/features/workspace/WorkspaceQueuePanel.tsx:36` [node] — Editing now - in the middle
- `src/features/workspace/WorkspaceQueuePanel.tsx:40` [node] — Remove file
- `src/features/workspace/WorkspaceQueuePanel.tsx:51` [node] — Remove from queue
- `src/features/workspace/WorkspaceQueuePanel.tsx:54` [node] — Queue is empty.
- `src/features/workspace/WorkspaceQueuePanel.tsx:54` [node] — Add a file to queue it here.
- `src/features/workspace/WorkspaceQueuePanel.tsx:57` [node] — Opening...
- `src/features/workspace/WorkspaceQueuePanel.tsx:58` [node] — Click a waiting file → it moves to the middle

ملفات البيانات المعتمدة على المواقع (غير محسوبة أعلاه): `src/data/authShowcase.ts`، `src/data/capabilities.json`، `src/data/copy.ts`، `src/data/editor.ts`، `src/data/experience.ts`، `src/data/languages.ts`، `src/data/showcase.ts`، `src/data/studio.ts`، `src/data/tools.ts`.

## 6. جرد الأدوات وعدم التطابق

- قدرات في `capabilities.json`: **30** (free 20، pro 10).
- ربط محركات في `contract.mjs` (BINDINGS): **30**.
- أدوات معروضة في الواجهة (`showcase.ts`): **41** أداة حقيقية + 1 عنصر «+» (المجموع 42).
- معرفات القدرات الموجودة في العقد ومربوطة بمحرك: 30 من 30.

الواجهة تعرض 41 أداة، والعقد يعرف 30. الأدوات المعروضة بلا عقد (لا يمكن تنفيذها عبر المحرك):

| #   | الأداة                            | id  |
| --- | --------------------------------- | --- |
| 21  | Extract Images (Original Quality) | 21  |
| 22  | Extract Tables (Basic)            | 22  |
| 23  | Redact Sensitive Info (Basic)     | 23  |
| 24  | Auto Rename from Title            | 24  |
| 25  | PDF to JSON (Basic)               | 25  |
| 36  | Bank Statement to Excel           | 36  |
| 37  | Smart Split by Content            | 37  |
| 38  | Generate Quiz & Flashcards        | 38  |
| 39  | Simplify & Rewrite Text           | 39  |
| 40  | Extract Tables (AI)               | 40  |
| 41  | Redact Sensitive Info (AI)        | 41  |

عددها 11؛ وهذا يفسر الرقمين 30 مقابل 41 في الأمر. القرار في المهمة 1.

| id العقد             | tier |
| -------------------- | ---- |
| `merge`              | free |
| `split`              | free |
| `compress`           | free |
| `pdf-to-word`        | free |
| `word-to-pdf`        | free |
| `pdf-to-excel`       | free |
| `excel-to-pdf`       | free |
| `pdf-to-jpg`         | free |
| `jpg-to-pdf`         | free |
| `delete-pages`       | free |
| `rotate`             | free |
| `reorder`            | free |
| `watermark`          | free |
| `page-numbers`       | free |
| `protect`            | free |
| `unlock`             | free |
| `sign`               | free |
| `edit-text`          | free |
| `repair`             | free |
| `ocr`                | free |
| `chat-pdf`           | pro  |
| `summarize-contract` | pro  |
| `contract-risks`     | pro  |
| `forgery-signals`    | pro  |
| `compare-contracts`  | pro  |
| `invoice-excel`      | pro  |
| `fill-form`          | pro  |
| `translate-layout`   | pro  |
| `tailor-cv`          | pro  |
| `batch-stamp`        | pro  |

## 7. الألوان المكتوبة نصًا

المجموع: 1294 قيمة لونية، منها 313 قيمة مختلفة. أكثر خمسة ملفات: `src/features/workspace/WorkspaceDocumentPanel.tsx` (248)، `src/features/home/HomePage.tsx` (186)، `src/components/Header.tsx` (100)، `src/features/pages/PlansPage.tsx` (79)، `src/styles/auth.css` (78).

| القيمة                   | التكرار |
| ------------------------ | ------- |
| `#7C3AED`                | 106     |
| `#E5E7EB`                | 82      |
| `#111`                   | 74      |
| `#FFFFFF`                | 45      |
| `#2563EB`                | 44      |
| `#6B7280`                | 35      |
| `#F3F4F6`                | 29      |
| `rgba(0,0,0,0.08)`       | 24      |
| `rgba(0,0,0,0.06)`       | 23      |
| `#0F0F14`                | 18      |
| `#F5F3FF`                | 17      |
| `#64748B`                | 17      |
| `rgba(255,255,255,0.08)` | 17      |
| `#15803D`                | 15      |
| `#9CA3AF`                | 14      |

بقية القيم المختلفة موجودة في الملفات نفسها وستُجمع في متغيرات في المهمة 4؛ لم تُحذف ولم تُوحّد هنا.

## 8. `any`

المجموع: 93 سطرًا في 14 ملفًا (بعد تجاهل التعليقات والسلاسل النصية). المهمة 6 تعالجها كلها.

| الملف:السطر                                             | الكود                                                                                                                                                                                                    |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/App.tsx:32`                                        | const PRO_TOOL_NAMES = new Set(proTools.filter((tool: any) => !tool.more).map((tool: any) => tool.en as string));                                                                                        |
| `src/App.tsx:63`                                        | const [pendingFile, setPendingFile] = useState<any \| null>(null);                                                                                                                                       |
| `src/App.tsx:65`                                        | const pendingFileRef = useRef<any \| null>(null);                                                                                                                                                        |
| `src/App.tsx:243`                                       | const loadFileForEdit = (f: any) => {                                                                                                                                                                    |
| `src/App.tsx:298`                                       | const handleToolClick = (tool: any) => {                                                                                                                                                                 |
| `src/App.tsx:323`                                       | let timeout: any;                                                                                                                                                                                        |
| `src/components/Sidebar.tsx:19`                         | handleToolClick: (tool: any) => void;                                                                                                                                                                    |
| `src/components/Sidebar.tsx:57`                         | {proOpen && (<div style={{ display: "flex", flexDirection: "column" }}>{proTools.map(t => (<div key={t.id} onClick={() => (t as any).more ? navTo('plans') : handleToolClick(t)} style={{ display: "flex |
| `src/features/auth/AuthProvider.tsx:266`                | * and any error is something the user can see rather than a header that quietly                                                                                                                          |
| `src/features/chat/useSpeechToText.ts:28`               | const recognitionRef = useRef<any>(null);                                                                                                                                                                |
| `src/features/chat/useSpeechToText.ts:58`               | const Recognition = (window as any).SpeechRecognition \|\| (window as any).webkitSpeechRecognition;                                                                                                      |
| `src/features/chat/useSpeechToText.ts:71`               | rec.onresult = (event: any) => {                                                                                                                                                                         |
| `src/features/chat/useSpeechToText.ts:80`               | rec.onerror = (event: any) => {                                                                                                                                                                          |
| `src/features/chat/useSpeechToText.ts:111`              | }).catch((err: any) => {                                                                                                                                                                                 |
| `src/features/home/HomePage.tsx:56`                     | handleToolClick: (tool: any) => void;                                                                                                                                                                    |
| `src/features/pages/LegalPage.tsx:21`                   | <div><h2 style={{ fontSize: "17px", fontWeight: 700, color: middleText }}>1. How We Handle Your Files</h2><p style={{ fontSize: "14px", color: middleMuted, lineHeight: 1.7, marginTop: "8px" }}>PDFlexi |
| `src/features/pages/LegalPage.tsx:26`                   | <div><h2 style={{ fontSize: "17px", fontWeight: 700, color: middleText }}>6. Artificial Intelligence: Local and Cloud Processing</h2><p style={{ fontSize: "14px", color: middleMuted, lineHeight: 1.7,  |
| `src/features/pages/LegalPage.tsx:47`                   | <div><h2 style={{ fontSize: "17px", fontWeight: 700, color: middleText }}>6. AI Processing and Cloud Services</h2><p style={{ fontSize: "14px", color: middleMuted, lineHeight: 1.7, marginTop: "8px" }} |
| `src/features/pages/LegalPage.tsx:54`                   | <div><h2 style={{ fontSize: "17px", fontWeight: 700, color: middleText }}>13. Cancellation and Refunds</h2><p style={{ fontSize: "14px", color: middleMuted, lineHeight: 1.7, marginTop: "8px" }}>You ma |
| `src/features/pages/LegalPage.tsx:58`                   | <div><h2 style={{ fontSize: "17px", fontWeight: 700, color: middleText }}>17. Privacy and Data Protection</h2><p style={{ fontSize: "14px", color: middleMuted, lineHeight: 1.7, marginTop: "8px" }}>You |
| `src/features/pages/LegalPage.tsx:59`                   | <div><h2 style={{ fontSize: "17px", fontWeight: 700, color: middleText }}>18. Suspension and Termination</h2><p style={{ fontSize: "14px", color: middleMuted, lineHeight: 1.7, marginTop: "8px" }}>We m |
| `src/features/pages/LegalPage.tsx:62`                   | <div><h2 style={{ fontSize: "17px", fontWeight: 700, color: middleText }}>21. Indemnification</h2><p style={{ fontSize: "14px", color: middleMuted, lineHeight: 1.7, marginTop: "8px" }}>To the extent p |
| `src/features/pages/LegalPage.tsx:65`                   | <div><h2 style={{ fontSize: "17px", fontWeight: 700, color: middleText }}>24. Severability</h2><p style={{ fontSize: "14px", color: middleMuted, lineHeight: 1.7, marginTop: "8px" }}>If any provision o |
| `src/features/pages/LegalPage.tsx:66`                   | <div><h2 style={{ fontSize: "17px", fontWeight: 700, color: middleText }}>25. Entire Agreement</h2><p style={{ fontSize: "14px", color: middleMuted, lineHeight: 1.7, marginTop: "8px" }}>These Terms, t |
| `src/features/workspace/PdfCanvas.tsx:14`               | function getCachedDoc(pdfFile: any): Promise<PDFDocumentProxy> {                                                                                                                                         |
| `src/features/workspace/PdfCanvas.tsx:27`               | export function SharpPdfCanvas({ pdfFile, pageIndex, zoomFactor, opacity }: { pdfFile: any; pageIndex: number; zoomFactor: number; opacity?: number }) {                                                 |
| `src/features/workspace/PdfCanvas.tsx:37`               | if (typeof (window as any).IntersectionObserver === "undefined") { setIsVisible(true); return; }                                                                                                         |
| `src/features/workspace/PdfCanvas.tsx:38`               | const io = new (window as any).IntersectionObserver((entries: any[]) => {                                                                                                                                |
| `src/features/workspace/PdfCanvas.tsx:50`               | if (!(pdfFile as any).__cachedBuf) { (pdfFile as any).__cachedBuf = await pdfFile.arrayBuffer(); }                                                                                                       |
| `src/features/workspace/PdfCanvas.tsx:69`               | {!hasDrawn && (<div style={{ width: "100%", aspectRatio: "1 / 1.414" as any, background: "white", border: "1px solid #F3F4F6", borderRadius: "6px", display: "flex", alignItems: "center", justifyConten |
| `src/features/workspace/Workspace.tsx:67`               | <div ref={containerRef} style={{ height: "100dvh" as any, maxHeight: "100dvh" as any, minHeight: 0 as any, overflow: "hidden", background: "#0A0A12", color: "white", display: "flex", flexDirection: "c |
| `src/features/workspace/Workspace.tsx:69`               | <div style={{ height: "56px", flexShrink: 0, width: "100%", boxSizing: "border-box", background: "#0F0F14", borderBottom: "1px solid rgba(255,255,255,0.06)", display: "flex", justifyContent: "space-be |
| `src/features/workspace/Workspace.tsx:70`               | <div style={{ display: "flex", gap: "10px", alignItems: "center", minWidth: 0 }}><div style={{ width: "28px", height: "28px", borderRadius: "8px", background: "white", display: "grid", placeItems: "ce |
| `src/features/workspace/Workspace.tsx:71`               | <div style={{ display: "flex", gap: wsNarrow ? "12px" as any : "8px", flexShrink: 0, alignItems: "center" }}><span style={{ fontSize: "11px", color: "rgba(255,255,255,0.6)", display: wsNarrow ? "none" |
| `src/features/workspace/Workspace.tsx:73`               | {(wsNarrow && wsMobileTab === "lexi") && (<div style={{ flex: 1, minHeight: 0, height: wsNarrow ? "calc(100dvh - 62px)" as any : "calc(100dvh - 118px)" as any, display: "flex", flexDirection: "column" |
| `src/features/workspace/Workspace.tsx:76`               | <button onClick={(e) => { const r = (e.currentTarget as any).getBoundingClientRect(); const w = window.innerWidth >= 900 ? 600 : 360; setWsToolsAnchor({ left: Math.max(8, Math.min(r.left, window.inner |
| `src/features/workspace/Workspace.tsx:77`               | {wsToolsMenu === 'free' && (<><div onClick={() => setWsToolsMenu(null)} style={{ position: "fixed", inset: 0, background: "transparent", zIndex: 9998 }} /><div className="wsToolsDropdown" style={{ pos |
| `src/features/workspace/Workspace.tsx:80`               | <button onClick={(e) => { const r = (e.currentTarget as any).getBoundingClientRect(); const w = window.innerWidth >= 900 ? 600 : 360; setWsToolsAnchor({ left: Math.max(8, Math.min(r.left, window.inner |
| `src/features/workspace/Workspace.tsx:81`               | {wsToolsMenu === 'pro' && (<><div onClick={() => setWsToolsMenu(null)} style={{ position: "fixed", inset: 0, background: "transparent", zIndex: 9998 }} /><div className="wsToolsDropdown" style={{ posi |
| `src/features/workspace/Workspace.tsx:87`               | <div className="ws-main-row" style={{ flex: 1, minHeight: 0, height: wsNarrow ? "calc(100dvh - 62px)" as any : "calc(100vh - 56px)", display: (wsNarrow && wsMobileTab === "lexi") ? "none" as any : "fl |
| `src/features/workspace/Workspace.tsx:89`               | <div onMouseDown={() => setIsDragging(true)} style={{ width: "8px", background: isDragging ? "rgba(124,58,237,0.3)" : "rgba(255,255,255,0.04)", cursor: "col-resize", display: (wsNarrow && wsMobileTab  |
| `src/features/workspace/Workspace.tsx:92`               | {wsNarrow && wsMobileTab === "doc" && (<div style={{ background: "#EDEEF2", width: "100%", display: "flex", justifyContent: "center", flexShrink: 0 }}><div dir="ltr" style={{ flexShrink: 0, margin: "6 |
| `src/features/workspace/Workspace.tsx:93`               | <span style={{ fontWeight: 700, display: "flex", alignItems: "center", gap: "4px" }}>📄 <input value={goToPageInput ?? String((selectedPage ?? 0) + 1)} onChange={(e) => setGoToPageInput(e.target.value |
| `src/features/workspace/WorkspaceChatPanel.tsx:29`      | <div className="ws-left" style={{ width: wsNarrow ? "100%" : `${leftWidth}%`, height: (wsNarrow && wsMobileTab === "lexi") ? "calc(100dvh - 118px)" as any : (wsNarrow ? "100%" as any : "100%"), flex:  |
| `src/features/workspace/WorkspaceChatPanel.tsx:32`      | <button onClick={(e) => { const r = (e.currentTarget as any).getBoundingClientRect(); const w = window.innerWidth >= 900 ? 600 : 360; setWsToolsAnchor({ left: Math.max(8, Math.min(r.left, window.inner |
| `src/features/workspace/WorkspaceChatPanel.tsx:33`      | {wsToolsMenu === 'free' && (<><div onClick={() => setWsToolsMenu(null)} style={{ position: "fixed", inset: 0, background: "transparent", zIndex: 9998 }} /><div className="wsToolsDropdown" style={{ pos |
| `src/features/workspace/WorkspaceChatPanel.tsx:36`      | <button onClick={(e) => { const r = (e.currentTarget as any).getBoundingClientRect(); const w = window.innerWidth >= 900 ? 600 : 360; setWsToolsAnchor({ left: Math.max(8, Math.min(r.left, window.inner |
| `src/features/workspace/WorkspaceChatPanel.tsx:37`      | {wsToolsMenu === 'pro' && (<><div onClick={() => setWsToolsMenu(null)} style={{ position: "fixed", inset: 0, background: "transparent", zIndex: 9998 }} /><div className="wsToolsDropdown" style={{ posi |
| `src/features/workspace/WorkspaceComposer.tsx:51`       | <textarea ref={boxRef} value={wsInput} rows={1} onChange={e => { setWsInput(e.target.value); speech.noteEdit(e.target.value); }} onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && wsInput.trim( |
| `src/features/workspace/WorkspaceDocumentPanel.tsx:83`  | <div className="ws-right-wrap" style={{ width: wsNarrow ? "100%" : `${100 - leftWidth}%`, height: wsNarrow ? "auto" as any : "100%", flex: wsNarrow ? "1" as any : "none" as any, minHeight: 0, backgrou |
| `src/features/workspace/WorkspaceDocumentPanel.tsx:84`  | <div className="ws-middle" style={{ background: "white", borderRadius: wsNarrow ? "0px" as any : "14px", flex: wsNarrow ? "1" as any : 1, width: wsNarrow ? "100%" : "auto" as any, minHeight: wsNarrow  |
| `src/features/workspace/WorkspaceDocumentPanel.tsx:85`  | <div style={{ padding: "10px 16px", display: wsNarrow ? "none" as any : "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", borderBottom: "1px solid #F3F4F6", flexShrink: 0 }}> |
| `src/features/workspace/WorkspaceDocumentPanel.tsx:120` | <select value={overlayAlign} onChange={e => setOverlayAlign(e.target.value as any)} title="Align" style={{ background: "#F3F4F6", border: "1px solid #E5E7EB", borderRadius: "6px", padding: "4px", font |
| `src/features/workspace/WorkspaceDocumentPanel.tsx:126` | <div ref={docScrollRef} style={{ flex: 1, minHeight: 0, overflow: "auto", paddingBottom: "44px", touchAction: (wsNarrow && panMode) ? "none" as any : (wsNarrow ? "pan-x pan-y" as any : "auto" as any), |
| `src/features/workspace/WorkspaceDocumentPanel.tsx:128` | {pdfLoading && (<div style={{ width: wsNarrow ? "100%" : "580px", minWidth: wsNarrow ? 0 as any : "580px", maxWidth: wsNarrow ? "580px" as any : "none" as any, flexShrink: 0, margin: "0 auto 44px", ba |
| `src/features/workspace/WorkspaceDocumentPanel.tsx:129` | {pdfError && (<div style={{ width: wsNarrow ? "100%" : "580px", minWidth: wsNarrow ? 0 as any : "580px", maxWidth: wsNarrow ? "580px" as any : "none" as any, flexShrink: 0, margin: "0 auto", backgroun |
| `src/features/workspace/WorkspaceDocumentPanel.tsx:131` | <div data-doc-page={i} key={"pdf-" + i} onClick={e => { const r = (e.currentTarget as any).getBoundingClientRect(); const x = ((e.clientX - r.left) / r.width) * 100; const y = ((e.clientY - r.top) / r |
| `src/features/workspace/WorkspaceDocumentPanel.tsx:132` | <div dir="ltr" onClick={(e) => e.stopPropagation()} style={{ display: "flex", flexDirection: "row", justifyContent: "space-between", alignItems: "center", width: "100%", boxSizing: "border-box", paddi |
| `src/features/workspace/WorkspaceDocumentPanel.tsx:133` | <span dir="ltr" onClick={(e) => e.stopPropagation()} style={{ fontSize: "18px", fontWeight: 700, color: "#111", whiteSpace: "nowrap", cursor: "default", userSelect: "none" as any }}>Page {i + 1}</span |
| `src/features/workspace/WorkspaceDocumentPanel.tsx:144` | <div style={{ background: "white", border: selectedPage === i ? "2px solid #7C3AED" : "1px solid #E5E7EB", borderRadius: wsNarrow ? "0px" as any : "10px", padding: "16px", boxSizing: "border-box", box |
| `src/features/workspace/WorkspaceDocumentPanel.tsx:145` | <div style={{ position: "relative" }}>{(url === "BLANK_PAGE" ? (<div style={{ width: "100%", aspectRatio: "1 / 1.414" as any, display: "flex", alignItems: "center", justifyContent: "center", borderRad |
| `src/features/workspace/WorkspaceDocumentPanel.tsx:146` | {manualOpen && overlayDraft && selectedPage === i && (<><div style={{ position: "absolute", left: `${overlayDraft.x}%`, top: `${overlayDraft.y}%`, width: "120px", height: "28px", transform: "translate |
| `src/features/workspace/WorkspaceDocumentPanel.tsx:159` | <div key={pageIdx} onClick={() => { setSelectedPage(pageIdx); setSelectedPara(pageIdx); setTextSelected(false); }} style={{ width: "580px", minWidth: "580px" as any, maxWidth: "none" as any, flexShrin |
| `src/features/workspace/WorkspaceDocumentPanel.tsx:160` | <div dir="ltr" onClick={(e) => e.stopPropagation()} style={{ display: "flex", flexDirection: "row", justifyContent: "space-between", alignItems: "center", width: "100%", boxSizing: "border-box", paddi |
| `src/features/workspace/WorkspaceDocumentPanel.tsx:161` | <div style={{ background: "white", border: selectedPage === pageIdx ? "2px solid #7C3AED" : "1px solid #E5E7EB", borderRadius: "10px", padding: "28px 32px", height: "820px", overflow: "hidden" as any, |
| `src/features/workspace/WorkspaceDocumentPanel.tsx:190` | <div id="doc-intro" onClick={() => { setSelectedPage(0); setSelectedPara(0); }} style={{ width: "580px" /* FIX-MOBILE-ONLY: 30% first appearance = 0.6x fit width, 50% -> fit width, 200% -> 4x fit widt |
| `src/features/workspace/WorkspaceDocumentPanel.tsx:197` | <div id="doc-sec2" onClick={() => { setSelectedPage(1); setSelectedPara(2); }} style={{ width: "580px" /* FIX-MOBILE-ONLY: 30% first appearance = 0.6x fit width, 50% -> fit width, 200% -> 4x fit width |
| `src/features/workspace/WorkspaceDocumentPanel.tsx:202` | <div id="doc-sec3" onClick={() => { setSelectedPage(2); setSelectedPara(3); }} style={{ width: "580px" /* FIX-MOBILE-ONLY: 30% first appearance = 0.6x fit width, 50% -> fit width, 200% -> 4x fit width |
| `src/features/workspace/WorkspaceDocumentPanel.tsx:211` | <div onClick={() => setSelectedPage(0)} style={{ width: "580px" /* FIX-MOBILE-ONLY: 30% first appearance = 0.6x fit width, 50% -> fit width, 200% -> 4x fit width, creates real horizontal scroll */, mi |
| `src/features/workspace/WorkspaceDocumentPanel.tsx:222` | <div onClick={() => setSelectedPage(1)} style={{ width: "580px" /* FIX-MOBILE-ONLY: 30% first appearance = 0.6x fit width, 50% -> fit width, 200% -> 4x fit width, creates real horizontal scroll */, mi |
| `src/features/workspace/WorkspaceDocumentPanel.tsx:229` | <div id="doc-intro" onClick={() => { setSelectedPage(0); setSelectedPara(0); }} style={{ width: "580px" /* FIX-MOBILE-ONLY: 30% first appearance = 0.6x fit width, 50% -> fit width, 200% -> 4x fit widt |
| `src/features/workspace/WorkspaceDocumentPanel.tsx:236` | <div onClick={() => { setSelectedPage(1); setSelectedPara(1); }} style={{ width: "580px" /* FIX-MOBILE-ONLY: 30% first appearance = 0.6x fit width, 50% -> fit width, 200% -> 4x fit width, creates real |
| `src/features/workspace/WorkspaceDocumentPanel.tsx:243` | <div onClick={() => { setSelectedPage(2); setSelectedPara(2); }} style={{ width: "580px" /* FIX-MOBILE-ONLY: 30% first appearance = 0.6x fit width, 50% -> fit width, 200% -> 4x fit width, creates real |
| `src/features/workspace/WorkspaceDocumentPanel.tsx:246` | <p style={{ margin: "0 0 16px", fontSize: "13px", lineHeight: 1.9, color: "#1F2937" }}>You can access, correct, or delete your data at any time. Contact us through the settings in your account. This d |
| `src/features/workspace/WorkspaceDocumentPanel.tsx:253` | <div key={"extra-" + i} onClick={() => setSelectedPage(3 + i)} style={{ width: "580px" /* FIX-MOBILE-ONLY: 30% first appearance = 0.6x fit width, 50% -> fit width, 200% -> 4x fit width, creates real h |
| `src/features/workspace/WorkspaceDocumentPanel.tsx:254` | <div dir="ltr" onClick={(e) => e.stopPropagation()} style={{ display: "flex", flexDirection: "row", justifyContent: "flex-start", alignItems: "center", gap: "10px", width: "auto", minHeight: "34px", b |
| `src/features/workspace/WorkspaceDocumentPanel.tsx:263` | <div style={{ flexShrink: 0, margin: "6px auto 8px", background: "white", border: "1px solid #E5E7EB", borderRadius: "999px", boxShadow: "0 4px 12px rgba(0,0,0,0.08)", padding: "3px 8px", display: wsN |
| `src/features/workspace/WorkspaceDocumentPanel.tsx:264` | <span style={{ fontWeight: 700, display: "flex", alignItems: "center", gap: "4px" }}>📄 <input value={goToPageInput ?? String((selectedPage ?? 0) + 1)} onChange={(e) => setGoToPageInput(e.target.value |
| `src/features/workspace/WorkspaceQueuePanel.tsx:26`     | <div className="ws-queue" style={{ width: wsNarrow ? "100%" : "210px", flex: wsNarrow ? "1" as any : "none" as any, display: wsNarrow && wsMobileTab !== "queue" ? "none" as any : "flex" as any, height |
| `src/features/workspace/WorkspaceQueuePanel.tsx:43`     | <div key={qf + qi} onClick={() => { setQueueMenuOpen(null); const real = queueFileObjs[qf]; if (!real) { setWsMsgs(prevM => [...prevM, { role: "lexi", text: `⚠️ ${qf} is a demo name — no real file beh |
| `src/features/workspace/useWorkspace.ts:16`             | const [pdfFile, setPdfFile] = useState<any \| null>(null);                                                                                                                                               |
| `src/features/workspace/useWorkspace.ts:18`             | const [queueFileObjs, setQueueFileObjs] = useState<Record<string, any>>({});                                                                                                                             |
| `src/features/workspace/useWorkspace.ts:19`             | const [queueMenuOpen, setQueueMenuOpen] = useState<any>(null);                                                                                                                                           |
| `src/features/workspace/useWorkspace.ts:68`             | const wsFreeMatch = freeTools.find((f: any) => f.en === wsTool \|\| wsShortToFull[wsTool] === f.en); // active free tool, legacy short names included                                                    |
| `src/features/workspace/useWorkspace.ts:85`             | const container: any = (docScrollRef as any)?.current;                                                                                                                                                   |
| `src/features/workspace/useWorkspace.ts:87`             | const el = container.querySelector(`[data-doc-page="${clamped - 1}"]`) as any;                                                                                                                           |
| `src/features/workspace/useWorkspace.ts:163`            | } catch (e: any) {                                                                                                                                                                                       |
| `src/features/workspace/useWorkspace.ts:179`            | const cw = (containerRef.current as any)?.clientWidth \|\| ww;                                                                                                                                           |
| `src/features/workspace/useWorkspace.ts:183`            | const ro = (window as any).ResizeObserver ? new (window as any).ResizeObserver(update) : null;                                                                                                           |
| `src/features/workspace/useWorkspace.ts:197`            | const loadFileForEdit = (f: any) => {                                                                                                                                                                    |
| `src/features/workspace/useWorkspace.ts:224`            | loadFileForEdit: (f: any) => {                                                                                                                                                                           |
| `src/features/workspace/workspaceTypes.ts:3`            | loadFileForEdit: (f: any) => void;                                                                                                                                                                       |
| `src/features/workspace/workspaceTypes.ts:11`           | initialFile?: any;                                                                                                                                                                                       |

## 9. أخطاء ومشاكل لاحظتها الآن (لم أصلح شيئًا منها)

1. `npm run format:check` أحمر قبل أي تعديل: 71 ملفًا مخالفًا. سُجّلت الملفات السبعون القديمة صراحةً في `.prettierignore` (كل سطر يُحذف عند تنسيق ملفه) فبقيت الخطوة حاجزة وتفشل لأي ملف جديد أو معدَّل غير منسّق، ولا تفشل بسبب هذا الدَّين؛ ويبقى تنظيف الملفات نفسها مهمة تنسيق مخصّصة.
2. `tests/pdf-merge.test.mjs:6` يستورد `../src/core/engines/registry.ts` مباشرة، وهذا يحتاج Node 22.18+ (تجريد الأنواع الافتراضي). CI على `node-version: 22` سيجلب آخر 22.x فلن يفشل، لكن أي تثبيت على 22 أقدم سيفشل. البديل إن أردت: تحويل الاختبار إلى `registry.mjs` أو تصريح `22.18` صراحة. لم أغيّر شيئًا.
3. `src/features/auth/OnboardingModal.tsx` (198 سطرًا، 13 `useState`) لا يُستورد من أي ملف آخر — ملف ميت. لن أحذفه إلا بأمرك.
4. تكرار شبه حرفي لواجهة أدوات PRO داخل `src/features/workspace/Workspace.tsx:81` و`src/features/workspace/WorkspaceChatPanel.tsx:37`؛ المهمة 5 مكانها.
5. `alert()` مستخدم في `src/features/workspace/Workspace.tsx:81` و`src/features/workspace/WorkspaceChatPanel.tsx:37` و`src/features/home/mergeTool.ts:44` — سلوك متصفح خام، ليس جزءًا من إعادة الهيكلة.
6. نص سياسة الخصوصية/الحقوق مكتوب داخل مكوّن: `src/features/workspace/WorkspaceDocumentPanel.tsx` (الملف 278 سطرًا، والقسم القانوني يبدأ حول السطر 228). سأتركه؛ مكانه ملف بيانات عند التنظيف.
7. حزم البناء الكبيرة: `index` 0.8 MB و`Workspace` 0.5 MB، وتحذير «chunks larger than 500 kB». لن أضيف `manualChunks` الآن.
8. `npm ci` يحذّر من سكربتات تثبيت غير معتمدة (esbuild) في npm 11؛ البناء يعمل، لكن اعتماد CI على هذا السلوك يستحق مراجعة عند أول تشغيل أخضر.
