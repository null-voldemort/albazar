#!/usr/bin/env python3
"""Dependency-free SQLite simulation of the Phase 17 repository transaction contract.

This checks the SQL and atomicity semantics used by the repository adapter; it is
not a substitute for executing the TypeScript adapter in the full application.
"""
import sqlite3


def run_update(conn: sqlite3.Connection, updates: dict[str, str], actor_id: int | None, actor_name: str) -> list[str]:
    entries = list(updates.items())
    if not entries:
        return []

    conn.execute('BEGIN IMMEDIATE')
    try:
        changes: list[tuple[str, str | None, str]] = []
        for key, value in entries:
            row = conn.execute('SELECT value FROM settings WHERE key = ?', (key,)).fetchone()
            before = row[0] if row else None
            if before != value:
                changes.append((key, before, value))

        for key, value in entries:
            conn.execute(
                """INSERT INTO settings (key, value, updated_at)
                   VALUES (?, ?, datetime('now'))
                   ON CONFLICT(key) DO UPDATE SET
                     value = excluded.value,
                     updated_at = datetime('now')""",
                (key, value),
            )

        detail = (
            'Changed settings: ' + ', '.join(item[0] for item in changes)
            if changes
            else 'Settings saved with no value changes.'
        )
        conn.execute(
            """INSERT INTO admin_logs
               (admin_user_id, admin_name, action, entity_type, entity_id, details)
               VALUES (?, ?, ?, ?, ?, ?)""",
            (actor_id, actor_name, 'UPDATE_SETTINGS', 'settings', 'global', detail),
        )
        conn.commit()
        return [item[0] for item in changes]
    except Exception:
        conn.rollback()
        raise


def main() -> None:
    conn = sqlite3.connect(':memory:', isolation_level=None)
    conn.execute('PRAGMA foreign_keys = ON')
    conn.executescript(
        """
        CREATE TABLE settings (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL DEFAULT '',
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE admin_logs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          admin_user_id INTEGER,
          admin_name TEXT NOT NULL,
          action TEXT NOT NULL,
          entity_type TEXT NOT NULL DEFAULT '',
          entity_id TEXT NOT NULL DEFAULT '',
          details TEXT NOT NULL DEFAULT ''
        );
        INSERT INTO settings (key, value) VALUES ('store_name', 'AlBazar');
        """
    )

    changed = run_update(conn, {'store_name': 'AlBazar Marketplace', 'currency_code': 'BDT'}, 1, 'Owner')
    assert changed == ['store_name', 'currency_code'], changed
    assert conn.execute("SELECT value FROM settings WHERE key='store_name'").fetchone()[0] == 'AlBazar Marketplace'
    assert conn.execute('SELECT COUNT(*) FROM admin_logs').fetchone()[0] == 1
    audit = conn.execute('SELECT details FROM admin_logs ORDER BY id DESC LIMIT 1').fetchone()[0]
    assert audit == 'Changed settings: store_name, currency_code', audit
    print('PASS changed settings and audit event commit together')

    changed = run_update(conn, {'store_name': 'AlBazar Marketplace'}, 1, 'Owner')
    assert changed == [], changed
    audit = conn.execute('SELECT details FROM admin_logs ORDER BY id DESC LIMIT 1').fetchone()[0]
    assert audit == 'Settings saved with no value changes.', audit
    print('PASS no-op saves remain auditable without reporting false changes')

    conn.executescript(
        """
        CREATE TRIGGER reject_audit BEFORE INSERT ON admin_logs
        BEGIN SELECT RAISE(ABORT, 'audit unavailable'); END;
        """
    )
    before = conn.execute("SELECT value FROM settings WHERE key='store_name'").fetchone()[0]
    try:
        run_update(conn, {'store_name': 'Must Roll Back'}, 1, 'Owner')
        raise AssertionError('Expected audit insertion failure')
    except sqlite3.IntegrityError:
        pass
    after = conn.execute("SELECT value FROM settings WHERE key='store_name'").fetchone()[0]
    assert after == before, (before, after)
    print('PASS audit failure rolls back the settings mutation')

    conn.close()
    print('\n3/3 repository transaction simulations passed.')


if __name__ == '__main__':
    main()
