# แผนปรับระบบให้ตรงเล่มโครงงาน (บทบาท 5 บทบาท + PROJECT_SCOPE=book)

วันที่สำรวจ: 10 ธ.ค. 2569 · branch: `devtee` · สถานะ: **แผน ยังไม่แก้โค้ด** (ไฟล์นี้ไม่ commit)

---

## ส่วนที่ 1: จัด branch บน GitHub

| ขั้น | ผล |
|---|---|
| 1. `git fetch origin --prune` | สำเร็จ |
| 2. ตรวจงานหาย `rev-list --count origin/Main..origin/<b>` | `AI` = 0, `ai` = 0, `Dev` = 0 → **ไม่มีงานหาย** |
| 3. default branch | **ยังเป็น `AI`** → **หยุดที่ขั้นนี้** |
| 4. PR ที่เปิดค้าง | ไม่มี PR เปิดอยู่เลย (`[]`) |
| 5. push / ลบ remote | **ยังไม่ได้ทำ** รอเปลี่ยน default branch และรอคำยืนยัน |
| 6. ตรวจผลสุดท้าย | ยังไม่ได้ทำ |

รายละเอียด:

- `git branch -a` ตอนเริ่ม:

  ```text
    AI
    Dev
  * Main
    devtee
    remotes/origin/AI
    remotes/origin/Dev
    remotes/origin/HEAD -> origin/AI
    remotes/origin/Main
    remotes/origin/ai
    remotes/origin/devtee
  ```

- `origin/AI` และ `origin/ai` ชี้ commit เดียวกับ `origin/Main` (1a90c43)
- `origin/Dev` อยู่ที่ 2823b0a ตามหลัง Main 44 commit และไม่มี commit ของตัวเอง ดังนั้น `git push origin origin/Main:refs/heads/Dev` จะเป็น fast-forward
- `origin/devtee` มี commit ที่ Main ไม่มี 1 ตัว คือ `cb06e44 Merge branch 'AI' into devtee` เป็น merge commit เปล่า ไม่มีการแก้ไฟล์ (devtee ไม่ได้อยู่ในรายการที่ต้องเช็ก แจ้งไว้ให้ทราบ)
- **เครื่องนี้ไม่มี `gh`** จึงใช้ GitHub API แบบสาธารณะ (อ่านอย่างเดียว ไม่ต้องล็อกอิน) แทน `gh repo view` และ `gh pr list` ได้ผล `default_branch: "AI"` และ PR เปิดอยู่ = `[]`
- repo เป็นของบัญชี `TaveechaiS` ส่วน git user ในเครื่องคือ `WanchaiTeangdee` ตรวจสิทธิ์ admin จากเครื่องนี้ไม่ได้

**สิ่งที่ต้องทำก่อนไปต่อ:** GitHub ไม่ยอมให้ลบ branch ที่เป็น default ดังนั้นต้องเปลี่ยน default เป็น `Main` ก่อน ทำได้ 2 ทาง:

- เจ้าของ repo (หรือผู้มีสิทธิ์ admin) ไปที่ GitHub → Settings → General → Default branch → เลือก `Main` หรือ
- ติดตั้ง GitHub CLI แล้วรัน `gh repo edit --default-branch Main` (ใช้ได้เฉพาะเมื่อบัญชีมีสิทธิ์ admin)

พอเปลี่ยนแล้ว ขั้นที่ 5 จะรัน 3 คำสั่งนี้ (ทุกคำสั่งรอคำยืนยันก่อน):

```bash
git push origin origin/Main:refs/heads/Dev   # fast-forward เท่านั้น ถ้า rejected จะหยุด
git push origin --delete AI
git push origin --delete ai
```

หลังลบ remote แล้ว จะเสนอลบ local branch `AI` ด้วย (ในเครื่องมี local `AI` แต่ไม่มี local `ai`)

---

## ส่วนที่ 2: สำรวจโค้ดและแผน

### A. branch และ git status หลัง merge Main เข้า devtee

- ก่อนสลับ: อยู่ที่ `Main`, working tree สะอาด
- `git switch devtee` → `git merge origin/Main` ได้ผล **Already up to date** (devtee มี Main ครบแล้ว)
- ตอนนี้อยู่ที่ `devtee`, ตรงกับ `origin/devtee`, working tree สะอาด (ก่อนสร้างไฟล์นี้และแก้ `tasks/ACTIVE.md`)
- ยังไม่ได้ push อะไรขึ้นไป

