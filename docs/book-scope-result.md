# ผลการแก้โค้ด: บทบาท 5 บทบาทตามเล่ม + PROJECT_SCOPE=book (TASK-313)

วันที่ทำ: 10–11 ธ.ค. 2569 · branch: `devtee` · **ยังไม่ push** · ไฟล์นี้ไม่ commit

## สิ่งที่ต้องรู้ก่อน

1. **เครื่องนี้ไม่มี `.env.local` และไม่มี `DATABASE_URL`/`DIRECT_URL`** จึงทำ 2 อย่างไม่ได้:
   - `npx prisma migrate status` ตอบ `Error: Connection url is empty` (ใช้ Prisma 7.10 ของโปรเจกต์) **ยังไม่ apply migration**
   - เทสต์ที่ต่อฐานข้อมูลจริงหรือ Supabase รันไม่ผ่านตั้งแต่ก่อนแก้ ตรวจด้วย baseline จาก commit เดิม (หัวข้อ "ผล test")
2. ตอนเริ่ม เครื่องนี้ไม่มี `node_modules` ผมรัน `npm ci` จาก lockfile (ไม่แก้ `package.json` หรือ `package-lock.json`)
3. ก่อนใช้บทบาท SUPERVISOR/CEO จริงต้อง apply migration ก่อน เพราะ `user_roles.role_id` อ้างถึงตาราง `roles` ถ้ายังไม่ apply การสร้างผู้ใช้บทบาทใหม่จะล้มด้วย FK

## รายการ commit (บน devtee หลัง `cb06e44`)

| commit | หัวข้อ |
| --- | --- |
| `1d420d0` | docs: บันทึก Specs (`docs/specs/2026-12-10-book-scope-roles.md`), Plan, AGENTS.md ข้อ 5 → `Main`, `Dev`, `devtee` |
| `52fdb4d` | feat(db): migration เพิ่ม role SUPERVISOR, CEO (ยังไม่ apply) |
| `eecdf94` | feat(users): เพิ่มบทบาทในระบบผู้ใช้ + `src/config/roles.ts` + SUPERVISOR เข้าเขตได้ |
| `7d09561` | feat(permissions): สิทธิ์ใบเสนอราคา/คำสั่งซื้อ (ข้อ 2–3) |
| `934ab72` | feat(scope): ทีม = เขตขาย (ข้อ 4) + สิทธิ์ลูกค้าของ SUPERVISOR = SALES เมื่อไม่ตั้งโหมด |
| `326cae8` | feat(dashboard): แดชบอร์ด SUPERVISOR (ทีม) และ CEO (ทั้งบริษัท) (ข้อ 5) |
| `5d331ae` | fix(validation): แก้ validator ผู้ใช้ให้ไม่ import runtime (แก้สิ่งที่ `eecdf94` ทำให้ `test-api-contracts` พัง) |
| `242d942` | feat(scope): โหมด `PROJECT_SCOPE=book` (ข้อ 6) |
| `1e0087c` | refactor(roles): ย้ายตารางสิทธิ์เอกสารและ `COST_ROLES` ไป `src/config/roles.ts` (สิทธิ์ไม่เปลี่ยน) |
| `54ecdbc` | test: supervisor, ceo, book scope |
| `165adf8` | docs: สถานะ TASK-313 ใน `tasks/ACTIVE.md` |

## ไฟล์ที่แก้ (แยกตามข้อ)

**เอกสาร:** `AGENTS.md`, `docs/specs/2026-09-23-1550-project-specs.md`, `docs/specs/2026-12-10-book-scope-roles.md` (ใหม่), `docs/plans/2026-09-23-1635-project-plan.md`, `tasks/ACTIVE.md`

**Migration:** `prisma/migrations/20261210_supervisor_ceo_roles/migration.sql` (ใหม่): `INSERT INTO roles ... ON CONFLICT DO NOTHING` ไม่แก้ `schema.prisma`

**ข้อ 1 บทบาท:** `src/config/roles.ts` (ใหม่), `src/types/api/users.ts`, `src/server/validation/users.ts`, `src/app/users/user-ui.ts`, `src/app/users/create/page.tsx`, `src/app/users/[employeeCode]/page.tsx`, `src/app/api/users/route.ts`, `src/app/api/users/[id]/route.ts`, `src/server/users/territory.ts`, `src/server/records/territory-sales.ts`, `src/server/records/service.ts`

**ข้อ 2–3 สิทธิ์เอกสาร:** `src/server/quotes/service.ts`, `src/server/operations/service.ts`, `src/app/quotes/[id]/page.tsx`, `src/app/quotes/create/page.tsx`, `src/app/orders/[id]/page.tsx`, `src/app/orders/create/page.tsx`, `src/components/layout/sales-document-secondary-sidebar.tsx`, `src/config/access.ts`

