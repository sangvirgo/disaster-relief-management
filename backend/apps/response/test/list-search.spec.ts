import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { searchPattern, SEARCH_TERM_MAX_LENGTH } from '@c48/technical/pagination/search';
import { CampaignListQueryDto } from '../src/campaigns/campaigns.dto';
import { MissionMineQueryDto } from '../src/missions/missions.dto';

describe('list keyword search', () => {
  it('builds an escaped ILIKE pattern and ignores blank keywords', () => {
    expect(searchPattern('  Cứu hộ  ')).toBe('%Cứu hộ%');
    expect(searchPattern('50%_off!')).toBe('%50!%!_off!!%');
    expect(searchPattern('   ')).toBeNull();
    expect(searchPattern(undefined)).toBeNull();
  });

  it('trims q, drops blank values and rejects overlong keywords', () => {
    const trimmed = plainToInstance(CampaignListQueryDto, { q: '  Lũ miền Trung ', status: 'ACTIVE' });
    expect(validateSync(trimmed)).toHaveLength(0);
    expect(trimmed.q).toBe('Lũ miền Trung');

    const blank = plainToInstance(CampaignListQueryDto, { q: '   ' });
    expect(validateSync(blank)).toHaveLength(0);
    expect(blank.q).toBeUndefined();

    const overlong = plainToInstance(CampaignListQueryDto, { q: 'a'.repeat(SEARCH_TERM_MAX_LENGTH + 1) });
    expect(validateSync(overlong).map((error) => error.property)).toEqual(['q']);
  });

  it('accepts only known campaign statuses and mission views', () => {
    expect(validateSync(plainToInstance(CampaignListQueryDto, { status: 'DELETED' })).map((error) => error.property)).toEqual(['status']);
    expect(validateSync(plainToInstance(MissionMineQueryDto, { view: 'active', q: 'ABC' }))).toHaveLength(0);
    expect(validateSync(plainToInstance(MissionMineQueryDto, { view: 'archived' })).map((error) => error.property)).toEqual(['view']);
  });
});