### B. ไฟล์ที่ต้องแก้ แยกตามข้อ

#### ข้อ 1 — เพิ่มบทบาท SUPERVISOR และ CEO

| ไฟล์ | แก้อะไร |
|---|---|
| `src/types/api/users.ts` | `RoleId` เพิ่ม `'SUPERVISOR' \| 'CEO'` |
| `src/server/validation/users.ts` | เพิ่มทั้งสองบทบาทใน `ROLE_IDS`; อนุญาตให้ SUPERVISOR มี `territoryId` (เงื่อนไขบรรทัด 35) |
| `src/app/users/user-ui.ts` | เพิ่ม `['SUPERVISOR','หัวหน้าทีม']`, `['CEO','ประธานเจ้าหน้าที่บริหาร']`; เพิ่มฟังก์ชัน `selectableRoles()` ที่ตัด `ACCOUNTING_CFO` ออกเมื่อเป็นโหมด book |
| `src/app/users/create/page.tsx`, `src/app/users/[employeeCode]/page.tsx` | ใช้ `selectableRoles()`; แสดงช่องเลือกเขตให้ SUPERVISOR ด้วย (บรรทัด 94 / 303) |
| `src/server/users/territory.ts` | ให้ SUPERVISOR เข้าเขตผ่าน `sales_territory_sales` เหมือน SALES (บรรทัด 25, 45) |
| `src/server/records/territory-sales.ts`, `src/server/records/service.ts` (บรรทัด 313) | เช็กบทบาทให้รับ `SUPERVISOR` เป็นสมาชิกเขตได้ |
| migration ใหม่ | insert 2 แถวลงตาราง `roles` (ดูหัวข้อ D) |
| ฝั่ง server ตอนสร้างหรือเปลี่ยนบทบาทผู้ใช้ | ถ้า `PROJECT_SCOPE=book` และส่ง `roleId=ACCOUNTING_CFO` มา → ตอบ 400 (กันการยิง API ตรง) **แต่ผู้ใช้ CFO เดิมยังใช้งานได้ตามปกติ** |

#### ข้อ 2 — สิทธิ์ใบเสนอราคา (`src/server/quotes/service.ts` บรรทัด 126–134)

```ts
create:  ['SALES', 'SUPERVISOR', 'ADMIN'],
edit:    ['SALES', 'SUPERVISOR', 'MANAGER', 'ADMIN'],
approve: ['MANAGER', 'CEO'],
reject:  ['MANAGER', 'CEO'],
return:  ['MANAGER', 'CEO', 'ADMIN'],
cancel:  ['SALES', 'SUPERVISOR', 'MANAGER', 'ADMIN'],
convert: ['SALES', 'SUPERVISOR', 'ADMIN'],
```

- บรรทัด 196 และ 205 (`actor.roleId === 'SALES'`) ให้ใช้กฎ "ทำได้เฉพาะใบที่ตัวเองสร้าง" กับ SUPERVISOR ด้วย ให้ "เหมือน SALES" จริง ๆ (ดูคำถามใน E-3)
- `convert` จะเรียก `createOrder` ใน operations ซึ่งผ่าน `assertCustomerInScope` ข้อนี้ครอบด้วยข้อ 4
- ฝั่ง UI ที่ต้องปรับให้ตรง: `src/app/quotes/[id]/page.tsx` (บรรทัด 154–165 ปุ่มแก้ อนุมัติ ยกเลิก แปลง), `src/app/quotes/create/page.tsx:54`, `src/config/access.ts` (`/quotes/create`), `src/components/layout/sales-document-secondary-sidebar.tsx:19`

#### ข้อ 3 — สิทธิ์คำสั่งซื้อ (`src/server/operations/service.ts` บรรทัด 1055–1062)

```ts
create:   ['SALES', 'SUPERVISOR', 'ADMIN'],
edit:     ['SALES', 'SUPERVISOR', 'MANAGER', 'ADMIN'],
approve:  ['MANAGER'],          // ไม่เปลี่ยน
return:   ['MANAGER', 'ADMIN'], // ไม่เปลี่ยน
complete: ['ADMIN'],            // ไม่เปลี่ยน
cancel:   ['SALES', 'SUPERVISOR', 'MANAGER', 'ADMIN'],
```

