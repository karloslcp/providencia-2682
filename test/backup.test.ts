import { describe, expect, it } from "vitest";
import { backupKeys, sqlLiteral, toSql } from "../src/domain/backup";

describe("backups", () => {
  it("writes values SQLite reads back exactly", () => {
    expect(sqlLiteral(null)).toBe("NULL");
    expect(sqlLiteral(120000)).toBe("120000");
    expect(sqlLiteral("O'Brien – “agua”")).toBe("'O''Brien – “agua”'");
    expect(sqlLiteral(true)).toBe("1");
    expect(sqlLiteral(new Uint8Array([0, 255, 16]).buffer)).toBe("X'00ff10'");
    expect(() => sqlLiteral(Number.NaN)).toThrow();
  });

  it("empties children first and fills parents first", () => {
    const sql = toSql(
      [
        { name: "apartments", columns: ["id", "label"], rows: [{ id: 1, label: "Depto 1" }] },
        { name: "payments", columns: ["id", "apartment_id", "note"], rows: [{ id: 7, apartment_id: 1, note: null }] },
        { name: "empty", columns: [], rows: [] },
      ],
      { takenAt: "2026-11-30T06:05:00.000Z", migrations: ["0001_init.sql", "0004_directory.sql"] },
    );
    const lines = sql.trim().split("\n");
    expect(lines).toContain("PRAGMA defer_foreign_keys = on;");
    expect(lines.indexOf('DELETE FROM "payments";')).toBeLessThan(lines.indexOf('DELETE FROM "apartments";'));
    expect(lines.indexOf(`INSERT INTO "apartments" ("id", "label") VALUES (1, 'Depto 1');`)).toBeLessThan(
      lines.indexOf(`INSERT INTO "payments" ("id", "apartment_id", "note") VALUES (7, 1, NULL);`),
    );
    expect(sql).toContain('DELETE FROM "empty";');
    expect(sql).toContain("0001_init.sql, 0004_directory.sql");
  });

  it("keeps one file a day, plus one a month on the 1st", () => {
    expect(backupKeys("2026-11-30")).toEqual(["diario/2026-11-30.sql"]);
    expect(backupKeys("2026-12-01")).toEqual(["diario/2026-12-01.sql", "mensual/2026-12.sql"]);
  });
});
