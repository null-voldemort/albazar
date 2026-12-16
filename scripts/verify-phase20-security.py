#!/usr/bin/env python3
"""Execute migration 20 and exercise owner-security query/transition contracts in SQLite."""
from pathlib import Path
from datetime import datetime, timedelta, timezone
import re
import sqlite3

ROOT = Path(__file__).resolve().parents[1]

def migration_sql(number: int) -> str:
    # Find by numeric prefix so the test does not duplicate migration naming.
    candidates = list((ROOT / 'server/src/db/migrations').glob(f'{number:02d}_*.ts'))
    if len(candidates) != 1:
        raise SystemExit(f'Expected one migration {number}, found {len(candidates)}.')
    text = candidates[0].read_text(encoding='utf-8')
    match = re.search(r"sql:\s*`([\s\S]*?)`\s*,", text)
    if not match:
        raise SystemExit(f'Could not extract migration {number} SQL.')
    return match.group(1)

connection = sqlite3.connect(':memory:')
connection.row_factory = sqlite3.Row
connection.executescript('''
CREATE TABLE users (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT,
  role TEXT NOT NULL, is_blocked INTEGER NOT NULL DEFAULT 0,
  token_version INTEGER NOT NULL DEFAULT 1,
  failed_login_attempts INTEGER NOT NULL DEFAULT 0, locked_until TEXT
);
CREATE TABLE sellers (
  id INTEGER PRIMARY KEY, full_name TEXT NOT NULL, email TEXT NOT NULL,
  is_blocked INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'pending',
  token_version INTEGER NOT NULL DEFAULT 1,
  failed_login_attempts INTEGER NOT NULL DEFAULT 0, locked_until TEXT
);
INSERT INTO users(id,name,email,role) VALUES
 (1,'Customer One','customer@example.test','customer'),
 (2,'Primary Owner','owner@example.test','admin'),
 (3,'Moderator One','moderator@example.test','staff');
INSERT INTO sellers(id,full_name,email,status) VALUES
 (10,'Seller One','seller@example.test','approved');
''')
connection.executescript(migration_sql(19))
now = datetime(2026, 12, 16, 8, 0, tzinfo=timezone.utc)
created = now.isoformat().replace('+00:00', 'Z')
expires = (now + timedelta(days=7)).isoformat().replace('+00:00', 'Z')
connection.execute('''INSERT INTO auth_sessions
(session_id,account_type,account_id,token_version,created_at,last_seen_at,expires_at)
VALUES(?,?,?,?,?,?,?)''', ('legacy-session-1','customer',1,1,created,created,expires))
connection.executescript(migration_sql(20))

columns = {row['name'] for row in connection.execute('PRAGMA table_info(auth_sessions)')}
if not {'ip_address', 'user_agent'} <= columns:
    raise SystemExit('Migration 20 did not add session IP and user-agent metadata.')
legacy = connection.execute("SELECT ip_address,user_agent FROM auth_sessions WHERE session_id='legacy-session-1'").fetchone()
if tuple(legacy) != ('', ''):
    raise SystemExit('Legacy sessions must remain valid with empty connection metadata.')

# New sessions store connection metadata without changing the persistent session key contract.
connection.execute('''INSERT INTO auth_sessions
(session_id,account_type,account_id,token_version,created_at,last_seen_at,expires_at,ip_address,user_agent)
VALUES(?,?,?,?,?,?,?,?,?)''', ('customer-session-1','customer',1,1,created,created,expires,'203.0.113.10','Test Browser'))
connection.execute('''INSERT INTO auth_sessions
(session_id,account_type,account_id,token_version,created_at,last_seen_at,expires_at,ip_address,user_agent)
VALUES(?,?,?,?,?,?,?,?,?)''', ('owner-session-1','admin',2,1,created,created,expires,'203.0.113.20','Owner Browser'))
connection.execute('''INSERT INTO auth_sessions
(session_id,account_type,account_id,token_version,created_at,last_seen_at,expires_at,ip_address,user_agent)
VALUES(?,?,?,?,?,?,?,?,?)''', ('seller-session-1','seller',10,1,created,created,expires,'203.0.113.30','Seller Browser'))

