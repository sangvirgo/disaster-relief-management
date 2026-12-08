import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { load } from 'js-yaml';

const infra = new URL('../../infra/', import.meta.url).pathname;
const read = (path) => readFileSync(join(infra, path), 'utf8');

test('alert rules cover the required conditions and read in Vietnamese', () => {
  const groups = load(read('observability/rules.yml')).groups;
  const rules = groups.flatMap((group) => group.rules);
  const names = rules.map((rule) => rule.alert);
  for (const required of ['TargetDown', 'DiskAlmostFull', 'MemoryLow', 'SwapHigh', 'ApiServerErrors', 'PostgresConnectionsNearLimit',
    'ContainerRestarting', 'BackupTooOld', 'ApiLatencyHigh', 'GeminiMostCallsFailing', 'GeminiKeyQuotaExceeded', 'GeminiKeyRejected', 'AiDailyLimitNear']) assert.ok(names.includes(required), `${required} is missing`);
  assert.equal(new Set(names).size, names.length, 'alert names must be unique');
  for (const rule of rules) {
    assert.ok(['warning', 'critical'].includes(rule.labels?.severity), `${rule.alert} needs a severity`);
    assert.match(rule.annotations.summary, /[ăâđêôơưáàảãạéèíìóòúùýỳ]|\b(?:không|cho|của|đã|lần)\b/iu, `${rule.alert} summary must be Vietnamese`);
    assert.ok(rule.annotations.description, `${rule.alert} needs a description`);
  }
  const byName = Object.fromEntries(rules.map((rule) => [rule.alert, rule]));
  assert.match(byName.DiskAlmostFull.expr, /> 0\.80/u);
  assert.match(byName.BackupTooOld.expr, /26 \* 3600/u);
  assert.match(byName.PostgresConnectionsNearLimit.expr, /> 0\.80/u);
});

test('Prometheus scrapes the services on the internal network with the ports Compose publishes', () => {
  const config = load(read('observability/prometheus.yml'));
  const targets = Object.fromEntries(config.scrape_configs.map((job) => [job.job_name, job.static_configs[0].targets[0]]));
  assert.deepEqual(targets, {
    prometheus: 'localhost:9090', alertmanager: 'alertmanager:9093', node: 'node-exporter:9100', postgres: 'postgres-exporter:9187',
    'identity-api': 'identity-api:3001', 'response-api': 'response-api:3002', 'logistics-api': 'logistics-api:3003',
  });
  assert.deepEqual(config.alerting.alertmanagers[0].static_configs[0].targets, ['alertmanager:9093']);
});

test('the dashboard is valid, uses the provisioned data source and covers the requested areas', () => {
  const dashboard = JSON.parse(read('observability/grafana/dashboards/c48-overview.json'));
  const datasource = load(read('observability/grafana/provisioning/datasources/prometheus.yml')).datasources[0];
  const panels = dashboard.panels.filter((panel) => panel.type !== 'row' && panel.type !== 'text');
  assert.ok(panels.length >= 20);
  for (const panel of panels) assert.equal(panel.datasource.uid, datasource.uid, `${panel.title} must use the provisioned data source`);
  const titles = dashboard.panels.filter((panel) => panel.type === 'row').map((panel) => panel.title).join('|');
  for (const area of ['Sao lưu', 'Hạ tầng', 'API', 'PostgreSQL']) assert.ok(titles.includes(area), `row for ${area}`);
  const expressions = panels.flatMap((panel) => panel.targets.map((target) => target.expr)).join('\n');
  for (const metric of ['c48_backup_last_success_timestamp_seconds', 'c48_sos_requests', 'c48_http_request_duration_seconds_bucket', 'pg_stat_activity_count']) {
    assert.ok(expressions.includes(metric), `dashboard must chart ${metric}`);
  }
  // The reset button only links to the GitHub Actions workflow (write access to the repository, typed RESET); Grafana itself never runs it.
  const resetUrl = /^https:\/\/github\.com\/[^/]+\/[^/]+\/actions\/workflows\/reset-demo\.yml$/u;
  assert.ok(dashboard.links.some((link) => resetUrl.test(link.url)), 'dashboard link to the reset workflow');
  const ids = dashboard.panels.map((panel) => panel.id);
  assert.equal(new Set(ids).size, ids.length, 'panel ids are unique');
});

