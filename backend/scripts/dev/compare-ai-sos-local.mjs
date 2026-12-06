import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import dotenv from 'dotenv';

// Two Ollama slots can each preload, warm and measure for up to 240 seconds per phase.
const pairWaitMs = 25 * 60_000;
const endpoint = 'http://127.0.0.1:3002/api/v1/response/internal/ai-console';
const cases = [
  'Nước dâng, lối ra bị ngập',
  'Người cao tuổi bị thương',
  'Sơ tán trước khi trời tối',
  'Tiếp tế sau khi nước rút',
  'Lời báo thiếu dữ kiện',
  'Mắc kẹt, không có mô tả',
  'Lời báo mâu thuẫn với lựa chọn',
].map((name, index) => {
  // Match the UUID derivation in seed-ai-samples-response.sql.
  const hash = createHash('md5').update(`c48-ai-sample-request-${index + 1}`).digest('hex');
  return { name, id: `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20)}` };
});
const outputFields = [
  ['case', 'Tình huống'], ['request_id', 'Mã SOS'], ['run_id', 'Mã lượt'], ['input_hash', 'Mã băm đầu vào'],
  ['provider', 'Nhà cung cấp'], ['model', 'Mô hình'], ['status', 'Kết quả'], ['error_code', 'Mã lỗi'],
  ['failure_reasons', 'Mã quy tắc lỗi'], ['provider_http_status', 'Mã HTTP nhà cung cấp'],
  ['latency_ms', 'Độ trễ (ms)'], ['load_duration_ms', 'Nạp mô hình (ms)'],
  ['prompt_eval_duration_ms', 'Đọc prompt (ms)'], ['eval_duration_ms', 'Sinh đầu ra (ms)'], ['valid_extraction', 'Đạt kiểm tra đầu ra'],
  ['counts_match_input', 'Khớp số người'], ['has_vietnamese', 'Đạt kiểm tra tiếng Việt'],
];

function parseArgs(args) {
  const options = {};
  for (const arg of args) {
    if (arg === '--help') return { help: true };
    if (arg.startsWith('--models=')) {
      options.models = arg.slice('--models='.length).split(',').map((candidate) => {
        const match = /^(gemini|ollama):([a-z0-9][a-z0-9._:-]{0,59})$/u.exec(candidate);
        if (!match) throw new Error('Nhập mô hình theo dạng nhà-cung-cấp:tên-mô-hình.');
        return { provider: match[1], model: match[2] };
      });
      if (options.models.length !== 2 || JSON.stringify(options.models[0]) === JSON.stringify(options.models[1])) {
        throw new Error('Cần chọn hai mô hình khác nhau.');
      }
    } else if (arg.startsWith('--interval-seconds=')) {
      const value = arg.slice('--interval-seconds='.length);
      if (!/^\d{1,3}$/u.test(value) || Number(value) > 300) throw new Error('Khoảng nghỉ phải từ 0 đến 300 giây.');
      options.intervalSeconds = Number(value);
    } else if (arg.startsWith('--out=') && arg.length > '--out='.length) {
      options.directory = arg.slice('--out='.length);
    } else {
      throw new Error('Tham số không hợp lệ. Dùng --help để xem cách chạy.');
    }
  }
  return options;
}

