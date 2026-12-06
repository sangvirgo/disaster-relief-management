import { describe, expect, it, jest } from '@jest/globals';
import { AiConsoleController } from '../src/ai/ai-console.controller';
import type { AiConsoleSettings } from '../src/ai/ai-console-settings';
import type { AiAdvisoryService } from '../src/ai/ai-advisory.service';

describe('AI console', () => {
  it('checks the token and Grafana operator before accepting fixed actions', async () => {
    const previous = process.env.AI_CONSOLE_TOKEN;
    process.env.AI_CONSOLE_TOKEN = 'test-console-token';
    const update = jest.fn();
    const controller = new AiConsoleController({ update } as unknown as AiConsoleSettings, {} as AiAdvisoryService);
    try {
      await expect(controller.execute('incorrect', 'admin', {})).rejects.toMatchObject({ code: 'AI_CONSOLE_UNAUTHORIZED', userMessage: expect.stringContaining('không hợp lệ') });
      await expect(controller.execute('test-console-token', 'viewer', {})).rejects.toMatchObject({ code: 'AI_CONSOLE_FORBIDDEN' });
      await expect(controller.execute('test-console-token', 'admin', { action: 'set_provider', value: 'unknown' })).rejects.toMatchObject({ code: 'AI_CONSOLE_INVALID_INPUT' });
      expect(update).not.toHaveBeenCalled();
      await expect(controller.execute('test-console-token', 'admin', { action: 'set_provider', value: 'ollama' })).resolves.toMatchObject({ message: 'Đã đổi nhà cung cấp AI.' });
      expect(update).toHaveBeenCalledWith({ provider: 'ollama' }, 'admin');
    } finally {
      if (previous === undefined) delete process.env.AI_CONSOLE_TOKEN;
      else process.env.AI_CONSOLE_TOKEN = previous;
    }
  });
});
