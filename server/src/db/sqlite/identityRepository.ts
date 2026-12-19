import {normalizeBdPhone} from '../../utils/phone.ts';
import type {
  AdminCustomerDirectoryQuery,
  AdminCustomerDirectoryResult,
  AdminSellerDirectoryQuery,
  AdminSellerDirectoryResult,
  AdminStaffDirectoryRecord,
  CreateStaffAccountInput,
  UpdateStaffAccountInput,
  DeleteStaffAccountInput,
  SetCustomerBlockedInput,
  ReviewSellerAccountInput,
  RevokeStaffSessionsInput,
  CreateCustomerResetTokenInput,
  SetCustomerPasswordInput,
  IdentityMutationResult,
  AdminIdentityType,
  AdminIdentityTimelineResult,
  AdminIdentityTimelineEvent,
  AuthAccountType,
  FailedLoginResult,
  IdentityRepository,
  IdentitySellerRecord,
  IdentitySellerShopRecord,
  IdentityUserRecord,
  NewAuthSession,
  NewSecurityEvent,
  AdminSessionQuery,
  AdminSessionRecord,
  AdminSecurityEventQuery,
  AdminSecurityEventRecord,
  LockedIdentityRecord,
  SecurityOverviewRecord,
} from '../../repositories/identityRepository.ts';

type SqliteStatement = {
  all(...parameters: any[]): unknown[];
  get(...parameters: any[]): any;
  run(...parameters: any[]): {changes?: number};
};
type SqliteTransaction<T> = (() => T) & {immediate: () => T};
interface SqliteDatabase {
  prepare(sql: string): SqliteStatement;
  transaction<T>(callback: () => T): SqliteTransaction<T>;
}

const accountTables: Record<AuthAccountType, 'users' | 'sellers'> = {
  customer: 'users',
  admin: 'users',
  seller: 'sellers',
};

const USER_LOGIN_COLUMNS = `id, name, email, phone, role, permissions, password_hash,
  is_blocked, failed_login_attempts, locked_until, COALESCE(token_version, 1) AS token_version`;
const SELLER_LOGIN_COLUMNS = `id, full_name, email, phone, country, city, business_type,
  password_hash, status, rejection_reason, is_blocked, failed_login_attempts,
  locked_until, COALESCE(token_version, 1) AS token_version`;

/** SQLite persistence adapter for identity lookup and server-revocable sessions. */
export class SqliteIdentityRepository implements IdentityRepository {
  private readonly database: SqliteDatabase;

  constructor(database: SqliteDatabase) {
    this.database = database;
  }

  async findCustomerForLogin(email: string, phone: string): Promise<IdentityUserRecord | null> {
    const row = this.database.prepare(
      `SELECT ${USER_LOGIN_COLUMNS} FROM users
       WHERE role = 'customer' AND (LOWER(email) = ? OR phone = ?)`
    ).get(email, phone) as IdentityUserRecord | undefined;
    return row ?? null;
  }

  async findAdminForLogin(email: string): Promise<IdentityUserRecord | null> {
    const row = this.database.prepare(
      `SELECT ${USER_LOGIN_COLUMNS} FROM users
       WHERE LOWER(email) = ? AND role IN ('admin', 'staff')`
    ).get(email) as IdentityUserRecord | undefined;
    return row ?? null;
  }

  async findSellerForLogin(email: string): Promise<IdentitySellerRecord | null> {
    const row = this.database.prepare(
      `SELECT ${SELLER_LOGIN_COLUMNS} FROM sellers WHERE LOWER(email) = ?`
    ).get(email) as IdentitySellerRecord | undefined;
    return row ?? null;
  }

  async findUserById(id: number): Promise<IdentityUserRecord | null> {
    const row = this.database.prepare(
      `SELECT id, name, email, phone, role, permissions, is_blocked,
              failed_login_attempts, locked_until,
              COALESCE(token_version, 1) AS token_version
       FROM users WHERE id = ?`
    ).get(id) as IdentityUserRecord | undefined;
    return row ?? null;
  }

  async findSellerById(id: number): Promise<IdentitySellerRecord | null> {
    const row = this.database.prepare(
      `SELECT id, full_name, email, phone, country, city, business_type,
              status, rejection_reason, is_blocked,
              COALESCE(token_version, 1) AS token_version
       FROM sellers WHERE id = ?`
    ).get(id) as IdentitySellerRecord | undefined;
    return row ?? null;
  }

  async findSellerShopBySellerId(id: number): Promise<IdentitySellerShopRecord | null> {
    const row = this.database.prepare(
      'SELECT * FROM shops WHERE seller_id = ? ORDER BY id ASC LIMIT 1'
    ).get(id) as IdentitySellerShopRecord | undefined;
    return row ?? null;
  }

  async recordFailedLoginAttempt(
    accountType: AuthAccountType,
    accountId: number,
    nowMs: number,
    maxAttempts: number,
    lockDurationMs: number
  ): Promise<FailedLoginResult> {
    if (!Number.isSafeInteger(accountId) || accountId <= 0) throw new Error('Invalid account ID.');
    if (!Number.isFinite(nowMs) || maxAttempts < 1 || lockDurationMs < 1) throw new Error('Invalid lockout policy.');
    const table = accountTables[accountType];
    const transaction = this.database.transaction((): FailedLoginResult => {
      const row = this.database.prepare(
        `SELECT failed_login_attempts, locked_until FROM ${table} WHERE id = ?`
      ).get(accountId) as {failed_login_attempts: number | null; locked_until: string | null} | undefined;
      if (!row) return {attempts: 0, lockedUntil: null, newlyLocked: false};

      const parsedLock = row.locked_until ? Date.parse(row.locked_until) : Number.NaN;
      if (Number.isFinite(parsedLock) && parsedLock > nowMs) {
        return {
          attempts: Number(row.failed_login_attempts) || maxAttempts,
          lockedUntil: row.locked_until,
          newlyLocked: false,
        };
      }

      const previousAttempts = row.locked_until
        ? 0
        : Math.max(0, Number(row.failed_login_attempts) || 0);
      const attempts = previousAttempts + 1;
      const newlyLocked = attempts >= maxAttempts;
      const lockedUntil = newlyLocked
        ? new Date(nowMs + lockDurationMs).toISOString()
        : null;
      this.database.prepare(
        `UPDATE ${table} SET failed_login_attempts = ?, locked_until = ? WHERE id = ?`
      ).run(attempts, lockedUntil, accountId);
      return {attempts, lockedUntil, newlyLocked};
    });
    return transaction.immediate();
  }

  async recordSuccessfulLogin(accountType: AuthAccountType, accountId: number): Promise<number | null> {
    const table = accountTables[accountType];
    const transaction = this.database.transaction(() => {
      this.database.prepare(
        `UPDATE ${table}
         SET failed_login_attempts = 0,
             locked_until = NULL,
             last_active_at = datetime('now'),
             login_count = COALESCE(login_count, 0) + 1
         WHERE id = ?`
      ).run(accountId);
      const row = this.database.prepare(
        `SELECT COALESCE(token_version, 1) AS token_version FROM ${table} WHERE id = ?`
      ).get(accountId) as {token_version: number} | undefined;
      return row?.token_version ?? null;
    });
    return transaction.immediate();
  }

