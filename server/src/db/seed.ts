import bcrypt from 'bcrypt';
import {fileURLToPath} from 'url';
import path from 'path';
import {config} from '../config.ts';
import db from './database.ts';
import {runMigrations} from './schema.ts';

export const DEFAULT_THEME_CONFIG = JSON.stringify({
  presetId: 'al-bazar-green',
  fontPairId: 'jakarta-bengali',
  roundness: 'medium',
  cardStyle: 'bordered',
  customPrimary: '#0A673A',
  customAccent: '#146B30',
});

const DEFAULT_SETTINGS: Record<string, string> = {
  store_name: 'Al Bazar',
  store_tagline: 'Global Marketplace & Fresh Essentials',
  logo_url: '/logo.png',
  favicon_url: '/logo.png',
  contact_phone: '01XXXXXXXXX',
  contact_email: 'info@albazar.com.bd',
  contact_address: 'Dhaka, Bangladesh · Global Seller Network',
  currency_symbol: '৳',
  currency_code: 'BDT',
  currency_position: 'before',
  currency_show_decimals: 'false',
  tax_rate: '0',
  free_delivery_global_min: '1500',
  delivery_slots_enabled: 'true',
  opening_hours: '24/7 Marketplace · Official Dispatch 8:00 AM – 10:00 PM',
  accepting_orders: 'true',
  platform_maintenance_enabled: 'false',
  platform_maintenance_message: 'The marketplace is temporarily in read-only maintenance mode. Please try again shortly.',
  customer_registration_enabled: 'true',
  closed_message:
    'Al Bazar is temporarily closed for restocking. Orders will resume shortly.',
  footer_text:
    'Al Bazar connects customers with our Official Flagship Store and Admin-approved global shops for groceries, fashion, electronics, and everyday essentials.',
  seo_title: 'Al Bazar — Global Marketplace & Fresh Essentials',
  seo_description:
    'Shop from Al Bazar Official and verified global sellers for fresh groceries, pantry staples, electronics, fashion, and household essentials with Cash on Delivery.',
  order_prefix: 'ALB',
  low_stock_threshold: '10',
  cod_enabled: 'true',
  guest_checkout_enabled: 'true',
  stock_tracking_enabled: 'true',
  order_minimum_subtotal: '0',
  order_maximum_total: '1000000',
  max_distinct_items_per_order: '50',
  max_quantity_per_item: '99',
  automatic_backups_enabled: 'true',
  backup_interval_hours: '24',
  backup_retention_count: '14',
  refunds_enabled: 'true',
  refund_window_days: '30',
  refund_max_requests_per_order: '5',
  shipment_tracking_enabled: 'true',
  bank_transfer_enabled: 'false',
  bank_transfer_instructions: '',
  payment_webhooks_enabled: 'false',
  shipment_webhooks_enabled: 'false',
  notifications_enabled: 'false',
  email_notifications_enabled: 'false',
  sms_notifications_enabled: 'false',
  seller_registration_enabled: 'true',
  default_seller_commission_rate: '5',
  default_seller_handling_fee: '0',
  default_seller_handling_fee_label: 'Packaging & Service Fee',
  default_seller_min_order_amount: '0',
  default_seller_service_scope: 'regional',
  announcement_text:
    'Free delivery on orders over ৳1,500 · Pay safely with Cash on Delivery',
  announcement_enabled: 'true',
  theme_config: DEFAULT_THEME_CONFIG,
  terms_content:
    'Al Bazar Terms of Service: All orders are fulfilled via Cash on Delivery within active delivery zones. Customers may cancel pending orders before confirmation. Weights of fresh vegetables, fish, and meat may vary slightly within standard market tolerances.',
  privacy_content:
    'Al Bazar Privacy Policy: We collect your name, Bangladeshi mobile number, delivery address, and optional email solely to fulfill orders and share delivery updates. We never sell personal data to third parties.',
};

