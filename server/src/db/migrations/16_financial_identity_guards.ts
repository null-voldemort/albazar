import type {Migration} from './types.ts';

export const migration: Migration = {
  id: 16,
  name: 'financial_identity_guards',
  sql: `
    -- Once a payment intent is created or a financial journal exists, the order's
    -- commercial value and payment identity are immutable. This prevents an admin
    -- item edit from changing the order total while leaving the payment intent at
    -- the original amount.
    CREATE TRIGGER IF NOT EXISTS trg_order_financial_amounts_immutable
    BEFORE UPDATE OF
      subtotal, discount_amount, tax_amount, delivery_charge, service_fee,
      total_amount, platform_commission, seller_net_amount,
      subtotal_minor, discount_amount_minor, tax_amount_minor,
      delivery_charge_minor, service_fee_minor, total_amount_minor,
      platform_commission_minor, seller_net_amount_minor
    ON orders
    WHEN EXISTS (SELECT 1 FROM payment_intents p WHERE p.order_id = OLD.id)
      OR EXISTS (SELECT 1 FROM financial_journals j
        WHERE j.source_type = 'order' AND j.source_id = CAST(OLD.id AS TEXT))
    BEGIN
      SELECT RAISE(ABORT, 'Order financial amounts are immutable after payment intent creation or financial posting');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_order_payment_identity_immutable
    BEFORE UPDATE OF payment_method, currency_code, shop_id, user_id ON orders
    WHEN EXISTS (SELECT 1 FROM payment_intents p WHERE p.order_id = OLD.id)
      OR EXISTS (SELECT 1 FROM financial_journals j
        WHERE j.source_type = 'order' AND j.source_id = CAST(OLD.id AS TEXT))
    BEGIN
      SELECT RAISE(ABORT, 'Order payment identity is immutable after payment intent creation or financial posting');
    END;

    -- Protect direct SQL paths as well as the admin controller. Initial checkout
    -- writes item rows before creating the bank-transfer intent; after that point
    -- item identity and totals cannot drift from the amount presented for payment.
    CREATE TRIGGER IF NOT EXISTS trg_order_items_no_insert_after_financial_start
    BEFORE INSERT ON order_items
    WHEN EXISTS (SELECT 1 FROM payment_intents p WHERE p.order_id = NEW.order_id)
      OR EXISTS (SELECT 1 FROM financial_journals j
        WHERE j.source_type = 'order' AND j.source_id = CAST(NEW.order_id AS TEXT))
    BEGIN
      SELECT RAISE(ABORT, 'Order items are immutable after payment intent creation or financial posting');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_order_items_no_update_after_financial_start
    BEFORE UPDATE ON order_items
    WHEN EXISTS (SELECT 1 FROM payment_intents p WHERE p.order_id = OLD.order_id OR p.order_id = NEW.order_id)
      OR EXISTS (SELECT 1 FROM financial_journals j
        WHERE j.source_type = 'order' AND j.source_id IN (CAST(OLD.order_id AS TEXT), CAST(NEW.order_id AS TEXT)))
    BEGIN
      SELECT RAISE(ABORT, 'Order items are immutable after payment intent creation or financial posting');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_order_items_no_delete_after_financial_start
    BEFORE DELETE ON order_items
    WHEN EXISTS (SELECT 1 FROM payment_intents p WHERE p.order_id = OLD.order_id)
      OR EXISTS (SELECT 1 FROM financial_journals j
        WHERE j.source_type = 'order' AND j.source_id = CAST(OLD.order_id AS TEXT))
    BEGIN
      SELECT RAISE(ABORT, 'Order items are immutable after payment intent creation or financial posting');
    END;

    CREATE INDEX IF NOT EXISTS idx_payment_intents_order_status_amount
      ON payment_intents(order_id, status, amount_minor);
  `,
};