- บรรทัด 1098 และ 1118 ให้ใช้กฎของ SALES กับ SUPERVISOR ด้วย
- UI: `src/app/orders/create/page.tsx:51`, `src/app/orders/[id]/page.tsx:135`, `src/config/access.ts` (`/orders/create`)

#### ข้อ 4 — SUPERVISOR เห็นข้อมูลของทีม

แก้ไฟล์เดียวเป็นหลัก คือ `src/server/access/scope.ts`: ให้ `customerScope`, `assertCustomerInScope` ใช้กับ `['SALES','SUPERVISOR']` ส่วน `salesFilters` และ `salesFilterOptions` ให้ SUPERVISOR กรองตามคนขายได้ แต่จำกัดรายชื่อให้เหลือเฉพาะคนในเขตตัวเอง (รายละเอียดในหัวข้อ C)

ไฟล์ที่ใช้ scope นี้อยู่แล้ว ได้ผลตามโดยไม่ต้องแก้: รายการใบเสนอราคา คำสั่งซื้อ รายงานยอดขาย (`src/server/reports/sales.ts:141`) และตัวเลือกลูกค้าในฟอร์ม (`operations/service.ts:502`)

ไฟล์ที่ต้องเพิ่ม SUPERVISOR: `src/server/customers/service.ts:131` (ตัวเลือกเขตในหน้าลูกค้า), `src/server/customers/handler.ts:77`, `src/config/access.ts` (หน้า customers/create และอื่น ๆ ที่ SALES เข้าได้)

#### ข้อ 5 — แดชบอร์ดและรายงาน

| ไฟล์ | แก้อะไร |
|---|---|
| `src/server/dashboard/service.ts` | เพิ่ม `supervisor = roleId==='SUPERVISOR'`: ตัวเลข "ของฉัน" ใช้ `customerScope` (ทั้งเขต) แทน `created_by_id`; เปิดบล็อก `team` (ยอดตามคนขาย) โดยกรองเฉพาะคนในเขต และไม่ต้องแสดงยอดแยกตามเขตเพราะมีเขตเดียว. CEO: ใช้บล็อกภาพรวมแบบ MANAGER (ไม่จำกัด scope, มี `team` ทั้งบริษัท และงานรออนุมัติใบเสนอราคา) |
| `src/server/dashboard/sections.ts` | `finance`/`purchases`/`customerRequests` ต้องดูโหมด book ด้วย (ซ่อนเมื่อเป็น book) |
| `src/config/access.ts` | `/reports/finance` เพิ่ม `CEO` (ถ้าไม่ได้ซ่อนด้วย book) |
| `src/app/page.tsx` + `src/app/api/dashboard/admin/route.ts` | **ทางเลือก:** ให้ CEO เห็น `AdminDashboard` (ภาพรวม 6 หมวดที่มีอยู่แล้ว) แบบอ่านอย่างเดียว ดูคำถาม E-4 |
| `src/server/reports/sales.ts` | ไม่ต้องแก้ เพราะได้ผลจาก scope.ts (SUPERVISOR = เขตตัวเอง, CEO = ทั้งบริษัท) |
| `src/server/reports/finance.ts:83` | เพิ่ม CEO ใน `allowRead` (ถ้าไม่ซ่อนด้วย book) |

#### ข้อ 6 — PROJECT_SCOPE=book

ไฟล์ใหม่ `src/config/project-scope.ts`:

```ts
export const BOOK_HIDDEN_PAGES = [
  '/billing', '/purchases', '/expenses', '/promotions',
  '/stock-counts', '/reports/inventory/counts',
  '/customers/requests', '/customers/dashboard',   // คำขอเพิ่มลูกค้า + ติดตามลูกค้า
  '/reports/finance',                               // ดู E-6
];
export const BOOK_HIDDEN_APIS = [
  '/api/billing', '/api/purchases', '/api/expenses', '/api/promotions',
  '/api/stock-counts', '/api/customer-requests', '/api/customer-follow-ups',
  '/api/reports/finance',
];
export const isBookScope = () => process.env.PROJECT_SCOPE === 'book';
export function hiddenByScope(path: string): boolean { /* prefix match */ }
```

