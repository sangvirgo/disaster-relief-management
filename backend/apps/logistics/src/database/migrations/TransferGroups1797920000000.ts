import type { MigrationInterface, QueryRunner } from 'typeorm';

export class TransferGroups1797920000000 implements MigrationInterface {
  async up(db: QueryRunner): Promise<void> {
    await db.query(`
      ALTER TABLE stock_transfer ADD COLUMN root_code text REFERENCES stock_transfer(code);
      CREATE INDEX transfer_group_idx ON stock_transfer((COALESCE(root_code, code)));

      -- The application cannot UPDATE balances. Lock only the requested rows and return
      -- whether every amount is still available, without exposing a balance write path.
      CREATE FUNCTION public.lock_transfer_stock(requested jsonb) RETURNS boolean
      LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
        SELECT count(*)=jsonb_array_length(requested) AND COALESCE(bool_and(held.enough),false)
        FROM (
          SELECT b.on_hand-b.reserved >= r.quantity AS enough
          FROM jsonb_to_recordset(requested) AS r(warehouse_id uuid,item_id uuid,quantity numeric)
          JOIN public.stock_balance b USING(warehouse_id,item_id)
          ORDER BY b.warehouse_id,b.item_id FOR SHARE OF b
        ) held;
      $$;
      REVOKE ALL ON FUNCTION public.lock_transfer_stock(jsonb) FROM PUBLIC;
      GRANT EXECUTE ON FUNCTION public.lock_transfer_stock(jsonb) TO c48_logistics_app;
    `);
  }

  async down(db: QueryRunner): Promise<void> {
    await db.query(`
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM stock_transfer WHERE root_code IS NOT NULL) THEN
          RAISE EXCEPTION 'Transfer groups must retain their references';
        END IF;
      END $$;
      DROP FUNCTION public.lock_transfer_stock(jsonb);
      ALTER TABLE stock_transfer DROP COLUMN root_code;
    `);
  }
}
