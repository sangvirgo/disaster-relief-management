export const normalizeTeamPhone = (value = '') => value.replace(/\s+/gu, '');
export const validTeamPhone = (value: string) => /^\+?[0-9]{8,15}$/.test(normalizeTeamPhone(value));