**ข้อ 4 ทีม:** `src/server/access/scope.ts`, `src/server/customers/service.ts`, `src/server/customers/handler.ts`, `src/server/customers/requests.ts`, `src/server/follow-ups/service.ts`, `src/app/customers/create/layout.tsx`, `src/app/customers/dashboard/create/layout.tsx`, `src/app/customers/requests/layout.tsx`, `src/app/customers/dashboard/[id]/page.tsx`, `src/components/layout/customer-secondary-sidebar.tsx`

**ข้อ 5 แดชบอร์ด:** `src/server/dashboard/service.ts`, `src/types/api/reports.ts`, `src/components/dashboard/role-dashboard.tsx`

**ข้อ 6 โหมด book:** `src/config/project-scope.ts` (ใหม่), `src/proxy.ts`, `next.config.ts`, `.env.example`, `src/config/access.ts`, `src/server/dashboard/sections.ts`, `src/server/dashboard/service.ts`, `src/components/dashboard/admin-dashboard.tsx`, `src/components/dashboard/dashboard-ui.tsx`, `src/components/layout/admin-shell.tsx`, `src/components/layout/report-secondary-sidebar.tsx`, `src/components/layout/purchasing-secondary-sidebar.tsx`

**Test:** `scripts/test-supervisor-role.mjs`, `scripts/test-ceo-role.mjs`, `scripts/test-book-scope.mjs` (ใหม่); แก้ `scripts/test-sales-role.mjs`, `test-manager-role.mjs`, `test-cfo-role.mjs`, `test-route-pages.mjs`, `test-resource-api.mjs`

**ไม่ได้แตะ:** การคำนวณราคา (`writeLines`, `applyQuotePromotion`, `applyOrderPromotion`, `bill_discount`), ชื่อสถานะเอกสาร, `prisma/schema.prisma`, validation ข้อมูลยา

## ผล test

### lint / typecheck / build

| ตรวจ | ไม่ตั้งโหมด | `PROJECT_SCOPE=book` |
| --- | --- | --- |
| `npx eslint .` | ผ่าน (exit 0) | ใช้โค้ดเดียวกัน |
| `npx next typegen` + `npx tsc --noEmit` | ผ่าน | ใช้โค้ดเดียวกัน |
| `npx next build` | ผ่าน | ผ่าน |

### เทสต์ทั้งหมดใน `scripts/test-*.mjs` (44 ชุด)

| รอบ | ผ่าน | ไม่ผ่าน |
| --- | --- | --- |
| baseline: commit `1a90c43` (ก่อนแก้) รันใน worktree แยก | 18 | 23 |
| หลังแก้ ไม่ตั้งโหมด | **21** | 23 |
| หลังแก้ `PROJECT_SCOPE=book` | **21** | 23 |

- ชุดที่ไม่ผ่านเป็น **23 ชุดเดียวกันทั้ง 3 รอบ** และทุกชุดล้มตอนเชื่อมต่อ ด้วยข้อความ `client password must be a string` (ไม่มี `DATABASE_URL`) หรือ `supabaseUrl is required` (ไม่มี Supabase key) ไม่มีชุดไหนล้มจาก assertion: `test-access`, `test-billing`, `test-customer-documents`, `test-customer-full`, `test-customer-options`, `test-customer-requests`, `test-dashboard-admin`, `test-dashboard`, `test-expenses`, `test-finance`, `test-follow-ups`, `test-linked-operations`, `test-product-full`, `test-product-options`, `test-promotion-documents`, `test-promotions`, `test-purchasing`, `test-quotes`, `test-reports`, `test-stock-counts`, `test-territory-live`, `test-territory-multiple-sales`, `test-user-territory`
- ชุดที่ผ่านเพิ่ม 3 ชุดคือเทสต์ใหม่: `test-supervisor-role`, `test-ceo-role`, `test-book-scope`
- ชุดที่ผ่านทั้ง 2 โหมด: `test-api-contracts`, `test-api-field-names`, `test-book-scope`, `test-ceo-role`, `test-cfo-role`, `test-csv`, `test-manager-role`, `test-page-pagination`, `test-pagination-controls`, `test-pagination`, `test-product-combobox`, `test-product-edit-page`, `test-products-stock-api`, `test-record-flows`, `test-resource-api`, `test-route-pages`, `test-sales-role`, `test-serialized-pg`, `test-session-expiry`, `test-supervisor-role`, `test-territory-fields`
- `test-sales-role`, `test-manager-role`, `test-cfo-role` บังคับโหมดปกติภายในไฟล์ จึงตรวจกฎของโหมดปกติทั้ง 2 รอบ ส่วนโหมด book ตรวจใน `test-book-scope`
- ตรวจแล้วว่าเทสต์ใหม่ล้มได้จริง: ย้อน scope ของ SUPERVISOR กลับเป็นแบบ SALES แล้ว `test-supervisor-role` ล้ม; ปิดการกันใน proxy แล้ว `test-book-scope` ล้ม (คืนโค้ดแล้วทั้งสองกรณี)

## สิ่งที่ยังไม่ได้ทำ

