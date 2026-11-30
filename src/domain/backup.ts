/**
 * Daily backups as plain SQL: readable in any editor, restorable with
 * `wrangler d1 execute providencia --remote --file <backup>.sql`.
 *
 * The file empties every table and inserts the rows back, so it works both
 * on the live database and on a new one with the same migrations applied.
 */

export type SqlValue = string | number | null | ArrayBuffer | boolean;

export interface TableDump {
  name: string;
  columns: string[];
  rows: Record<string, unknown>[];
}

const ident = (s: string) => `"${s.replace(/"/g, '""')}"`;

export function sqlLiteral(v: unknown): string {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw new Error(`No se puede respaldar el número ${v}`);
    return String(v);
  }
  if (typeof v === "bigint") return v.toString();
  if (typeof v === "boolean") return v ? "1" : "0";
  if (v instanceof ArrayBuffer || ArrayBuffer.isView(v)) {
    const bytes = v instanceof ArrayBuffer ? new Uint8Array(v) : new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
    return `X'${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}'`;
  }
  return `'${String(v).replace(/'/g, "''")}'`;
}

/**
 * Tables come in creation order, so parents are inserted before children;
 * deletes go the other way. Foreign keys are checked at the end anyway.
 */
export function toSql(tables: TableDump[], meta: { takenAt: string; migrations: string[] }): string {
  const out: string[] = [
    `-- Providencia 2682: respaldo de la base de datos, ${meta.takenAt}`,
    `-- Migraciones aplicadas: ${meta.migrations.join(", ") || "ninguna"}`,
    `-- Para restaurar: npx wrangler d1 execute providencia --remote --file <este archivo>`,
    "PRAGMA defer_foreign_keys = on;",
  ];
  for (const t of [...tables].reverse()) out.push(`DELETE FROM ${ident(t.name)};`);
  for (const t of tables) {
    if (!t.rows.length) continue;
    out.push(`-- ${t.name}: ${t.rows.length}`);
    const cols = t.columns.map(ident).join(", ");
    for (const r of t.rows) out.push(`INSERT INTO ${ident(t.name)} (${cols}) VALUES (${t.columns.map((c) => sqlLiteral(r[c])).join(", ")});`);
  }
  return out.join("\n") + "\n";
}

/** Where a backup goes: one per day, kept a while; the 1st of each month also kept long-term. */
export function backupKeys(today: string): string[] {
  const keys = [`diario/${today}.sql`];
  if (today.endsWith("-01")) keys.push(`mensual/${today.slice(0, 7)}.sql`);
  return keys;
}
