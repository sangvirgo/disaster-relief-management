import { createHash, createHmac } from 'node:crypto';
import argon2 from 'argon2';
import pg from 'pg';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { seedMode } from './seed-mode.mjs';
import { seedWarehouseStaff } from './warehouse-staff.mjs';

const { Client } = pg;
if (process.env.NODE_ENV === 'production') {
  throw new Error('Demo seeding is disabled in production.');
}

const integer = (name, fallback) => {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(name + ' must be a positive integer.');
  }
  return value;
};

let passwordHash;
const demoDonationSecret = createHash('sha256').update('c48-demo-donation-GD7K2N01-v1').digest('base64url');

function demoDonationCapabilityHash(pepper) {
  if (pepper.length < 32 || pepper.length > 256) {
    throw new Error('Set SECRET_HASH_PEPPER_DONATION before seeding the demo donation fixture.');
  }
  const digest = createHmac('sha256', pepper)
    .update('donation-delivery').update('\0').update(demoDonationSecret).digest('hex');
  return 'v1:' + digest;
}

async function createPasswordHash() {
  const seedPassword = process.env.SEED_PASSWORD;
  if (!seedPassword || seedPassword.startsWith('replace-') || seedPassword.length < 10) {
    throw new Error('Set a local SEED_PASSWORD with at least 10 characters before seeding.');
  }
  return argon2.hash(seedPassword, {
    type: argon2.argon2id,
    memoryCost: integer('ARGON2_MEMORY_KIB', 65536),
    timeCost: integer('ARGON2_TIME_COST', 3),
    parallelism: integer('ARGON2_PARALLELISM', 1),
  });
}

const services = [
  ['identity', 'identity_migrator', 'IDENTITY_MIGRATOR_PASSWORD', 'c48_identity'],
  ['response', 'response_migrator', 'RESPONSE_MIGRATOR_PASSWORD', 'c48_response'],
  ['logistics', 'logistics_migrator', 'LOGISTICS_MIGRATOR_PASSWORD', 'c48_logistics'],
];

function prepareSql(
  service,
  filename = 'seed-' + service + '.sql',
  campaignCreatorId = '00000000-0000-4000-8000-000000000102',
) {
  let source = readFileSync(resolve('seed', filename), 'utf8');
  for (const [marker, include] of [
    ['-- @include demo campaigns', 'seed-campaigns.sql'],
    ['-- @include demo expansion', 'seed-expansion-' + service + '.sql'],
  ]) {
    if (source.includes(marker)) {
      const included = readFileSync(resolve('seed', include), 'utf8');
      source = source.replace(marker, () => included);
    }
  }
  if (source.includes('{{donation_capability_hash}}')) {
    source = source.replaceAll('{{donation_capability_hash}}', demoDonationCapabilityHash(process.env.SECRET_HASH_PEPPER_DONATION ?? ''));
  }
  if (source.includes('{{campaign_creator_id}}')) {
    if (!/^[0-9a-f-]{36}$/iu.test(campaignCreatorId)) throw new Error('Invalid campaign seed creator id.');
    source = source.replaceAll('{{campaign_creator_id}}', campaignCreatorId);
  }
  const lines = source.split(/\r?\n/);
  const filtered = [];
  let skippingPasswordFallback = false;
  for (const line of lines) {
    if (service === 'identity' && line.startsWith('\\if :{?seed_password_hash}')) {
      skippingPasswordFallback = true;
      continue;
    }
    if (skippingPasswordFallback) {
      if (line.startsWith('\\endif')) {
        skippingPasswordFallback = false;
      }
      continue;
    }
    if (line.startsWith('\\o')) {
      continue;
    }
    if (line.startsWith('\\')) {
      throw new Error('Unsupported psql directive in ' + filename + '.');
    }
    filtered.push(line);
  }
  if (skippingPasswordFallback) {
    throw new Error('Unclosed seed password fallback in seed-identity.sql.');
  }
  const sql = filtered.join('\n');
  return service === 'identity' && sql.includes(":'seed_password_hash'")
    ? sql.split(":'seed_password_hash'").join("'" + passwordHash.replaceAll("'", "''") + "'")
    : sql;
}

function quoteIdentifier(identifier) {
  return '"' + identifier.replaceAll('"', '""') + '"';
}

async function hasApplicationData(client) {
  const tables = await client.query(
    `SELECT c.relname AS table_name
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
        AND c.relname NOT IN ('typeorm_migrations', 'replenishment_parameter')
        AND NOT EXISTS (
          SELECT 1 FROM pg_depend d
           WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e'
        )
      ORDER BY c.relname`,
  );
  for (const { table_name: tableName } of tables.rows) {
    const result = await client.query(
      'SELECT EXISTS (SELECT 1 FROM public.' + quoteIdentifier(tableName) + ' LIMIT 1) AS has_data',
    );
    if (result.rows[0].has_data) return true;
  }
  return false;
}

