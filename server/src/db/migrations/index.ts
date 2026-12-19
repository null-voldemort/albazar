import type {Migration} from './types.ts';
import {migration as m01} from './01_initial_schema.ts';
import {migration as m02} from './02_login_lockout_and_delivery_slots.ts';
import {migration as m03} from './03_security_tokens_and_site_analytics.ts';
import {migration as m04} from './04_global_marketplace_sellers_shops.ts';
import {migration as m05} from './05_remove_legacy_social_settings.ts';
import {migration as m06} from './06_checkout_controls_and_idempotency.ts';
import {migration as m07} from './07_integer_money_and_double_entry_financial_ledger.ts';
import {migration as m08} from './08_customer_refunds_and_shipment_operations.ts';
import {migration as m09} from './09_refund_request_serialization_and_reference_integrity.ts';
import {migration as m10} from './10_reviews_support_disputes_and_risk_controls.ts';
import {migration as m11} from './11_operations_job_queue_shared_rate_limits_and_query_indexes.ts';
import {migration as m12} from './12_payment_intents_webhook_inbox_and_notification_outbox.ts';
import {migration as m13} from './13_marketplace_engagement_wishlist_qa_alerts_and_preferences.ts';
import {migration as m14} from './14_homepage_offer_broadcast_popups.ts';
import {migration as m15} from './15_notification_preference_delivery_and_suppression.ts';
import {migration as m16} from './16_financial_identity_guards.ts';
import {migration as m17} from './17_private_trust_evidence.ts';
import {migration as m18} from './18_platform_runtime_controls.ts';
import {migration as m19} from './19_persistent_auth_sessions.ts';
import {migration as m20} from './20_security_sessions_and_events.ts';
import {migration as m21} from './21_identity_timeline_indexes.ts';
import {migration as m22} from './22_worker_heartbeats_and_operations_readiness.ts';
import {migration as m23} from './23_coupon_redemption_tracking.ts';
import {migration as m24} from './24_admin_mfa.ts';

/** Applied in ascending id order. Never edit or renumber a released migration; add a new file. */
export const MIGRATIONS: Migration[] = [
  m01,
  m02,
  m03,
  m04,
  m05,
  m06,
  m07,
  m08,
  m09,
  m10,
  m11,
  m12,
  m13,
  m14,
  m15,
  m16,
  m17,
  m18,
  m19,
  m20,
  m21,
  m22,
  m23,
  m24,
];