  async createSession(session: NewAuthSession): Promise<void> {
    if (!session.sessionId || session.sessionId.length > 80) throw new Error('Invalid session identifier.');
    if (!Number.isSafeInteger(session.accountId) || session.accountId <= 0) throw new Error('Invalid session account.');
    if (!Number.isSafeInteger(session.tokenVersion) || session.tokenVersion <= 0) throw new Error('Invalid session token version.');
    if (Date.parse(session.expiresAt) <= Date.parse(session.createdAt)) throw new Error('Session expiry must be after creation.');
    const tx = this.database.transaction(() => {
      // Retain only a short audit window for old session records.
      const retentionCutoff = new Date(Date.parse(session.createdAt) - 30 * 24 * 60 * 60 * 1000).toISOString();
      this.database.prepare(
        `DELETE FROM auth_sessions
         WHERE expires_at < ? OR (revoked_at IS NOT NULL AND revoked_at < ?)`
      ).run(retentionCutoff, retentionCutoff);
      this.database.prepare(
        `INSERT INTO auth_sessions
          (session_id, account_type, account_id, token_version, created_at, last_seen_at, expires_at, ip_address, user_agent)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        session.sessionId,
        session.accountType,
        session.accountId,
        session.tokenVersion,
        session.createdAt,
        session.createdAt,
        session.expiresAt,
        (session.ipAddress || '').slice(0, 128),
        (session.userAgent || '').slice(0, 512)
      );
      this.insertSecurityEvent({
        accountType: session.accountType,
        accountId: session.accountId,
        eventType: session.eventType || 'session_created',
        ipAddress: session.ipAddress,
        userAgent: session.userAgent,
        details: 'Authentication session created.',
        createdAt: session.createdAt,
      });
    });
    tx.immediate();
  }

  async isSessionActive(
    sessionId: string,
    accountType: AuthAccountType,
    accountId: number,
    tokenVersion: number,
    now: string,
    maxIdleMs?: number
  ): Promise<boolean> {
    const row = this.database.prepare(
      `SELECT session_id FROM auth_sessions
       WHERE session_id = ? AND account_type = ? AND account_id = ?
         AND token_version = ? AND revoked_at IS NULL AND expires_at > ?
         AND (? IS NULL OR julianday(last_seen_at) > julianday(?) - (? / 86400000.0))`
    ).get(sessionId, accountType, accountId, tokenVersion, now, maxIdleMs ?? null, now, maxIdleMs ?? null);
    if (!row) return false;
    this.database.prepare(
      `UPDATE auth_sessions SET last_seen_at = ?
       WHERE session_id = ? AND julianday(last_seen_at) < julianday(?) - (5.0 / 1440.0)`
    ).run(now, sessionId, now);
    return true;
  }

  async revokeSession(
    sessionId: string,
    accountType: AuthAccountType,
    accountId: number,
    reason: string,
    now: string
  ): Promise<void> {
    const tx = this.database.transaction(() => {
      const row = this.database.prepare(
        `SELECT ip_address, user_agent FROM auth_sessions
         WHERE session_id = ? AND account_type = ? AND account_id = ? AND revoked_at IS NULL`
      ).get(sessionId, accountType, accountId) as {ip_address: string; user_agent: string} | undefined;
      if (!row) return;
      this.database.prepare(
        `UPDATE auth_sessions SET revoked_at = ?, revoked_reason = ?
         WHERE session_id = ? AND account_type = ? AND account_id = ? AND revoked_at IS NULL`
      ).run(now, reason.slice(0, 120), sessionId, accountType, accountId);
      this.insertSecurityEvent({
        accountType, accountId, eventType: 'session_revoked',
        ipAddress: row.ip_address, userAgent: row.user_agent,
        details: reason.slice(0, 240), createdAt: now,
      });
    });
    tx.immediate();
  }

  async revokeAllSessions(
    accountType: AuthAccountType,
    accountId: number,
    reason: string,
    now: string
  ): Promise<number> {
    const tx = this.database.transaction(() => {
      const result = this.database.prepare(
        `UPDATE auth_sessions SET revoked_at = ?, revoked_reason = ?
         WHERE account_type = ? AND account_id = ? AND revoked_at IS NULL`
      ).run(now, reason.slice(0, 120), accountType, accountId);
      const changes = result.changes ?? 0;
      if (changes > 0) {
        this.insertSecurityEvent({
          accountType, accountId, eventType: 'sessions_revoked',
          details: `${changes} authentication session(s) revoked: ${reason}`.slice(0, 240),
          createdAt: now,
        });
      }
      return changes;
    });
    return tx.immediate();
  }

  async recordSecurityEvent(event: NewSecurityEvent): Promise<void> {
    const tx = this.database.transaction(() => this.insertSecurityEvent(event));
    tx.immediate();
  }

  async listAdminSessions(query: AdminSessionQuery): Promise<{items: AdminSessionRecord[]; total: number}> {
    const where: string[] = [];
    const values: unknown[] = [];
    if (query.status === 'active') {
      where.push('s.revoked_at IS NULL AND s.expires_at > ?');
      values.push(query.now);
    } else if (query.status === 'revoked') {
      where.push('s.revoked_at IS NOT NULL');
    } else if (query.status === 'expired') {
      where.push('s.revoked_at IS NULL AND s.expires_at <= ?');
      values.push(query.now);
    }
    if (query.accountType) {
      where.push('s.account_type = ?');
      values.push(query.accountType);
    }
    if (query.query) {
      where.push(`(COALESCE(u.name, ss.full_name, '') LIKE ? OR
        COALESCE(u.email, ss.email, '') LIKE ? OR COALESCE(s.ip_address, '') LIKE ?)`);
      const term = `%${query.query.slice(0, 100)}%`;
      values.push(term, term, term);
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = Number((this.database.prepare(
      `SELECT COUNT(*) AS total FROM auth_sessions s
       LEFT JOIN users u ON s.account_type IN ('customer', 'admin') AND u.id = s.account_id
       LEFT JOIN sellers ss ON s.account_type = 'seller' AND ss.id = s.account_id
       ${clause}`
    ).get(...values) as {total: number}).total);
    const rows = this.database.prepare(
      `SELECT s.session_id, s.account_type, s.account_id, s.token_version,
        s.created_at, s.last_seen_at, s.expires_at, s.revoked_at,
        COALESCE(s.revoked_reason, '') AS revoked_reason,
        COALESCE(s.ip_address, '') AS ip_address,
        COALESCE(s.user_agent, '') AS user_agent,
        CASE WHEN s.account_type = 'seller' THEN ss.full_name ELSE u.name END AS account_name,
        CASE WHEN s.account_type = 'seller' THEN ss.email ELSE u.email END AS email,
        CASE WHEN s.account_type = 'seller' THEN 'seller' ELSE u.role END AS account_role
       FROM auth_sessions s
       LEFT JOIN users u ON s.account_type IN ('customer', 'admin') AND u.id = s.account_id
       LEFT JOIN sellers ss ON s.account_type = 'seller' AND ss.id = s.account_id
       ${clause}
       ORDER BY CASE WHEN s.revoked_at IS NULL AND s.expires_at > ? THEN 0 ELSE 1 END,
         s.last_seen_at DESC, s.created_at DESC
       LIMIT ? OFFSET ?`
    ).all(...values, query.now, query.limit, query.offset) as Array<Omit<AdminSessionRecord, 'status'>>;
    return {
      total,
      items: rows.map((row) => ({
        ...row,
        status: row.revoked_at ? 'revoked' : row.expires_at <= query.now ? 'expired' : 'active',
      })),
    };
  }

  async revokeAdminSession(sessionId: string, reason: string, now: string, actor: {id: number; name: string}): Promise<AdminSessionRecord | null> {
    const tx = this.database.transaction(() => {
      const row = this.database.prepare(
        `SELECT s.session_id, s.account_type, s.account_id, s.token_version,
          s.created_at, s.last_seen_at, s.expires_at, s.revoked_at,
          COALESCE(s.revoked_reason, '') AS revoked_reason,
          COALESCE(s.ip_address, '') AS ip_address, COALESCE(s.user_agent, '') AS user_agent,
          CASE WHEN s.account_type = 'seller' THEN ss.full_name ELSE u.name END AS account_name,
          CASE WHEN s.account_type = 'seller' THEN ss.email ELSE u.email END AS email,
          CASE WHEN s.account_type = 'seller' THEN 'seller' ELSE u.role END AS account_role
         FROM auth_sessions s
         LEFT JOIN users u ON s.account_type IN ('customer', 'admin') AND u.id = s.account_id
         LEFT JOIN sellers ss ON s.account_type = 'seller' AND ss.id = s.account_id
         WHERE s.session_id = ?`
      ).get(sessionId) as (Omit<AdminSessionRecord, 'status'> & {revoked_at: string | null}) | undefined;
      if (!row) return null;
      if (!row.revoked_at) {
        this.database.prepare(
          `UPDATE auth_sessions SET revoked_at = ?, revoked_reason = ?
           WHERE session_id = ? AND revoked_at IS NULL`
        ).run(now, reason.slice(0, 120), sessionId);
        this.insertSecurityEvent({
          accountType: row.account_type, accountId: row.account_id,
          eventType: 'session_revoked', ipAddress: row.ip_address,
          userAgent: row.user_agent, details: reason.slice(0, 240), actorAdminId: actor.id, actorName: actor.name, createdAt: now,
        });
      }
      return {...row, revoked_at: row.revoked_at || now, revoked_reason: row.revoked_at ? row.revoked_reason : reason.slice(0, 120), status: 'revoked' as const};
    });
    return tx.immediate();
  }

  async revokeAccountSessions(
    accountType: AuthAccountType,
    accountId: number,
    reason: string,
    now: string,
    exceptSessionId?: string,
    actor?: {id: number; name: string}
  ): Promise<number> {
    if (!Number.isSafeInteger(accountId) || accountId <= 0) throw new Error('Invalid account ID.');
    const tx = this.database.transaction(() => {
      const result = exceptSessionId
        ? this.database.prepare(`UPDATE auth_sessions SET revoked_at = ?, revoked_reason = ?
            WHERE account_type = ? AND account_id = ? AND revoked_at IS NULL AND session_id != ?`)
            .run(now, reason.slice(0, 120), accountType, accountId, exceptSessionId)
        : this.database.prepare(`UPDATE auth_sessions SET revoked_at = ?, revoked_reason = ?
            WHERE account_type = ? AND account_id = ? AND revoked_at IS NULL`)
            .run(now, reason.slice(0, 120), accountType, accountId);
      const changes = result.changes ?? 0;
      if (changes > 0) this.insertSecurityEvent({
        accountType, accountId, eventType: 'sessions_revoked',
        details: `${changes} session(s) revoked by platform security action: ${reason}`.slice(0, 240),
        actorAdminId: actor?.id ?? null, actorName: actor?.name || '', createdAt: now,
      });
      return changes;
    });
    return tx.immediate();
  }

  async listAdminSecurityEvents(query: AdminSecurityEventQuery): Promise<{items: AdminSecurityEventRecord[]; total: number}> {
    const where: string[] = [];
    const values: unknown[] = [];
    if (query.eventType) { where.push('e.event_type = ?'); values.push(query.eventType); }
    if (query.accountType) { where.push('e.account_type = ?'); values.push(query.accountType); }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = Number((this.database.prepare(
      `SELECT COUNT(*) AS total FROM security_events e ${clause}`
    ).get(...values) as {total: number}).total);
    const items = this.database.prepare(
      `SELECT e.id, e.account_type, e.account_id, e.event_type,
        e.masked_identifier, e.ip_address, e.user_agent, e.details, e.actor_admin_id, e.actor_name, e.created_at,
        CASE WHEN e.account_type = 'seller' THEN ss.full_name ELSE u.name END AS account_name,
        CASE WHEN e.account_type = 'seller' THEN ss.email ELSE u.email END AS email
       FROM security_events e
       LEFT JOIN users u ON e.account_type IN ('customer', 'admin') AND u.id = e.account_id
       LEFT JOIN sellers ss ON e.account_type = 'seller' AND ss.id = e.account_id
       ${clause}
       ORDER BY e.created_at DESC, e.id DESC LIMIT ? OFFSET ?`
    ).all(...values, query.limit, query.offset) as AdminSecurityEventRecord[];
    return {items, total};
  }

  async listLockedIdentities(now: string): Promise<LockedIdentityRecord[]> {
    return this.database.prepare(
      `SELECT 'customer' AS account_type, id AS account_id, name AS account_name, email,
          COALESCE(failed_login_attempts, 0) AS failed_login_attempts, locked_until,
          CASE WHEN is_blocked = 1 THEN 'disabled' ELSE 'active' END AS account_status
       FROM users WHERE role = 'customer' AND locked_until IS NOT NULL AND locked_until > ?
       UNION ALL
       SELECT 'admin' AS account_type, id AS account_id, name AS account_name, email,
          COALESCE(failed_login_attempts, 0) AS failed_login_attempts, locked_until,
          CASE WHEN is_blocked = 1 THEN 'disabled' ELSE role END AS account_status
       FROM users WHERE role IN ('admin', 'staff') AND locked_until IS NOT NULL AND locked_until > ?
       UNION ALL
       SELECT 'seller' AS account_type, id AS account_id, full_name AS account_name, email,
          COALESCE(failed_login_attempts, 0) AS failed_login_attempts, locked_until,
          CASE WHEN is_blocked = 1 THEN 'disabled' ELSE status END AS account_status
       FROM sellers WHERE locked_until IS NOT NULL AND locked_until > ?
       ORDER BY locked_until ASC`
    ).all(now, now, now) as LockedIdentityRecord[];
  }

  async clearAccountLockout(accountType: AuthAccountType, accountId: number, now: string, actor: {id: number; name: string}): Promise<boolean> {
    const table = accountTables[accountType];
    const roleClause = accountType === 'admin' ? " AND role IN ('admin', 'staff')" : accountType === 'customer' ? " AND role = 'customer'" : '';
    const tx = this.database.transaction(() => {
      const result = this.database.prepare(
        `UPDATE ${table} SET failed_login_attempts = 0, locked_until = NULL
         WHERE id = ? AND locked_until IS NOT NULL${roleClause}`
      ).run(accountId);
      const changed = (result.changes ?? 0) > 0;
      if (changed) this.insertSecurityEvent({
        accountType, accountId, eventType: 'account_unlocked',
        details: 'Account lockout cleared by primary administrator.', actorAdminId: actor.id, actorName: actor.name, createdAt: now,
      });
      return changed;
    });
    return tx.immediate();
  }

  async getSecurityOverview(now: string, since: string): Promise<SecurityOverviewRecord> {
    const activeSessions = Number((this.database.prepare(
      'SELECT COUNT(*) AS count FROM auth_sessions WHERE revoked_at IS NULL AND expires_at > ?'
    ).get(now) as {count: number}).count);
    const adminSessions = Number((this.database.prepare(
      `SELECT COUNT(*) AS count FROM auth_sessions WHERE account_type = 'admin' AND revoked_at IS NULL AND expires_at > ?`
    ).get(now) as {count: number}).count);
    const failedSignins24h = Number((this.database.prepare(
      `SELECT COUNT(*) AS count FROM security_events WHERE event_type = 'login_failed' AND created_at >= ?`
    ).get(since) as {count: number}).count);
    const lockedAccounts = (await this.listLockedIdentities(now)).length;
    const recentEvents = Number((this.database.prepare(
      'SELECT COUNT(*) AS count FROM security_events WHERE created_at >= ?'
    ).get(since) as {count: number}).count);
    return {activeSessions, adminSessions, failedSignins24h, lockedAccounts, recentEvents};
  }

  async listAdminCustomers(query: AdminCustomerDirectoryQuery): Promise<AdminCustomerDirectoryResult> {
    const offset = (query.page - 1) * query.limit;
    const where: string[] = ["u.role = 'customer'"];
    const params: unknown[] = [];

    if (query.search) {
      const normalizedPhone = normalizeBdPhone(query.search);
      where.push('(u.name LIKE ? OR u.email LIKE ? OR u.phone LIKE ?)');
      params.push(`%${query.search}%`, `%${query.search}%`, `%${normalizedPhone || query.search}%`);
    }
    if (query.filter === 'active') {
      where.push("u.is_blocked = 0 AND (u.last_active_at >= datetime('now', '-30 days') OR EXISTS (SELECT 1 FROM orders ox WHERE ox.user_id = u.id AND ox.created_at >= datetime('now', '-30 days')))");
    } else if (query.filter === 'repeat') {
      where.push("(SELECT COUNT(*) FROM orders ox WHERE ox.user_id = u.id AND ox.status NOT IN ('cancelled','returned')) >= 2");
    } else if (query.filter === 'blocked') {
      where.push('u.is_blocked = 1');
    }

    const whereSql = `WHERE ${where.join(' AND ')}`;
    let orderSql = 'ORDER BY u.created_at DESC, u.id DESC';
    if (query.sort === 'active') {
      orderSql = 'ORDER BY COALESCE(u.last_active_at, u.created_at) DESC, orders_count DESC, u.id DESC';
    } else if (query.sort === 'orders') {
      orderSql = 'ORDER BY orders_count DESC, total_spent DESC, u.id DESC';
    } else if (query.sort === 'spent') {
      orderSql = 'ORDER BY total_spent DESC, orders_count DESC, u.id DESC';
    }

    const total = Number((this.database.prepare(
      `SELECT COUNT(*) AS c FROM users u ${whereSql}`
    ).get(...params) as {c: number}).c);

    const items = this.database.prepare(
      `SELECT u.id, u.name, u.email, u.phone, u.is_blocked, u.created_at,
              u.last_active_at, COALESCE(u.login_count, 0) AS login_count,
              COUNT(CASE WHEN o.status NOT IN ('cancelled','returned') THEN o.id END) AS orders_count,
              COALESCE(SUM(CASE WHEN o.status NOT IN ('cancelled','returned') THEN o.total_amount ELSE 0 END), 0) AS total_spent,
              MAX(o.created_at) AS last_order_at
       FROM users u LEFT JOIN orders o ON o.user_id = u.id
       ${whereSql} GROUP BY u.id ${orderSql} LIMIT ? OFFSET ?`
    ).all(...params, query.limit, offset) as Array<Record<string, unknown>>;

    const count = (sql: string, ...values: unknown[]) => Number((this.database.prepare(sql).get(...values) as {c: number}).c);
    const orderSplit = this.database.prepare(
      `SELECT COALESCE(SUM(CASE WHEN is_guest = 1 THEN 1 ELSE 0 END), 0) AS guestOrders,
              COALESCE(SUM(CASE WHEN is_guest = 0 THEN 1 ELSE 0 END), 0) AS registeredOrders
       FROM orders`
    ).get() as {guestOrders: number; registeredOrders: number};

    return {
      summary: {
        totalRegistered: count("SELECT COUNT(*) AS c FROM users WHERE role = 'customer'"),
        active30d: count("SELECT COUNT(*) AS c FROM users WHERE role = 'customer' AND is_blocked = 0 AND (last_active_at >= datetime('now', '-30 days') OR created_at >= datetime('now', '-30 days'))"),
        repeatBuyers: count("SELECT COUNT(*) AS c FROM (SELECT user_id FROM orders WHERE user_id IS NOT NULL AND status NOT IN ('cancelled','returned') GROUP BY user_id HAVING COUNT(*) >= 2)"),
        blockedCount: count("SELECT COUNT(*) AS c FROM users WHERE role = 'customer' AND is_blocked = 1"),
        visitors30d: count("SELECT COUNT(DISTINCT visitor_hash) AS c FROM site_visits WHERE visit_date >= date('now', '-29 days')"),
        guestOrders: orderSplit.guestOrders || 0,
        registeredOrders: orderSplit.registeredOrders || 0,
      },
      items,
      pagination: {page: query.page, limit: query.limit, total, totalPages: Math.max(1, Math.ceil(total / query.limit))},
    };
  }

  async listAdminSellers(query: AdminSellerDirectoryQuery): Promise<AdminSellerDirectoryResult> {
    const where: string[] = [];
    const params: unknown[] = [];
    if (query.status !== 'all') {
      where.push('sel.status = ?');
      params.push(query.status);
    }
    if (query.search) {
      const like = `%${query.search}%`;
      where.push('(sel.full_name LIKE ? OR sel.email LIKE ? OR sel.phone LIKE ? OR sh.name LIKE ? OR sel.country LIKE ?)');
      params.push(like, like, like, like, like);
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const items = this.database.prepare(
      `SELECT sel.id, sel.full_name, sel.email, sel.phone, sel.country, sel.city,
              sel.business_type, sel.notes, sel.status, sel.rejection_reason,
              sel.is_blocked, sel.last_active_at, sel.login_count, sel.reviewed_at, sel.created_at,
              sh.id AS shop_id, sh.name AS shop_name, sh.slug AS shop_slug,
              sh.status AS shop_status, sh.is_verified, sh.commission_rate,
              sh.handling_fee, sh.service_scope,
              (SELECT COUNT(*) FROM products p WHERE p.shop_id = sh.id) AS product_count,
              (SELECT COUNT(*) FROM orders o WHERE o.shop_id = sh.id) AS order_count,
              COALESCE((SELECT SUM(o.total_amount) FROM orders o WHERE o.shop_id = sh.id AND o.status NOT IN ('cancelled','returned')), 0) AS gross_revenue
       FROM sellers sel LEFT JOIN shops sh ON sh.seller_id = sel.id
       ${whereSql}
       ORDER BY CASE WHEN sel.status = 'pending' THEN 0 ELSE 1 END ASC, sel.created_at DESC`
    ).all(...params) as Array<Record<string, unknown>>;
    const counts = {
      pending: Number((this.database.prepare("SELECT COUNT(*) AS c FROM sellers WHERE status = 'pending'").get() as {c: number}).c),
      approved: Number((this.database.prepare("SELECT COUNT(*) AS c FROM sellers WHERE status = 'approved'").get() as {c: number}).c),
      rejected: Number((this.database.prepare("SELECT COUNT(*) AS c FROM sellers WHERE status = 'rejected'").get() as {c: number}).c),
      suspended: Number((this.database.prepare("SELECT COUNT(*) AS c FROM sellers WHERE status = 'suspended'").get() as {c: number}).c),
    };
    return {items, counts};
  }

  async listAdminStaff(): Promise<AdminStaffDirectoryRecord[]> {
    const rows = this.database.prepare(
      `SELECT id, name, email, role, permissions, is_blocked,
              last_active_at, COALESCE(login_count, 0) AS login_count,
              failed_login_attempts, locked_until, created_at
       FROM users WHERE role IN ('admin', 'staff')
       ORDER BY CASE WHEN role = 'admin' THEN 0 ELSE 1 END ASC, id ASC`
    ).all() as Array<Record<string, unknown>>;
    return rows.map((row) => {
      let permissions: string[] = [];
      try {
        const parsed = JSON.parse(String(row.permissions || '[]'));
        if (Array.isArray(parsed)) permissions = parsed.filter((value): value is string => typeof value === 'string');
      } catch {
        permissions = [];
      }
      return {...row, permissions} as unknown as AdminStaffDirectoryRecord;
    });
  }

  async createStaffAccount(input: CreateStaffAccountInput): Promise<IdentityMutationResult> {
    if (!input.name.trim() || !input.email.trim() || !input.passwordHash || !Number.isSafeInteger(input.actor.id) || input.actor.id <= 0) {
      throw new Error('Invalid staff account creation input.');
    }
    const tx = this.database.transaction((): IdentityMutationResult => {
      const existing = this.database.prepare(
        'SELECT id FROM users WHERE LOWER(email) = ?'
      ).get(input.email.toLowerCase());
      if (existing) return {ok: false, reason: 'duplicate_email'};

      const result = this.database.prepare(
        `INSERT INTO users (name, email, phone, password_hash, role, permissions, token_version, is_blocked)
         VALUES (?, ?, NULL, ?, ?, ?, 1, 0)`
      ).run(input.name.trim(), input.email.toLowerCase(), input.passwordHash, input.role, JSON.stringify(input.role === 'admin' ? ['*'] : input.permissions));
      const id = Number((result as {lastInsertRowid?: number}).lastInsertRowid);
      if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Staff account insert did not return a valid ID.');

      this.insertAdminAudit(input.actor, 'CREATE_STAFF', 'user', id,
        `Created ${input.role === 'admin' ? 'administrator' : 'moderator'} ${input.email.toLowerCase()} [${(input.role === 'admin' ? ['*'] : input.permissions).join(', ')}]`, input.now);
      return {ok: true, id};
    });
    return tx.immediate();
  }

  async updateStaffAccount(input: UpdateStaffAccountInput): Promise<IdentityMutationResult> {
    if (!Number.isSafeInteger(input.id) || input.id <= 0 || !input.name.trim()) throw new Error('Invalid staff account update input.');
    const tx = this.database.transaction((): IdentityMutationResult => {
      const existing = this.database.prepare(
        "SELECT id, email, role, is_blocked FROM users WHERE id = ? AND role IN ('admin', 'staff')"
      ).get(input.id) as {id: number; email: string; role: 'admin' | 'staff'; is_blocked: number} | undefined;
      if (!existing) return {ok: false, reason: 'not_found'};
      if (input.id === input.actor.id && input.isBlocked) return {ok: false, reason: 'self_disable'};
      if (input.id === input.actor.id && input.role !== 'admin') return {ok: false, reason: 'self_downgrade'};

      if (existing.role === 'admin' && !existing.is_blocked && (input.isBlocked || input.role !== 'admin')) {
        const otherActiveAdmins = Number((this.database.prepare(
          "SELECT COUNT(*) AS c FROM users WHERE role = 'admin' AND is_blocked = 0 AND id <> ?"
        ).get(input.id) as {c: number}).c);
        if (otherActiveAdmins === 0) return {ok: false, reason: 'last_active_admin'};
      }

      const permissions = input.role === 'admin' ? ['*'] : input.permissions;
      if (input.passwordHash) {
        this.database.prepare(
          `UPDATE users SET name = ?, role = ?, permissions = ?, is_blocked = ?, password_hash = ?,
             token_version = COALESCE(token_version, 1) + CASE WHEN is_blocked <> ? THEN 0 ELSE 1 END,
             failed_login_attempts = CASE WHEN ? = 0 THEN 0 ELSE failed_login_attempts END,
             locked_until = CASE WHEN ? = 0 THEN NULL ELSE locked_until END,
             updated_at = ? WHERE id = ? AND role IN ('admin', 'staff')`
        ).run(input.name.trim(), input.role, JSON.stringify(permissions), input.isBlocked ? 1 : 0,
          input.passwordHash, input.isBlocked ? 1 : 0, input.isBlocked ? 1 : 0, input.isBlocked ? 1 : 0, input.now, input.id);
      } else {
        this.database.prepare(
          `UPDATE users SET name = ?, role = ?, permissions = ?, is_blocked = ?,
             token_version = COALESCE(token_version, 1) + CASE WHEN is_blocked <> ? THEN 0 ELSE 1 END,
             failed_login_attempts = CASE WHEN ? = 0 THEN 0 ELSE failed_login_attempts END,
             locked_until = CASE WHEN ? = 0 THEN NULL ELSE locked_until END,
             updated_at = ? WHERE id = ? AND role IN ('admin', 'staff')`
        ).run(input.name.trim(), input.role, JSON.stringify(permissions), input.isBlocked ? 1 : 0,
          input.isBlocked ? 1 : 0, input.isBlocked ? 1 : 0, input.isBlocked ? 1 : 0, input.now, input.id);
      }

      const revoked = this.revokeSessionsInsideTransaction('admin', input.id, 'administrator_access_changed', input.now);
      this.insertAdminAudit(input.actor, 'UPDATE_STAFF', 'user', input.id,
        `Updated ${existing.email} (${input.role === 'admin' ? 'Owner' : 'Moderator'}, enabled=${!input.isBlocked}, perms=[${permissions.join(', ')}])`, input.now);
      if (input.passwordHash) this.insertSecurityEvent({
        accountType: 'admin', accountId: input.id, eventType: 'password_changed',
        details: 'Administrator password changed by the primary administrator.',
        actorAdminId: input.actor.id, actorName: input.actor.name, createdAt: input.now,
      });
      if (revoked > 0) this.insertSecurityEvent({
        accountType: 'admin', accountId: input.id, eventType: 'sessions_revoked',
        details: `${revoked} session(s) revoked after administrator access changed.`,
        actorAdminId: input.actor.id, actorName: input.actor.name, createdAt: input.now,
      });
      return {ok: true, id: input.id, revokedSessions: revoked};
    });
    return tx.immediate();
  }

  async deleteStaffAccount(input: DeleteStaffAccountInput): Promise<IdentityMutationResult> {
    if (!Number.isSafeInteger(input.id) || input.id <= 0) throw new Error('Invalid staff account ID.');
    const tx = this.database.transaction((): IdentityMutationResult => {
      if (input.id === input.actor.id) return {ok: false, reason: 'self_delete'};
      const existing = this.database.prepare(
        "SELECT id, email, role FROM users WHERE id = ? AND role IN ('admin', 'staff')"
      ).get(input.id) as {id: number; email: string; role: 'admin' | 'staff'} | undefined;
      if (!existing) return {ok: false, reason: 'not_found'};
      if (existing.role === 'admin') {
        const remainingAdmins = Number((this.database.prepare(
          "SELECT COUNT(*) AS c FROM users WHERE role = 'admin' AND is_blocked = 0 AND id <> ?"
        ).get(input.id) as {c: number}).c);
        if (remainingAdmins === 0) return {ok: false, reason: 'last_active_admin'};
      }

      const revoked = this.revokeSessionsInsideTransaction('admin', input.id, 'administrator_deleted', input.now);
      if (revoked > 0) this.insertSecurityEvent({
        accountType: 'admin', accountId: input.id, eventType: 'sessions_revoked',
        details: `${revoked} session(s) revoked before administrator account deletion.`,
        actorAdminId: input.actor.id, actorName: input.actor.name, createdAt: input.now,
      });
      this.database.prepare('DELETE FROM users WHERE id = ?').run(input.id);
      this.insertAdminAudit(input.actor, 'DELETE_STAFF', 'user', input.id,
        `Removed ${existing.role} account ${existing.email}`, input.now);
      return {ok: true, id: input.id, revokedSessions: revoked};
    });
    return tx.immediate();
  }

  async revokeStaffAccountSessions(input: RevokeStaffSessionsInput): Promise<IdentityMutationResult> {
    if (!Number.isSafeInteger(input.id) || input.id <= 0) throw new Error('Invalid staff account ID.');
    const tx = this.database.transaction((): IdentityMutationResult => {
      const staff = this.database.prepare(
        "SELECT id, email FROM users WHERE id = ? AND role IN ('admin', 'staff')"
      ).get(input.id) as {id: number; email: string} | undefined;
      if (!staff) return {ok: false, reason: 'not_found'};
      this.database.prepare(
        "UPDATE users SET token_version = COALESCE(token_version, 1) + 1, updated_at = ? WHERE id = ? AND role IN ('admin', 'staff')"
      ).run(input.now, input.id);
      const revoked = this.revokeSessionsInsideTransaction('admin', input.id, 'administrator_revocation', input.now);
      this.insertAdminAudit(input.actor, 'REVOKE_STAFF_SESSIONS', 'user', input.id,
        `Revoked active sessions for ${staff.email}`, input.now);
      if (revoked > 0) this.insertSecurityEvent({
        accountType: 'admin', accountId: input.id, eventType: 'sessions_revoked',
        details: `${revoked} staff session(s) revoked by the primary administrator.`,
        actorAdminId: input.actor.id, actorName: input.actor.name, createdAt: input.now,
      });
      return {ok: true, id: input.id, revokedSessions: revoked};
    });
    return tx.immediate();
  }

  async createCustomerResetToken(input: CreateCustomerResetTokenInput): Promise<IdentityMutationResult> {
    if (!Number.isSafeInteger(input.id) || input.id <= 0 || !input.tokenHash || Date.parse(input.expiresAt) <= Date.parse(input.now)) {
      throw new Error('Invalid customer password-reset token input.');
    }
    const tx = this.database.transaction((): IdentityMutationResult => {
      const customer = this.database.prepare(
        "SELECT id, name FROM users WHERE id = ? AND role = 'customer'"
      ).get(input.id) as {id: number; name: string} | undefined;
      if (!customer) return {ok: false, reason: 'not_found'};
      // Only the newest administrator-issued reset token remains valid.
      this.database.prepare(
        "UPDATE password_resets SET used_at = ? WHERE user_id = ? AND used_at IS NULL"
      ).run(input.now, input.id);
      this.database.prepare(
        'INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES (?, ?, ?)'
      ).run(input.id, input.tokenHash, input.expiresAt);
      this.insertAdminAudit(input.actor, 'GENERATE_CUSTOMER_RESET_TOKEN', 'user', input.id,
        `Issued a one-time password reset token for customer ${customer.name}.`, input.now);
      return {ok: true, id: input.id};
    });
    return tx.immediate();
  }

  async setCustomerPassword(input: SetCustomerPasswordInput): Promise<IdentityMutationResult> {
    if (!Number.isSafeInteger(input.id) || input.id <= 0 || !input.passwordHash) throw new Error('Invalid customer password update input.');
    const tx = this.database.transaction((): IdentityMutationResult => {
      const customer = this.database.prepare(
        "SELECT id, name FROM users WHERE id = ? AND role = 'customer'"
      ).get(input.id) as {id: number; name: string} | undefined;
      if (!customer) return {ok: false, reason: 'not_found'};
      this.database.prepare(
        `UPDATE users SET password_hash = ?, token_version = COALESCE(token_version, 1) + 1,
           failed_login_attempts = 0, locked_until = NULL, updated_at = ?
         WHERE id = ? AND role = 'customer'`
      ).run(input.passwordHash, input.now, input.id);
      this.database.prepare(
        "UPDATE password_resets SET used_at = ? WHERE user_id = ? AND used_at IS NULL"
      ).run(input.now, input.id);
      const revoked = this.revokeSessionsInsideTransaction('customer', input.id, 'administrator_password_reset', input.now);
      this.insertAdminAudit(input.actor, 'SET_CUSTOMER_TEMP_PASSWORD', 'user', input.id,
        `Set a temporary password for customer ${customer.name}.`, input.now);
      this.insertSecurityEvent({
        accountType: 'customer', accountId: input.id, eventType: 'password_changed',
        details: 'Customer password reset by the primary administrator.',
        actorAdminId: input.actor.id, actorName: input.actor.name, createdAt: input.now,
      });
      if (revoked > 0) this.insertSecurityEvent({
        accountType: 'customer', accountId: input.id, eventType: 'sessions_revoked',
        details: `${revoked} customer session(s) revoked after administrator password reset.`,
        actorAdminId: input.actor.id, actorName: input.actor.name, createdAt: input.now,
      });
      return {ok: true, id: input.id, revokedSessions: revoked};
    });
    return tx.immediate();
  }

  async setCustomerBlocked(input: SetCustomerBlockedInput): Promise<IdentityMutationResult> {
    if (!Number.isSafeInteger(input.id) || input.id <= 0) throw new Error('Invalid customer account ID.');
    const tx = this.database.transaction((): IdentityMutationResult => {
      const customer = this.database.prepare(
        "SELECT id, name, email, is_blocked FROM users WHERE id = ? AND role = 'customer'"
      ).get(input.id) as {id: number; name: string; email: string | null; is_blocked: number} | undefined;
      if (!customer) return {ok: false, reason: 'not_found'};

      this.database.prepare(
        `UPDATE users SET is_blocked = ?, updated_at = ? WHERE id = ? AND role = 'customer'`
      ).run(input.isBlocked ? 1 : 0, input.now, input.id);
      const revoked = this.revokeSessionsInsideTransaction('customer', input.id,
        input.isBlocked ? 'account_blocked' : 'account_unblocked', input.now);
      this.insertAdminAudit(input.actor, input.isBlocked ? 'BLOCK_CUSTOMER' : 'UNBLOCK_CUSTOMER', 'user', input.id,
        `Customer ${customer.name} (${customer.email || 'no email'}) is_blocked=${input.isBlocked}`, input.now);
      if (input.isBlocked) this.insertSecurityEvent({
        accountType: 'customer', accountId: input.id, eventType: 'account_blocked',
        details: 'Customer account blocked by primary administrator.',
        actorAdminId: input.actor.id, actorName: input.actor.name, createdAt: input.now,
      });
      else if (revoked > 0) this.insertSecurityEvent({
        accountType: 'customer', accountId: input.id, eventType: 'sessions_revoked',
        details: `${revoked} session(s) revoked while customer account was unblocked.`,
        actorAdminId: input.actor.id, actorName: input.actor.name, createdAt: input.now,
      });
      return {ok: true, id: input.id, revokedSessions: revoked};
    });
    return tx.immediate();
  }

  async reviewSellerAccount(input: ReviewSellerAccountInput): Promise<IdentityMutationResult> {
    if (!Number.isSafeInteger(input.id) || input.id <= 0) throw new Error('Invalid seller account ID.');
    const tx = this.database.transaction((): IdentityMutationResult => {
      const seller = this.database.prepare(
        'SELECT id, full_name, email, status FROM sellers WHERE id = ?'
      ).get(input.id) as {id: number; full_name: string; email: string; status: string} | undefined;
      if (!seller) return {ok: false, reason: 'not_found'};

      if (input.action === 'approve' || input.action === 'unsuspend') {
        this.database.prepare(
          `UPDATE sellers SET status = 'approved', is_blocked = 0, rejection_reason = '',
             reviewed_by_admin_id = ?, reviewed_at = ?, updated_at = ? WHERE id = ?`
        ).run(input.actor.id, input.now, input.now, input.id);
        const updates = [
          "status = CASE WHEN status IN ('pending', 'suspended') THEN 'active' ELSE status END",
          'updated_at = ?',
        ];
        const params: unknown[] = [input.now];
        if (input.commissionRate !== undefined) { updates.push('commission_rate = ?'); params.push(input.commissionRate); }
        if (input.isVerified !== undefined) { updates.push('is_verified = ?'); params.push(input.isVerified ? 1 : 0); }
        params.push(input.id);
        this.database.prepare(`UPDATE shops SET ${updates.join(', ')} WHERE seller_id = ?`).run(...params);
      } else if (input.action === 'reject') {
        this.database.prepare(
          `UPDATE sellers SET status = 'rejected', rejection_reason = ?,
             token_version = COALESCE(token_version, 1) + CASE WHEN status <> 'rejected' OR is_blocked <> 0 THEN 0 ELSE 1 END,
             reviewed_by_admin_id = ?, reviewed_at = ?, updated_at = ? WHERE id = ?`
        ).run(input.reason || 'Application did not meet marketplace requirements.', input.actor.id, input.now, input.now, input.id);
        this.database.prepare(
          "UPDATE shops SET status = 'pending', updated_at = ? WHERE seller_id = ?"
        ).run(input.now, input.id);
      } else {
        this.database.prepare(
          `UPDATE sellers SET status = 'suspended', is_blocked = 1, rejection_reason = ?,
             token_version = COALESCE(token_version, 1) + CASE WHEN status <> 'suspended' OR is_blocked <> 1 THEN 0 ELSE 1 END,
             reviewed_by_admin_id = ?, reviewed_at = ?, updated_at = ? WHERE id = ?`
        ).run(input.reason || 'Suspended by administrator.', input.actor.id, input.now, input.now, input.id);
        this.database.prepare(
          "UPDATE shops SET status = 'suspended', updated_at = ? WHERE seller_id = ?"
        ).run(input.now, input.id);
      }

      const revoked = this.revokeSessionsInsideTransaction('seller', input.id, `seller_${input.action}`, input.now);
      this.insertAdminAudit(input.actor, `SELLER_${input.action.toUpperCase()}`, 'seller', input.id,
        `${seller.full_name} (${seller.email}) -> ${input.action}${input.reason ? `: ${input.reason}` : ''}`, input.now);
      if (revoked > 0) this.insertSecurityEvent({
        accountType: 'seller', accountId: input.id, eventType: 'sessions_revoked',
        details: `${revoked} session(s) revoked after seller ${input.action}.`,
        actorAdminId: input.actor.id, actorName: input.actor.name, createdAt: input.now,
      });
      return {ok: true, id: input.id, revokedSessions: revoked};
    });
    return tx.immediate();
  }

  async getAdminIdentityTimeline(
    accountType: AdminIdentityType,
    accountId: number,
    limit: number
  ): Promise<AdminIdentityTimelineResult | null> {
    if (!Number.isSafeInteger(accountId) || accountId <= 0) return null;
    const safeLimit = Math.max(1, Math.min(100, Math.trunc(limit)));
    let account: AdminIdentityTimelineResult['account'] | null = null;
    let securityType: AuthAccountType;
    let adminEntityType: string;

    if (accountType === 'seller') {
      const row = this.database.prepare(
        `SELECT id, full_name AS name, email, phone, status, is_blocked, created_at
         FROM sellers WHERE id = ?`
      ).get(accountId) as {id: number; name: string; email: string; phone: string; status: string; is_blocked: number; created_at: string} | undefined;
      if (!row) return null;
      account = {id: row.id, type: accountType, name: row.name, email: row.email, phone: row.phone, status: row.is_blocked ? 'disabled' : row.status, createdAt: row.created_at};
      securityType = 'seller';
      adminEntityType = 'seller';
    } else {
      const role = accountType === 'customer' ? 'customer' : null;
      const row = role
        ? this.database.prepare("SELECT id, name, email, phone, role, is_blocked, created_at FROM users WHERE id = ? AND role = 'customer'").get(accountId)
        : this.database.prepare("SELECT id, name, email, phone, role, is_blocked, created_at FROM users WHERE id = ? AND role IN ('admin','staff')").get(accountId);
      const user = row as {id: number; name: string; email: string | null; phone: string | null; role: string; is_blocked: number; created_at: string} | undefined;
      if (!user) return null;
      account = {id: user.id, type: accountType, name: user.name, email: user.email, phone: user.phone, status: user.is_blocked ? 'disabled' : user.role, createdAt: user.created_at};
      securityType = accountType === 'staff' ? 'admin' : 'customer';
      adminEntityType = 'user';
    }

    const items: AdminIdentityTimelineEvent[] = [{
      id: `account:${accountId}`,
      source: 'account',
      eventType: 'account_created',
      title: 'Account created',
      description: `${accountType === 'staff' ? 'Staff' : accountType[0].toUpperCase() + accountType.slice(1)} account was created.`,
      actorName: 'System',
      createdAt: account.createdAt,
    }];

    const security = this.database.prepare(
      `SELECT id, event_type, details, actor_name, created_at
       FROM security_events WHERE account_type = ? AND account_id = ?
       ORDER BY created_at DESC, id DESC LIMIT ?`
    ).all(securityType, accountId, safeLimit) as Array<{id: number; event_type: string; details: string; actor_name: string; created_at: string}>;
    for (const event of security) {
      const title = event.event_type.replace(/_/g, ' ').replace(/\b\w/g, (match) => match.toUpperCase());
      items.push({id: `security:${event.id}`, source: 'security', eventType: event.event_type, title, description: event.details || title, actorName: event.actor_name || 'System', createdAt: event.created_at});
    }

    const adminLogs = this.database.prepare(
      `SELECT id, action, details, admin_name, created_at
       FROM admin_logs WHERE entity_type = ? AND entity_id = ?
       ORDER BY created_at DESC, id DESC LIMIT ?`
    ).all(adminEntityType, String(accountId), safeLimit) as Array<{id: number; action: string; details: string; admin_name: string; created_at: string}>;
    for (const event of adminLogs) {
      const title = event.action.replace(/_/g, ' ').replace(/\b\w/g, (match) => match.toUpperCase());
      items.push({id: `admin:${event.id}`, source: 'admin', eventType: event.action, title, description: event.details || title, actorName: event.admin_name || 'Administrator', createdAt: event.created_at});
    }

    if (accountType === 'customer') {
      const orders = this.database.prepare(
        `SELECT id, order_number, status, created_at FROM orders
         WHERE user_id = ? AND is_guest = 0 ORDER BY created_at DESC LIMIT ?`
      ).all(accountId, safeLimit) as Array<{id: number; order_number: string; status: string; created_at: string}>;
      for (const order of orders) {
        items.push({id: `order:${order.id}`, source: 'order', eventType: 'order_placed', title: 'Order placed', description: `Order ${order.order_number} was created. Current status: ${order.status.replace(/_/g, ' ')}.`, actorName: 'Customer', createdAt: order.created_at, reference: order.order_number});
      }
      const statusEvents = this.database.prepare(
        `SELECT h.id, h.status, h.note, h.changed_by, h.created_at, o.order_number
         FROM order_status_history h JOIN orders o ON o.id = h.order_id
         WHERE o.user_id = ? AND o.is_guest = 0
         ORDER BY h.created_at DESC, h.id DESC LIMIT ?`
      ).all(accountId, safeLimit) as Array<{id: number; status: string; note: string; changed_by: string; created_at: string; order_number: string}>;
      for (const event of statusEvents) {
        items.push({id: `order-status:${event.id}`, source: 'order', eventType: 'order_status', title: `Order ${event.status.replace(/_/g, ' ')}`, description: event.note || `Order ${event.order_number} status changed.`, actorName: event.changed_by || 'System', createdAt: event.created_at, reference: event.order_number});
      }
    }

    items.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    return {account, items: items.slice(0, safeLimit)};
  }

  private revokeSessionsInsideTransaction(accountType: AuthAccountType, accountId: number, reason: string, now: string): number {
    const result = this.database.prepare(
      `UPDATE auth_sessions SET revoked_at = ?, revoked_reason = ?
       WHERE account_type = ? AND account_id = ? AND revoked_at IS NULL AND expires_at > ?`
    ).run(now, reason, accountType, accountId, now);
    return Number(result.changes || 0);
  }

  private insertAdminAudit(actor: {id: number; name: string}, action: string, entityType: string, entityId: number, details: string, now: string): void {
    this.database.prepare(
      `INSERT INTO admin_logs (admin_user_id, admin_name, action, entity_type, entity_id, details, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(actor.id, actor.name.slice(0, 120), action, entityType, String(entityId), details.slice(0, 1000), now);
  }

  private insertSecurityEvent(event: NewSecurityEvent): void {
    this.database.prepare(
      `INSERT INTO security_events
        (account_type, account_id, event_type, masked_identifier, ip_address, user_agent, details, actor_admin_id, actor_name, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      event.accountType,
      event.accountId,
      event.eventType,
      (event.maskedIdentifier || '').slice(0, 180),
      (event.ipAddress || '').slice(0, 128),
      (event.userAgent || '').slice(0, 512),
      (event.details || '').slice(0, 240),
      event.actorAdminId ?? null,
      (event.actorName || '').slice(0, 120),
      event.createdAt
    );
    this.database.prepare(
      `DELETE FROM security_events WHERE created_at < ?`
    ).run(new Date(Date.parse(event.createdAt) - 90 * 24 * 60 * 60 * 1000).toISOString());
  }
}
