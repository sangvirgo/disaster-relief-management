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
