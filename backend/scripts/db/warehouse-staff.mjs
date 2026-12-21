// Stable, explicit warehouse identities. Never derive a grant from a fuzzy city match.
export const warehouses = [
  ['a2001', 'khohcm1', 'Kho trung tâm A'],
  ['a2002', 'khodanang1', 'Kho B'],
  ['a2010', 'khohcm', 'Kho phân phối TP. Hồ Chí Minh'],
  ['a2c01', 'khohn', 'Kho vùng Đồng bằng sông Hồng'],
  ['a2c02', 'khotb', 'Kho vùng Tây Bắc'],
  ['a2c03', 'khotnt', 'Kho vùng Thanh – Nghệ – Tĩnh'],
  ['a2c04', 'khoqbh', 'Kho vùng Quảng Bình – Huế'],
  ['a2c05', 'khodanang2', 'Kho vùng Đà Nẵng – Quảng Ngãi'],
  ['a2c06', 'khoquynhon1', 'Kho vùng Quy Nhơn'],
  ['a2c07', 'khohcm2', 'Kho vùng Đông Nam Bộ'],
  ['a2c08', 'khoct', 'Kho vùng Đồng bằng sông Cửu Long'],
  ['a2e01', 'khodanang', 'Kho demo Đà Nẵng'],
  ['a2e02', 'khoqb', 'Kho demo Quảng Bình'],
  ['a2e03', 'khoht', 'Kho demo Hà Tĩnh'],
  ['a2e04', 'khoqng', 'Kho demo Quảng Ngãi'],
  ['a2e05', 'khoquynhon', 'Kho demo Quy Nhơn'],
  ['a2e06', 'khohue', 'Kho demo Huế'],
  ['a2e07', 'khohg', 'Kho demo Hà Giang'],
  ['a2e08', 'khodb', 'Kho demo Điện Biên'],
  ['a2e09', 'khoqn', 'Kho demo Quảng Ninh'],
  ['a2e10', 'khohp', 'Kho demo Hải Phòng'],
  ['a2e11', 'khoth', 'Kho demo Thanh Hóa'],
  ['a2e12', 'khopy', 'Kho demo Phú Yên'],
  ['a2e13', 'khokh', 'Kho demo Khánh Hòa'],
  ['a2e14', 'khogl', 'Kho demo Gia Lai'],
  ['a2e15', 'khold', 'Kho demo Lâm Đồng'],
  ['a2e16', 'khoag', 'Kho demo An Giang'],
].map(([suffix, username, name]) => ({
  id: '00000000-0000-4000-8000-0000000' + suffix,
  user_id: '00000000-0000-4000-8000-000000f' + suffix,
  name, username,
}));

export function matchWarehouses(active, strict) {
  const actual = new Map(active.map(row => [row.id, row.name]));
  const matches = warehouses.filter(w => actual.get(w.id) === w.name);
  if (strict && (matches.length !== 27 || active.length !== 27)) {
    throw new Error('Expected exactly the 27 reviewed active demo warehouse IDs and names. No accounts created.');
  }
  return matches;
}

export function planAccounts(matches, users, strict) {
  const missing = [];
  let existing = 0, conflicts = 0;
  for (const w of matches) {
    const related = users.filter(u => u.id === w.user_id || u.username === w.username ||
      u.email === w.username + '@example.test' || u.warehouse_id === w.id);
    if (!related.length) missing.push(w);
    else if (related.length === 1 && related[0].id === w.user_id && related[0].username === w.username &&
      related[0].status === 'ACTIVE' && related[0].role_code === 'WAREHOUSE_STAFF' &&
      related[0].scope_type === 'WAREHOUSE' && related[0].warehouse_id === w.id &&
      related[0].revoked_at === null && !related[0].must_change_password) existing++;
    else conflicts++;
  }
  if (strict && conflicts) throw new Error('Existing user, assignment or revoked grant conflicts with the demo roster.');
  return {missing, existing, conflicts};
}

export async function seedWarehouseStaff(identity, logistics, hashPassword, { strict = false, preview = false } = {}) {
  // Keep the two services separate. Protect the inventory snapshot until the Identity commit.
  await logistics.query('BEGIN');
  try {
    await logistics.query("SET LOCAL lock_timeout = '3s'");
    if (strict) await logistics.query('LOCK TABLE warehouse IN SHARE MODE');
    const active = await logistics.query("SELECT id, name FROM warehouse WHERE status='ACTIVE' ORDER BY id");
    const matches = matchWarehouses(active.rows, strict);
    await identity.query('BEGIN');
    try {
      await identity.query("SET LOCAL lock_timeout = '3s'");
      await identity.query('LOCK TABLE app_user, role_grant IN SHARE ROW EXCLUSIVE MODE');
      const readUsers = async () => (await identity.query(`
        SELECT u.id, lower(u.username::text) AS username, lower(u.email) AS email,
          u.status, u.must_change_password, g.role_code, g.scope_type, g.warehouse_id, g.revoked_at
        FROM app_user u LEFT JOIN role_grant g ON g.user_id=u.id
        WHERE u.id=ANY($1::uuid[]) OR lower(u.username::text)=ANY($2::text[])
           OR lower(u.email)=ANY($3::text[]) OR g.warehouse_id=ANY($4::uuid[])`,
      [matches.map(w=>w.user_id), matches.map(w=>w.username), matches.map(w=>w.username+'@example.test'), matches.map(w=>w.id)])).rows;
      const {missing, existing, conflicts} = planAccounts(matches, await readUsers(), strict);
      const summary = { matched: matches.length, existing, conflicts, missing: missing.length, created: 0 };
      if (!preview && missing.length) {
        const result = await identity.query(`
          WITH roster AS (
            SELECT * FROM jsonb_to_recordset($1::jsonb) AS r(id uuid,user_id uuid,username text,name text)
          ), created AS (
            INSERT INTO app_user(id,username,display_name,email,email_verified_at,password_hash,status,must_change_password)
            SELECT user_id,username,'Thủ kho · ' || name,username || '@example.test',now(),$2,'ACTIVE',false
            FROM roster RETURNING id
          )
          INSERT INTO role_grant(user_id,role_code,scope_type,warehouse_id)
          SELECT c.id,'WAREHOUSE_STAFF','WAREHOUSE',r.id FROM created c JOIN roster r ON r.user_id=c.id`,
        [JSON.stringify(missing), hashPassword]);
        summary.created = result.rowCount;
        const after = planAccounts(matches, await readUsers(), strict);
        if (summary.created !== missing.length || after.existing !== existing + missing.length) {
          throw new Error('Warehouse account verification failed.');
        }
      }
      await identity.query('COMMIT');
      return summary;
    } catch (error) {
      await identity.query('ROLLBACK');
      throw error;
    }
  } finally {
    await logistics.query('ROLLBACK');
  }
}
