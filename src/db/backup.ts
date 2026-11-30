import { backupKeys, toSql, type TableDump } from "../domain/backup";

type R = Record<string, unknown>;

/**
 * Dumps every table to SQL and stores it in the backups bucket. Three
 * queries in all (the Free plan allows 50 per run): the table list, the
 * applied migrations, and one batch reading every table.
 */
export async function backupDatabase(db: D1Database, bucket: R2Bucket, today: string): Promise<{ keys: string[]; rows: number; bytes: number }> {
  const { results: tables } = await db
    .prepare(
      `SELECT name FROM sqlite_master
        WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\' AND name <> 'd1_migrations'
        ORDER BY rowid`,
    )
    .all<{ name: string }>();
  const { results: migrations } = await db.prepare("SELECT name FROM d1_migrations ORDER BY id").all<{ name: string }>();
  const read = await db.batch(tables.map((t) => db.prepare(`SELECT * FROM "${t.name.replace(/"/g, '""')}"`)));
  const dumps: TableDump[] = tables.map((t, i) => {
    const rows = (read[i]?.results ?? []) as R[];
    return { name: t.name, columns: rows.length ? Object.keys(rows[0]!) : [], rows };
  });
  const sql = toSql(dumps, { takenAt: new Date().toISOString(), migrations: migrations.map((m) => m.name) });
  const keys = backupKeys(today);
  for (const key of keys) {
    await bucket.put(key, sql, { httpMetadata: { contentType: "application/sql; charset=utf-8" } });
  }
  return { keys, rows: dumps.reduce((s, d) => s + d.rows.length, 0), bytes: new TextEncoder().encode(sql).length };
}
