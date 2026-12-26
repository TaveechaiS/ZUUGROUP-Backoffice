// TASK-320: restore a backup of the old project into a new, empty Supabase project.
// Restores schema public plus the rows of auth.users and auth.identities in one transaction,
// then runs `prisma migrate deploy`, creates the private buckets and checks RLS.
// It never drops or overwrites anything. Needs Docker (image postgres:17-alpine).
//
//   node scripts/restore-backup.mjs --ref <new-project-ref> --dry-run   (no database connection)
//   node scripts/restore-backup.mjs --ref <new-project-ref>             (restore)
//   node scripts/restore-backup.mjs --ref <new-project-ref> --resume    (steps after the restore)
//   optional: --file <path to .dump>
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const OLD_REF = 'wiikzseotpjxssbcdayk';
const IMAGE = 'postgres:17-alpine';
const BUCKETS = ['customer-attachments', 'product-attachments'];
const BUCKET_SETTINGS = {
  public: false,
  fileSizeLimit: 10485760,
  allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf'],
};
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

class Stop extends Error {}
const stop = (message) => {
  throw new Stop(message);
};

/** Every check here runs without a network. Messages never contain a value from the environment. */
function readTarget(ref, env) {
  if (!ref) stop('ต้องระบุ --ref <project ref ปลายทาง>');
  if (!/^[a-z]{20}$/.test(ref)) stop('project ref ต้องเป็นตัวอักษร a-z จำนวน 20 ตัว');
  if (ref === OLD_REF) stop('ปลายทางเป็นโปรเจกต์เดิม (' + OLD_REF + ') ห้ามกู้ทับ');
  for (const name of [
    'DIRECT_URL',
    'DATABASE_URL',
    'NEXT_PUBLIC_SUPABASE_URL',
    'SUPABASE_JWKS_URL',
  ])
    if (env[name]?.includes(OLD_REF)) stop(name + ' ยังชี้ไปโปรเจกต์เดิม');
  if (!env.DIRECT_URL) stop('ยังไม่ได้กำหนด DIRECT_URL');
  let url;
  try {
    url = new URL(env.DIRECT_URL);
  } catch {
    stop('DIRECT_URL ไม่ใช่ connection string ที่อ่านได้ (อักขระพิเศษในรหัสผ่านต้อง URL-encode)');
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol))
    stop('DIRECT_URL ต้องเป็น postgresql://');
  if ([...url.searchParams.keys()].some((key) => key !== 'sslmode'))
    stop('DIRECT_URL มีพารามิเตอร์ที่ไม่อนุญาต (ใช้ได้เฉพาะ sslmode)');
  const user = decodeURIComponent(url.username);
  const direct = url.hostname === `db.${ref}.supabase.co` && user === 'postgres';
  const pooler = url.hostname.endsWith('.pooler.supabase.com') && user === `postgres.${ref}`;
  if (!direct && !pooler) stop('DIRECT_URL ไม่ตรงกับ --ref ที่ระบุ');
  if ((url.port || '5432') !== '5432')
    stop('DIRECT_URL ต้องใช้พอร์ต 5432 (Session pooler หรือ Direct) ไม่ใช่ 6543');
  if (url.pathname !== '/postgres') stop('DIRECT_URL ต้องชี้ฐาน postgres');
  if (!url.password) stop('DIRECT_URL ไม่มีรหัสผ่าน');
  if (env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, '') !== `https://${ref}.supabase.co`)
    stop('NEXT_PUBLIC_SUPABASE_URL ไม่ตรงกับ --ref ที่ระบุ');
  if (!env.SUPABASE_SECRET_KEY) stop('ยังไม่ได้กำหนด SUPABASE_SECRET_KEY (ใช้สร้าง bucket)');
  return {
    directUrl: env.DIRECT_URL,
    supabaseUrl: `https://${ref}.supabase.co`,
    secretKey: env.SUPABASE_SECRET_KEY,
    pg: {
      PGHOST: url.hostname,
      PGPORT: '5432',
      PGUSER: user,
      PGPASSWORD: decodeURIComponent(url.password),
      PGDATABASE: 'postgres',
      PGSSLMODE: 'require',
      PGCONNECT_TIMEOUT: '15',
    },
  };
}