| ไฟล์ | แก้อะไร |
|---|---|
| `next.config.ts` | `env: { PROJECT_SCOPE: process.env.PROJECT_SCOPE ?? '' }` เพื่อให้ client component (sidebar เป็น `'use client'`) อ่านค่าได้ (ค่าจะถูกฝังตอน build) |
| `src/config/access.ts` | `canSeePage()` คืน `false` ถ้า `hiddenByScope(href)` ได้ผลกับเมนูหลัก เมนูรอง และ `requirePage()` ทันที |
| `src/proxy.ts` | ถ้า `hiddenByScope(pathname)`: path ที่เป็น API ตอบ 404 JSON, path ที่เป็นหน้าเว็บ rewrite ไป not-found **ต้องเช็กก่อนบล็อก Cache-Control ของ GET API** (บรรทัด 10–36 ที่ return ก่อน) เป็นด่านเดียวที่กันทั้ง route และ API |
| `src/config/navigation.ts` | ไม่ต้องแก้ข้อมูล (sidebar กรองผ่าน `canSeePage` อยู่แล้ว) แต่ต้องตรวจเมนู `/purchases` ที่ sidebar ใช้ `/expenses` แทน (`sidebar.tsx:59–63`) ให้หายทั้งคู่ |
| `src/components/layout/purchasing-secondary-sidebar.tsx`, `stock-secondary-sidebar.tsx`, `customer-secondary-sidebar.tsx` (บรรทัด 29–33 มี role list เขียนตรง) | ให้เรียก `canSeePage` ทุกจุด |
| `src/server/dashboard/service.ts` + `admin.ts` | ซ่อนการ์ดและงานที่ชี้ไปหน้าที่ถูกซ่อน (follow-ups, คำขอเพิ่มลูกค้า, ใบแจ้งหนี้เกินกำหนด, จัดซื้อ) |
| ฟอร์มใบเสนอราคา/คำสั่งซื้อ + `quotes/service.ts`, `operations/service.ts` | ซ่อนตัวเลือกโปรโมชัน และ server ไม่รับ `promotionId` ในโหมด book **(มีปัญหากับส่วนลดท้ายบิล ดู E-1)** |
| ข้อมูลยา | ดู E-2 ยังไม่เสนอให้แก้จนกว่าจะตัดสินใจ |
| `.env.example` | เพิ่ม `PROJECT_SCOPE=` พร้อมคำอธิบาย |

ถ้าไม่ได้ตั้งค่า `PROJECT_SCOPE` → `isBookScope()` เป็น `false` ทุกเงื่อนไขข้างบนจะไม่มีผล ระบบทำงานเหมือนเดิม

### C. ข้อ 4: ตอนนี้ "ทีม" อยู่ในโค้ดแบบไหน

ในโค้ดมี 3 อย่างที่คล้าย "ทีม":

1. **`users.team`** เป็นข้อความอิสระ (TEXT) กรอกตอนสร้างผู้ใช้ **ไม่มีที่ไหนใช้คุมสิทธิ์เลย** ใช้แค่แสดงและเรียงในหน้าผู้ใช้ → ไม่ควรใช้ เพราะพิมพ์ผิดได้และไม่มี foreign key
2. **`sales_territories` (เขตขาย)** เขตละ 1 `manager_id` (unique) และมีสมาชิกฝ่ายขายหลายคนในตาราง **`sales_territory_sales`** (`user_id` unique คือคนหนึ่งอยู่ได้เขตเดียว)
3. **`src/server/access/scope.ts`** คุมสิทธิ์ข้อมูลด้วยเขตอยู่แล้ว: SALES เห็นลูกค้าและเอกสารของลูกค้าที่อยู่ในเขตตัวเอง (`territoryCustomers` join ผ่าน `sales_territory_sales`). MANAGER **ไม่ได้ถูกจำกัดตามเขต** ตอนนี้เห็นทั้งบริษัท (`manager_id` ใช้แค่บอกว่าใครดูแลเขต)

**วิธีที่เสนอ (แก้น้อยที่สุด ไม่ต้องเปลี่ยน schema): ทีม = เขตขาย**