async function runTransaction(client, sql) {
  await client.query('BEGIN');
  try {
    await client.query(sql);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  }
}

const staffOnly = process.argv[2] === '--warehouse-staff';
const operation = process.argv[3];
if (process.argv.length > 2 && (!staffOnly || !['preview', 'apply'].includes(operation) || process.argv.length !== 4)) {
  throw new Error('Use seed.mjs [--warehouse-staff preview|apply].');
}
const clients = new Map();
try {
  let hasData = false;
  for (const [service, user, passwordKey, database] of services) {
    if (staffOnly && service === 'response') continue;
    const client = new Client({
      host: process.env.PGHOST ?? 'postgres',
      port: Number(process.env.PGPORT ?? 5432),
      user,
      password: process.env[passwordKey],
      database,
      connectionTimeoutMillis: 5000,
    });
    clients.set(service, client);
    await client.connect();
    if (!staffOnly) hasData = await hasApplicationData(client) || hasData;
  }

  if (staffOnly) {
    const preview = operation === 'preview';
    const result = await seedWarehouseStaff(clients.get('identity'), clients.get('logistics'),
      preview ? null : await createPasswordHash(), { strict: true, preview });
    process.stdout.write('Warehouse staff ' + operation + ': ' + JSON.stringify(result) + '\n');
  } else {
    await seedAll(hasData);
  }
} finally {
  await Promise.all([...clients.values()].map((client) => client.end()));
}