1. **Apply migration** `20261210_supervisor_ceo_roles` ต้องรันบนเครื่องที่มี `DIRECT_URL`: `npx prisma migrate status` ก่อน แล้วค่อย `npx prisma migrate deploy` (รอคำสั่งจากคุณ)
2. **เทสต์ที่ใช้ DB** (24 ชุด เช่น `test-access`, `test-quotes`, `test-dashboard`) รันบนเครื่องนี้ไม่ได้ ต้องรันบนเครื่องที่มี `.env.local` หลัง apply migration
3. **ยังไม่มีเทสต์ DB สำหรับข้อมูลทีมจริง** (เช่น SUPERVISOR เห็นใบของ sale-a1, sale-a2 แต่ไม่เห็นของเขต B, ตัวเลขแดชบอร์ดทีม) เทสต์ใหม่ตรวจ SQL ที่ scope สร้างและตารางสิทธิ์แบบ offline เท่านั้น
4. **ยังไม่ได้เปิดหน้าจริงหลังล็อกอิน** (AGENTS.md ข้อ 18) เพราะไม่มี Supabase key ตรวจได้แค่ระดับ HTTP: build โหมด book แล้ว `next start` ได้ผล `/billing`, `/purchases/create`, `/reports/finance`, `/stock-counts`, `/promotions`, `/customers/dashboard` = 404; `/quotes` = 200; `GET /api/billing`, `POST /api/expenses`, `POST /api/promotions`, `GET /api/customer-follow-ups` = 404 JSON; `GET /api/promotions` และ `GET /api/quotes` = 401 (ผ่าน proxy ไปถึงขั้นตรวจล็อกอิน)
5. ยังไม่ได้ push และยังไม่ได้ทำส่วนที่ 1 ขั้นที่ 5–6 (รอเปลี่ยน default branch เป็น `Main`)

## ข้อที่ทำต่างจากแผน

1. **เพิ่ม `src/config/roles.ts`** เป็นที่เก็บรายชื่อบทบาทกลาง (`isSeller`, `QUOTE_ACTION_ROLES`, `ORDER_ACTION_ROLES`, `COST_ROLES`, `CUSTOMER_REQUESTER_ROLES`, `FOLLOW_UP_WRITER_ROLES`) แทนการไล่เพิ่ม `'SUPERVISOR'` ทีละจุด และเพื่อให้เทสต์ offline ตรวจสิทธิ์ได้
2. **การเช็กว่าห้ามเลือก CFO ในโหมด book อยู่ที่ API ผู้ใช้** (`roleSelectable` ใน `src/config/project-scope.ts`) ไม่ได้อยู่ใน validator ตามแผน เพราะ `test-api-contracts` บังคับว่า validator ห้าม import โค้ด runtime
3. **หน้าเปลี่ยนบทบาท** ในโหมด book ยังแสดงบทบาทปัจจุบันของผู้ใช้ CFO เดิมให้เห็น แต่ถ้ากดบันทึกเป็น CFO จะได้ 400
4. **layout ลูกค้า 3 หน้าและ customer sidebar** เปลี่ยนจากรายชื่อ role ที่เขียนซ้ำ เป็นเรียก `canSeePage` (ผลเหมือนเดิมเมื่อไม่ตั้งโหมด) จึงต้องแก้ข้อความที่ `test-route-pages` ตรวจ 3 จุด
5. **admin-shell** ในโหมด book แสดง not-found โดยไม่มีเมนูรองของโมดูลที่ซ่อน (proxy rewrite แล้ว URL ในเบราว์เซอร์ยังเป็น `/billing`)
6. **AdminDashboard** (ของ ADMIN) ในโหมด book ซ่อนหมวดการเงินทั้งหมด การ์ดหรือตารางที่ลิงก์ไปส่วนที่ซ่อน และการ์ดใบสั่งซื้อ 2 ใบที่ไม่มีลิงก์; การ์ด "ของแถมที่ให้" ยังแสดงแต่ไม่มีลิงก์ไป `/promotions`
7. **แดชบอร์ด SUPERVISOR** ได้ทั้งงานส่วนตัวแบบ SALES (นับในขอบเขตทีม) และการ์ด "ยอดตามคนขาย/ตามเขต" ที่กรองเฉพาะเขตตัวเอง; CEO ได้หัวข้อ "ภาพรวมบริษัท" (เพิ่มฟิลด์ `company` ใน type `Dashboard`)
8. **การ์ดงาน "คำขอเพิ่มลูกค้าถูกส่งกลับ"** ในบล็อกแบบ MANAGER แสดงเฉพาะ MANAGER (CEO ไม่ได้ส่งคำขอ)
9. **เทสต์ role เดิม** (sales/manager/cfo) ตรึงให้รันในโหมดปกติ เพราะเป็นกฎของโหมดปกติ; โหมด book ตรวจใน `test-book-scope.mjs` สำหรับทุกบทบาท
10. **`/api/reports/inventory/counts`** ถูกซ่อนด้วย (หน้า `/reports/inventory/counts` อยู่ในแผน แต่ API ไม่ได้ระบุ)
11. ตอนตรวจ ผม build โหมด book แล้วจึง build โหมดปกติทับอีกรอบ ให้ `.next` ปัจจุบันเป็นโหมดปกติ