- SUPERVISOR เป็นสมาชิกเขตผ่าน `sales_territory_sales` แบบเดียวกับ SALES (ใช้ตาราง constraint และหน้าจัดการเขตเดิม)
- ทุกจุดใน scope.ts ที่เช็ก `roleId === 'SALES'` → เปลี่ยนเป็นเช็ก `SALES` หรือ `SUPERVISOR` เท่านั้น ผลที่ได้:
  - SUPERVISOR เห็นลูกค้า ใบเสนอราคา คำสั่งซื้อ และรายงานยอดขาย ของลูกค้าทุกรายในเขต ซึ่งรวมงานของพนักงานขายทุกคนในทีม
  - "พนักงานขายในทีม" = `SELECT user_id FROM sales_territory_sales WHERE territory_id = (เขตของ supervisor)` ใช้สำหรับตัวกรองคนขายและแดชบอร์ดยอดตามคนขาย
- ข้อสังเกต: SALES ก็เห็นเอกสารของลูกค้าทั้งเขตในหน้ารายการอยู่แล้ว (ไม่ได้เห็นแค่ใบที่ตัวเองสร้าง) แต่แก้ได้เฉพาะของตัวเอง. ความต่างระหว่าง SUPERVISOR กับ SALES จึงอยู่ที่ **แดชบอร์ด/รายงานรวมทั้งทีม และกรองตามคนขายได้** ส่วนสิทธิ์แก้ไขยังเหมือน SALES

ทางเลือกที่ไม่เสนอ: ใช้ `manager_id` ของเขต (เป็นช่องของ MANAGER และ unique) หรือสร้างตาราง `teams` ใหม่ (ต้องแก้ schema มากกว่า)

### D. Migration ที่ต้องมี

ไฟล์ใหม่ `prisma/migrations/20261210_supervisor_ceo_roles/migration.sql` ทำแค่เพิ่มข้อมูล ไม่แก้โครงสร้างตาราง:

```sql
INSERT INTO "roles" ("id", "name") VALUES
  ('SUPERVISOR', 'Supervisor'),
  ('CEO', 'CEO')
ON CONFLICT ("id") DO NOTHING;
```

- ไม่ต้องแก้ `schema.prisma` เพราะ `roles.id` เป็น TEXT ไม่ใช่ enum
- `role_permissions` ไม่ต้องเพิ่ม เพราะตอนนี้มีแค่ `users.manage` ของ ADMIN
- ก่อน apply ให้รัน `npx prisma migrate status` ก่อน เพราะ TASK-305 บันทึกว่าประวัติ `_prisma_migrations` เคยไม่ตรง (มี commit `record prisma migration history sync` ตามมาภายหลัง แต่ควรตรวจซ้ำ)

### E. ความเสี่ยงหรือจุดที่สเปกขัดกับโค้ดเดิม (ต้องตัดสินใจก่อนเริ่ม)

1. **ส่วนลดท้ายบิลมาจากโปรโมชันเท่านั้น**: `bill_discount` ถูกตั้งจาก `evaluatePromotion(...).billDiscount` ที่เดียว (`quotes/service.ts:115`, `operations/service.ts:983`). ถ้าโหมด book ซ่อนโปรโมชัน **จะไม่มีทางใส่ส่วนลดท้ายบิลได้** ซึ่งขัดกับข้อ "ห้ามเปลี่ยนการคำนวณ (ส่วนลดท้ายบิล)"
   - ทางเลือก ก: book ซ่อนแค่หน้าจัดการโปรโมชัน (`/promotions`) แต่ยังให้เลือกโปรโมชันในฟอร์มได้
   - ทางเลือก ข: ไม่ซ่อนโปรโมชันในโหมด book
   - ทางเลือก ค: เพิ่มช่องกรอกส่วนลดท้ายบิลเอง (ถือว่าเปลี่ยนการคำนวณ ไม่แนะนำ)