function readDump(file) {
  const dump = path.resolve(
    file ?? path.join(homedir(), 'Documents', 'zuugroup-backup', 'wiikz-2026-12-11-1556.dump'),
  );
  if (!existsSync(dump)) stop('ไม่พบไฟล์สำรอง: ' + dump);
  const inside = path.relative(root, dump);
  if (!inside.startsWith('..') && !path.isAbsolute(inside)) stop('ไฟล์สำรองต้องอยู่นอก repo');
  return dump;
}

/** Runs a shell script in a throwaway container. Connection values travel as env, not arguments. */
function container(script, { dump, pg, vars = {}, capture = false }) {
  const env = { ...pg, ...vars };
  const args = ['run', '--rm', '--tmpfs', '/work', '--workdir', '/work'];
  if (!pg) args.push('--network', 'none');
  if (dump) args.push('-v', `${path.dirname(dump)}:/backup:ro`);
  for (const name of Object.keys(env)) args.push('-e', name);
  args.push(IMAGE, 'sh', '-c', script);
  const result = spawnSync('docker', args, {
    env: { ...process.env, ...env },
    encoding: 'utf8',
    stdio: ['ignore', capture ? 'pipe' : 'inherit', 'inherit'],
  });
  if (result.error) stop('เรียก docker ไม่ได้ (เปิด Docker Desktop ก่อน)');
  if (result.status !== 0) stop('คำสั่งใน Docker ล้มเหลว (ดูข้อความด้านบน)');
  return result.stdout?.trim() ?? '';
}

// terse: an error never prints the row (DETAIL/CONTEXT) that caused it.
const PSQL = 'psql --no-psqlrc --quiet -v ON_ERROR_STOP=1 -v VERBOSITY=terse -v SHOW_CONTEXT=never';
const query = (pg, sql) =>
  container(`${PSQL} --tuples-only --no-align -c "$SQL"`, {
    pg,
    vars: { SQL: sql },
    capture: true,
  });

const APP_OBJECTS = `(SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','S','f'))
 + (SELECT count(*) FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public' AND t.typtype='e')`;

function precheck(pg) {
  const [version, objects, users, identities, canInsert, hasRlsFunction] = query(
    pg,
    `SELECT current_setting('server_version_num')::int / 10000, ${APP_OBJECTS},
      (SELECT count(*) FROM auth.users), (SELECT count(*) FROM auth.identities),
      has_table_privilege('auth.users','INSERT') AND has_table_privilege('auth.identities','INSERT'),
      to_regprocedure('public.rls_auto_enable()') IS NOT NULL`,
  ).split('|');
  if (version !== '17') stop(`ปลายทางเป็น Postgres ${version} ต้องเป็น 17`);
  if (objects !== '0') stop('ปลายทางมีตารางหรือชนิดข้อมูลใน public อยู่แล้ว ไม่ลบและไม่เขียนทับ');
  if (users !== '0' || identities !== '0')
    stop('ปลายทางมีผู้ใช้ใน Auth อยู่แล้ว ไม่ลบและไม่เขียนทับ');
  if (canInsert !== 't') stop('บัญชีที่ต่อไม่มีสิทธิ์เขียน auth.users / auth.identities');
  return { hasRlsFunction: hasRlsFunction === 't' };
}

