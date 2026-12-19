export interface StoreSettings {
  store_name: string;
  store_tagline: string;
  logo_url: string;
  favicon_url: string;
  contact_phone: string;
  contact_email: string;
  contact_address: string;
  currency_symbol: string;
  currency_code: string;
  currency_position: string;
  currency_show_decimals?: string;
  tax_rate: string;
  free_delivery_global_min: string;
  delivery_slots_enabled?: string;
  opening_hours: string;
  accepting_orders: string;
  platform_maintenance_enabled?: string;
  platform_maintenance_message?: string;
  customer_registration_enabled?: string;
  closed_message: string;
  footer_text: string;
  seo_title: string;
  seo_description: string;
  order_prefix?: string;
  low_stock_threshold?: string;
  announcement_text: string;
  announcement_enabled: string;
  seller_registration_enabled?: string;
  cod_enabled?: string;
  bank_transfer_enabled?: string;
  bank_transfer_instructions?: string;
  questions_enabled?: string;
  product_alerts_enabled?: string;
  wishlists_enabled?: string;
  saved_carts_enabled?: string;
  abuse_reports_enabled?: string;
  guest_checkout_enabled?: string;
  stock_tracking_enabled?: string;
  refunds_enabled?: string;
  shipment_tracking_enabled?: string;
  order_minimum_subtotal?: string;
  order_maximum_total?: string;
  max_distinct_items_per_order?: string;
  max_quantity_per_item?: string;
  theme_config?: string;
  terms_content: string;
  privacy_content: string;
}

export interface ShopServiceLocation {
  id: number;
  shop_id: number;
  country: string;
  region_city: string;
  area_code: string;
  shipping_fee: number;
  min_order_amount: number;
  free_shipping_min: number | null;
  estimated_delivery: string;
  is_active?: number;
  sort_order?: number;
}

export interface ShopFee {
  id: number;
  shop_id?: number;
  name: string;
  fee_type: 'fixed' | 'percentage';
  amount: number;
  is_active?: number;
}

export interface Shop {
  id: number;
  seller_id?: number | null;
  is_official: number;
  is_verified: number;
  name: string;
  slug: string;
  tagline: string;
  description?: string;
  logo_url: string;
  banner_url: string;
  country: string;
  city: string;
  address?: string;
  support_email?: string;
  support_phone?: string;
  currency_code: string;
  currency_symbol: string;
  commission_rate?: number;
  handling_fee: number;
  handling_fee_label?: string;
  min_order_amount: number;
  free_delivery_min: number | null;
  service_scope: 'local' | 'national' | 'regional' | 'global';
  status?: 'pending' | 'active' | 'paused' | 'suspended';
  product_count?: number;
  category_count?: number;
  location_count?: number;
  review_count?: number;
  average_rating?: number | null;
  locations?: ShopServiceLocation[];
  fees?: ShopFee[];
  created_at?: string;
}

export interface SellerUser {
  id: number;
  full_name: string;
  email: string;
  phone: string;
  country: string;
  city: string;
  business_type: string;
  status: 'pending' | 'approved' | 'rejected' | 'suspended';
  rejection_reason: string;
  created_at: string;
}

export interface Category {
  id: number;
  shop_id?: number;
  shop_name?: string;
  shop_slug?: string;
  shop_is_official?: number;
  parent_id: number | null;
  parent_name?: string | null;
  name: string;
  slug: string;
  description: string;
  image_url: string;
  sort_order: number;
  is_active?: number;
  product_count?: number;
}

export interface ProductImage {
  id: number;
  product_id?: number;
  image_url: string;
  sort_order: number;
  is_primary: number;
}

export interface Product {
  id: number;
  shop_id?: number;
  shop_name?: string;
  shop_slug?: string;
  shop_is_official?: number;
  shop_is_verified?: number;
  shop_country?: string;
  shop_city?: string;
  shop_handling_fee?: number;
  shop_handling_fee_label?: string;
  category_id: number | null;
  category_name?: string;
  category_slug?: string;
  name: string;
  slug: string;
  sku: string;
  description: string;
  price: number;
  discount_price: number | null;
  extra_fee?: number;
  unit: string;
  stock_quantity: number;
  low_stock_threshold: number;
  is_featured: number;
  is_active: number;
  sales_count: number;
  created_at: string;
  images: ProductImage[];
  primary_image?: string;
}