2. **ข้อมูลยา (drug)**: `drugId` เป็นช่องบังคับของสินค้า (`validation/products.ts:49`) และเป็น master ใน `/settings/product-options` ถ้าซ่อนจะสร้างสินค้าใหม่ไม่ได้. ต้องตัดสินว่า "ข้อมูลยา" ในเล่มหมายถึงอะไร: ซ่อนแค่ช่องแสดงผล/หน้ารายละเอียดยา หรือให้ drug ไม่บังคับในโหมด book
3. **"ทำได้เหมือน SALES" ของ SUPERVISOR**: ต้องการให้แก้หรือยกเลิกเอกสารของลูกทีมได้ด้วยไหม? ถ้าให้ "เหมือน SALES" ตรงตัว จะแก้ได้เฉพาะใบที่ตัวเองสร้าง (แผนนี้ใช้แบบนี้เป็นค่าเริ่มต้น)
4. **แดชบอร์ด CEO**: ใช้แดชบอร์ด Admin เดิม (6 หมวด, มีต้นทุนและกำไรขั้นต้นที่ตอนนี้ให้เฉพาะ Admin/CFO และหมวด "ระบบ") หรือใช้แบบ Manager (งานรออนุมัติ + ยอดแยกตามคนขายและเขตทั้งบริษัท)? แผนนี้เสนอแบบ Manager เป็นค่าเริ่มต้น เพราะ CEO ต้องอนุมัติใบเสนอราคาได้
5. **CEO อนุมัติ "คำสั่งซื้อ" ไม่ได้** ตามสเปก (approve คำสั่งซื้อเป็น MANAGER เท่านั้น) แต่อนุมัติใบเสนอราคาได้ ขอยืนยันว่าตั้งใจแบบนี้
6. **รายงานการเงิน (`/reports/finance`)**: ข้อมูลทั้งหมด (ลูกหนี้ รับชำระ ค่าใช้จ่าย) มาจาก billing และ expenses ที่ถูกซ่อน ถ้าไม่ซ่อนด้วยจะเป็นหน้าว่าง แผนเสนอให้ซ่อนด้วย
7. **"คำขอเพิ่มลูกค้า/follow-ups"** ในโค้ดเป็น 2 ส่วน: `/customers/requests` (คำขอเพิ่มลูกค้า) กับ `/customers/dashboard` (ติดตามลูกค้า, API `customer-follow-ups`). แผนซ่อนทั้งคู่. ผลข้างเคียง: SALES จะเพิ่มลูกค้าเองไม่ได้ ถ้าการเพิ่มลูกค้าของ SALES ต้องผ่านคำขอ (`customers/handler.ts:77`) ต้องตัดสินใจว่า SALES/SUPERVISOR สร้างลูกค้าตรงได้ในโหมด book หรือให้ Admin สร้างอย่างเดียว
8. **AGENTS.md ข้อ 5** ระบุว่าใช้เฉพาะ branch `AI`, `Dev`, `Main` ขัดกับการลบ `AI` และใช้ `devtee` → ควรแก้ AGENTS.md (และ remote HEAD) ให้ตรงหลังจัด branch
9. **ค่า PROJECT_SCOPE ฝังตอน build** (ผ่าน `next.config` env) ถ้าเปลี่ยนค่าต้อง build ใหม่ ฝั่ง server (proxy, service) อ่านค่าตอนรันจริง ถ้า build กับ run ใช้ค่าต่างกัน เมนูจะไม่ตรงกับการกัน route จึงต้องตั้งค่าเดียวกันทั้งสองตอน
10. **AGENTS.md ข้อ 11**: ข้อกำหนดใหม่ (บทบาท 5 บทบาท, book scope) ต้องบันทึกใน `docs/specs/...project-specs.md` และปรับ Plan ก่อนเขียนโค้ด และต้องเพิ่ม test ตามแบบ `scripts/test-*-role.mjs` (มีของ sales, manager, cfo อยู่แล้ว) สำหรับ supervisor/ceo และ book scope
11. ผู้ใช้ CFO เดิมในโหมด book: เข้าระบบได้ แต่เมนูส่วนใหญ่ (billing, expenses, purchases, finance reports) จะหายหมด เหลือหน้าเปล่าเกือบทั้งหมด ซึ่งยอมรับได้ถ้าโหมด book ใช้แค่สาธิตตามเล่ม

### F. วิธีทดสอบด้วยมือหลังแก้เสร็จ

เตรียม: เขต A มี SUPERVISOR `sup-a`, SALES `sale-a1`, `sale-a2`; เขต B มี SALES `sale-b1`; มี MANAGER, CEO, ADMIN, CFO อย่างละ 1 บัญชี. ทดสอบ 2 รอบ: **ไม่ตั้ง PROJECT_SCOPE** และ **PROJECT_SCOPE=book** (build ใหม่ทุกครั้งที่เปลี่ยนค่า)

