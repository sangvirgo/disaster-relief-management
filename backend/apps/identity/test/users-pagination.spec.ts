import { describe, expect, it, jest } from '@jest/globals';
import { UsersService } from '../src/users/users.service';

describe('Admin user pagination', () => {
  it('keeps PostgreSQL microseconds in the cursor when users share a creation time', async () => {
    const created = '2026-12-05 17:33:40.123456+07';
    const rows = [2, 1].map((suffix) => ({
      id: `00000000-0000-4000-8000-${String(suffix).padStart(12, '0')}`,
      username: `user${suffix}`,
      display_name: `Người dùng ${suffix}`,
      status: 'ACTIVE',
      must_change_password: false,
      version: 1,
      created_at: new Date('2026-12-05T10:33:40.123Z'),
      cursor_created_at: created,
    }));
    const query = jest.fn(async (_sql: string, _values: unknown[]) => rows);
    const service = Object.assign(Object.create(UsersService.prototype), { dataSource: { query } }) as UsersService;
    const first = await service.list({ limit: 1 });
    expect(first.items).toHaveLength(1);
    expect(first.next_cursor).toBeTruthy();
    await service.list({ limit: 1, cursor: first.next_cursor as string });
    expect(query.mock.calls[0]?.[0]).toContain('created_at::text AS cursor_created_at');
    expect(query.mock.calls[1]?.[1]).toEqual([created, rows[0].id, 2]);
  });
});