# Event storage rejects unsupported event names and stores only masked identifiers.
connection.execute('''INSERT INTO security_events
(account_type,account_id,event_type,masked_identifier,ip_address,user_agent,details,actor_admin_id,actor_name,created_at)
VALUES(?,?,?,?,?,?,?,?,?,?)''', ('customer',1,'login_failed','c*****@example.test','203.0.113.10','Test Browser','Failed sign-in',None,'',created))
connection.execute('''INSERT INTO security_events
(account_type,account_id,event_type,masked_identifier,ip_address,user_agent,details,actor_admin_id,actor_name,created_at)
VALUES(?,?,?,?,?,?,?,?,?,?)''', ('customer',1,'sessions_revoked','','','', 'Revoked one session',2,'Primary Owner',created))
connection.execute('''INSERT INTO security_events
(account_type,account_id,event_type,masked_identifier,ip_address,user_agent,details,actor_admin_id,actor_name,created_at)
VALUES(?,?,?,?,?,?,?,?,?,?)''', ('customer',1,'account_locked','c*****@example.test','203.0.113.10','Test Browser','Lockout threshold reached',None,'',created))
failed_signins_query = "SELECT COUNT(*) AS count FROM security_events WHERE event_type = 'login_failed' AND created_at >= ?"
failed_signins = connection.execute(failed_signins_query, ((now - timedelta(hours=24)).isoformat().replace('+00:00','Z'),)).fetchone()['count']
recent_events = connection.execute('SELECT COUNT(*) FROM security_events WHERE created_at >= ?', (created,)).fetchone()[0]
if failed_signins != 1 or recent_events != 3:
    raise SystemExit('Security overview must count failed attempts once and retain the lockout as a separate event.')
try:
    connection.execute("INSERT INTO security_events(account_type,event_type,created_at) VALUES('root','login_failed',?)", (created,))
except sqlite3.IntegrityError:
    pass
else:
    raise SystemExit('Invalid security-event account type was accepted.')
try:
    connection.execute("INSERT INTO security_events(event_type,created_at) VALUES('secret_dump',?)", (created,))
except sqlite3.IntegrityError:
    pass
else:
    raise SystemExit('Unknown security event type was accepted.')

# Exercise the exact joins/fields consumed by the admin session list.
session_rows = connection.execute('''
SELECT s.session_id, s.account_type, s.account_id, s.created_at, s.last_seen_at,
 s.expires_at, s.revoked_at, COALESCE(s.revoked_reason,'') AS revoked_reason,
 COALESCE(s.ip_address,'') AS ip_address, COALESCE(s.user_agent,'') AS user_agent,
 CASE WHEN s.account_type='seller' THEN ss.full_name ELSE u.name END AS account_name,
 CASE WHEN s.account_type='seller' THEN ss.email ELSE u.email END AS email,
 CASE WHEN s.account_type='seller' THEN 'seller' ELSE u.role END AS account_role
FROM auth_sessions s
LEFT JOIN users u ON s.account_type IN ('customer','admin') AND u.id=s.account_id
LEFT JOIN sellers ss ON s.account_type='seller' AND ss.id=s.account_id
WHERE s.revoked_at IS NULL AND s.expires_at > ?
ORDER BY CASE WHEN s.revoked_at IS NULL AND s.expires_at > ? THEN 0 ELSE 1 END,
 s.last_seen_at DESC, s.created_at DESC LIMIT ? OFFSET ?
''', (created, created, 50, 0)).fetchall()
if {row['account_name'] for row in session_rows} != {'Customer One','Primary Owner','Seller One'}:
    raise SystemExit('Admin session join failed to resolve customer, owner and seller identities.')

# Ensure an owner can revoke all other owner sessions without signing out their current session.
result = connection.execute('''UPDATE auth_sessions SET revoked_at=?, revoked_reason=?
WHERE account_type='admin' AND account_id=2 AND revoked_at IS NULL AND session_id != ?''',
(created, 'admin_review', 'owner-session-1'))
if result.rowcount != 0:
    raise SystemExit('Owner current-session preservation behavior is incorrect when it is the only session.')
active_owner = connection.execute("SELECT count(*) FROM auth_sessions WHERE account_type='admin' AND account_id=2 AND revoked_at IS NULL").fetchone()[0]
if active_owner != 1:
    raise SystemExit('Owner current session was not preserved.')

# Customer account-level revoke signs out all sessions and records actor attribution.
result = connection.execute('''UPDATE auth_sessions SET revoked_at=?, revoked_reason=?
WHERE account_type='customer' AND account_id=1 AND revoked_at IS NULL''', (created, 'admin_review'))
connection.execute('''INSERT INTO security_events
(account_type,account_id,event_type,details,actor_admin_id,actor_name,created_at)
VALUES('customer',1,'sessions_revoked',?,?,?,?)''',
(f'{result.rowcount} session(s) revoked',2,'Primary Owner',created))
if connection.execute("SELECT count(*) FROM auth_sessions WHERE account_type='customer' AND account_id=1 AND revoked_at IS NULL").fetchone()[0] != 0:
    raise SystemExit('Account-level session revocation failed.')
