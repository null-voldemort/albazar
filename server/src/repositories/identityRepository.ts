export type AuthAccountType = 'customer' | 'admin' | 'seller';

export interface IdentityUserRecord {
  id: number;
  name: string;
  email: string | null;
  phone: string | null;
  role: 'customer' | 'admin' | 'staff';
  permissions: string;
  password_hash?: string;
  is_blocked: number;
  failed_login_attempts?: number;
  locked_until?: string | null;
  token_version: number;
}

export interface IdentitySellerRecord {
  id: number;
  full_name: string;
  email: string;
  phone: string;
  country: string;
  city: string;
  business_type: string;
  password_hash?: string;
  status: 'pending' | 'approved' | 'rejected' | 'suspended';
  rejection_reason: string;
  is_blocked: number;
  failed_login_attempts?: number;
  locked_until?: string | null;
  token_version: number;
}

export interface IdentitySellerShopRecord {
  id: number;
  seller_id: number | null;
  is_official: number;
  is_verified: number;
  name: string;
  slug: string;
  tagline: string;
  description: string;
  logo_url: string;
  banner_url: string;
  country: string;
  city: string;
  address: string;
  support_email: string;
  support_phone: string;
  currency_code: string;
  currency_symbol: string;
  commission_rate: number;
  handling_fee: number;
  handling_fee_label: string;
  min_order_amount: number;
  free_delivery_min: number | null;
  service_scope: string;
  status: 'pending' | 'active' | 'paused' | 'suspended';
}

export interface FailedLoginResult {
  attempts: number;
  lockedUntil: string | null;
  newlyLocked: boolean;
}

export interface NewAuthSession {
  sessionId: string;
  accountType: AuthAccountType;
  accountId: number;
  tokenVersion: number;
  createdAt: string;
  expiresAt: string;
  ipAddress?: string;
  userAgent?: string;
  eventType?: 'login_success' | 'session_created' | 'password_changed';
}

export type SecurityEventType =
  | 'login_success'
  | 'login_failed'
  | 'account_locked'
  | 'account_blocked'
  | 'session_created'
  | 'session_revoked'
  | 'sessions_revoked'
  | 'password_changed'
  | 'account_unlocked';

export interface NewSecurityEvent {
  accountType: AuthAccountType | null;
  accountId: number | null;
  eventType: SecurityEventType;
  maskedIdentifier?: string;
  ipAddress?: string;
  userAgent?: string;
  details?: string;
  actorAdminId?: number | null;
  actorName?: string;
  createdAt: string;
}

export interface AdminSessionRecord {
  session_id: string;
  account_type: AuthAccountType;
  account_id: number;
  token_version: number;
  created_at: string;
  last_seen_at: string;
  expires_at: string;
  revoked_at: string | null;
  revoked_reason: string;
  ip_address: string;
  user_agent: string;
  account_name: string | null;
  email: string | null;
  account_role: string | null;
  status: 'active' | 'revoked' | 'expired';
}

export interface AdminSecurityEventRecord {
  id: number;
  account_type: AuthAccountType | null;
  account_id: number | null;
  event_type: SecurityEventType;
  masked_identifier: string;
  ip_address: string;
  user_agent: string;
  details: string;
  actor_admin_id: number | null;
  actor_name: string;
  created_at: string;
  account_name: string | null;
  email: string | null;
}

export interface LockedIdentityRecord {
  account_type: AuthAccountType;
  account_id: number;
  account_name: string;
  email: string | null;
  failed_login_attempts: number;
  locked_until: string;
  account_status: string;
}

export interface SecurityOverviewRecord {
  activeSessions: number;
  adminSessions: number;
  failedSignins24h: number;
  lockedAccounts: number;
  recentEvents: number;
}

export interface AdminSessionQuery {
  status: 'active' | 'revoked' | 'expired' | 'all';
  accountType?: AuthAccountType;
  query?: string;
  limit: number;
  offset: number;
  now: string;
}

export interface AdminSecurityEventQuery {
  eventType?: SecurityEventType;
  accountType?: AuthAccountType;
  limit: number;
  offset: number;
}


export interface AdminCustomerDirectoryQuery {
  search?: string;
  filter: 'all' | 'active' | 'repeat' | 'blocked';
  sort: 'recent' | 'active' | 'orders' | 'spent';
  page: number;
  limit: number;
}

export interface AdminCustomerDirectoryResult {
  summary: {
    totalRegistered: number;
    active30d: number;
    repeatBuyers: number;
    blockedCount: number;
    visitors30d: number;
    guestOrders: number;
    registeredOrders: number;
  };
  items: Array<Record<string, unknown>>;
  pagination: {page: number; limit: number; total: number; totalPages: number};
}

export interface AdminSellerDirectoryQuery {
  status: 'all' | 'pending' | 'approved' | 'rejected' | 'suspended';
  search?: string;
}

export interface AdminSellerDirectoryResult {
  items: Array<Record<string, unknown>>;
  counts: {pending: number; approved: number; rejected: number; suspended: number};
}

export interface AdminStaffDirectoryRecord {
  id: number;
  name: string;
  email: string;
  role: 'admin' | 'staff';
  permissions: string[];
  is_blocked: number;
  last_active_at: string | null;
  login_count: number;
  failed_login_attempts: number;
  locked_until: string | null;
  created_at: string;
}

export type AdminIdentityType = 'customer' | 'seller' | 'staff';

export interface AdminIdentityTimelineEvent {
  id: string;
  source: 'account' | 'security' | 'admin' | 'order';
  eventType: string;
  title: string;
  description: string;
  actorName: string;
  createdAt: string;
  reference?: string;
}