---

# รอบที่ 2 (11 ธ.ค. 2569)

## 1. จัด branch (ส่วนที่ 1 ขั้น 5–6)

| ขั้น | ผล |
| --- | --- |
| default branch (GitHub REST API `repos/TaveechaiS/ZUUGROUP-Backoffice`) | `"default_branch": "Main"`; `git ls-remote --symref origin HEAD` = `refs/heads/Main` |
| `rev-list --count origin/Main..<b>` | `AI` = 0, `Dev` = 0 (ตามหลัง 44), `ai` = 0 (ตามหลัง 43 ดูข้อแก้ไขด้านล่าง) |
| `git push origin origin/Main:refs/heads/Dev` (ได้รับอนุญาต) | `2823b0a..1a90c43` fast-forward ไม่มี `--force` |
| `git push origin --delete AI` (ได้รับอนุญาต) | ลบแล้ว |
| `git push origin --delete ai` (ได้รับอนุญาต) | ลบแล้ว |
| `git branch -d AI` (local) | ลบแล้ว (was 1a90c43) |

**ข้อแก้ไขจากรอบที่ 1:** รอบที่ 1 รายงานว่า `origin/ai` ชี้ 1a90c43 ซึ่งไม่ถูกต้อง Windows ไม่แยกตัวพิมพ์เล็ก/ใหญ่ในชื่อไฟล์ ref ของ `origin/AI` (ไฟล์ loose) จึงบัง `origin/ai` (ใน packed-refs) ทำให้คำสั่งตรวจอ่านค่าของ `AI` แทน หลังลบ `AI` แล้ว `git ls-remote` แสดง `ai` จริงอยู่ที่ `42a8690 docs: record approvals and add project handoff` ตรวจซ้ำก่อนลบ: commit ที่ Main ไม่มี = 0 และ 42a8690 เป็นบรรพบุรุษของ Main จึงไม่มีงานหาย

`git branch -a` สุดท้าย:

```text
  Dev
  Main
* devtee
  remotes/origin/Dev
  remotes/origin/HEAD -> origin/Main
  remotes/origin/Main
  remotes/origin/devtee
```

หมายเหตุ: local `Dev` ยังอยู่ที่ 2823b0a (ตามหลัง `origin/Dev` 44) ไม่ได้อัปเดตเพราะไม่อยู่ในคำสั่ง

## 2. push devtee

- `git push origin devtee` (ได้รับอนุญาต): `cb06e44..165adf8` fast-forward 11 commit ของ TASK-313; ไม่ merge เข้า `Dev`/`Main`
- ไฟล์ env ใน commit ที่ push มีแค่ `.env.example` (ไม่มีค่าจริง); `.env.local` อยู่ใน `.gitignore`

## 3. Migration — ยังไม่ได้ deploy

1. `npx prisma migrate status` → `Error: Connection url is empty` เพราะ `prisma.config.ts` อ่านเฉพาะ `DIRECT_URL` และ `.env.local` มีแค่ `DATABASE_URL` (ไม่มี `DIRECT_URL`)
2. ลองรัน status อีกครั้งโดยให้ `DIRECT_URL` = `DATABASE_URL` เฉพาะใน env ของคำสั่ง: ค้างเกิน 3 นาทีแล้วหยุดเอง เพราะ `DATABASE_URL` เป็น Supabase transaction pooler (port 6543) ซึ่ง Prisma migrate ใช้ไม่ได้
3. อ่านตาราง `_prisma_migrations` ตรงด้วย `pg` ใน transaction `READ ONLY`:
   - มี 26 แถว ทุกแถว finished ไม่มี rolled back ทุกชื่อมีโฟลเดอร์ใน `prisma/migrations`
   - โฟลเดอร์มี 27 ตัว **ค้างเฉพาะ `20261210_supervisor_ceo_roles`**
   - checksum: 20 ตัวต่างจากไฟล์ใน working tree แต่ทุกตัวตรงหลังแปลง CRLF→LF (git บน Windows checkout เป็น CRLF) ไม่ใช่การแก้ migration; Prisma เทียบ checksum โดยไม่สนใจ line ending
   - ตาราง `roles` ปัจจุบัน: `ACCOUNTING_CFO`, `ADMIN`, `MANAGER`, `SALES` (ยังไม่มี `SUPERVISOR`, `CEO`)
   - หมายเหตุใน TASK-305 ที่ว่า "_prisma_migrations ไม่ได้บันทึก migration หลัง 20261003" ล้าสมัยแล้ว ปัจจุบันบันทึกครบ
4. **ยังไม่รัน `npx prisma migrate deploy`** เจ้าของเลือกเติม `DIRECT_URL` (Session pooler 5432 หรือ Direct connection) ใน `.env.local` เอง ตอนเขียนไฟล์นี้ยังไม่มี เมื่อเติมแล้ว: รัน `npx prisma migrate status` ซ้ำ ถ้ายังค้างตัวเดียวจึงขออนุญาต deploy