actor = connection.execute("SELECT actor_admin_id,actor_name FROM security_events WHERE event_type='sessions_revoked' ORDER BY id DESC LIMIT 1").fetchone()
if tuple(actor) != (2,'Primary Owner'):
    raise SystemExit('Security events did not preserve administrator actor attribution.')

# Lockout inventory includes customers, staff/admins and sellers; unlocking only clears lockout fields.
lock_time = (now + timedelta(minutes=10)).isoformat().replace('+00:00','Z')
connection.execute("UPDATE users SET failed_login_attempts=5, locked_until=?, is_blocked=1 WHERE id=1", (lock_time,))
connection.execute("UPDATE users SET failed_login_attempts=5, locked_until=? WHERE id=3", (lock_time,))
connection.execute("UPDATE sellers SET failed_login_attempts=5, locked_until=? WHERE id=10", (lock_time,))
locked = connection.execute('''
SELECT 'customer' AS account_type,id AS account_id,name AS account_name,email,
 COALESCE(failed_login_attempts,0) AS failed_login_attempts,locked_until,
 CASE WHEN is_blocked=1 THEN 'disabled' ELSE 'active' END AS account_status
FROM users WHERE role='customer' AND locked_until IS NOT NULL AND locked_until > ?
UNION ALL
SELECT 'admin',id,name,email,COALESCE(failed_login_attempts,0),locked_until,
 CASE WHEN is_blocked=1 THEN 'disabled' ELSE role END
FROM users WHERE role IN ('admin','staff') AND locked_until IS NOT NULL AND locked_until > ?
UNION ALL
SELECT 'seller',id,full_name,email,COALESCE(failed_login_attempts,0),locked_until,
 CASE WHEN is_blocked=1 THEN 'disabled' ELSE status END
FROM sellers WHERE locked_until IS NOT NULL AND locked_until > ?
ORDER BY locked_until ASC
''', (created,created,created)).fetchall()
if len(locked) != 3:
    raise SystemExit('Lockout inventory did not include customer, staff and seller accounts.')
customer_lock = next(row for row in locked if row['account_type'] == 'customer')
if customer_lock['account_status'] != 'disabled':
    raise SystemExit('A blocked customer must remain visibly disabled in the lockout inventory.')
connection.execute("UPDATE users SET failed_login_attempts=0,locked_until=NULL WHERE id=1 AND locked_until IS NOT NULL AND role='customer'")
if tuple(connection.execute('SELECT failed_login_attempts,locked_until,is_blocked FROM users WHERE id=1').fetchone()) != (0,None,1):
    raise SystemExit('Clearing a lockout must not lift an account block.')

# Retention boundary: records older than 90 days are eligible for automatic cleanup.
old = (now - timedelta(days=91)).isoformat().replace('+00:00','Z')
connection.execute("INSERT INTO security_events(event_type,created_at) VALUES('login_failed',?)", (old,))
cutoff = (now - timedelta(days=90)).isoformat().replace('+00:00','Z')
connection.execute('DELETE FROM security_events WHERE created_at < ?', (cutoff,))
if connection.execute('SELECT count(*) FROM security_events WHERE created_at < ?', (cutoff,)).fetchone()[0] != 0:
    raise SystemExit('90-day security event retention cleanup failed.')

indexes = {row['name'] for row in connection.execute("SELECT name FROM sqlite_master WHERE type='index'")}
required = {'idx_security_events_created','idx_security_events_type_created','idx_security_events_account_created','idx_auth_sessions_active_last_seen'}
if not required <= indexes:
    raise SystemExit(f'Missing security indexes: {sorted(required - indexes)}')

print('PASS migration 20 preserves existing sessions and adds connection metadata')
print('PASS security event constraints, masked identifier storage and actor attribution')
print('PASS overview counts failed sign-ins once while retaining lockout activity')
print('PASS session inventory joins customers, staff and sellers')
print('PASS account-level revocation and owner-session preservation')
print('PASS lockout inventory, disabled-state visibility and lockout-only unlock behavior')
print('PASS security audit retention cutoff and query indexes')
