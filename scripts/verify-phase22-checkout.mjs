import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (file) => fs.readFileSync(file, 'utf8');
const contract = read('server/src/repositories/checkoutRepository.ts');
const adapter = read('server/src/db/sqlite/checkoutRepository.ts');
const composition = read('server/src/repositories/index.ts');
const pricing = read('server/src/utils/checkoutPricing.ts');
const orderCalc = read('server/src/utils/orderCalc.ts');
const controller = read('server/src/controllers/orderController.ts');
const routes = read('server/src/routes/orderRoutes.ts');
const pkg = JSON.parse(read('package.json'));
const releaseNotes = read('docs/POSTGRESQL-MIGRATION-ROADMAP.md');

const cases = [
  ['checkout contract is asynchronous and contains no SQL dialect', () => {
    assert.match(contract, /loadPricingSnapshot\(query: CheckoutPricingQuery\): Promise<CheckoutPricingSnapshot>/);
    assert.match(contract, /createOrderBatch\([\s\S]*\): Promise<CheckoutBatchResult>/);
    assert.match(contract, /CheckoutSummaryBuilder/);
    assert.doesNotMatch(contract, /SELECT\s+|INSERT\s+|UPDATE\s+/i);
  }],
  ['SQLite checkout adapter owns the complete immediate transaction', () => {
    assert.match(adapter, /this\.database\.transaction\(\(\): CheckoutBatchResult/);
    assert.match(adapter, /transaction\.immediate\(\)/);
    assert.match(adapter, /const snapshot = this\.readPricingSnapshot\(input\)/);
    assert.match(adapter, /const summary = buildSummary\(snapshot\)/);
    assert.match(adapter, /UPDATE products[\s\S]*stock_quantity = stock_quantity - \?/);
    assert.match(adapter, /UPDATE coupons SET used_count = used_count \+ 1/);
    assert.match(adapter, /INSERT INTO orders/);
    assert.match(adapter, /INSERT INTO order_items/);
    assert.match(adapter, /INSERT INTO idempotency_keys/);
    assert.match(adapter, /INSERT INTO payment_intents/);
    assert.match(adapter, /DELETE FROM cart_items WHERE user_id = \?/);
  }],
  ['idempotent replay is checked before pricing and write side effects', () => {
    const replayCheck = adapter.indexOf('if (input.idempotencyKey)');
    const snapshot = adapter.indexOf('const snapshot = this.readPricingSnapshot(input)');
    const mutation = adapter.indexOf('const deductStock = this.database.prepare');
    assert.ok(replayCheck >= 0 && replayCheck < snapshot && snapshot < mutation);
    assert.match(adapter, /previous\.request_hash !== input\.requestHash/);
    assert.match(adapter, /CheckoutRepositoryError\([\s\S]*?, 409\)/);
    assert.match(adapter, /replayed: true, payload, orderIds: \[\]/);
  }],
  ['pricing is pure and reads only an immutable snapshot', () => {
    assert.match(pricing, /snapshot\.settings/);
    assert.match(pricing, /snapshot\.products/);
    assert.match(pricing, /snapshot\.serviceLocations/);
    assert.match(pricing, /snapshot\.shopFees/);
    assert.match(pricing, /snapshot\.coupon/);
    assert.doesNotMatch(pricing, /from ['"].*database|db\.prepare|db\.transaction/);
    assert.match(orderCalc, /export \{calculateMarketplaceOrder\} from '\.\/checkoutPricing\.ts'/);
  }],
  ['order controller uses repository snapshots and no longer writes checkout SQL', () => {
    const preview = controller.slice(controller.indexOf('export async function previewOrder'), controller.indexOf('export async function placeOrder'));
    const place = controller.slice(controller.indexOf('export async function placeOrder'), controller.indexOf('const trackSchema'));
    assert.match(preview, /await checkoutRepository\.loadPricingSnapshot/);
    assert.match(preview, /calculateMarketplaceOrder\([\s\S]*snapshot/);
    assert.match(place, /await checkoutRepository\.createOrderBatch/);
    assert.match(place, /settings\.accepting_orders === 'false'/);
    assert.match(place, /settings\.cod_enabled === 'false'/);
    assert.match(place, /settings\.bank_transfer_enabled !== 'true'/);
    assert.doesNotMatch(preview, /db\.prepare|db\.transaction/);
    assert.doesNotMatch(place, /db\.prepare|db\.transaction|createBankTransferIntent/);
  }],
  ['Express 4 route wrappers forward asynchronous checkout errors', () => {
    assert.match(routes, /handler\(req, res\)\.catch\(next\)/);
    assert.match(routes, /router\.post\('\/preview', optionalCustomerAuth, wrap\(previewOrder\)\)/);
    assert.match(routes, /router\.post\('\/', orderWriteLimiter, optionalCustomerAuth, wrap\(placeOrder\)\)/);
  }],
  ['checkout request size is bounded before database reads', () => {
    assert.match(controller, /\.max\(100, 'An order can contain at most 100 item rows\.'/);
    assert.match(controller, /Too many shop delivery selections were supplied/);
  }],
  ['repository composition keeps SQLite as the only active implementation', () => {
    assert.match(composition, /new SqliteCheckoutRepository\(db\)/);
    assert.match(composition, /SQLite remains the only supported database adapter/);
  }],
  ['release scripts include checkout tests and static checks', () => {
    assert.ok(pkg.scripts['verify:checkout']);
    assert.match(pkg.scripts['verify:release'], /verify:contracts/);
    assert.match(pkg.scripts['verify:contracts'], /verify:checkout/);
    assert.match(pkg.scripts['test'], /tests\/\*\.test\.ts/);
  }],
  ['PostgreSQL roadmap records the checkout repository slice without claiming runtime support', () => {
    assert.match(releaseNotes, /checkout repository/i);
    assert.match(releaseNotes, /Until these gates are met, SQLite remains the only supported production database engine/i);
  }],
];

let passed = 0;
for (const [name, run] of cases) {
  try { run(); passed += 1; console.log(`PASS ${name}`); }
  catch (error) { console.error(`FAIL ${name}`); console.error(error instanceof Error ? error.stack : String(error)); process.exitCode = 1; }
}
console.log(`\n${passed}/${cases.length} Phase 22 checkout contracts passed.`);
