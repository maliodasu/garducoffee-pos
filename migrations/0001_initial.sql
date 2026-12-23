CREATE TABLE IF NOT EXISTS shop_settings (
  id TEXT NOT NULL,
  shop_id TEXT NOT NULL,
  shop_name TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'IDR',
  currency_digits INTEGER NOT NULL DEFAULT 0,
  timezone TEXT NOT NULL DEFAULT 'Asia/Jakarta',
  tax_rate REAL NOT NULL DEFAULT 0,
  cashier_name TEXT NOT NULL DEFAULT '',
  register_name TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (shop_id, id),
  UNIQUE (id)
);

CREATE TABLE IF NOT EXISTS cashiers (
  id TEXT NOT NULL,
  shop_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner','manager','cashier')),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (shop_id, id),
  UNIQUE (id)
);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT NOT NULL,
  shop_id TEXT NOT NULL,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (shop_id, id),
  UNIQUE (id)
);

CREATE TABLE IF NOT EXISTS products (
  id TEXT NOT NULL,
  shop_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category_id TEXT NOT NULL,
  price INTEGER NOT NULL CHECK (price >= 0),
  sku TEXT NOT NULL DEFAULT '',
  barcode TEXT NOT NULL DEFAULT '',
  icon TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  track_inventory INTEGER NOT NULL DEFAULT 0 CHECK (track_inventory IN (0,1)),
  stock INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (shop_id, id),
  UNIQUE (id),
  FOREIGN KEY (shop_id, category_id) REFERENCES categories(shop_id, id)
);

CREATE TABLE IF NOT EXISTS product_variants (
  id TEXT NOT NULL,
  shop_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  name TEXT NOT NULL,
  price_delta INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (shop_id, id),
  UNIQUE (id),
  FOREIGN KEY (shop_id, product_id) REFERENCES products(shop_id, id)
);

CREATE TABLE IF NOT EXISTS customers (
  id TEXT NOT NULL,
  shop_id TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (shop_id, id),
  UNIQUE (id)
);

CREATE TABLE IF NOT EXISTS register_sessions (
  id TEXT NOT NULL,
  shop_id TEXT NOT NULL,
  register_name TEXT NOT NULL,
  cashier_name TEXT NOT NULL,
  opening_float INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('open','closed')),
  opened_at TEXT NOT NULL,
  closed_at TEXT,
  expected_cash INTEGER,
  counted_cash INTEGER,
  over_short INTEGER,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (shop_id, id),
  UNIQUE (id)
);

CREATE TABLE IF NOT EXISTS sales (
  id TEXT NOT NULL,
  shop_id TEXT NOT NULL,
  receipt_number TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('completed','voided','refunded')),
  subtotal INTEGER NOT NULL,
  discount INTEGER NOT NULL DEFAULT 0,
  tax INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL,
  amount_paid INTEGER NOT NULL DEFAULT 0,
  outstanding INTEGER NOT NULL DEFAULT 0,
  change_due INTEGER NOT NULL DEFAULT 0,
  customer_name TEXT,
  cashier_name TEXT NOT NULL,
  register_session_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  sync_status TEXT NOT NULL DEFAULT 'synced',
  PRIMARY KEY (shop_id, id),
  UNIQUE (id),
  UNIQUE (shop_id, receipt_number),
  FOREIGN KEY (shop_id, register_session_id) REFERENCES register_sessions(shop_id, id)
);

CREATE TABLE IF NOT EXISTS sale_items (
  id TEXT NOT NULL,
  shop_id TEXT NOT NULL,
  sale_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  product_name TEXT NOT NULL,
  sku TEXT NOT NULL DEFAULT '',
  quantity REAL NOT NULL,
  unit_price INTEGER NOT NULL,
  discount INTEGER NOT NULL DEFAULT 0,
  tax INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL,
  variant_name TEXT,
  note TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (shop_id, id),
  UNIQUE (id),
  FOREIGN KEY (shop_id, sale_id) REFERENCES sales(shop_id, id),
  FOREIGN KEY (shop_id, product_id) REFERENCES products(shop_id, id)
);