test('nginx never routes /metrics to the Internet', () => {
  assert.match(read('nginx/nginx.conf'), /location = \/metrics \{\s*return 404;/u);
});

test('the Alertmanager and Grafana entrypoints refuse unsafe settings', () => {
  const run = (script, env) => spawnSync('sh', [join(infra, 'observability', script)], { encoding: 'utf8', env: { PATH: process.env.PATH, ...env } });
  const badChat = run('alertmanager-entrypoint.sh', { TELEGRAM_BOT_TOKEN: 'x', TELEGRAM_CHAT_ID: '12;rm -rf /' });
  assert.notEqual(badChat.status, 0);
  assert.match(badChat.stderr, /must be a number/u);
  const noPassword = run('grafana-entrypoint.sh', { GF_SECURITY_ADMIN_PASSWORD: '' });
  assert.notEqual(noPassword.status, 0);
  assert.match(noPassword.stderr, /refusing to start/u);
});

test('container-metrics lists long-running containers only and skips one-shot jobs', () => {
  const root = mkdtempSync(join(tmpdir(), 'c48-metrics-'));
  try {
    const bin = join(root, 'docker');
    writeFileSync(bin, `#!/usr/bin/env bash
case "$1" in
  ps) printf 'id1\\nid2\\nid3\\n' ;;
  inspect) printf '/reliva-web 0 true false unless-stopped\\n/reliva-response-api 4 false true unless-stopped\\n/reliva-identity-migrate 0 false false no\\n' ;;
  stats) printf 'reliva-web 12.5MiB / 64MiB\\nreliva-ollama 1.375GiB / 1.75GiB\\nbad\\"name 1KiB / 2KiB\\n' ;;
esac
`);
    chmodSync(bin, 0o755);
    const result = spawnSync('bash', [join(new URL('../deploy/container-metrics', import.meta.url).pathname)], {
      encoding: 'utf8', env: { PATH: process.env.PATH, C48_METRICS_DIR: join(root, 'm'), C48_DOCKER_BIN: bin },
    });
    assert.equal(result.status, 0, result.stderr);
    const text = readFileSync(join(root, 'm/c48_container.prom'), 'utf8');
    assert.match(text, /^c48_container_restart_count\{name="reliva-response-api"\} 4$/mu);
    assert.match(text, /^c48_container_running\{name="reliva-response-api"\} 0$/mu);
    assert.match(text, /^c48_container_oom_killed\{name="reliva-response-api"\} 1$/mu);
    assert.match(text, /^c48_container_running\{name="reliva-web"\} 1$/mu);
    assert.doesNotMatch(text, /migrate/u);
    assert.match(text, /^c48_container_memory_bytes\{name="reliva-web"\} 13107200$/mu);
    assert.match(text, /^c48_container_memory_bytes\{name="reliva-ollama"\} 1476395008$/mu);
    assert.doesNotMatch(text, /bad/u);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('AI comparison tables open the latest run if the dashboard has no valid run ID', () => {
  const dashboard = JSON.parse(read('observability/grafana/dashboards/c48-ai-console.json'));
  const queries = [5, 11, 13].map((id) => dashboard.panels.find((panel) => panel.id === id).targets[0].rawSql);
  const selection = (sql) => sql.split('\nSELECT\n')[0];
  for (const sql of queries) {
    assert.equal(selection(sql), selection(queries[0]), 'all detail tables must show the same run');
    assert.match(sql, /substring\(\s*\(ARRAY\[\$\{run_id:sqlstring\}\]::text\[\]\)\[1\]\s+FROM '[^']+'\s*\)::uuid/u);
    assert.doesNotMatch(sql, /\$\{run_id:sqlstring\}::uuid/u);
    assert.match(sql, /WHERE recent\.slot = 1 AND recent\.source <> 'warmup' AND \$__timeFilter\(recent\.created_at\)/u);
    assert.match(sql, /ORDER BY recent\.created_at DESC, recent\.run_id DESC\s+LIMIT 1/u);
    assert.match(sql, /LEFT JOIN ai_advisory_comparison c ON c\.run_id = s\.run_id/u);
  }
});

test('AI comparison charts use paired latency, measured time series and outcome counts', () => {
  const dashboard = JSON.parse(read('observability/grafana/dashboards/c48-ai-console.json'));
  const { panels } = dashboard;
  const line = panels.find((panel) => panel.id === 14);
  const pair = panels.find((panel) => panel.id === 15);
  const outcomes = panels.find((panel) => panel.id === 16);
  assert.equal(line?.type, 'timeseries');
  assert.equal(line.targets[0].format, 'time_series');
  assert.match(line.targets[0].rawSql, /\$__timeGroupAlias\(created_at, '15m'\)/u);
  assert.match(line.targets[0].rawSql, /percentile_disc\(0\.5\)/u);
  assert.match(line.targets[0].rawSql, /status = 'COMPLETED'/u);
  assert.equal(pair?.type, 'barchart');
  const detail = panels.find((panel) => panel.id === 5).targets[0].rawSql;
  assert.equal(pair.targets[0].rawSql.split('\nSELECT\n')[0], detail.split('\nSELECT\n')[0]);
  assert.match(pair.targets[0].rawSql, /c\.run_id = s\.run_id AND c\.status = 'COMPLETED'/u);
  assert.equal(outcomes?.options.stacking, 'normal');
  assert.match(outcomes.targets[0].rawSql, /count\(\*\) FILTER \(WHERE error_code = 'AI_INVALID_OUTPUT'\)/u);
  // Reading order: the selected run first, then the multi-run charts used in the report.
  const detailY = panels.find((p) => p.id === 5).gridPos.y;
  assert.ok(pair.gridPos.y === detailY && [line, outcomes].every((panel) => panel.gridPos.y > detailY));
});