## 4. เทสต์ที่ใช้ DB

รันกับฐานข้อมูลจริง (ตาม `DATABASE_URL` ใน `.env.local`) ทีละชุด ไม่ขนาน คำสั่ง `node --no-warnings --loader ./scripts/ts-test-loader.mjs scripts/test-<ชื่อ>.mjs`; โหมด book ตั้ง `PROJECT_SCOPE=book`

- **ข้าม `test-linked-operations`** ตามที่เจ้าของสั่ง (ชุดเดียวที่สร้างข้อมูลจริงแล้ว commit ก่อนลบใน finally) จึงรัน 22 ชุด
- ข้อมูลทดสอบ: 22 ชุดเขียนใน transaction แล้ว rollback; `test-customer-full`, `test-product-full` อัปโหลดไฟล์ทดสอบเข้า Supabase Storage แล้วลบ (log ทั้ง 4 รอบ: "2 test objects removed" / "temporary files removed, counts preserved")
- ครั้งแรกผมรันโดยไม่ใส่ `--loader` ทุกชุดล้มที่ import (`Cannot find module src/generated/prisma/enums`) ก่อนต่อ DB จึงไม่มีอะไรถูกเขียน แล้วรันใหม่ด้วย loader; ผลด้านล่างเป็นรอบที่ใช้ loader

| โหมด | ผ่าน | ไม่ผ่าน |
| --- | --- | --- |
| ไม่ตั้งโหมด | **22/22** | 0 |
| `PROJECT_SCOPE=book` | 20/22 | `test-dashboard`, `test-customer-full` |

ชุดที่รัน: `test-access`, `test-billing`, `test-customer-documents`, `test-customer-full`, `test-customer-options`, `test-customer-requests`, `test-dashboard-admin`, `test-dashboard`, `test-expenses`, `test-finance`, `test-follow-ups`, `test-product-full`, `test-product-options`, `test-promotion-documents`, `test-promotions`, `test-purchasing`, `test-quotes`, `test-reports`, `test-stock-counts`, `test-territory-live`, `test-territory-multiple-sales`, `test-user-territory`

### วิเคราะห์ 2 ชุดที่ล้มในโหมด book (ล้มจาก assertion)

ทั้งสองชุด**มาจากโค้ด TASK-313** ไม่ใช่ของเดิม: baseline `1a90c43` ไม่มี `PROJECT_SCOPE` (ค่า env ไม่มีผล) และในโหมดปกติทั้งสองชุดผ่าน ระบบทำงานตาม Specs (`docs/specs/2026-12-10-book-scope-roles.md`) แต่ assertion ในเทสต์เขียนตามกฎของโหมดเต็ม

1. **`test-dashboard`** — test "sections follow role rules" (`scripts/test-dashboard.mjs:93`) คาด `dashboardSections('ADMIN')` = `{finance, purchases, inventory, customerRequests}` เป็น true ทั้งหมด แต่โหมด book ได้ `finance/purchases/customerRequests = false` เพราะ `src/server/dashboard/sections.ts` ใช้ `canSeePage` ที่ซ่อน `/reports/finance`, `/purchases`, `/customers/requests` ตาม Specs; transaction rollback ตามปกติ
2. **`test-customer-full`** — test "Roles: Sales reads, may start requests (TASK-288) but cannot commit" (`scripts/test-customer-full.mjs:531`) คาด SALES เริ่มคำขอได้ (200) แต่ได้ 403 `ไม่มีสิทธิ์จัดการข้อมูลลูกค้า` เพราะ `src/server/customers/handler.ts:79-82` ปิด requester เมื่อ `isBookScope()` ตาม Specs ข้อ "ลูกค้า: สร้าง แก้ ลบได้เฉพาะ ADMIN"; test สุดท้าย "Tables keep RLS and no client grants" จึงไม่ได้รันในโหมด book; Storage ลบไฟล์ทดสอบครบ

### วิธีแก้ที่เสนอ (ยังไม่ได้แก้)

1. ตรึง `test-dashboard.mjs` และ `test-customer-full.mjs` ให้รันโหมดปกติ ด้วย `delete process.env.PROJECT_SCOPE;` บนสุดของไฟล์ แบบเดียวกับ `test-sales-role`/`test-manager-role`/`test-cfo-role` (ข้อ 9 ในรอบที่ 1)
2. ส่วนแดชบอร์ด `test-book-scope.mjs` บรรทัด 205–208 ตรวจ `dashboardSections` ในโหมด book อยู่แล้ว ไม่ต้องเพิ่ม
3. ส่วนลูกค้า **ยังไม่มีเทสต์โหมด book** สำหรับ `customerHandler` ควรเพิ่มใน `test-book-scope.mjs` (offline) ว่า SALES/MANAGER/SUPERVISOR เรียก `begin`/`upload`/`cancel` ได้ 403 และ ADMIN ยังผ่าน
4. ทางเลือก: ทำ assertion สองชุดตามโหมดแทนการตรึง จะตรวจโหมด book กับ DB จริงได้ แต่เทสต์ซับซ้อนขึ้น ผมแนะนำข้อ 1+3