// Builds restore.sql inside the container's memory disk. The file holds password hashes,
// so it never reaches this machine's disk and disappears with the container.
const BUILD = `set -eu
D="/backup/$DUMP_NAME"
pg_restore -n public --list "$D" > toc.list
# Nothing outside schema public may be in the list.
if grep -Ev '^(;|$)' toc.list | grep -Evq '^[0-9]+; [0-9]+ [0-9]+ [A-Z]+( [A-Z]+)* public '; then
  echo "backup: the list holds entries outside schema public" >&2; exit 1
fi
grep -Ev '^[0-9]+; [0-9]+ [0-9]+ (DEFAULT ACL|ACL) ' toc.list > main.list
grep -E '^[0-9]+; [0-9]+ [0-9]+ ACL ' toc.list > acl.list
if [ "$SKIP_RLS_FUNCTION" = 1 ]; then
  sed -i '/ FUNCTION public rls_auto_enable() /d' main.list
  sed -i '/ ACL public FUNCTION rls_auto_enable() /d' acl.list
fi
tables=$(grep -c ' TABLE public ' main.list)
data=$(grep -c ' TABLE DATA public ' main.list)
[ "$tables" = 51 ] && [ "$data" = 51 ] || { echo "backup: expected 51 tables, got $tables/$data" >&2; exit 1; }
pg_restore --data-only -n auth -t users -f auth_users.sql "$D"
pg_restore --data-only -n auth -t identities -f auth_identities.sql "$D"
grep -q '^COPY auth.users ' auth_users.sql
grep -q '^COPY auth.identities ' auth_identities.sql
pg_restore -L main.list --no-owner -f public.sql "$D"
pg_restore -L acl.list --no-owner -f acl.sql "$D"

cat > restore.sql <<'SQL'
DO $guard$ BEGIN
  IF (${APP_OBJECTS}) <> 0 OR EXISTS(SELECT 1 FROM auth.users) OR EXISTS(SELECT 1 FROM auth.identities) THEN
    RAISE EXCEPTION 'target is not empty';
  END IF;
END $guard$;
\\i /work/auth_users.sql
\\i /work/auth_identities.sql
\\i /work/public.sql
-- A new project may grant these roles everything by default. Start from nothing,
-- then apply exactly the grants recorded in the backup.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated, service_role;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated, service_role;
\\i /work/acl.sql
DO $check$
DECLARE orphans bigint;
BEGIN
  IF (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relkind='r' AND c.relrowsecurity) <> 51 THEN
    RAISE EXCEPTION 'expected 51 tables with RLS';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM auth.users) OR NOT EXISTS(SELECT 1 FROM auth.identities) THEN
    RAISE EXCEPTION 'auth rows were not restored';
  END IF;
  SELECT count(*) INTO orphans FROM public.auth_accounts a WHERE a.provider='supabase'
    AND NOT EXISTS(SELECT 1 FROM auth.users u WHERE u.id::text=a.provider_user_id);
  IF orphans > 0 THEN RAISE WARNING '% app account(s) without an Auth user', orphans; END IF;
END $check$;
SQL
`;

function build(dump, { pg, skipRlsFunction, then }) {
  container(`${BUILD}\n${then}`, {
    dump,
    pg,
    vars: {
      DUMP_NAME: path.basename(dump),
      SKIP_RLS_FUNCTION: skipRlsFunction ? '1' : '0',
    },
  });
}

