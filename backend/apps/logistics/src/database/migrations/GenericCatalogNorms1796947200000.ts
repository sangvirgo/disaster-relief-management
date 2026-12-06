import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Retain item ids, stock and old names as aliases. Never merge ledger identities. */
export class GenericCatalogNorms1796947200000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`UPDATE item SET aliases=ARRAY(SELECT DISTINCT a FROM unnest(aliases || ARRAY[name]) a),
      name=replace(name,' TP. Hồ Chí Minh',''),version=version+1 WHERE id IN (
        '00000000-0000-4000-8000-0000000a1010','00000000-0000-4000-8000-0000000a1011',
        '00000000-0000-4000-8000-0000000a1012','00000000-0000-4000-8000-0000000a1013') AND name LIKE '% TP. Hồ Chí Minh'`);
    await q.query(`UPDATE item SET aliases=ARRAY(SELECT DISTINCT a FROM unnest(aliases ||
      CASE id WHEN '00000000-0000-4000-8000-0000000a1002'::uuid THEN ARRAY['mì gói','mì tôm']
        WHEN '00000000-0000-4000-8000-0000000a1003'::uuid THEN ARRAY['nước uống','nước đóng chai','nước'] ELSE ARRAY['gạo'] END) a)
      WHERE id IN ('00000000-0000-4000-8000-0000000a1001','00000000-0000-4000-8000-0000000a1002','00000000-0000-4000-8000-0000000a1003')`);
    await q.query(`INSERT INTO need_norm(category,item_type_code,quantity_basis,qty_adult,qty_child,qty_elderly,default_item_id,in_default_bundle)
      SELECT v.category,i.item_type_code,'BY_GROUP',v.adult,v.child,v.elderly,i.id,false
        FROM (VALUES ('INSTANT_NOODLES','00000000-0000-4000-8000-0000000a1002'::uuid,2,1,2),
                     ('BOTTLED_WATER','00000000-0000-4000-8000-0000000a1003'::uuid,3,1,2)) v(category,item_id,adult,child,elderly)
        JOIN item i ON i.id=v.item_id ON CONFLICT(category) DO NOTHING`);
  }
  async down(): Promise<void> {
    // Preserve catalog labels and norms referenced by estimates. No stock/audit data is removed.
  }
}