## สิ่งที่ยังค้าง (หลังรอบที่ 2)

1. เติม `DIRECT_URL` ใน `.env.local` → `migrate status` → ขออนุญาต `migrate deploy` (`20261210_supervisor_ceo_roles`)
2. แก้เทสต์ตามข้อเสนอด้านบน (รอเจ้าของอนุมัติ)
3. `test-linked-operations` ยังไม่ได้รัน (ข้ามตามคำสั่ง)
4. ยังไม่มีเทสต์ DB สำหรับข้อมูลทีม SUPERVISOR และยังไม่ได้เปิดหน้าจริงหลังล็อกอิน (เหมือนรอบที่ 1) ควรทำหลัง apply migration เพราะต้องสร้างผู้ใช้ SUPERVISOR/CEO ได้ก่อน
5. local `Dev` ตามหลัง `origin/Dev` 44 commit (ไม่กระทบ remote)

## ⚠️ ต้องทดสอบโดยคุณ

1. **branch บน GitHub:** เปิดหน้า Branches ของ repo ต้องเห็นเพียง `Main` (default), `Dev`, `devtee`; `Dev` และ `Main` ชี้ commit `1a90c43`; `devtee` ชี้ `165adf8`
2. **migration (หลังเติม DIRECT_URL และ deploy):** รัน `npx prisma migrate status` ต้องได้ "Database schema is up to date!"; ตาราง `roles` ต้องมี `SUPERVISOR`, `CEO` เพิ่ม
3. **เทสต์ซ้ำ:** `node --no-warnings --loader ./scripts/ts-test-loader.mjs scripts/test-dashboard.mjs` ต้องผ่าน (ไม่ตั้ง `PROJECT_SCOPE`); ตั้ง `PROJECT_SCOPE=book` ตอนนี้จะล้มที่ "sections follow role rules" ตามที่วิเคราะห์ไว้

---

# รอบที่ 3 (11 ธ.ค. 2569)

## Commit (บน devtee ยังไม่ push; devtee นำหน้า origin/devtee 3 commit)

| commit | หัวข้อ |
| --- | --- |
| `54720b4` | test: ตรึง test-dashboard/test-customer-full เป็นโหมดปกติ + เพิ่มเทสต์โหมด book (คำขอลูกค้า, แดชบอร์ด) |
| `9756bde` | chore(migrations): `.gitattributes` ให้ migration เป็น LF + AGENTS.md ข้อ 19 ห้าม migrate dev/reset |
| `743dcaf` | docs: สถานะ TASK-313 รอบที่ 3 ใน `tasks/ACTIVE.md` |

ไม่ได้แก้โค้ดใน `src/`

## 1. เทสต์

**ตรึงโหมดปกติ:** `scripts/test-dashboard.mjs`, `scripts/test-customer-full.mjs` เพิ่ม `delete process.env.PROJECT_SCOPE;` ต่อจาก `dotenv.config(...)` (ไว้หลัง dotenv เพื่อไม่ให้ `.env.local` เปิดโหมด book กลับมา)

**เพิ่มใน `scripts/test-book-scope.mjs`** (ยัง offline ไม่ต่อ DB หรือเครือข่าย):

- ก) **คำขอเพิ่มลูกค้า:** เรียก `customerHandler(..., 'begin')` จริง (stub เฉพาะ service ลูกค้าและผู้ใช้ที่ล็อกอิน) → โหมด book: SALES, SUPERVISOR, MANAGER ได้ **403** `ไม่มีสิทธิ์จัดการข้อมูลลูกค้า` และไม่ถึง service; ADMIN ได้ 201. โหมดปกติ: ทั้ง 3 บทบาทได้ 201 (ยืนยันว่า 403 มาจากโหมด book)
- ข) **แดชบอร์ด ทุกบทบาท (6 บทบาท):** รัน `dashboardData` และ `adminDashboard` จริงกับ transaction จำลอง (ทุก query ได้ 1 แถว, กิจกรรมล่าสุดได้ 1 แถวต่อโมดูลที่ SQL ดึง) แล้ว render component จริง (`AdminDashboard` สำหรับ ADMIN, `RoleDashboard` สำหรับบทบาทอื่น) ด้วย `react-dom/server` โดยให้ effect โหลดข้อมูลทำงานและเปิดทุกหมวดของ Admin แล้วตรวจทุก `href`. โหมด book ตรวจว่า:
  - `finance` = null, `dashboardSections` ไม่มี finance/purchases/customerRequests (เดิมมีอยู่แล้ว)
  - task และกิจกรรมล่าสุดไม่ชี้ไปโมดูลที่ซ่อน
  - HTML ที่ render ไม่มีลิงก์ไปหน้าที่ซ่อนเลย (ADMIN มี 32 ลิงก์, บทบาทอื่น 5–11 ลิงก์)
  - ADMIN ไม่โหลดหมวด finance (โหลดเฉพาะ sales, stock, customers, products, system)
  - โหมดปกติ: ทุกบทบาทมีลิงก์ไปหน้าที่ book ซ่อนอย่างน้อย 1 ลิงก์ (ยืนยันว่าเทสต์จับได้จริง)