export async function seedDatabase(options: {includeDemoCatalog?: boolean} = {}): Promise<void> {
  runMigrations();

  // 1. Seed default settings if missing
  const insertSetting = db.prepare(
    'INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)'
  );
  const settingsTx = db.transaction(() => {
    for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
      insertSetting.run(key, value);
    }
  });
  settingsTx();

  // 2. Seed initial admin from .env if configured
  if (config.adminEmail && config.adminPassword) {
    const existingUser = db
      .prepare('SELECT id, role FROM users WHERE LOWER(email) = ?')
      .get(config.adminEmail) as {id: number; role: string} | undefined;
    if (existingUser && existingUser.role !== 'admin') {
      throw new Error('ADMIN_EMAIL is already assigned to a non-administrator account. Use a different email for initial administrator provisioning.');
    }
    if (!existingUser) {
      const hash = await bcrypt.hash(config.adminPassword, 12);
      db.prepare(
        `INSERT INTO users (name, email, phone, password_hash, role, permissions)
         VALUES (?, ?, NULL, ?, 'admin', '["*"]')`
      ).run('Store Administrator', config.adminEmail, hash);
    }
  }

  // A setup token is required only while the database has no primary admin.
  // This lets operators remove bootstrap secrets after the first admin is provisioned,
  // while ensuring an empty production database can never expose unauthenticated setup.
  if (config.isProd) {
    const adminCount = Number((db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin'").get() as {count: number}).count);
    if (adminCount === 0 && config.setupToken.length < 32) {
      throw new Error('No primary administrator exists. Configure ADMIN_EMAIL + ADMIN_PASSWORD or a SETUP_TOKEN of at least 32 characters before production startup.');
    }
  }

  // 3. Seed default delivery time slots if empty
  const slotCount = (
    db.prepare('SELECT COUNT(*) as c FROM delivery_time_slots').get() as {
      c: number;
    }
  ).c;
  if (slotCount === 0) {
    const insSlot = db.prepare(
      `INSERT INTO delivery_time_slots (label, start_time, end_time, is_active, sort_order)
       VALUES (?, ?, ?, 1, ?)`
    );
    insSlot.run('Morning 9:00 AM – 12:00 PM', '09:00', '12:00', 1);
    insSlot.run('Afternoon 2:00 PM – 5:00 PM', '14:00', '17:00', 2);
    insSlot.run('Evening 6:00 PM – 9:00 PM', '18:00', '21:00', 3);
  }

  // 4. Ensure Official Platform Shop exists
  let officialShop = db
    .prepare("SELECT id FROM shops WHERE is_official = 1 ORDER BY id ASC LIMIT 1")
    .get() as {id: number} | undefined;

  if (!officialShop) {
    const firstAdmin = db
      .prepare("SELECT id FROM users WHERE role = 'admin' ORDER BY id ASC LIMIT 1")
      .get() as {id: number} | undefined;
    const insShop = db
      .prepare(
        `INSERT INTO shops (
          seller_id, owner_admin_id, is_official, is_verified, name, slug, tagline, description,
          logo_url, banner_url, country, city, address, support_email, support_phone,
          currency_code, currency_symbol, commission_rate, handling_fee, min_order_amount,
          free_delivery_min, service_scope, status
        ) VALUES (
          NULL, ?, 1, 1, 'Al Bazar Official', 'al-bazar-official',
          'Official Flagship Store · Fresh Groceries & Daily Essentials',
          'Operated directly by Al Bazar. Fresh rice, dal, produce, fish, meat, dairy, and pantry staples with reliable delivery.',
          '/logo.png', '/src/assets/images/hero_market_unbranded.jpg',
          'Bangladesh', 'Dhaka', 'Dhaka Distribution Hub', 'info@albazar.com.bd', '01XXXXXXXXX',
          'BDT', '৳', 0, 0, 300, 1500, 'national', 'active'
        )`
      )
      .run(firstAdmin?.id ?? null);
    officialShop = {id: Number(insShop.lastInsertRowid)};
  }

  const officialShopId = officialShop.id;

  // Backfill any pre-marketplace records to Official Shop
  db.prepare('UPDATE categories SET shop_id = ? WHERE shop_id IS NULL').run(officialShopId);
  db.prepare('UPDATE products SET shop_id = ? WHERE shop_id IS NULL').run(officialShopId);
  db.prepare("UPDATE orders SET shop_id = ?, shop_name = 'Al Bazar Official' WHERE shop_id IS NULL").run(
    officialShopId
  );

  // Only seed catalog/zones/banners if categories table is empty
  const catCount = (
    db.prepare('SELECT COUNT(*) as c FROM categories').get() as {c: number}
  ).c;

  if (catCount > 0) {
    // Ensure Official Shop has service locations mirrored from delivery_zones if none exist yet
    const locCount = (
      db
        .prepare('SELECT COUNT(*) as c FROM shop_service_locations WHERE shop_id = ?')
        .get(officialShopId) as {c: number}
    ).c;
    if (locCount === 0) {
      const zones = db
        .prepare('SELECT name, area_code, delivery_charge, min_order_amount, free_delivery_min, sort_order FROM delivery_zones WHERE is_active = 1')
        .all() as any[];
      const insLoc = db.prepare(
        `INSERT INTO shop_service_locations (
          shop_id, country, region_city, area_code, shipping_fee, min_order_amount,
          free_shipping_min, estimated_delivery, is_active, sort_order
        ) VALUES (?, 'Bangladesh', ?, ?, ?, ?, ?, 'Same day – 24 hrs', 1, ?)`
      );
      for (const z of zones) {
        insLoc.run(
          officialShopId,
          z.name,
          z.area_code || '',
          z.delivery_charge,
          z.min_order_amount,
          z.free_delivery_min ?? null,
          z.sort_order ?? 0
        );
      }
    }
    return;
  }

  // Production startup must never create demo catalogue records implicitly.
  if (!options.includeDemoCatalog) return;

  const catalogTx = db.transaction(() => {
    // 4b. Placeholder Delivery Zones (BDT amounts) + Official Shop Service Locations
    const insertZone = db.prepare(
      `INSERT INTO delivery_zones (name, area_code, delivery_charge, min_order_amount, free_delivery_min, is_active, sort_order)
       VALUES (?, ?, ?, ?, ?, 1, ?)`
    );
    const insertShopLoc = db.prepare(
      `INSERT INTO shop_service_locations (
        shop_id, country, region_city, area_code, shipping_fee, min_order_amount,
        free_shipping_min, estimated_delivery, is_active, sort_order
      ) VALUES (?, 'Bangladesh', ?, ?, ?, ?, ?, ?, 1, ?)`
    );
    const initialZones: Array<[string, string, number, number, number, string, number]> = [
      ['Zone 1 – Inside City', 'Z-01', 60, 300, 1500, 'Same day (2-5 hrs)', 1],
      ['Zone 2 – Nearby Area', 'Z-02', 80, 400, 1800, 'Same day / Next day', 2],
      ['Zone 3 – Extended City', 'Z-03', 100, 500, 2200, '1-2 business days', 3],
      ['Zone 4 – Outside City', 'Z-04', 120, 600, 2500, '2-3 business days', 4],
    ];
    for (const [name, code, fee, minOrder, freeMin, eta, sort] of initialZones) {
      insertZone.run(name, code, fee, minOrder, freeMin, sort);
      insertShopLoc.run(officialShopId, name, code, fee, minOrder, freeMin, eta, sort);
    }

    // 5. Bangladeshi Grocery Categories (owned by Official Shop)
    const insertCat = db.prepare(
      `INSERT INTO categories (shop_id, parent_id, name, slug, description, image_url, sort_order, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
    );

    const riceDalId = Number(
      insertCat.run(
        officialShopId,
        null,
        'Rice & Dal',
        'rice-dal',
        'Miniket, Nazirshail rice, masoor, moog, and chola lentils.',
        '/src/assets/images/cat_fresh_produce_1797259793442.jpg',
        1
      ).lastInsertRowid
    );
    const oilSpicesId = Number(
      insertCat.run(
        officialShopId,
        null,
        'Oil & Spices',
        'oil-spices',
        'Mustard oil, soybean oil, atta, sugar, salt, turmeric, chilli, and cumin.',
        '/src/assets/images/cat_fresh_produce_1797259793442.jpg',
        2
      ).lastInsertRowid
    );
    const vegId = Number(
      insertCat.run(
        officialShopId,
        null,
        'Vegetables',
        'vegetables',
        'Fresh onion, potato, tomato, green chilli, garlic, and ginger.',
        '/src/assets/images/cat_fresh_produce_1797259793442.jpg',
        3
      ).lastInsertRowid
    );
    const fruitId = Number(
      insertCat.run(
        officialShopId,
        null,
        'Fruits',
        'fruits',
        'Fresh local bananas, seasonal fruits, apples, and citrus.',
        '/src/assets/images/cat_fresh_produce_1797259793442.jpg',
        4
      ).lastInsertRowid
    );
    const fishMeatId = Number(
      insertCat.run(
        officialShopId,
        null,
        'Fish & Meat',
        'fish-meat',
        'Hilsa, rui fish, broiler chicken, beef, and goat meat.',
        '/src/assets/images/cat_meat_seafood_1797259792282.jpg',
        5
      ).lastInsertRowid
    );
    const dairyEggsId = Number(
      insertCat.run(
        officialShopId,
        null,
        'Dairy & Eggs',
        'dairy-eggs',
        'Farm eggs, fresh milk, and pure cow ghee.',
        '/src/assets/images/cat_dairy_bakery_1797259793972.jpg',
        6
      ).lastInsertRowid
    );
    const snacksDrinksId = Number(
      insertCat.run(
        officialShopId,
        null,
        'Snacks & Drinks',
        'snacks-drinks',
        'Sylheti black tea, biscuits, and instant noodles.',
        '',
        7
      ).lastInsertRowid
    );
    const householdId = Number(
      insertCat.run(
        officialShopId,
        null,
        'Household & Personal Care',
        'household-personal-care',
        'Bath soap, washing detergent, and household tissue.',
        '',
        8
      ).lastInsertRowid
    );

    // 6. Realistic Bangladeshi Grocery Catalog (BDT, assigned to Official Shop)
    const insertProduct = db.prepare(
      `INSERT INTO products (
        shop_id, category_id, name, slug, sku, description, price, discount_price, unit,
        stock_quantity, low_stock_threshold, is_featured, is_active, sales_count
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
    );
    const insertImage = db.prepare(
      `INSERT INTO product_images (product_id, image_url, sort_order, is_primary)
       VALUES (?, ?, ?, ?)`
    );

    const seedProducts: Array<{
      catId: number;
      name: string;
      slug: string;
      sku: string;
      desc: string;
      price: number;
      discount: number | null;
      unit: string;
      stock: number;
      low: number;
      featured: number;
      sales: number;
      imgs: string[];
    }> = [
      {
        catId: riceDalId,
        name: 'Miniket Boiled Rice (Premium)',
        slug: 'miniket-boiled-rice-5kg',
        sku: 'ALB-RICE-01',
        desc: 'Clean, sorted long-grain Miniket rice for everyday family meals.',
        price: 380,
        discount: 360,
        unit: '5 kg',
        stock: 80,
        low: 15,
        featured: 1,
        sales: 210,
        imgs: ['/src/assets/images/cat_fresh_produce_1797259793442.jpg'],
      },
      {
        catId: riceDalId,
        name: 'Nazirshail Rice',
        slug: 'nazirshail-rice-5kg',
        sku: 'ALB-RICE-02',
        desc: 'Aromatic fine-grain Nazirshail rice that cooks soft and non-sticky.',
        price: 420,
        discount: null,
        unit: '5 kg',
        stock: 55,
        low: 12,
        featured: 1,
        sales: 164,
        imgs: ['/src/assets/images/cat_fresh_produce_1797259793442.jpg'],
      },
      {
        catId: riceDalId,
        name: 'Deshi Masoor Dal',
        slug: 'deshi-masoor-dal-1kg',
        sku: 'ALB-DAL-01',
        desc: 'Fine red lentils, stone-free and quick cooking.',
        price: 145,
        discount: 135,
        unit: '1 kg',
        stock: 90,
        low: 15,
        featured: 1,
        sales: 190,
        imgs: [],
      },
      {
        catId: riceDalId,
        name: 'Moog Dal (Split Mung)',
        slug: 'moog-dal-1kg',
        sku: 'ALB-DAL-02',
        desc: 'Golden split mung lentils ideal for bhuna khichuri and everyday dal.',
        price: 175,
        discount: null,
        unit: '1 kg',
        stock: 42,
        low: 10,
        featured: 0,
        sales: 95,
        imgs: [],
      },
      {
        catId: riceDalId,
        name: 'Chola / Whole Chickpeas',
        slug: 'chola-chickpeas-1kg',
        sku: 'ALB-DAL-03',
        desc: 'Clean whole brown chickpeas ready for soaking and cooking.',
        price: 115,
        discount: null,
        unit: '1 kg',
        stock: 48,
        low: 10,
        featured: 0,
        sales: 76,
        imgs: [],
      },
      {
        catId: oilSpicesId,
        name: 'Pure Mustard Oil (Ghani)',
        slug: 'pure-mustard-oil-1l',
        sku: 'ALB-OIL-01',
        desc: 'Cold-pressed pungent mustard oil for bhorta, fish curry, and cooking.',
        price: 320,
        discount: 295,
        unit: '1 litre',
        stock: 54,
        low: 10,
        featured: 1,
        sales: 155,
        imgs: ['/src/assets/images/cat_fresh_produce_1797259793442.jpg'],
      },
      {
        catId: oilSpicesId,
        name: 'Fortified Soybean Oil',
        slug: 'soybean-oil-5l',
        sku: 'ALB-OIL-02',
        desc: 'Vitamin A & D fortified refined soybean cooking oil.',
        price: 860,
        discount: null,
        unit: '5 litre',
        stock: 40,
        low: 10,
        featured: 1,
        sales: 185,
        imgs: [],
      },
      {
        catId: oilSpicesId,
        name: 'Fresh Atta (Whole Wheat Flour)',
        slug: 'fresh-atta-2kg',
        sku: 'ALB-FLR-01',
        desc: 'Finely milled wheat atta for soft daily rotis and parathas.',
        price: 125,
        discount: 118,
        unit: '2 kg',
        stock: 70,
        low: 12,
        featured: 0,
        sales: 140,
        imgs: [],
      },
      {
        catId: oilSpicesId,
        name: 'Refined White Sugar',
        slug: 'refined-sugar-1kg',
        sku: 'ALB-SUG-01',
        desc: 'Clean crystal sugar packed hygienically.',
        price: 135,
        discount: null,
        unit: '1 kg',
        stock: 85,
        low: 15,
        featured: 0,
        sales: 162,
        imgs: [],
      },
      {
        catId: oilSpicesId,
        name: 'Vacuum Evaporated Iodized Salt',
        slug: 'iodized-salt-1kg',
        sku: 'ALB-SLT-01',
        desc: 'Pure free-flowing iodized table and cooking salt.',
        price: 42,
        discount: null,
        unit: '1 kg',
        stock: 120,
        low: 20,
        featured: 0,
        sales: 200,
        imgs: [],
      },
      {
        catId: oilSpicesId,
        name: 'Turmeric Powder (Holud)',
        slug: 'turmeric-powder-200g',
        sku: 'ALB-SPC-01',
        desc: 'Pure ground turmeric powder with vibrant natural colour.',
        price: 95,
        discount: 85,
        unit: '200 g pack',
        stock: 60,
        low: 10,
        featured: 0,
        sales: 112,
        imgs: [],
      },
      {
        catId: oilSpicesId,
        name: 'Red Chilli Powder (Morich)',
        slug: 'chilli-powder-200g',
        sku: 'ALB-SPC-02',
        desc: 'Sun-dried ground red chilli spice pack.',
        price: 110,
        discount: null,
        unit: '200 g pack',
        stock: 62,
        low: 10,
        featured: 0,
        sales: 108,
        imgs: [],
      },
      {
        catId: oilSpicesId,
        name: 'Whole Cumin Seeds (Jeera)',
        slug: 'whole-cumin-100g',
        sku: 'ALB-SPC-03',
        desc: 'Aromatic whole cumin seeds sorted for curries and bhuna dishes.',
        price: 125,
        discount: null,
        unit: '100 g pack',
        stock: 7, // intentional low-stock alert example
        low: 10,
        featured: 0,
        sales: 88,
        imgs: [],
      },
      {
        catId: vegId,
        name: 'Deshi Onion (Peyaj)',
        slug: 'deshi-onion-1kg',
        sku: 'ALB-VEG-01',
        desc: 'Dry, firm Deshi onions sorted daily.',
        price: 75,
        discount: 68,
        unit: '1 kg',
        stock: 110,
        low: 20,
        featured: 1,
        sales: 260,
        imgs: [],
      },
      {
        catId: vegId,
        name: 'Diamant Potato (Alu)',
        slug: 'diamant-potato-1kg',
        sku: 'ALB-VEG-02',
        desc: 'Fresh clean potatoes suitable for curries, fries, and mash.',
        price: 50,
        discount: null,
        unit: '1 kg',
        stock: 130,
        low: 20,
        featured: 0,
        sales: 245,
        imgs: [],
      },
      {
        catId: vegId,
        name: 'Fresh Red Tomato',
        slug: 'fresh-red-tomato-1kg',
        sku: 'ALB-VEG-03',
        desc: 'Firm ripe red tomatoes for salads and daily curries.',
        price: 80,
        discount: 70,
        unit: '1 kg',
        stock: 65,
        low: 12,
        featured: 0,
        sales: 134,
        imgs: ['/src/assets/images/cat_fresh_produce_1797259793442.jpg'],
      },
      {
        catId: vegId,
        name: 'Fresh Green Chilli (Kacha Morich)',
        slug: 'green-chilli-250g',
        sku: 'ALB-VEG-04',
        desc: 'Crisp aromatic green chillies picked fresh.',
        price: 45,
        discount: null,
        unit: '250 g',
        stock: 50,
        low: 10,
        featured: 0,
        sales: 148,
        imgs: [],
      },
      {
        catId: vegId,
        name: 'Deshi Garlic (Roshun)',
        slug: 'deshi-garlic-500g',
        sku: 'ALB-VEG-05',
        desc: 'Flavourful local garlic bulbs.',
        price: 130,
        discount: null,
        unit: '500 g',
        stock: 46,
        low: 10,
        featured: 0,
        sales: 119,
        imgs: [],
      },
      {
        catId: vegId,
        name: 'Fresh Ginger (Ada)',
        slug: 'fresh-ginger-500g',
        sku: 'ALB-VEG-06',
        desc: 'Clean, juicy ginger root.',
        price: 140,
        discount: null,
        unit: '500 g',
        stock: 44,
        low: 10,
        featured: 0,
        sales: 110,
        imgs: [],
      },
      {
        catId: fruitId,
        name: 'Sagar Kola (Ripe Banana)',
        slug: 'sagar-banana-dozen',
        sku: 'ALB-FRT-01',
        desc: 'Sweet, naturally ripened Sagar bananas.',
        price: 110,
        discount: null,
        unit: '1 dozen',
        stock: 36,
        low: 8,
        featured: 0,
        sales: 97,
        imgs: [],
      },
      {
        catId: fruitId,
        name: 'Fresh Red Apples',
        slug: 'fresh-red-apples-1kg',
        sku: 'ALB-FRT-02',
        desc: 'Crisp juicy sweet apples packed safely.',
        price: 280,
        discount: 255,
        unit: '1 kg',
        stock: 40,
        low: 10,
        featured: 0,
        sales: 86,
        imgs: [],
      },
      {
        catId: fishMeatId,
        name: 'Padma Hilsa (Ilish)',
        slug: 'padma-hilsa-ilish-piece',
        sku: 'ALB-FSH-01',
        desc: 'Whole fresh silvery Hilsa (~900g), cleaned on request in order note.',
        price: 1450,
        discount: 1350,
        unit: '1 piece',
        stock: 18,
        low: 5,
        featured: 1,
        sales: 92,
        imgs: [],
      },
      {
        catId: fishMeatId,
        name: 'Fresh Rui Fish (Steaks)',
        slug: 'fresh-rui-fish-1kg',
        sku: 'ALB-FSH-02',
        desc: 'Fresh river Rui cut into neat curry steaks.',
        price: 420,
        discount: null,
        unit: '1 kg',
        stock: 28,
        low: 8,
        featured: 0,
        sales: 105,
        imgs: ['/src/assets/images/cat_meat_seafood_1797259792282.jpg'],
      },
      {
        catId: fishMeatId,
        name: 'Broiler Chicken (Dressed)',
        slug: 'broiler-chicken-1kg',
        sku: 'ALB-MET-01',
        desc: 'Freshly dressed skinless broiler chicken cut for curry.',
        price: 210,
        discount: 198,
        unit: '1 kg',
        stock: 40,
        low: 10,
        featured: 1,
        sales: 174,
        imgs: ['/src/assets/images/cat_meat_seafood_1797259792282.jpg'],
      },
      {
        catId: fishMeatId,
        name: 'Fresh Beef Bone-In',
        slug: 'fresh-beef-bone-in-1kg',
        sku: 'ALB-MET-02',
        desc: 'Fresh halal local beef cut into medium curry pieces.',
        price: 780,
        discount: null,
        unit: '1 kg',
        stock: 25,
        low: 6,
        featured: 0,
        sales: 131,
        imgs: [],
      },
      {
        catId: fishMeatId,
        name: 'Deshi Goat Meat (Mutton)',
        slug: 'deshi-goat-meat-1kg',
        sku: 'ALB-MET-03',
        desc: 'Tender halal goat meat prepared fresh.',
        price: 1150,
        discount: null,
        unit: '1 kg',
        stock: 15,
        low: 5,
        featured: 0,
        sales: 68,
        imgs: [],
      },
      {
        catId: dairyEggsId,
        name: 'Farm Brown Eggs',
        slug: 'farm-brown-eggs-dozen',
        sku: 'ALB-DRY-01',
        desc: 'Fresh farm brown eggs packed safely in 12-egg tray.',
        price: 155,
        discount: 145,
        unit: '1 dozen',
        stock: 8, // intentional low stock
        low: 12,
        featured: 1,
        sales: 230,
        imgs: ['/src/assets/images/cat_dairy_bakery_1797259793972.jpg'],
      },
      {
        catId: dairyEggsId,
        name: 'Pasteurized Fresh Liquid Milk',
        slug: 'pasteurized-milk-1l',
        sku: 'ALB-DRY-02',
        desc: 'Chilled full-cream pasteurized cow milk.',
        price: 95,
        discount: null,
        unit: '1 litre',
        stock: 50,
        low: 12,
        featured: 0,
        sales: 188,
        imgs: ['/src/assets/images/cat_dairy_bakery_1797259793972.jpg'],
      },
      {
        catId: dairyEggsId,
        name: 'Pure Cow Ghee',
        slug: 'pure-cow-ghee-400g',
        sku: 'ALB-DRY-03',
        desc: 'Rich traditional granular cow ghee in glass jar.',
        price: 650,
        discount: 610,
        unit: '400 g jar',
        stock: 22,
        low: 6,
        featured: 0,
        sales: 74,
        imgs: [],
      },
      {
        catId: snacksDrinksId,
        name: 'Sylheti Black Tea (Leaf)',
        slug: 'sylheti-black-tea-400g',
        sku: 'ALB-SNK-01',
        desc: 'Strong brisk Sylhet CTC tea leaves for morning milk tea or liquor tea.',
        price: 220,
        discount: 199,
        unit: '400 g pack',
        stock: 58,
        low: 10,
        featured: 0,
        sales: 125,
        imgs: [],
      },
      {
        catId: snacksDrinksId,
        name: 'Classic Tea Biscuits',
        slug: 'classic-tea-biscuits-250g',
        sku: 'ALB-SNK-02',
        desc: 'Crisp lightly sweet biscuits for evening tea.',
        price: 85,
        discount: null,
        unit: '250 g pack',
        stock: 64,
        low: 12,
        featured: 0,
        sales: 90,
        imgs: [],
      },
      {
        catId: snacksDrinksId,
        name: 'Instant Masala Noodles (Family Pack)',
        slug: 'instant-masala-noodles-8pk',
        sku: 'ALB-SNK-03',
        desc: '8-pack masala noodles with spice sachets.',
        price: 165,
        discount: 150,
        unit: '500 g pack',
        stock: 72,
        low: 12,
        featured: 0,
        sales: 141,
        imgs: [],
      },
      {
        catId: householdId,
        name: 'Antibacterial Bath Soap',
        slug: 'antibacterial-bath-soap-150g',
        sku: 'ALB-HOM-01',
        desc: 'Gentle cleansing family bath soap bar.',
        price: 65,
        discount: null,
        unit: '1 piece',
        stock: 95,
        low: 15,
        featured: 0,
        sales: 118,
        imgs: [],
      },
      {
        catId: householdId,
        name: 'Washing Detergent Powder',
        slug: 'washing-detergent-1kg',
        sku: 'ALB-HOM-02',
        desc: 'High-foam stain removal laundry detergent powder.',
        price: 185,
        discount: 170,
        unit: '1 kg',
        stock: 60,
        low: 12,
        featured: 0,
        sales: 103,
        imgs: [],
      },
      {
        catId: householdId,
        name: 'Soft Facial Tissue Box',
        slug: 'facial-tissue-box',
        sku: 'ALB-HOM-03',
        desc: '2-ply soft absorbent tissue sheets (120 pulls).',
        price: 75,
        discount: null,
        unit: '1 piece',
        stock: 80,
        low: 15,
        featured: 0,
        sales: 82,
        imgs: [],
      },
    ];

    for (const p of seedProducts) {
      const pid = Number(
        insertProduct.run(
          officialShopId,
          p.catId,
          p.name,
          p.slug,
          p.sku,
          p.desc,
          p.price,
          p.discount,
          p.unit,
          p.stock,
          p.low,
          p.featured,
          p.sales
        ).lastInsertRowid
      );
      p.imgs.forEach((url, idx) => {
        insertImage.run(pid, url, idx, idx === 0 ? 1 : 0);
      });
    }

    // 7. Banners
    const insertBanner = db.prepare(
      `INSERT INTO banners (title, subtitle, cta_text, cta_link, image_url, section, sort_order, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
    );
    insertBanner.run(
      'Fresh groceries, delivered to your doorstep.',
      'Order rice, dal, cooking oil, fresh vegetables, fish, meat, and daily essentials with reliable Cash on Delivery.',
      'Shop Fresh Market',
      '/shop',
      '/src/assets/images/hero_market_unbranded.jpg',
      'hero',
      1
    );
    insertBanner.run(
      'Weekly Pantry & Essential Savings',
      'Free delivery on baskets over ৳1,500. Pay cash at your door after checking your items.',
      'Browse Offers',
      '/shop?offers=true',
      '/src/assets/images/cat_fresh_produce_1797259793442.jpg',
      'featured',
      1
    );

    // 8. Coupons (BDT)
    const insertCoupon = db.prepare(
      `INSERT INTO coupons (code, discount_type, discount_value, min_order_amount, max_discount, usage_limit, is_active)
       VALUES (?, ?, ?, ?, ?, ?, 1)`
    );
    insertCoupon.run('FRESH10', 'percentage', 10, 500, 200, 500);
    insertCoupon.run('WELCOME50', 'fixed', 50, 400, null, 500);
  });

  catalogTx();
}

// Only run the CLI seeder when this file itself is the process entry point. The esbuild bundle inlines
// this module into dist-server/index.js, so an equality check on import.meta.url alone would also fire
// there and make the web server seed a second time and exit. Require the entry file to be named seed.*.
const entryFile = process.argv[1] ? path.basename(process.argv[1]) : '';
const isDirectRun =
  /^seed\.(ts|js|mjs|cjs)$/.test(entryFile) &&
  fileURLToPath(import.meta.url) === process.argv[1];

if (isDirectRun) {
  seedDatabase({includeDemoCatalog: process.argv.includes('--demo')})
    .then(() => {
      console.log('Al Bazar database initialized successfully.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exit(1);
    });
}