CREATE TABLE IF NOT EXISTS sale_payments (
  id TEXT NOT NULL,
  shop_id TEXT NOT NULL,
  sale_id TEXT NOT NULL,
  register_session_id TEXT,
  method TEXT NOT NULL CHECK (method IN ('cash','qris')),
  amount INTEGER NOT NULL CHECK (amount >= 0),
  reference TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (shop_id, id),
  UNIQUE (id),
  FOREIGN KEY (shop_id, sale_id) REFERENCES sales(shop_id, id),
  FOREIGN KEY (shop_id, register_session_id) REFERENCES register_sessions(shop_id, id)
);

CREATE TABLE IF NOT EXISTS inventory (
  id TEXT NOT NULL,
  shop_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  quantity REAL NOT NULL,
  reorder_level REAL NOT NULL DEFAULT 3,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (shop_id, id),
  UNIQUE (id),
  UNIQUE (shop_id, product_id),
  FOREIGN KEY (shop_id, product_id) REFERENCES products(shop_id, id)
);

CREATE TABLE IF NOT EXISTS stock_movements (
  id TEXT NOT NULL,
  shop_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  sale_id TEXT,
  operation_id TEXT NOT NULL,
  quantity_delta REAL NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('sale','restock','adjustment')),
  applied INTEGER NOT NULL DEFAULT 0 CHECK (applied IN (0,1)),
  created_at TEXT NOT NULL,
  PRIMARY KEY (shop_id, id),
  UNIQUE (id),
  UNIQUE (shop_id, operation_id),
  FOREIGN KEY (shop_id, product_id) REFERENCES products(shop_id, id),
  FOREIGN KEY (shop_id, sale_id) REFERENCES sales(shop_id, id)
);

CREATE TABLE IF NOT EXISTS sale_adjustments (
  id TEXT NOT NULL,
  shop_id TEXT NOT NULL,
  sale_id TEXT NOT NULL,
  register_session_id TEXT,
  type TEXT NOT NULL CHECK (type IN ('void','refund')),
  amount INTEGER NOT NULL,
  cash_amount INTEGER NOT NULL DEFAULT 0,
  qris_amount INTEGER NOT NULL DEFAULT 0,
  reason TEXT NOT NULL,
  restocked INTEGER NOT NULL DEFAULT 0 CHECK (restocked IN (0,1)),
  created_at TEXT NOT NULL,
  cashier_name TEXT NOT NULL,
  method TEXT,
  PRIMARY KEY (shop_id, id),
  UNIQUE (id),
  FOREIGN KEY (shop_id, sale_id) REFERENCES sales(shop_id, id),
  FOREIGN KEY (shop_id, register_session_id) REFERENCES register_sessions(shop_id, id)
);

CREATE TABLE IF NOT EXISTS cash_movements (
  id TEXT NOT NULL,
  shop_id TEXT NOT NULL,
  register_session_id TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('in','out')),
  amount INTEGER NOT NULL CHECK (amount > 0),
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL,
  cashier_name TEXT NOT NULL,
  PRIMARY KEY (shop_id, id),
  UNIQUE (id),
  FOREIGN KEY (shop_id, register_session_id) REFERENCES register_sessions(shop_id, id)
);

CREATE TABLE IF NOT EXISTS sync_mutations (
  id TEXT NOT NULL,
  shop_id TEXT NOT NULL,
  operation_id TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (shop_id, id),
  UNIQUE (id),
  UNIQUE (operation_id),
  UNIQUE (shop_id, operation_id)
);

CREATE INDEX IF NOT EXISTS idx_categories_shop_updated ON categories(shop_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_products_shop_updated ON products(shop_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_products_shop_category ON products(shop_id, category_id, active);
CREATE INDEX IF NOT EXISTS idx_variants_shop_product ON product_variants(shop_id, product_id, active);
CREATE INDEX IF NOT EXISTS idx_customers_shop_updated ON customers(shop_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_registers_shop_updated ON register_sessions(shop_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_sales_shop_created ON sales(shop_id, created_at);
CREATE INDEX IF NOT EXISTS idx_sale_items_shop_sale ON sale_items(shop_id, sale_id);
CREATE INDEX IF NOT EXISTS idx_payments_shop_sale ON sale_payments(shop_id, sale_id, created_at);
CREATE INDEX IF NOT EXISTS idx_inventory_shop_updated ON inventory(shop_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_stock_movements_shop_created ON stock_movements(shop_id, created_at);
CREATE INDEX IF NOT EXISTS idx_mutations_shop_created ON sync_mutations(shop_id, created_at);