- **ตรวจว่าเทสต์ล้มได้จริง:** แก้โค้ดชั่วคราวทีละจุดแล้วรัน `test-book-scope` (คืนด้วย `git checkout` ทุกครั้ง, `git status src` สะอาด) ล้มครบทั้ง 5 กรณี: (1) `StatCard` ไม่เช็ก scope (2) Admin แสดงหมวดการเงิน (3) ตัด filter task ใน `service.ts` (4) handler ลูกค้าไม่เช็ก `isBookScope()` (5) `dashboardSections.finance` ไม่ดู scope
- ระหว่างเขียนเจอปัญหาในตัวเทสต์เอง: component ที่ cache ไว้ยึด `Get` stub ของบทบาทแรก ทำให้ MANAGER/CEO/CFO ถูก render ด้วยข้อมูลของ SALES แก้แล้ว (ตรวจจากรายการลิงก์ที่ต่างกันตามบทบาท)
- `eslint` และ `prettier` ผ่านกับ 3 ไฟล์ที่แก้

### ผลเทสต์ DB 22 ชุด (ข้าม `test-linked-operations` เหมือนรอบที่ 2)

รันทีละชุดด้วย `node --no-warnings --loader ./scripts/ts-test-loader.mjs scripts/test-<ชื่อ>.mjs` กับ `DATABASE_URL` ใน `.env.local`; โหมดปกติรันแบบ `env -u PROJECT_SCOPE`, โหมด book ตั้ง `PROJECT_SCOPE=book`

| โหมด | ผ่าน | ไม่ผ่าน |
| --- | --- | --- |
| ไม่ตั้งโหมด | **22/22** | 0 |
| `PROJECT_SCOPE=book` | **22/22** | 0 |

- ทุกชุด rollback transaction; `test-customer-full` ลบไฟล์ทดสอบใน Storage ครบทั้ง 2 รอบ ("2 test objects removed; customers unchanged"), `test-product-full` "temporary files removed, counts preserved"
- `test-book-scope` (offline) ผ่านทั้งไม่ตั้งค่าและตั้ง `PROJECT_SCOPE=book` (เทสต์ตั้ง scope เองภายใน)

## 2. Line ending ของ migration

- เพิ่ม `.gitattributes`: `prisma/migrations/**/*.sql text eol=lf`
- `git add --renormalize prisma/migrations` **ไม่มีอะไรเปลี่ยนใน index** (git เก็บทั้ง 27 ไฟล์เป็น LF อยู่แล้ว); ก่อนแก้ working tree มี CRLF 26 ไฟล์ (เพราะ `core.autocrlf=true`) และ LF 1 ไฟล์ (`20261210_supervisor_ceo_roles`). ลบสำเนาใน working tree แล้ว checkout ใหม่ (ตรวจ `git diff` ก่อนว่าเนื้อหาไม่ต่าง) ตอนนี้ `git ls-files --eol` = `i/lf w/lf` ทั้ง 27 ไฟล์
- AGENTS.md ข้อ 19: ห้าม `prisma migrate dev` / `migrate reset` / `npm run db:migrate` กับฐานข้อมูลนี้ ใช้ `migrate deploy` หลัง `migrate status` เท่านั้น; ไฟล์ migration ต้องเป็น LF และห้ามแก้ migration ที่ apply แล้ว

### ตรวจ checksum (อ่านอย่างเดียว: `pg` ใน `BEGIN TRANSACTION READ ONLY` แล้ว `ROLLBACK`)

**ผลไม่ตรงตามที่คาด: ตรง 20 จาก 26 ไม่ใช่ 26/26**

| กลุ่ม | จำนวน | checksum ใน `_prisma_migrations` ตรงกับ |
| --- | --- | --- |
| apply ก่อน/หลัง 20 ต.ค. จากไฟล์ LF | 20 | ไฟล์ LF ปัจจุบัน ✅ |
| apply วันที่ 2026-10-20 จากไฟล์ CRLF | 6 | ไฟล์เดียวกันแต่เป็น CRLF ❌ (ไม่ตรงกับ LF) |

6 ตัวที่ไม่ตรง: `20261005_product_options`, `20261006_customer_full`, `20261006_customer_options`, `20261006_territory_multiple_sales`, `20261007_customer_status`, `20261007_quotations`