async function api(token, query, command) {
  const response = await fetch(endpoint + query, {
    method: command ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${token}`, ...(command ? { 'Content-Type': 'application/json' } : {}) },
    ...(command ? { body: JSON.stringify(command) } : {}),
    signal: AbortSignal.timeout(10_000),
  });
  const payload = await response.json();
  return { ok: response.ok, payload, status: response.status };
}

async function runPair(token, sample, models, warmup) {
  let runId;
  const admissionDeadline = Date.now() + pairWaitMs;
  while (!runId && Date.now() < admissionDeadline) {
    const { ok, payload } = await api(token, '', { action: 'compare', request_id: sample.id, models, warmup });
    if (ok) runId = payload.run_id;
    else if (payload.code === 'AI_COMPARISON_BUSY') await delay(3_000);
    else throw new Error(payload.message ?? 'Không thể bắt đầu so sánh.');
  }
  if (!runId) throw new Error('Hàng chờ so sánh chưa trống sau 25 phút.');
  const completionDeadline = Date.now() + pairWaitMs;
  while (Date.now() < completionDeadline) {
    const { ok, payload } = await api(token, `?run_id=${encodeURIComponent(runId)}`);
    if (!ok) throw new Error(payload.message ?? 'Không thể đọc kết quả so sánh.');
    if (payload.status === 'COMPLETED') {
      const rows = payload.results;
      if (rows?.length !== 2 || rows.some(row => row.request_id !== sample.id || row.input_hash !== rows[0].input_hash)) {
        throw new Error('Kết quả không đủ hai mô hình dùng chung đầu vào.');
      }
      return rows.map(row => ({ ...row, case: sample.name, run_id: runId }));
    }
    await delay(3_000);
  }
  throw new Error('Đã hết thời gian chờ kết quả so sánh.');
}

const displayStatus = (status) => status === 'COMPLETED' ? 'Hoàn tất' : 'Thất bại';
const yesNo = (value) => value ? 'Đạt' : 'Chưa đạt';
const measured = (row) => row.latency_ms > 0 || (row.latency_ms === 0 && row.status === 'COMPLETED');
const csvCell = (value) => `"${String(value ?? '').replaceAll('"', '""')}"`;
function csvValue(row, field) {
  if (field === 'status') return displayStatus(row.status);
  if (field === 'latency_ms' && !measured(row)) return null;
  if (field === 'failure_reasons') return row[field]?.join(' · ');
  if (typeof row[field] === 'boolean') return yesNo(row[field]);
  return row[field];
}

function markdownReport(rows) {
  const groups = Map.groupBy(rows, (row) => `${row.provider} / ${row.model}`);
  const stats = [...groups].map(([model, results]) => {
    const durations = results.filter(measured).map(row => row.latency_ms).sort((a, b) => a - b);
    const percentile = (value) => durations[Math.ceil(durations.length * value) - 1] ?? '—';
    const valid = results.filter(row => row.status === 'COMPLETED').length;
    return `| ${model} | ${results.length} | ${valid}/${results.length} | ${percentile(0.5)} | ${percentile(0.95)} |`;
  });
  return [
    '# So sánh mô hình AI trên bộ SOS mẫu', '',
    'Mỗi cặp sử dụng cùng dữ kiện SOS, dự báo thời tiết và hướng dẫn xử lý. Lượt chạy làm nóng đầu tiên của mỗi mô hình được bỏ khỏi báo cáo.',
    'p50 và p95 tính trên các lượt có đo thời gian xử lý, kể cả khi đầu ra thất bại. Kết quả hợp lệ phải đạt các kiểm tra đầu ra, số người và tiếng Việt.',
    'Bộ SOS mẫu đo khả năng tạo đầu ra hợp lệ. Hội đồng có thể đọc cột tóm tắt và nhận định thời tiết trong Grafana để đối chiếu nội dung.', '',
    '| Mô hình | Lượt đo | Hợp lệ | p50 (ms) | p95 (ms) |',
    '| --- | ---: | ---: | ---: | ---: |', ...stats, '',
    '| Tình huống | Mô hình | Kết quả | Mã lỗi | Độ trễ (ms) |',
    '| --- | --- | --- | --- | ---: |',
    ...rows.map(row => `| ${row.case} | ${row.model} | ${displayStatus(row.status)} | ${row.error_code ?? '—'} | ${measured(row) ? row.latency_ms : '—'} |`),
    '',
  ].join('\n');
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log('Chạy từ máy chủ cục bộ: node backend/scripts/dev/compare-ai-sos-local.mjs [--models=gemini:tên-a,ollama:tên-b] [--interval-seconds=30] [--out=thư-mục-mới]');
    return;
  }
  const token = process.env.AI_CONSOLE_TOKEN || dotenv.parse(await readFile(new URL('../../.env', import.meta.url))).AI_CONSOLE_TOKEN;
  if (!token) throw new Error('Thiếu AI_CONSOLE_TOKEN trong cấu hình cục bộ.');
  const directory = options.directory ?? `ai-comparison-${new Date().toISOString().replaceAll(':', '-')}`;
  await mkdir(directory);
  const warmup = await runPair(token, cases[0], options.models, true);
  // Freeze model selection so a concurrent change in Grafana cannot alter the rest of an export.
  const models = warmup.map(({ provider, model }) => ({ provider, model }));
  console.log('Đã chạy lượt làm nóng. Đang đo bảy tình huống SOS mẫu.');
  const measurements = [];
  for (const sample of cases) {
    if (options.intervalSeconds) await delay(options.intervalSeconds * 1000);
    measurements.push(...await runPair(token, sample, models, false));
  }
  const csv = [outputFields.map(([, title]) => csvCell(title)).join(','),
    ...measurements.map(row => outputFields.map(([field]) => csvCell(csvValue(row, field))).join(',')), '',
  ].join('\r\n');
  await writeFile(join(directory, 'so-sanh-ai.csv'), '\uFEFF' + csv, { flag: 'wx' });
  await writeFile(join(directory, 'so-sanh-ai.md'), markdownReport(measurements), { flag: 'wx' });
  console.log(`Đã xuất CSV và Markdown vào ${directory}.`);
}

main().catch((error) => {
  console.error(error instanceof Error && !error.cause && error.message !== 'fetch failed' && !error.code
    ? error.message : 'Không thể hoàn thành phép đo. Kiểm tra API cục bộ và thư mục xuất.');
  process.exitCode = 1;
});
