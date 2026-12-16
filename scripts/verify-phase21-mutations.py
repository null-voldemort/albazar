#!/usr/bin/env python3
"""Execute the Phase 21 identity mutation SQL patterns against real SQLite."""
import sqlite3

conn = sqlite3.connect(':memory:')
conn.row_factory = sqlite3.Row
conn.executescript('''
PRAGMA foreign_keys = ON;
CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
  phone TEXT, password_hash TEXT NOT NULL, role TEXT NOT NULL, permissions TEXT NOT NULL DEFAULT '[]',
  token_version INTEGER NOT NULL DEFAULT 1, is_blocked INTEGER NOT NULL DEFAULT 0,
  failed_login_attempts INTEGER NOT NULL DEFAULT 0, locked_until TEXT, updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE sellers (
  id INTEGER PRIMARY KEY, full_name TEXT NOT NULL, email TEXT NOT NULL, status TEXT NOT NULL,
  is_blocked INTEGER NOT NULL DEFAULT 0, rejection_reason TEXT NOT NULL DEFAULT '',
  token_version INTEGER NOT NULL DEFAULT 1, reviewed_by_admin_id INTEGER, reviewed_at TEXT, updated_at TEXT
);
CREATE TABLE shops (
  id INTEGER PRIMARY KEY, seller_id INTEGER, status TEXT NOT NULL, commission_rate REAL NOT NULL DEFAULT 0,
  is_verified INTEGER NOT NULL DEFAULT 0, updated_at TEXT
);
CREATE TABLE auth_sessions (
  session_id TEXT PRIMARY KEY, account_type TEXT NOT NULL, account_id INTEGER NOT NULL,
  revoked_at TEXT, revoked_reason TEXT NOT NULL DEFAULT '', expires_at TEXT NOT NULL
);
CREATE TABLE admin_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, admin_user_id INTEGER, admin_name TEXT NOT NULL,
  action TEXT NOT NULL, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, details TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE security_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, account_type TEXT, account_id INTEGER, event_type TEXT NOT NULL,
  masked_identifier TEXT NOT NULL DEFAULT '', ip_address TEXT NOT NULL DEFAULT '', user_agent TEXT NOT NULL DEFAULT '',
  details TEXT NOT NULL DEFAULT '', actor_admin_id INTEGER, actor_name TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
);
CREATE TABLE password_resets (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL, used_at TEXT
);
CREATE TRIGGER trg_users_revoke_sessions_on_block_change AFTER UPDATE OF is_blocked ON users
WHEN OLD.is_blocked <> NEW.is_blocked BEGIN
  UPDATE users SET token_version = COALESCE(NEW.token_version, 1) + 1 WHERE id = NEW.id;
END;
CREATE TRIGGER trg_sellers_revoke_sessions_on_access_change AFTER UPDATE OF is_blocked, status ON sellers
WHEN OLD.is_blocked <> NEW.is_blocked OR OLD.status <> NEW.status BEGIN
  UPDATE sellers SET token_version = COALESCE(NEW.token_version, 1) + 1 WHERE id = NEW.id;
END;
CREATE TRIGGER trg_users_delete_auth_sessions AFTER DELETE ON users BEGIN
  DELETE FROM auth_sessions WHERE account_type IN ('customer','admin') AND account_id = OLD.id;
END;
''')
now = '2026-12-16T08:00:00.000Z'
actor = (1, 'Primary Owner')
# initial identities and sessions
conn.execute("INSERT INTO users (id,name,email,password_hash,role,permissions) VALUES (1,'Owner','owner@example.test','hash','admin','[\"*\"]')")
conn.execute("INSERT INTO users (id,name,email,password_hash,role,permissions) VALUES (2,'Moderator','mod@example.test','hash','staff','[\"orders\"]')")
conn.execute("INSERT INTO users (id,name,email,password_hash,role,permissions) VALUES (3,'Customer','customer@example.test','hash','customer','[]')")
conn.execute("INSERT INTO sellers (id,full_name,email,status) VALUES (4,'Seller','seller@example.test','pending')")
conn.execute("INSERT INTO shops (id,seller_id,status,commission_rate,is_verified) VALUES (40,4,'pending',0,0)")
for kind, ident in [('admin',2),('customer',3),('seller',4)]:
    conn.execute("INSERT INTO auth_sessions VALUES (?,?,?,?,?,?)", (f'{kind}-session',kind,ident,None,'','2027-01-01T00:00:00.000Z'))

# Create staff and admin audit in one transaction.
with conn:
    cur = conn.execute("INSERT INTO users (name,email,phone,password_hash,role,permissions,token_version,is_blocked) VALUES (?,?,NULL,?,?,?,1,0)", ('New Moderator','newmod@example.test','hash','staff','[\"orders\"]'))
    new_staff_id = cur.lastrowid
    conn.execute("INSERT INTO admin_logs (admin_user_id,admin_name,action,entity_type,entity_id,details,created_at) VALUES (?,?,?,?,?,?,?)", (*actor,'CREATE_STAFF','user',str(new_staff_id),'created',now))
assert conn.execute("SELECT COUNT(*) FROM users WHERE email='newmod@example.test'").fetchone()[0] == 1

