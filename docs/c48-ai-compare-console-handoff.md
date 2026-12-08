# C48 Grafana AI comparison console handoff

Baseline checked on 2026-12-06 against `fd733bc`. The implementation is in the working tree. See the [project context](c48-project-context.md), [technology plan, §12 and Appendix A](c48-technology-and-delivery-plan.md), and [deployment runbook](c48-deployment-runbook.md#ai-comparison-console-in-grafana). This work supports FR-AI-05 and FR-AI-06. Human review and dispatch authority remain with the coordinator.

## Implemented

| Phase | Deliverable |
| --- | --- |
| View | The Response scrape exposes `c48_ai_mode{provider,model}` with bounded provider and model labels. The provisioned Vietnamese overview adds the selected mode, provider latency p50/p95 by model, the 24-hour invalid-output rate, and advisory runs by source. |
| Switch | `AddAiConsoleSettings1796951000000` creates singleton settings and append-only audit tables with explicit grants to the existing Response database role. Settings start with the environment defaults. Updates serialize in PostgreSQL and append the previous value, new value and operator in the same transaction. The worker and metrics share a three-second cache. Ollama-only operational runs bypass Gemini credentials and daily budget. |
| Compare | `AddAiAdvisoryComparison1796951000001` adds separate append-only comparison rows. A manual pair captures one sanitized SOS and weather snapshot. Automatic shadow runs reuse the actual primary call and run a second Ollama model in the background. Each pair shares the input, instructions and temperature 0. Rows record the input hash, provider, model, output checks, provider error code, latency and prompt version. The coordinator continues to read and review `ai_advisory`. |
| Benchmark | [compare-ai-sos-local.mjs](../backend/scripts/dev/compare-ai-sos-local.mjs) calls the primary Response API on loopback for the seven declared AI-seed SOS records. It fixes the model pair, preloads local models before timing, excludes the first pair from the report, and exports Vietnamese CSV and Markdown. |

The console dashboard has four confirmed actions and two comparison tables. Grafana supplies the operator login through `X-Grafana-User` and the server-side token through its native HTTP datasource proxy. Response compares the token in constant time and limits Grafana users by login. A host benchmark can use the same token as a bearer credential. Nginx already returns 404 for the internal route family. The two endpoints are excluded from the public OpenAPI export. The PostgreSQL datasource uses a separate login with explicit SELECT on `ai_advisory` and `ai_advisory_comparison`. Identity permissions and roles were not changed.

## Decisions and release dependencies

- `AI_CONSOLE_TOKEN` and `AI_GRAFANA_DB_PASSWORD` are independent secret values injected through Grafana `secureJsonData`. The token defaults to disabled and an empty reader password leaves the reader role unable to log in. `AI_CONSOLE_GRAFANA_USERS` defaults to `admin`. `AI_MODEL_ALLOWLIST` accepts comma-separated Ollama names and includes the startup model. Selection and manual comparisons verify that tags are installed and fit the 1 GiB on-disk limit. The existing Ollama memory limit is 1.75 GiB with one resident model. On-disk model size alone cannot establish runtime memory consumption.
- Run the existing database init job and both Response migrations before enabling the dashboard. They are additive. Keep audit and comparison history during rollout and rollback. Their down paths refuse to drop populated history. Change an active setting back through Grafana before disabling the profile or rotating its token.
- Grafana 13.2.6 provisions Business Forms 6.3.6 and Infinity 4.1.8. Initial server startup needs access to the Grafana plugin catalog. Infinity supplies the datasource type for Grafana's native proxy. Its separate backend query path is restricted through its allowed-hosts configuration. Grafana OSS organization members can query a datasource regardless of dashboard folder permissions. Keep the console organization restricted to trusted operators with synthetic demo data. [Business Forms release notes](https://github.com/grafana/business-forms/blob/main/CHANGELOG.md) · [Infinity catalog](https://grafana.com/grafana/plugins/yesoreyeram-infinity-datasource/) · [Grafana datasource permissions](https://grafana.com/docs/grafana/latest/administration/data-source-management/)
- Shadow comparison samples eligible successful primary runs when the comparison slot is free. Ollama mode chooses the first different local model from the allowlist. Gemini mode chooses the selected Ollama model. In-flight comparisons are process-local and can be interrupted by a restart. The two result rows are inserted together. Percentiles describe observed run latency and output checks describe validity. Evaluation of semantic accuracy requires independent labels.

## Verification actually performed

| Check | Result |
| --- | --- |
| Jest for `apps/response/test` and `packages/technical/test` with `C48_AI_LIVE_CHECK=0` | **552 passed, 8 skipped** in 91 suites, with 90 suites passing and one live suite skipped. The initial sandbox run denied loopback binds with `EPERM`. The rerun used the installed Jest outside the sandbox, with no package installation. |
| AI worker spec near the former line 496 | The mocked SQL parameters now have an explicit array type. The spec passed in the Jest run. |
| `tsc -p apps/response/tsconfig.app.json --noEmit` and `tsc -p tsconfig.test.json --noEmit` | Both passed. The Jest run covered the test sources. |
| Backend ESLint | Passed with zero errors and 14 existing unused-code warnings. |
| `node scripts/build/check-compose-env.mjs --static` | Passed the static YAML, environment allowlist, template and profile checks for 19 services. Docker rendering was skipped in the resumed session per the explicit no-Compose constraint. |
| Dashboard JSON and Grafana provisioning | Both dashboards parsed. Four confirmation options and all form scripts were checked. The two provisioned secret fields reference environment variables. |
| Benchmark script | Syntax and help passed. An offline stub checked one excluded warm-up pair, seven distinct measured SOS pairs, 14 CSV data rows and the Markdown totals. The stub files were removed. |
| Other checks | Public OpenAPI check passed for 31 Identity, 114 Response and 96 Logistics operations. The database init script passed `bash -n`. The working diff passed `git diff --check`. |

Before the no-download and no-Compose instruction, an earlier local build passed checks for Grafana plugin loading, authenticated proxy POST, the mode gauge, nginx 404, SQL panels and denial of audit reads by the Grafana datasource. That smoke preceded the final Ollama model validation and shadow selection changes. It is partial evidence. The real seven-SOS benchmark was not completed. The local database lacked the seven AI sample rows, and the previous session's seed job reported a missing local Identity image. Runtime validation was not retried under the new restriction. No measured model quality or latency figures were produced.

## Dashboard revision on 2026-12-06

The four form submissions use the request context's `formValue` object. The official context page mixes function syntax with an object example. The upstream panel implementation assigns the result of `getFormValue()` to the request context and supplies `panel.response` when the plugin performs the request. The dashboard uses code-only requests and checks the `Response` returned by its own same-origin fetch. Initial loading seeds the confirmation baseline with `setInitial`. Successful setting changes reload their form and refresh the dashboard. A successful comparison resets its selections with `setFormValue` and `setInitial` and pins the returned run ID. Notifications use fixed Vietnamese text selected by HTTP status or known application code. [Plugin catalog and version](https://grafana.com/grafana/plugins/volkovlabs-form-panel/) · [6.3.6 changelog](https://grafana.com/grafana/plugins/volkovlabs-form-panel/changelog/) · [Context parameters](https://grafana.com/docs/plugins/volkovlabs-form-panel/latest/custom-code/context-parameters/) · [Custom requests](https://grafana.com/docs/plugins/volkovlabs-form-panel/latest/features/custom-requests/) · [Upstream form implementation](https://github.com/grafana/business-forms/blob/main/src/components/FormPanel/FormPanel.tsx) · [Upstream confirmation example](https://github.com/grafana/business-forms/blob/main/provisioning/dashboards/buttons.json)

The first row shows the primary provider, the active Ollama model in Ollama mode, the shadow setting and the completed comparison pairs recorded in the past 24 hours, excluding warm-ups. In Gemini mode the Ollama stat shows that Gemini is primary. The settings form below shows the configured Ollama fallback. Prometheus stats update after the next scrape and dashboard refresh. The picker lists the 50 latest received SOS records with an eight-character ID prefix, Vietnam time and the most recent AI status. PostgreSQL uses the existing reader with additional column-level grants for SOS IDs and reception times and for the shadow flag. The API supplies both model menus from `allowed_models`. Use **Mặc định** in both fields to use the configured Gemini and Ollama pair, or select two different Ollama tags for a local pair. [Business Forms select options](https://grafana.com/docs/plugins/volkovlabs-form-panel/latest/form-elements/select-with-options/)

The latest submitted run stays selected while it is processing. Its two result rows share a run ID and are displayed in slot order. The paginated history lists up to 200 model results in the selected time range. The run link opens the full pair. Table messages distinguish an empty selection, a submitted run whose results are absent, and an empty history. The two tables report output checks and observed latency. Their validity checks alone cannot establish model accuracy. [Grafana table options](https://grafana.com/docs/grafana/latest/visualizations/panels-visualizations/visualizations/table/)

### Checks for this revision

- Dashboard JSON parsed. All eight form snippets passed `node --check` in a function wrapper. Structural checks covered the form controls, confirmation fields, stats, table pagination and hidden run variable.
- A temporary Node harness reproduced the original `TypeError` and passed after the revision. It covered all four submit handlers, API-supplied options, default and explicit pairs, missing and duplicate selections, permission denial, a busy comparison, form reset and run selection.
- Four existing Jest suites passed with eight tests covering console actions, settings, comparisons and metrics. The static Compose check passed for 19 services. `bash -n` for `db-init` and `git diff --check` passed.
- Live Grafana rendering, AJAX notifications, SQL grants and query results, populated pickers, history navigation and pagination remain to be verified on an authorized deployment. The installed plugin package was not run locally.

### Verify after deployment

With the revised files present in `/opt/c48` and the Response migrations already applied, run the existing init job before opening the dashboard. This step also applies to fresh deployments because pre-migration init skips tables that do not yet exist. Recreate Grafana to pick up the provisioned files and current datasource environment. Recreate Response too if its environment has changed.

```bash
cd /opt/c48
source backend/scripts/dev/lib.sh
main_compose run --rm db-init
main_compose --profile observability up -d --no-deps --force-recreate response-api grafana
```

1. Open **Điều khiển và so sánh AI** with an allowed Grafana account. Check that the four stats load, the SOS and model lists populate, and the labels, buttons and error notifications fit the panels. With no comparison data, verify that both tables display Vietnamese guidance.
2. Open each settings confirmation, verify the old and new values, and cancel once. Confirm an authorized change, verify the audit entry and refreshed values, then restore the original setting. Verify that a Grafana account outside the allowlist receives a Vietnamese permission error.
3. On a synthetic SOS, run the default pair and then two distinct allowed Ollama models. Verify the success notification and form reset. While a run is pending, the detail table should show a waiting message and never display a previous run for that SOS. After completion, verify two rows, a shared input hash, formatted latency and dates, and the corresponding history link. Verify a failed output displays red only for its failed checks or error.
4. Verify that the SQL datasource can read the SOS selector and shadow status without access to contact fields or the settings audit. For a synthetic advisory, enable shadow sampling and check that its additional result appears in comparison history and the operational advisory remains available for coordinator review. Run the seven-record benchmark only after the declared synthetic samples are available in the approved demo stack.


## Comparison diagnostics revision on 2026-12-07

### Findings

- The reported Gemini result with matching counts and both validity and Vietnamese checks false is consistent with a missing, mistyped or unaccented display field. The shared validator checks the summary and weather impact, plus each indicator and priority reason. The summary requires 20–500 characters. The weather impact must be nonempty, at most 500 characters, and must describe the forward window if it mentions 24 hours. At most 12 indicators of up to 80 characters and six priority reasons of up to 160 characters are accepted. Known indicator codes are translated before validation. Facts must be an object whose known count and boolean fields have the expected types and ranges. Confidence must be between zero and one. Priority and score must agree, including paired nulls for abstention. Count matching checks returned counts against known input and tolerates omitted counts.
- The structured generation schema requires the top-level fields and defines the types, nullable score and priority, and priority enum. The prose prompt describes Vietnamese output, count grounding, priority bands and weather constraints. Some application rules, including per-field Vietnamese characters and score agreement, are enforced only by the validator. The old language heuristic rejected valid short phrases whose sole signal was `đ`, such as `Đang đi`. It now recognizes `đ/Đ` and Vietnamese vowel marks. This remains a character-based check.
- The Gemini comparison now uses the same 2,048-token single-SOS request as the operational path. The old comparison used 1,024 tokens. Both paths read text parts in order, excluding thought parts. The comparison identifies invalid JSON and malformed output that reached the provider token cap. The supplied production rows have no rejected payloads or exact validation codes, so the root cause of the reported comparison failure and the five operational failures remains unconfirmed.
- The comparison and operational Ollama requests already had the same system and user message structure. Both now use one shared request builder. Before measuring an independent slot, the comparison preloads the model and warms the exact SOS prompt with one generated token. Each of those stages and the measured request has a 240-second cap. The reused operational primary in a shadow pair records its actual observation. Its existing timeout remains in effect. An HTTP 500 and a roughly 90-second client latency cannot by themselves establish the Ollama process's cause of failure or prove cache behavior.

### Data and dashboard

Apply `AddAiComparisonDiagnostics1796951000002` before deploying the updated Response API and dashboard. It preserves prior rows and adds `failure_reasons`, optional HTTP status and optional load, prompt-evaluation and generation durations in milliseconds. Response has SELECT and INSERT, Grafana has SELECT and the append-only trigger still guards the table. Keep the migration applied when rolling back the image. Its down path refuses to remove recorded diagnostics.

New rows keep a bounded, redacted projection of parsed objects, including invalid objects. Unknown keys and mistyped fields are discarded. Raw response text, provider error bodies and thought parts are excluded. Missing or unparseable objects have null extraction. Codes never contain SOS text. Historical reasons remain empty. Ollama uses `AI_OLLAMA_TIMEOUT`, `AI_OLLAMA_NETWORK` and `AI_OLLAMA_HTTP`. Preparation failures carry `OLLAMA_PRELOAD` or `OLLAMA_WARMUP` and a zero latency sentinel because measurement did not start. The measured load duration can be near zero after preloading. The three short settings panels and the `Chưa dùng Ollama` stat are part of the updated dashboard. Both result tables translate failure reasons. The detail table adds the three provider durations.

### Verification performed locally

- Node 26.11.1 used the installed dependencies. Jest for `apps/response/test` and `packages/technical/test` with `C48_AI_LIVE_CHECK=0` passed 561 tests across 91 suites. The live quality suite skipped eight tests. Regression tests exercised warm-up order, identical prompts, the Vietnamese character edge case, invalid-output redaction, distinct Ollama failure codes, the Gemini allowlist, thought parts and token truncation.
- The Response application and backend test `tsc --noEmit` checks passed. The static Compose check passed for 19 services. Dashboard JSON parsing, eight form scripts, an offline model selection harness, benchmark syntax and help, database init shell syntax, and `git diff --check` passed. An offline benchmark stub confirmed one excluded warm-up pair, seven reported pairs, 14 CSV data rows and the diagnostic and percentile columns.

### Verify after deployment

1. Apply the migration through the normal release. Check that the Response role can insert and select comparison rows, that the Grafana reader can select the new columns and cannot write, and that prior rows still display. Confirm the reduced form heights and status label in the running Grafana plugin.
2. Run the default pair on a synthetic SOS, then use explicit allowed choices for all three provider combinations. Verify two rows per run, matching input hashes, Vietnamese diagnostics, and the provider durations. Check whether Ollama's measured prompt-evaluation time falls after warm-up and whether preloads or competing operational calls cause reloads or cache eviction.
3. If Gemini fails again, inspect the new reason codes first and inspect the bounded field projection only in the approved synthetic environment. Compare the failure rule with a single-SOS operational run or a batched run as applicable. The comparison suite does not establish operational failure rates or output accuracy.


### Batch comparison follow-up

The Grafana form can compare a selected SOS or queue the most recent 5, 10 or 20 SOS with a selected interval from zero to five minutes. The API validates the bounds and model allowlists. The queue reserves the comparison slot across its rest periods, runs pairs serially and stores each pair as it completes. It returns the first run ID and the actual number queued when fewer SOS exist. The browser can close after submission. A Response process restart loses pending entries. Existing comparisons and history need only the diagnostics migration above. The three settings panels now use height 4, and the comparison form and detail table are also shorter.

The CLI benchmark accepts `--interval-seconds=0..300` and keeps its seven synthetic sample cases. Local checks passed with 563 Jest tests and eight live tests skipped, both TypeScript checks, static Compose, the offline Grafana submission harness and a stubbed CLI run that verified the interval. After deployment, submit a batch on the demo stack, wait through one configured interval, and check the appearance order and record count in comparison history.


### Prompt v21 and reproduced invalid output

Two previously captured Gemini fixtures in `docs/backend/seed/fixtures` omit both `suggested_priority` and `weather_impact`. An operational regression test now uses those fixtures without supplying either field by hand. The shared normalization derives a missing priority from an in-range integer score, preserves an explicit priority for consistency validation, and uses the fixed Vietnamese no-forecast sentence when the input forecast is null. A missing weather assessment still fails when forecast data is available. Prompt v21 makes the no-forecast exception explicit and names the actual `weather` input field. Old prompt results retain their recorded version.

The historical fixtures establish one invalid-output path. The more recent failed comparison had no retained extraction, so its exact rule remains unknown. The displayed Ollama HTTP 500 also lacks enough information to determine its cause. Rerun a synthetic SOS after the release and check the time-bounded preload, warm-up and measured calls using the result's error code, HTTP status and phase diagnosis.


## 2026-12-08: separate prompts (v23) and dashboard reading order

- `ai-advisory-prompts.ts` holds one prompt per provider. Gemini keeps the full rules, regrouped by output field. Ollama gets a short prompt, an input without nulls and weather bookkeeping, at most 3 indicators and 2 priority reasons, and 640 output tokens. Both pass the same validator. The stored `input_hash` identifies the shared snapshot, not the exact bytes sent to Ollama.
- The dashboard places the two models side by side (see the runbook). Comparison latency for Ollama is measured after preload and warm-up, so it does not show the prompt-reading time an operational cold call pays. State this when quoting the numbers in the report.
- Checked: full backend and web tests; the opt-in Gemini live check with synthetic cases (8 of 8, two runs); SQL of panels 5, 11, 12 and 13 on PostgreSQL with temporary rows.
- Not checked: the Ollama prompt against a real model (speed and Vietnamese output quality), and rendering in a live Grafana. Next task: after deployment, run a batch comparison and compare pass rate and latency with the v22 rows.

### v24 follow-up (same day)

The first v23 runs on production showed Ollama at 32–38 s and 2 of 4 results rejected with `PRIORITY_SCORE_PAIR`. The Ollama schema no longer asks for `suggested_priority` (the server derives it from the score) or, without a forecast, for `weather_impact`; it allows 2 indicators and 1 reason. When quoting results, note that the priority label of Ollama is derived, so its label/score consistency is not a model measurement.

### Compare all pending SOS

The comparison form offers "Tất cả SOS chưa so sánh" (`compare_all`) and "Dừng hàng đợi đang chạy" (`cancel_comparisons`). Pending means no completed or invalid-output result for both selected models with the current prompt version; at most 500 per submission, newest first. The queue is still process-local, so a restart or deployment drops it; submitting again resumes. A stop takes effect after the running pair (and after a rest period already under way). Each pair spends one Gemini call from the daily budget. The summary table 3A is grouped by prompt version. The v24 Ollama prompt has not been run against a real model; verify on the deployed dashboard.

### v25 and per-SOS evaluation

On v24, 12 production pairs all passed the format checks, but Ollama matched Gemini's priority in only 5: supply-only SOS were rated P1/P2, scores were only 45 or 70, and some summaries added causes. v25 replaces the band list with an ordered decision list and forbids unreported causes. It was tuned on those demo SOS, so agreement measured on the same records is optimistic. The new dashboard section uses Gemini as the reference, not human labels. The former sections 3 and 4 are now 4 and 5.

### v25 rejected, v26 restores the v24 Ollama prompt

v25 on production (10 pairs): format checks passed, but priority matched Gemini in 1 of 10, summaries copied the rule keywords as invented facts (serious injury, unconsciousness, collapsed house), and two SOS with trapped or flooded people were rated P4. v26 is the v24 text again. Do not list danger keywords in the small model's prompt, and do not tune it further without reading real outputs. Format validity does not detect this failure.
