/** Fixed SQL aliases only. Distance alone must never block fast verification in a dense area. */
export const duplicateSimilaritySql = `
  candidate.needs_rescue=target.needs_rescue AND candidate.needs_relief_supplies=target.needs_relief_supplies
  AND (NULLIF(btrim(target.description),'') IS NOT NULL AND (
    lower(btrim(candidate.description))=lower(btrim(target.description)) OR
    (SELECT count(*) FROM (
      SELECT word FROM regexp_split_to_table(lower(COALESCE(target.description,'')), '[^[:alnum:]]+') word
       WHERE length(word)>2 AND word NOT IN ('cần','được','người','đang','giúp','trong','cho','với','một','các')
      INTERSECT
      SELECT word FROM regexp_split_to_table(lower(COALESCE(candidate.description,'')), '[^[:alnum:]]+') word
       WHERE length(word)>2 AND word NOT IN ('cần','được','người','đang','giúp','trong','cho','với','một','các')
    ) shared) >= 3
  ))`;
