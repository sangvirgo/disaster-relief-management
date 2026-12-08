import { Body, Controller, Get, Header, Headers, HttpCode, Post, Query } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { AiAdvisoryService } from './ai-advisory.service';
import { AiConsoleSettings, checkConsoleToken, consoleError } from './ai-console-settings';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

@ApiExcludeController()
@Controller('internal/ai-console')
export class AiConsoleController {
  constructor(private readonly settings: AiConsoleSettings, private readonly advisory: AiAdvisoryService) {}

  private authorize(token: string | undefined, user: string | undefined, authorization: string | undefined): string {
    if (token === undefined && user === undefined && authorization?.startsWith('Bearer ')) {
      checkConsoleToken(process.env.AI_CONSOLE_TOKEN, authorization.slice(7));
      return 'host';
    }
    checkConsoleToken(process.env.AI_CONSOLE_TOKEN, token);
    const operators = (process.env.AI_CONSOLE_GRAFANA_USERS ?? 'admin').split(',').map((value) => value.trim());
    if (!user || !/^[a-zA-Z0-9_.@+-]{1,128}$/u.test(user) || !operators.includes(user)) {
      throw consoleError('AI_CONSOLE_FORBIDDEN', 403, 'Tài khoản Grafana này không được phép điều khiển AI.');
    }
    return user;
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  async read(@Headers('x-ai-console-token') token: string, @Headers('x-grafana-user') user: string,
    @Headers('authorization') authorization: string, @Query('run_id') runId?: string) {
    this.authorize(token, user, authorization);
    if (runId !== undefined) {
      if (!UUID.test(runId)) throw consoleError('AI_CONSOLE_INVALID_INPUT', 400, 'Mã lượt so sánh không hợp lệ.');
      return this.advisory.readComparison(runId);
    }
    return { ...await this.settings.current(), allowed_models: this.settings.models, allowed_gemini_models: this.advisory.geminiComparisonModels() };
  }

  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async execute(@Headers('x-ai-console-token') token: string, @Headers('x-grafana-user') user: string, @Body() command: unknown,
    @Headers('authorization') authorization?: string) {
    const actor = this.authorize(token, user, authorization);
    if (!command || typeof command !== 'object' || Array.isArray(command)) {
      throw consoleError('AI_CONSOLE_INVALID_INPUT', 400, 'Dữ liệu điều khiển AI không hợp lệ.');
    }
    const { action, value, request_id: requestId, models, warmup, count, interval_seconds: intervalSeconds } = command as Record<string, unknown>;
    if (action === 'set_provider' && (value === 'gemini' || value === 'ollama')) {
      return { ...await this.settings.update({ provider: value }, actor), message: 'Đã đổi nhà cung cấp AI.' };
    }
    if (action === 'set_model') {
      return { ...await this.settings.update({ model: this.settings.requireModel(value) }, actor), message: 'Đã đổi mô hình Ollama.' };
    }
    if (action === 'set_shadow' && typeof value === 'boolean') {
      return { ...await this.settings.update({ shadow_enabled: value }, actor), message: value ? 'Đã bật so sánh bóng.' : 'Đã tắt so sánh bóng.' };
    }
    if (action === 'cancel_comparisons') {
      const pending = this.advisory.cancelComparisons();
      return { cancelled: pending, message: pending ? 'Sẽ dừng sau lượt đang chạy.' : 'Không có hàng đợi so sánh nào.' };
    }
    if (action === 'compare_all') {
      if (typeof intervalSeconds !== 'number' || !Number.isInteger(intervalSeconds) || intervalSeconds < 0 || intervalSeconds > 300) {
        throw consoleError('AI_CONSOLE_INVALID_INPUT', 400, 'Chọn khoảng nghỉ từ 0 đến 300 giây.');
      }
      return {
        ...await this.advisory.startPendingComparisons(intervalSeconds, models, actor),
        message: 'Đã xếp hàng các SOS chưa so sánh.',
      };
    }
    if (action === 'compare_recent') {
      if (typeof count !== 'number' || !Number.isInteger(count) || count < 2 || count > 20 ||
          typeof intervalSeconds !== 'number' || !Number.isInteger(intervalSeconds) || intervalSeconds < 0 || intervalSeconds > 300) {
        throw consoleError('AI_CONSOLE_INVALID_INPUT', 400, 'Chọn từ 2 đến 20 SOS và khoảng nghỉ từ 0 đến 300 giây.');
      }
      return {
        ...await this.advisory.startRecentComparisons(count, intervalSeconds, models, actor),
        message: 'Đã xếp hàng các lượt so sánh SOS.',
      };
    }
    if (action === 'compare' && typeof requestId === 'string' && UUID.test(requestId)
        && (warmup === undefined || (actor === 'host' && typeof warmup === 'boolean'))) {
      return { run_id: await this.advisory.startComparison(requestId, models, actor, warmup === true), message: 'Đã bắt đầu so sánh mô hình cho SOS.' };
    }
    throw consoleError('AI_CONSOLE_INVALID_INPUT', 400, 'Thao tác hoặc giá trị điều khiển AI không hợp lệ.');
  }
}
