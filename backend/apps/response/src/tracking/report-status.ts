// Keep the public report open while either dispatch branch still needs work.
export const reportStatusSql = `CASE
  WHEN relief.status IS NULL THEN root.status
  WHEN root.status IN ('RESOLVED','CLOSED','REJECTED','CANCELLED','DUPLICATE') THEN
    CASE WHEN relief.status IN ('RESOLVED','CLOSED') THEN root.status ELSE relief.status END
  WHEN relief.status IN ('RESOLVED','CLOSED','REJECTED','CANCELLED','DUPLICATE') THEN root.status
  WHEN root.status='RESOLVING' THEN relief.status
  ELSE root.status END`;

export const reportJoinSql = `FROM assistance_request root
  LEFT JOIN assistance_request relief ON relief.split_from_request_id=root.id AND relief.dispatch_code IS NOT NULL`;
