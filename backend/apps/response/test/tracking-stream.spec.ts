import { jest } from '@jest/globals';
import { EventEmitter } from 'node:events';
import { TrackingStream } from '../src/tracking/tracking-stream';

function browser() {
  const response = Object.assign(new EventEmitter(), {
    set: jest.fn(),
    write: jest.fn((_frame: string) => true),
    end: jest.fn((): void => { response.emit('close'); }),
  });
  return response;
}

describe('SOS tracking event stream', () => {
  it('shares one listener, isolates subscriptions and stops sending after disconnect', async () => {
    const client = new EventEmitter();
    const runner = {
      connect: async () => client,
      query: jest.fn(async (_sql: string) => undefined),
      release: jest.fn(async () => undefined),
    };
    const stream = new TrackingStream({ createQueryRunner: () => runner } as never);
    const detail = browser();
    const list = browser();
    try {
      await Promise.all([
        stream.subscribe('request:one', detail as never),
        stream.subscribe('owner:two', list as never),
      ]);
      expect(runner.query).toHaveBeenCalledTimes(1);
      expect(runner.query).toHaveBeenCalledWith('LISTEN reliva_tracking');
      const notify = (payload: string) => client.emit('notification', { channel: 'reliva_tracking', payload });
      notify('request:other');
      notify('request:one');
      expect(detail.write.mock.calls).toEqual([['data: ready\n\n'], ['data: changed\n\n']]);
      expect(list.write.mock.calls).toEqual([['data: ready\n\n']]);
      detail.emit('close');
      notify('request:one');
      notify('owner:two');
      expect(detail.write).toHaveBeenCalledTimes(2);
      expect(list.write).toHaveBeenLastCalledWith('data: changed\n\n');
    } finally {
      await stream.onModuleDestroy();
    }
    expect(runner.release).toHaveBeenCalledTimes(1);
  });
});