export interface DeliveryZone {
  id: number;
  name: string;
  area_code: string;
  delivery_charge: number;
  min_order_amount: number;
  free_delivery_min: number | null;
  is_active?: number;
  sort_order?: number;
}

export interface DeliveryTimeSlot {
  id: number;
  label: string;
  start_time: string;
  end_time: string;
  is_active?: number;
  sort_order?: number;
}

export interface Banner {
  id: number;
  title: string;
  subtitle: string;
  cta_text: string;
  cta_link: string;
  image_url: string;
  section: 'hero' | 'featured' | 'announcement';
  sort_order: number;
  is_active?: number;
}

export interface CustomerUser {
  id: number;
  name: string;
  email: string | null;
  phone: string | null;
  role: 'customer';
}

export interface Address {
  id: number;
  user_id: number;
  label: string;
  recipient_name: string;
  phone: string;
  zone_id: number | null;
  zone_name?: string | null;
  full_address: string;
  is_default: number;
}

export interface CartItem {
  productId: number;
  shopId?: number;
  shopName?: string;
  shopSlug?: string;
  name: string;
  slug: string;
  price: number;
  discountPrice: number | null;
  extraFee?: number;
  unit: string;
  stockQuantity: number;
  imageUrl: string;
  quantity: number;
}

export type OrderStatus =
  | 'pending'
  | 'confirmed'
  | 'packed'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled'
  | 'returned';

export interface OrderItem {
  id?: number;
  shop_id?: number;
  product_id: number | null;
  product_name: string;
  product_sku: string;
  product_unit: string;
  unit_price: number;
  item_extra_fee?: number;
  quantity: number;
  line_total: number;
}

export interface OrderStatusHistory {
  id?: number;
  status: OrderStatus;
  note: string;
  changed_by?: string;
  created_at: string;
}

export interface OrderRecord {
  id: number;
  order_number: string;
  batch_number?: string;
  shop_id?: number | null;
  shop_name?: string;
  user_id: number | null;
  is_guest: number;
  customer_name: string;
  customer_phone: string;
  customer_email: string;
  delivery_zone_id: number | null;
  delivery_zone_name: string;
  delivery_address: string;
  delivery_time_slot?: string;
  order_note: string;
  payment_method: string;
  cash_collected: number;
  status: OrderStatus;
  subtotal: number;
  discount_amount: number;
  coupon_code: string;
  service_fee?: number;
  tax_amount: number;
  delivery_charge: number;
  total_amount: number;
  platform_commission?: number;
  seller_net_amount?: number;
  admin_notes?: string;
  created_at: string;
  updated_at?: string;
  item_count?: number;
  items?: OrderItem[];
  history?: OrderStatusHistory[];
}

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface AdminUser {
  id: number;
  name: string;
  email: string;
  role: 'admin' | 'staff';
  permissions: string[];
  mfaEnabled?: boolean;
  recoveryCodesRemaining?: number;
}

export type BroadcastTargetType = 'shop' | 'product' | 'category' | 'offers' | 'custom';
export type BroadcastFrequency = 'every_load' | 'once_per_session' | 'once_per_day';

/** Public shape returned to storefront visitors. */
export interface PublicBroadcast {
  id: number;
  title: string;
  image_url: string;
  frequency: BroadcastFrequency;
  link: string;
  external: boolean;
}

/** Admin list row. Dates are UTC "YYYY-MM-DD HH:MM:SS" strings. */
export interface AdminBroadcast {
  id: number;
  title: string;
  image_url: string;
  target_type: BroadcastTargetType;
  shop_id: number | null;
  product_id: number | null;
  category_id: number | null;
  custom_url: string;
  start_at: string | null;
  end_at: string | null;
  frequency: BroadcastFrequency;
  priority: number;
  is_active: number;
  impressions: number;
  clicks: number;
  ctr: number;
  status: 'live' | 'scheduled' | 'expired' | 'paused';
  link: string | null;
  shop_name: string | null;
  product_name: string | null;
  category_name: string | null;
  created_at: string;
}
