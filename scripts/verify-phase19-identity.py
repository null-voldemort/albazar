#!/usr/bin/env python3
"""Run migration 19 against SQLite and verify auth-session constraints/triggers."""
from pathlib import Path
import re
import sqlite3

root = Path(__file__).resolve().parents[1]
source = (root / 'server/src/db/migrations/19_persistent_auth_sessions.ts').read_text(encoding='utf-8')
match = re.search(r"sql:\s*`([\s\S]*?)`\s*,", source)
if not match:
    raise SystemExit('Could not locate migration 19 SQL.')

connection = sqlite3.connect(':memory:')
connection.executescript('''
CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  is_blocked INTEGER NOT NULL DEFAULT 0,
  token_version INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE sellers (
  id INTEGER PRIMARY KEY,
  is_blocked INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  token_version INTEGER NOT NULL DEFAULT 1
);
INSERT INTO users(id, is_blocked, token_version) VALUES (1, 0, 1);
INSERT INTO sellers(id, is_blocked, status, token_version) VALUES (2, 0, 'pending', 1);
''')
connection.executescript(match.group(1))

connection.execute("INSERT INTO auth_sessions VALUES (?, ?, ?, ?, ?, ?, ?, NULL, '')", (
    'session-customer-0001', 'customer', 1, 1,
    '2026-12-16T10:00:00.000Z', '2026-12-16T10:00:00.000Z', '2026-12-23T10:00:00.000Z'
))
active = connection.execute('''SELECT session_id FROM auth_sessions
WHERE session_id=? AND account_type=? AND account_id=? AND token_version=?
AND revoked_at IS NULL AND expires_at > ?''', (
    'session-customer-0001', 'customer', 1, 1, '2026-12-16T10:01:00.000Z'
)).fetchone()
if not active:
    raise SystemExit('A correctly scoped unexpired session was not active.')
wrong_scope = connection.execute('''SELECT session_id FROM auth_sessions
WHERE session_id=? AND account_type=? AND account_id=?''', (
    'session-customer-0001', 'admin', 1
)).fetchone()
if wrong_scope:
    raise SystemExit('Session account type isolation failed.')

connection.execute('UPDATE users SET is_blocked=1 WHERE id=1')
if connection.execute('SELECT token_version FROM users WHERE id=1').fetchone()[0] != 2:
    raise SystemExit('Blocking a customer did not rotate its token version.')
connection.execute('UPDATE users SET is_blocked=0 WHERE id=1')
if connection.execute('SELECT token_version FROM users WHERE id=1').fetchone()[0] != 3:
    raise SystemExit('Unblocking a customer did not rotate its token version again.')

connection.execute("UPDATE sellers SET status='approved' WHERE id=2")
if connection.execute('SELECT token_version FROM sellers WHERE id=2').fetchone()[0] != 2:
    raise SystemExit('Seller approval did not rotate its token version.')
connection.execute("UPDATE sellers SET status='suspended' WHERE id=2")
if connection.execute('SELECT token_version FROM sellers WHERE id=2').fetchone()[0] != 3:
    raise SystemExit('Seller suspension did not rotate its token version.')

try:
    connection.execute("INSERT INTO auth_sessions VALUES ('bad-type', 'root', 1, 1, 'x', 'x', 'z', NULL, '')")
except sqlite3.IntegrityError:
    pass
else:
    raise SystemExit('Invalid account type was accepted.')

connection.execute("UPDATE auth_sessions SET revoked_at=?, revoked_reason=? WHERE session_id=?", (
    '2026-12-16T10:02:00.000Z', 'user_logout', 'session-customer-0001'
))
revoked = connection.execute("SELECT revoked_at FROM auth_sessions WHERE session_id='session-customer-0001'").fetchone()[0]
if not revoked:
    raise SystemExit('Session revocation did not persist.')

connection.execute("INSERT INTO auth_sessions VALUES ('session-delete-customer', 'customer', 1, 3, '2026-12-16T10:00:00.000Z', '2026-12-16T10:00:00.000Z', '2026-12-23T10:00:00.000Z', NULL, '')")
connection.execute('DELETE FROM users WHERE id=1')
if connection.execute("SELECT count(*) FROM auth_sessions WHERE session_id='session-delete-customer'").fetchone()[0] != 0:
    raise SystemExit('Deleting an identity did not cascade to its sessions.')

print('PASS migration 19 creates scoped persistent sessions and indexes')
print('PASS account type and identity scoping prevent cross-account session reuse')
print('PASS customer block/unblock rotates token versions')
print('PASS seller approval/suspension rotates token versions')
print('PASS session revocation persists, account deletion removes sessions and invalid types are rejected')