const repoMigrations = () =>
  readdirSync(path.join(root, 'prisma', 'migrations'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

function prisma(args, directUrl) {
  return spawnSync(
    process.execPath,
    [path.join(root, 'node_modules', 'prisma', 'build', 'index.js'), ...args],
    { cwd: root, env: { ...process.env, DIRECT_URL: directUrl }, stdio: 'inherit' },
  ).status;
}

async function afterRestore(target) {
  console.log('\n[4] migrate status / migrate deploy');
  const applied = query(
    target.pg,
    'SELECT migration_name FROM public._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL',
  )
    .split('\n')
    .filter(Boolean);
  const repo = repoMigrations();
  if (applied.length < 26 || applied.some((name) => !repo.includes(name)))
    stop('ประวัติ migration ของปลายทางไม่ตรงกับ repo');
  const pending = repo.filter((name) => !applied.includes(name));
  console.log('ค้าง: ' + (pending.join(', ') || 'ไม่มี'));
  prisma(['migrate', 'status'], target.directUrl); // exits 1 while something is pending
  if (prisma(['migrate', 'deploy'], target.directUrl) !== 0) stop('migrate deploy ล้มเหลว');

  console.log('\n[5] bucket');
  const { createClient } = await import('@supabase/supabase-js');
  const { storage } = createClient(target.supabaseUrl, target.secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const listed = await storage.listBuckets();
  if (listed.error) stop('อ่านรายการ bucket ไม่ได้: ' + listed.error.message);
  for (const name of BUCKETS) {
    const found = listed.data.find((bucket) => bucket.name === name);
    if (found?.public) stop(`bucket ${name} มีอยู่แล้วและเป็น public กรุณาตั้งเป็น private`);
    if (!found) {
      const { error } = await storage.createBucket(name, BUCKET_SETTINGS);
      if (error) stop(`สร้าง bucket ${name} ไม่ได้: ${error.message}`);
    }
    console.log(`${name}: ${found ? 'มีอยู่แล้ว (private)' : 'สร้างแล้ว (private)'}`);
  }

  console.log('\n[6] RLS');
  const [total, off] = query(
    target.pg,
    `SELECT count(*), coalesce(string_agg(c.relname, ', ') FILTER (WHERE NOT c.relrowsecurity), '')
     FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
     WHERE n.nspname='public' AND c.relkind IN ('r','p')`,
  ).split('|');
  if (off) stop('ตารางที่ยังไม่เปิด RLS: ' + off);
  console.log(`เปิด RLS ครบ ${total} ตาราง`);
}

const STEPS = `ขั้นตอน
[1] ตรวจปลายทาง: Postgres 17, public ว่าง, auth.users/identities ว่าง, มีสิทธิ์เขียน
[2] สร้าง restore.sql ในหน่วยความจำของ container: auth.users, auth.identities, schema public, สิทธิ์ (GRANT)
[3] psql --single-transaction: ล้มตรงไหนย้อนกลับทั้งหมด
[4] ตรวจประวัติ migration, prisma migrate status, prisma migrate deploy
[5] สร้าง bucket private: ${BUCKETS.join(', ')}
[6] ตรวจว่าทุกตารางใน public เปิด RLS
ข้อ 4-6 อยู่นอก transaction ของการกู้ ถ้าล้มให้รันใหม่ด้วย --resume`;

async function main() {
  const { values } = parseArgs({
    options: {
      ref: { type: 'string' },
      file: { type: 'string' },
      'dry-run': { type: 'boolean', default: false },
      resume: { type: 'boolean', default: false },
    },
  });
  dotenv.config({ path: path.join(root, '.env.local'), quiet: true });
  const target = readTarget(values.ref, process.env);
  const dump = readDump(values.file);
  console.log(`ปลายทาง: ${values.ref}\nไฟล์สำรอง: ${path.basename(dump)}\n`);

  if (values['dry-run']) {
    console.log(STEPS);
    console.log('\nทดลองสร้าง restore.sql จากไฟล์สำรอง (ปิดเครือข่าย ไม่ต่อฐาน)');
    build(dump, {
      skipRlsFunction: false,
      then: `echo "ตาราง public: $tables, ชุดข้อมูล: $data, คำสั่ง GRANT/REVOKE: $(grep -Ec '^(GRANT|REVOKE)' acl.sql)"
echo "migration ใน repo: ${repoMigrations().length}"`,
    });
    console.log('DRY-RUN: ไม่ได้ต่อฐานข้อมูล ไม่ได้เขียนอะไร');
    return;
  }

  if (!values.resume) {
    console.log('[1] ตรวจปลายทาง');
    const { hasRlsFunction } = precheck(target.pg);
    console.log('[2-3] กู้ข้อมูลใน transaction เดียว');
    build(dump, {
      pg: target.pg,
      skipRlsFunction: hasRlsFunction,
      then: `${PSQL} --single-transaction --output=/dev/null -f restore.sql`,
    });
    console.log('กู้ข้อมูลสำเร็จ (commit แล้ว)');
  }
  await afterRestore(target);
  console.log('\nเสร็จ');
}

main().catch((error) => {
  console.error(error instanceof Stop ? 'หยุด: ' + error.message : error);
  process.exitCode = 1;
});