# A block transition increments token version exactly once via the trigger and revokes sessions in the same transaction.
before_version = conn.execute('SELECT token_version FROM users WHERE id=2').fetchone()[0]
with conn:
    conn.execute("UPDATE users SET name=?, role=?, permissions=?, is_blocked=?, token_version=COALESCE(token_version,1)+CASE WHEN is_blocked <> ? THEN 0 ELSE 1 END, failed_login_attempts=CASE WHEN ?=0 THEN 0 ELSE failed_login_attempts END, locked_until=CASE WHEN ?=0 THEN NULL ELSE locked_until END, updated_at=? WHERE id=? AND role IN ('admin','staff')", ('Moderator','staff','[\"orders\"]',1,1,1,1,now,2))
    conn.execute("UPDATE auth_sessions SET revoked_at=?, revoked_reason=? WHERE account_type=? AND account_id=? AND revoked_at IS NULL AND expires_at>?", (now,'administrator_access_changed','admin',2,now))
    conn.execute("INSERT INTO admin_logs (admin_user_id,admin_name,action,entity_type,entity_id,details,created_at) VALUES (?,?,?,?,?,?,?)", (*actor,'UPDATE_STAFF','user','2','changed',now))
assert conn.execute('SELECT token_version FROM users WHERE id=2').fetchone()[0] == before_version + 1
assert conn.execute("SELECT revoked_at FROM auth_sessions WHERE session_id='admin-session'").fetchone()[0] == now

# Last active owner cannot be disabled or deleted (the repository checks under BEGIN IMMEDIATE).
active_admins = conn.execute("SELECT COUNT(*) FROM users WHERE role='admin' AND is_blocked=0 AND id<>1").fetchone()[0]
assert active_admins == 0

# Customer block and its token-version trigger are durable.
customer_version = conn.execute('SELECT token_version FROM users WHERE id=3').fetchone()[0]
with conn:
    conn.execute("UPDATE users SET is_blocked=?, updated_at=? WHERE id=? AND role='customer'", (1,now,3))
    conn.execute("UPDATE auth_sessions SET revoked_at=?, revoked_reason=? WHERE account_type='customer' AND account_id=? AND revoked_at IS NULL AND expires_at>?", (now,'account_blocked',3,now))
assert conn.execute('SELECT token_version FROM users WHERE id=3').fetchone()[0] == customer_version + 1

# Reset issuance consumes previous outstanding links, then stores only the new hash.
with conn:
    conn.execute("INSERT INTO password_resets (user_id,token_hash,expires_at) VALUES (?,?,?)", (3,'old-hash','2026-12-17T00:00:00.000Z'))
with conn:
    conn.execute("UPDATE password_resets SET used_at=? WHERE user_id=? AND used_at IS NULL", (now,3))
    conn.execute("INSERT INTO password_resets (user_id,token_hash,expires_at) VALUES (?,?,?)", (3,'new-hash','2026-12-17T00:00:00.000Z'))
assert conn.execute("SELECT used_at FROM password_resets WHERE token_hash='old-hash'").fetchone()[0] == now
assert conn.execute("SELECT used_at FROM password_resets WHERE token_hash='new-hash'").fetchone()[0] is None

# Seller approval updates seller + shop, increments token version once and revokes sessions.
seller_version = conn.execute('SELECT token_version FROM sellers WHERE id=4').fetchone()[0]
with conn:
    conn.execute("UPDATE sellers SET status='approved',is_blocked=0,rejection_reason='',reviewed_by_admin_id=?,reviewed_at=?,updated_at=? WHERE id=?", (1,now,now,4))
    conn.execute("UPDATE shops SET status=CASE WHEN status IN ('pending','suspended') THEN 'active' ELSE status END,updated_at=?,commission_rate=?,is_verified=? WHERE seller_id=?", (now,8.5,1,4))
    conn.execute("UPDATE auth_sessions SET revoked_at=?,revoked_reason=? WHERE account_type='seller' AND account_id=? AND revoked_at IS NULL AND expires_at>?", (now,'seller_approve',4,now))
    conn.execute("INSERT INTO admin_logs (admin_user_id,admin_name,action,entity_type,entity_id,details,created_at) VALUES (?,?,?,?,?,?,?)", (*actor,'SELLER_APPROVE','seller','4','approved',now))
assert conn.execute('SELECT token_version FROM sellers WHERE id=4').fetchone()[0] == seller_version + 1
assert conn.execute('SELECT status FROM shops WHERE id=40').fetchone()[0] == 'active'
assert conn.execute('SELECT commission_rate FROM shops WHERE id=40').fetchone()[0] == 8.5

# Audit failure must roll back the mutation itself.
conn.execute("CREATE TRIGGER fail_admin_audit BEFORE INSERT ON admin_logs WHEN NEW.action='FAIL_TEST' BEGIN SELECT RAISE(ABORT,'audit failure'); END")
try:
    with conn:
        conn.execute("UPDATE users SET name='Must Roll Back' WHERE id=3")
        conn.execute("INSERT INTO admin_logs (admin_user_id,admin_name,action,entity_type,entity_id,details,created_at) VALUES (?,?,?,?,?,?,?)", (*actor,'FAIL_TEST','user','3','test',now))
except sqlite3.IntegrityError:
    pass
else:
    raise AssertionError('audit failure should abort the transaction')
assert conn.execute('SELECT name FROM users WHERE id=3').fetchone()[0] == 'Customer'

print('PASS SQLite staff create/update transaction patterns')
print('PASS single-active-admin guard precondition')
print('PASS customer block trigger and session revocation')
print('PASS reset-token rotation and single outstanding token')
print('PASS seller approval/shop transition/session revocation')
print('PASS audit failure rolls back identity mutation')
print('\n6/6 Phase 21 SQLite mutation simulations passed.')