| บทบาท | ทำอะไร | ผลที่ควรเห็น |
|---|---|---|
| ADMIN (สร้างผู้ใช้) | เปิด `/users/create` ดูตัวเลือกบทบาท | ไม่ตั้งค่า: เห็น 6 บทบาท · book: ไม่มี Accounting & CFO (เหลือ ADMIN, SALES, SUPERVISOR, MANAGER, CEO) · ยิง API สร้าง CFO ในโหมด book ได้ 400 |
| SALES `sale-a1` | สร้างใบเสนอราคาให้ลูกค้าเขต A → แปลงเป็นคำสั่งซื้อ; ลองเปิดหรือแก้ใบของ `sale-a2` | สร้างและแปลงได้; ใบของ `sale-a2` เห็นแต่แก้ไม่ได้ (403); ลูกค้าเขต B ไม่อยู่ในตัวเลือก |
| SUPERVISOR `sup-a` | สร้าง แก้ ยกเลิก แปลงใบเสนอราคาของตัวเอง; ดูรายการใบเสนอราคา คำสั่งซื้อ และรายงานยอดขาย | ทำได้เหมือน SALES; รายการและรายงานแสดงเอกสารของ `sale-a1`, `sale-a2` แต่ไม่มีของ `sale-b1`; ตัวกรองคนขายมีเฉพาะคนในเขต A; แดชบอร์ดแสดงยอดรวมทีมและยอดแยกตามคนขายในเขต A |
| SUPERVISOR `sup-a` | กดอนุมัติใบเสนอราคา หรือยิง `action=approve` ตรง; กดเสร็จสิ้นคำสั่งซื้อ | ไม่มีปุ่ม และ API ตอบ 403 |
| MANAGER | อนุมัติ ไม่อนุมัติ ส่งกลับใบเสนอราคา; อนุมัติคำสั่งซื้อ | ทำได้เหมือนเดิม (ไม่มีอะไรเปลี่ยน) |
| CEO | อนุมัติ ไม่อนุมัติ ส่งกลับใบเสนอราคาที่รออนุมัติ | ทำได้ และสถานะเปลี่ยนเป็น อนุมัติ / ไม่อนุมัติ / ส่งกลับแก้ไข |
| CEO | เปิดคำสั่งซื้อที่รอตรวจ → อนุมัติ, เสร็จสิ้น; สร้างใบเสนอราคา | ไม่มีปุ่มหรือ API ตอบ 403 ทั้งหมด |
| CEO | แดชบอร์ด + รายงานยอดขาย | เห็นทั้งบริษัท (เขต A + B) ยอดตรงกับที่ ADMIN เห็น |
| ADMIN | เสร็จสิ้นคำสั่งซื้อ | ตัดสต็อกเหมือนเดิม; ยอดเงิน VAT ส่วนลดรายการ ส่วนลดท้ายบิล ตรงกับก่อนแก้ (เทียบเอกสารเดิม 1 ใบ) |
| CFO (ไม่ตั้งค่า) | ใช้งาน billing, expenses, รายงานการเงิน | เหมือนเดิมทุกอย่าง |
| ทุกบทบาท (book) | ดู sidebar และเมนูรอง | ไม่มี วางบิล, จัดซื้อ & ค่าใช้จ่าย, โปรโมชัน, ตรวจนับ, คำขอเพิ่มลูกค้า, ติดตามลูกค้า, รายงานการเงิน |
| ทุกบทบาท (book) | พิมพ์ URL ตรง เช่น `/billing`, `/purchases/create`, `/stock-counts` | ได้หน้า not-found (ไม่ใช่หน้าว่างหรือหน้าเดิม) |
| ทุกบทบาท (book) | `curl` หรือ Postman `GET /api/billing`, `POST /api/expenses`, `GET /api/promotions` | ได้ 404 |
| ทุกบทบาท (book) | แดชบอร์ด | ไม่มีการ์ดหรือลิงก์ไปหน้าที่ถูกซ่อน (ติดตามลูกค้า, ใบแจ้งหนี้เกินกำหนด, จัดซื้อ) |
| ไม่ตั้งค่า | รันเทสต์เดิม `scripts/test-*-role.mjs`, `test-dashboard*` และเปิดทุกเมนูที่เคยมี | ผ่านครบและเมนูครบเหมือนก่อนแก้ |