- ทุกตัวมี commit แตะไฟล์เพียง 1 ครั้ง และ checksum ใน DB = sha256 ของ blob ใน commit นั้นแบบ CRLF **เนื้อหา SQL ไม่ได้ถูกแก้หลัง apply ต่างกันแค่ line ending** (มีคน apply จาก checkout บน Windows เมื่อ 20 ต.ค.)
- ทุกแถว finished ไม่มี rolled back; โฟลเดอร์ที่ยังไม่อยู่ใน DB มีตัวเดียว: `20261210_supervisor_ceo_roles`
- ดังนั้นไม่มี working tree แบบไหนที่ตรงครบ 26 ตัวแบบ byte ต่อ byte (LF ตรง 20, CRLF ตรง 6)

**ข้อแก้ไขจากรอบที่ 2:** รอบที่ 2 เขียนว่า "ทุกตัวตรงหลังแปลง CRLF→LF" ซึ่ง **ไม่ถูกต้อง** ความจริงคือแต่ละตัวตรงกับ LF *หรือ* CRLF อย่างใดอย่างหนึ่ง (20 + 6) และข้อความว่า "Prisma เทียบ checksum โดยไม่สนใจ line ending" ยังไม่ได้ยืนยัน

**ยังยืนยันกับ Prisma ไม่ได้:** `npx prisma migrate status` ยังตอบ `Connection url is empty` เพราะใน `.env.local` มี key `DIRECT_URL` แต่**ค่าว่าง** (ยาว 0 ตัวอักษร; ตรวจแค่ความยาว ไม่ได้อ่านค่า). จากความจำ (ยังไม่ได้ตรวจกับ source ของ Prisma 7.10) Prisma ยอมรับ checksum ที่ต่างกันแค่ CRLF/LF และ `migrate deploy` ไม่ตรวจ checksum ของ migration ที่ apply แล้ว ถ้าเป็นอย่างนั้น 6 ตัวนี้ไม่กระทบ `migrate deploy` แต่ต้องยืนยันด้วย `migrate status` ก่อน

ทางเลือก (ยังไม่ได้ทำอะไรกับ DB):

1. **(แนะนำ)** เติมค่า `DIRECT_URL` แล้วรัน `npx prisma migrate status`: ถ้าไม่ขึ้นว่ามี migration "modified after they were applied" และค้างแค่ `20261210_supervisor_ceo_roles` ก็ไม่ต้องทำอะไร
2. ถ้า status แจ้งว่า 6 ตัวนี้ถูกแก้: อัปเดตค่า `checksum` ของ 6 แถวใน `_prisma_migrations` เป็นค่าของไฟล์ LF (เป็นการเขียน DB ต้องได้รับอนุญาตก่อน)

## 3. local Dev

`git fetch origin Dev:Dev` (fast-forward เท่านั้น): `2823b0a..1a90c43` (44 commit) ตอนนี้ `Dev` = `origin/Dev` = `origin/Main` = `1a90c43`, ahead 0 / behind 0

## สิ่งที่ยังค้าง (หลังรอบที่ 3)

1. ค่า `DIRECT_URL` ใน `.env.local` ยังว่าง → เติมค่า → `migrate status` (ดูผลเรื่อง checksum 6 ตัวด้วย) → ขออนุญาต `migrate deploy`
2. `package.json` ยังมี script `db:migrate` = `prisma migrate dev` (ไม่ได้แก้เพราะไม่อยู่ในคำสั่ง; AGENTS.md ข้อ 19 ห้ามใช้แล้ว) ควรพิจารณาลบหรือเปลี่ยนชื่อ
3. ยังไม่ได้ push devtee (3 commit ของรอบนี้)
4. `test-linked-operations` ยังไม่ได้รัน; ยังไม่มีเทสต์ DB ข้อมูลทีม SUPERVISOR และยังไม่ได้เปิดหน้าจริงหลังล็อกอิน (เหมือนเดิม)

## ⚠️ ต้องทดสอบโดยคุณ

1. **เทสต์โหมด book:** `node --no-warnings --loader ./scripts/ts-test-loader.mjs scripts/test-book-scope.mjs` ต้องขึ้น `PASS: ... dashboards of 6 roles link only inside the book; only Admin starts customer requests; ...`
2. **เทสต์ที่ตรึงโหมด:** ตั้ง `PROJECT_SCOPE=book` แล้วรัน `scripts/test-dashboard.mjs` และ `scripts/test-customer-full.mjs` ต้องผ่านเหมือนไม่ตั้งค่า (ไม่ล้มที่ "sections follow role rules" หรือ "Roles: Sales reads..." อีก)
3. **line ending:** `git ls-files --eol prisma/migrations` ต้องขึ้น `i/lf w/lf attr/text eol=lf` ทั้ง 27 บรรทัด; clone ใหม่บน Windows ก็ต้องได้ LF
4. **migration (หลังเติม DIRECT_URL):** `npx prisma migrate status` ต้องบอกว่าค้าง `20261210_supervisor_ceo_roles` ตัวเดียว และไม่มีข้อความ "modified after they were applied" ถ้ามี ให้แจ้งก่อน deploy
5. **branch:** `git branch -vv` ต้องเห็น `Dev 1a90c43 [origin/Dev]`
