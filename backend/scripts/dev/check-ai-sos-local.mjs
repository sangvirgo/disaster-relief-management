import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import dotenv from 'dotenv';

const config = dotenv.parse(readFileSync(new URL('../../.env', import.meta.url)));
const identity = 'http://127.0.0.1:3001/api/v1/identity';
const response = 'http://127.0.0.1:3002/api/v1/response';
const vulnerable = process.argv.includes('--vulnerable');
const existingRequestId = process.argv.find((arg) => arg.startsWith('--request-id='))?.slice('--request-id='.length);

async function call(base, path, method = 'GET', body, token) {
  const result = await fetch(`${base}/${path}`, { method, headers: {
    ...(body ? { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const value = await result.json();
  if (!result.ok) throw new Error(`${method} ${path}: ${result.status} ${value.code ?? 'UNKNOWN'}`);
  return value;
}

async function login(username) {
  const result = await call(identity, 'auth/login', 'POST', {
    username, password: config.SEED_PASSWORD, client_kind: 'NATIVE',
  });
  return result.access_token;
}

const coordinator = await login('dieuphoi1');
const created = existingRequestId ? { id: existingRequestId } : await call(response, 'requests', 'POST', {
  incident_category_code: 'FLOOD',
  description: vulnerable
    ? 'KIỂM THỬ GIẢ LẬP: Nhà bị ngập lụt ở Huế, nước dâng cao quá bụng. Một trẻ em đang thiếu đồ ăn; hai người cao tuổi không di chuyển được, người báo nói họ gần hết ôxy và không có máy thở đi kèm. Cần cứu hộ và hàng cứu trợ ngay.'
    : 'KIỂM THỬ GIẢ LẬP: nước đang dâng vào nhà ở vùng trũng tại Huế, một người lớn tuổi và hai trẻ nhỏ mắc kẹt trên gác; lối ra tầng trệt bị ngập, cần xuồng tiếp cận và nước uống. Chưa có thông tin về thương tích tại chỗ.',
  people_affected: vulnerable ? 3 : 4, children_count: vulnerable ? 1 : 2, elderly_count: vulnerable ? 2 : 1,
  reporter_declared_danger: true, needs_rescue: true, needs_relief_supplies: true,
  relief_items_text: vulnerable ? 'Cần đồ ăn cho trẻ em và nước uống.' : 'Cần nước uống và chăn.',
  location: { type: 'Point', coordinates: [107.5909, 16.4637], source: 'MANUAL_PIN' },
}, await login('nguoidan1'));
console.log(`SOS_LOCAL id=${created.id} code=${created.tracking_code ?? 'none'}`);

for (let attempt = 0; attempt < 30; attempt++) {
  const detail = await call(response, `requests/${created.id}`, 'GET', undefined, coordinator);
  const advisory = detail.ai_advisory;
  if (advisory?.status === 'COMPLETED') {
    const value = advisory.extracted_json ?? {};
    console.log(JSON.stringify({ status: advisory.status, prompt_version: advisory.prompt_version,
      suggested_priority: value.suggested_priority, priority_score: value.priority_score,
      summary: value.summary, weather_impact: value.weather_impact,
      priority_reasons: value.priority_reasons, indicators: value.indicators, facts: value.facts,
      weather_context: value.weather_context,
    }, null, 2));
    process.exit(0);
  }
  if (advisory?.status === 'FAILED' || advisory?.status === 'SKIPPED') {
    console.log(JSON.stringify({ status: advisory.status, error_code: advisory.error_code }));
    process.exit(1);
  }
  await new Promise((resolve) => setTimeout(resolve, 2000));
}
console.log('AI_PENDING_AFTER_60_SECONDS');
process.exitCode = 1;
