import {identityRepository} from '../repositories/index.ts';
import type {AuthAccountType, FailedLoginResult} from '../repositories/identityRepository.ts';

export const MAX_FAILED_LOGIN_ATTEMPTS = 5;
export const LOGIN_LOCK_DURATION_MS = 15 * 60 * 1000;

/** Record lockout state through the database-neutral identity repository. */
export function recordFailedLoginAttempt(
  accountType: AuthAccountType,
  accountId: number,
  nowMs = Date.now()
): Promise<FailedLoginResult> {
  return identityRepository.recordFailedLoginAttempt(
    accountType,
    accountId,
    nowMs,
    MAX_FAILED_LOGIN_ATTEMPTS,
    LOGIN_LOCK_DURATION_MS
  );
}