export interface AdminIdentityTimelineResult {
  account: {
    id: number;
    type: AdminIdentityType;
    name: string;
    email: string | null;
    phone: string | null;
    status: string;
    createdAt: string;
  };
  items: AdminIdentityTimelineEvent[];
}


export interface IdentityAdminActor {
  id: number;
  name: string;
}

export type IdentityMutationFailure =
  | 'not_found'
  | 'duplicate_email'
  | 'last_active_admin'
  | 'self_disable'
  | 'self_downgrade'
  | 'self_delete';

export type IdentityMutationResult =
  | {ok: true; id: number; revokedSessions?: number}
  | {ok: false; reason: IdentityMutationFailure};

export interface CreateStaffAccountInput {
  name: string;
  email: string;
  passwordHash: string;
  role: 'admin' | 'staff';
  permissions: string[];
  actor: IdentityAdminActor;
  now: string;
}

export interface UpdateStaffAccountInput {
  id: number;
  name: string;
  role: 'admin' | 'staff';
  permissions: string[];
  isBlocked: boolean;
  passwordHash?: string;
  actor: IdentityAdminActor;
  now: string;
}

export interface DeleteStaffAccountInput {
  id: number;
  actor: IdentityAdminActor;
  now: string;
}

export interface SetCustomerBlockedInput {
  id: number;
  isBlocked: boolean;
  actor: IdentityAdminActor;
  now: string;
}


export interface RevokeStaffSessionsInput {
  id: number;
  actor: IdentityAdminActor;
  now: string;
}

export interface CreateCustomerResetTokenInput {
  id: number;
  tokenHash: string;
  expiresAt: string;
  actor: IdentityAdminActor;
  now: string;
}

export interface SetCustomerPasswordInput {
  id: number;
  passwordHash: string;
  actor: IdentityAdminActor;
  now: string;
}

export interface ReviewSellerAccountInput {
  id: number;
  action: 'approve' | 'reject' | 'suspend' | 'unsuspend';
  reason: string;
  commissionRate?: number;
  isVerified?: boolean;
  actor: IdentityAdminActor;
  now: string;
}

export interface IdentityRepository {
  findCustomerForLogin(email: string, phone: string): Promise<IdentityUserRecord | null>;
  findAdminForLogin(email: string): Promise<IdentityUserRecord | null>;
  findSellerForLogin(email: string): Promise<IdentitySellerRecord | null>;
  findUserById(id: number): Promise<IdentityUserRecord | null>;
  findSellerById(id: number): Promise<IdentitySellerRecord | null>;
  findSellerShopBySellerId(id: number): Promise<IdentitySellerShopRecord | null>;
  recordFailedLoginAttempt(
    accountType: AuthAccountType,
    accountId: number,
    nowMs: number,
    maxAttempts: number,
    lockDurationMs: number
  ): Promise<FailedLoginResult>;
  recordSuccessfulLogin(accountType: AuthAccountType, accountId: number): Promise<number | null>;
  createSession(session: NewAuthSession): Promise<void>;
  isSessionActive(
    sessionId: string,
    accountType: AuthAccountType,
    accountId: number,
    tokenVersion: number,
    now: string,
    maxIdleMs?: number
  ): Promise<boolean>;
  revokeSession(
    sessionId: string,
    accountType: AuthAccountType,
    accountId: number,
    reason: string,
    now: string
  ): Promise<void>;
  revokeAllSessions(
    accountType: AuthAccountType,
    accountId: number,
    reason: string,
    now: string
  ): Promise<number>;
  recordSecurityEvent(event: NewSecurityEvent): Promise<void>;
  listAdminSessions(query: AdminSessionQuery): Promise<{items: AdminSessionRecord[]; total: number}>;
  revokeAdminSession(sessionId: string, reason: string, now: string, actor: {id: number; name: string}): Promise<AdminSessionRecord | null>;
  revokeAccountSessions(
    accountType: AuthAccountType,
    accountId: number,
    reason: string,
    now: string,
    exceptSessionId?: string,
    actor?: {id: number; name: string}
  ): Promise<number>;
  listAdminSecurityEvents(query: AdminSecurityEventQuery): Promise<{items: AdminSecurityEventRecord[]; total: number}>;
  listLockedIdentities(now: string): Promise<LockedIdentityRecord[]>;
  clearAccountLockout(accountType: AuthAccountType, accountId: number, now: string, actor: {id: number; name: string}): Promise<boolean>;
  getSecurityOverview(now: string, since: string): Promise<SecurityOverviewRecord>;
  listAdminCustomers(query: AdminCustomerDirectoryQuery): Promise<AdminCustomerDirectoryResult>;
  listAdminSellers(query: AdminSellerDirectoryQuery): Promise<AdminSellerDirectoryResult>;
  listAdminStaff(): Promise<AdminStaffDirectoryRecord[]>;
  createStaffAccount(input: CreateStaffAccountInput): Promise<IdentityMutationResult>;
  updateStaffAccount(input: UpdateStaffAccountInput): Promise<IdentityMutationResult>;
  deleteStaffAccount(input: DeleteStaffAccountInput): Promise<IdentityMutationResult>;
  revokeStaffAccountSessions(input: RevokeStaffSessionsInput): Promise<IdentityMutationResult>;
  createCustomerResetToken(input: CreateCustomerResetTokenInput): Promise<IdentityMutationResult>;
  setCustomerPassword(input: SetCustomerPasswordInput): Promise<IdentityMutationResult>;
  setCustomerBlocked(input: SetCustomerBlockedInput): Promise<IdentityMutationResult>;
  reviewSellerAccount(input: ReviewSellerAccountInput): Promise<IdentityMutationResult>;
  getAdminIdentityTimeline(
    accountType: AdminIdentityType,
    accountId: number,
    limit: number
  ): Promise<AdminIdentityTimelineResult | null>;
}