async function seedAll(hasData) {
  if (seedMode(hasData) === 'full') {
    passwordHash = await createPasswordHash();
    for (const [service] of services) {
      await clients.get(service).query(prepareSql(service));
      process.stdout.write('Seeded synthetic ' + service + ' data.\n');
    }
  } else {
    passwordHash = await createPasswordHash();
    await runTransaction(clients.get('identity'), prepareSql('identity', 'seed-expansion-identity.sql'));
    const identityPrerequisites = await clients.get('identity').query(`
      WITH fixture(user_id, username, role_code) AS (VALUES
        ('00000000-0000-4000-8000-000000000112'::uuid, 'vanhanh2', 'OPERATIONS_MANAGER'),
        ('00000000-0000-4000-8000-000000000113'::uuid, 'nguoidan3', 'CITIZEN'),
        ('00000000-0000-4000-8000-000000000114'::uuid, 'doitruong3', 'VOLUNTEER'),
        ('00000000-0000-4000-8000-000000000115'::uuid, 'thanhvien3', 'VOLUNTEER'),
        ('00000000-0000-4000-8000-000000000116'::uuid, 'doitruong4', 'VOLUNTEER'),
        ('00000000-0000-4000-8000-000000000117'::uuid, 'thanhvien4', 'VOLUNTEER'),
        ('00000000-0000-4000-8000-000000000118'::uuid, 'dieuphoi2', 'COORDINATOR'),
        ('00000000-0000-4000-8000-000000000120'::uuid, 'doitruong6', 'VOLUNTEER'),
        ('00000000-0000-4000-8000-000000000121'::uuid, 'doitruong7', 'VOLUNTEER'),
        ('00000000-0000-4000-8000-000000000122'::uuid, 'doitruong8', 'VOLUNTEER')
      )
      SELECT
        (SELECT count(*)::int
           FROM fixture f
           JOIN app_user u ON u.id = f.user_id AND u.username::text = f.username
                          AND u.status = 'ACTIVE'
           JOIN role_grant g ON g.user_id = f.user_id AND g.role_code = f.role_code
                            AND g.scope_type = 'SYSTEM' AND g.campaign_id IS NULL AND g.revoked_at IS NULL) AS users_ready,
        (SELECT count(*)::int FROM role_grant g JOIN app_user u ON u.id = g.user_id
          WHERE u.id = '00000000-0000-4000-8000-000000000118'
            AND u.username::text = 'dieuphoi2' AND u.status = 'ACTIVE'
            AND g.role_code = 'COORDINATOR' AND g.scope_type = 'SYSTEM'
            AND g.campaign_id IS NULL
            AND g.revoked_at IS NULL) AS coordinator_campaign_ready
    `);
    const identityReady = identityPrerequisites.rows[0];
    if (identityReady.users_ready !== 10 || identityReady.coordinator_campaign_ready !== 1) {
      throw new Error('Demo fixture ID or grant conflicts in Identity; dependent Response and Logistics fixtures were not seeded.');
    }
    const creators = await clients.get('identity').query(
      "SELECT id FROM app_user WHERE status = 'ACTIVE' ORDER BY created_at, id LIMIT 1",
    );
    const campaignCreatorId = creators.rows[0]?.id ?? '00000000-0000-4000-8000-000000000102';
    await runTransaction(clients.get('response'), prepareSql('response', 'seed-campaigns.sql', campaignCreatorId));
    const logisticsCampaign = await clients.get('response').query(
      `SELECT 1 FROM campaign
        WHERE id = '00000000-0000-4000-8000-0000000000c3'
          AND name = 'Hỗ trợ khẩn cấp TP. Hồ Chí Minh'
          AND status = 'ACTIVE'`,
    );
    if (logisticsCampaign.rowCount !== 1) {
      throw new Error('Demo campaign ...0c3 conflicts in Response; Response expansion and dependent Logistics fixtures were not seeded.');
    }
    await runTransaction(clients.get('response'), prepareSql('response', 'seed-expansion-response.sql'));
    await runTransaction(clients.get('logistics'), prepareSql('logistics', 'seed-expansion-logistics.sql'));
    process.stdout.write('Ensured synthetic Identity, Response, Logistics, and campaign fixtures with idempotent seed updates.\n');
  }

  // Dispatch demo data for central Vietnam; additive, so both modes apply it.
  await runTransaction(clients.get('identity'), prepareSql('identity', 'seed-central-team-leaders-identity.sql'));
  await runTransaction(clients.get('response'), prepareSql('response', 'seed-central-demo-response.sql'));
  await runTransaction(clients.get('logistics'), prepareSql('logistics', 'seed-central-demo-logistics.sql'));
  const staff = await seedWarehouseStaff(clients.get('identity'), clients.get('logistics'), passwordHash);
  process.stdout.write('Warehouse demo accounts: ' + JSON.stringify(staff) + '\n');
  process.stdout.write('Ensured central Vietnam dispatch demo data.\n');
  await runTransaction(clients.get('logistics'), prepareSql('logistics', 'seed-goods-catalog-logistics.sql'));
  process.stdout.write('Ensured the wider relief goods catalog and its demo stock.\n');
  const shortageRequest = await clients.get('response').query(`
    SELECT 1 FROM assistance_request
     WHERE id = '00000000-0000-4000-8000-00000000f022' AND tracking_code = 'DANANG0022'
       AND campaign_id = '00000000-0000-4000-8000-0000000000c4' AND work_cycle = 1
       AND status = 'TRIAGED' AND needs_relief_supplies AND logistics_admitted_at IS NOT NULL
  `);
  if (shortageRequest.rowCount === 1) {
    await runTransaction(clients.get('logistics'), prepareSql('logistics', 'seed-supply-gap-logistics.sql'));
    process.stdout.write('Ensured confirmed shelter demand for the Da Nang shortage demo.\n');
    // Mirror the demo campaign footprints before testing source eligibility in the Logistics fixture.
    const { rows: footprints } = await clients.get('response').query(`
      SELECT id AS campaign_id,ST_AsText(center::geometry) AS center,radius_m,status FROM campaign
       WHERE id::text LIKE '00000000-0000-4000-8000-0000000000c_' AND center IS NOT NULL
    `);
    await clients.get('logistics').query(`
      INSERT INTO campaign_area_snapshot (campaign_id,center,radius_m,status)
      SELECT campaign_id,ST_GeogFromText('SRID=4326;'||center),radius_m,status
        FROM jsonb_to_recordset($1::jsonb) AS c(campaign_id uuid,center text,radius_m integer,status text)
      ON CONFLICT DO NOTHING
    `, [JSON.stringify(footprints)]);
    await runTransaction(clients.get('logistics'), prepareSql('logistics', 'seed-replenishment-logistics.sql'));
  }
  await runTransaction(clients.get('response'), prepareSql('response', 'seed-citizen1-demo-response.sql'));
  process.stdout.write('Ensured nguoidan1 demo SOS (see TEST_ACCOUNTS.md).\n');
  // Before the AI samples, so the relief children split off here also get sample advice.
  await runTransaction(clients.get('response'), prepareSql('response', 'seed-split-sos-response.sql'));
  process.stdout.write('Split seeded rescue-and-goods SOS into rescue and relief SOS.\n');
  await runTransaction(clients.get('response'), prepareSql('response', 'seed-ai-samples-response.sql'));
  process.stdout.write('Ensured sample AI advice for seeded SOS (not provider output).\n');
  await runTransaction(clients.get('response'), prepareSql('response', 'seed-team-history-response.sql'));
  process.stdout.write('Ensured finished mission history for some teams.\n');
  await runTransaction(clients.get('response'), prepareSql('response', 'seed-full-skills-response.sql'));
  process.stdout.write('Gave every seeded team every skill.\n');
  await runTransaction(clients.get('response'), prepareSql('response', 'seed-team-contacts-response.sql'));
  process.stdout.write('Gave seeded teams demo phones and vehicle plates where missing.\n');
}
