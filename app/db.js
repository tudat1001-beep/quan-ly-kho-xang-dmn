const path = require('node:path');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = path.join(__dirname, 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'kho_xang_dau.db');

let dbInstance = null;

function getDb() {
  if (!dbInstance) {
    dbInstance = new DatabaseSync(DB_PATH);
    dbInstance.exec('PRAGMA journal_mode = WAL;');
    dbInstance.exec('PRAGMA foreign_keys = ON;');
  }
  return dbInstance;
}

function closeDb() {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

function initSchema() {
  const db = getDb();
  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT
    );

    CREATE TABLE IF NOT EXISTS items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      stt INTEGER,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      group_type TEXT NOT NULL CHECK (group_type IN ('FUEL', 'DMN')),
      unit TEXT NOT NULL,
      price_in REAL DEFAULT 0,
      price_out REAL DEFAULT 0,
      opening_qty REAL DEFAULT 0,
      current_qty REAL DEFAULT 0,
      reserve_required REAL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS tanks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      tank_type TEXT NOT NULL,
      loss_category TEXT NOT NULL,
      capacity_l REAL NOT NULL DEFAULT 25000,
      safe_capacity_l REAL NOT NULL DEFAULT 25000,
      mode TEXT NOT NULL DEFAULT 'Thường xuyên',
      item_id INTEGER REFERENCES items(id),
      current_qty_l15 REAL DEFAULT 0,
      last_height_mm REAL DEFAULT 0,
      last_temp REAL DEFAULT 28,
      last_density REAL DEFAULT 0.74,
      last_vcf REAL DEFAULT 0.984,
      last_vtt REAL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS pumps (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      tank_id INTEGER REFERENCES tanks(id),
      item_id INTEGER REFERENCES items(id),
      meter_reading REAL DEFAULT 0,
      status TEXT DEFAULT 'Hoạt động',
      last_calibrated_at TEXT,
      note TEXT
    );

    CREATE TABLE IF NOT EXISTS partners (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('NCC', 'KHACH', 'NOI_BO', 'CA_HAI')),
      phone TEXT,
      address TEXT,
      note TEXT
    );

    CREATE TABLE IF NOT EXISTS vehicles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plate_no TEXT UNIQUE NOT NULL,
      driver_name TEXT,
      cccd TEXT,
      capacity_l REAL DEFAULT 0,
      note TEXT
    );

    CREATE TABLE IF NOT EXISTS dmn_lots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      card_no TEXT,
      item_id INTEGER NOT NULL REFERENCES items(id),
      lot_no TEXT NOT NULL,
      mfg_date TEXT,
      exp_date TEXT,
      import_date TEXT,
      spec TEXT,
      gross_weight REAL DEFAULT 0,
      net_weight REAL DEFAULT 0,
      quality TEXT DEFAULT 'Loại 1',
      location TEXT,
      opening_qty REAL DEFAULT 0,
      current_qty REAL DEFAULT 0,
      note TEXT
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_no TEXT UNIQUE NOT NULL,
      order_type TEXT NOT NULL CHECK (order_type IN ('NHAP', 'XUAT')),
      order_date TEXT NOT NULL,
      valid_until TEXT,
      partner_id INTEGER REFERENCES partners(id),
      partner_name TEXT,
      issuer TEXT,
      status TEXT NOT NULL DEFAULT 'DANG_THUC_HIEN',
      note TEXT
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      item_id INTEGER NOT NULL REFERENCES items(id),
      planned_qty REAL NOT NULL DEFAULT 0,
      fulfilled_qty REAL NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS vouchers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      voucher_no TEXT UNIQUE NOT NULL,
      voucher_type TEXT NOT NULL CHECK (voucher_type IN ('NHAP', 'XUAT')),
      voucher_date TEXT NOT NULL,
      order_id INTEGER REFERENCES orders(id),
      order_no TEXT,
      partner_id INTEGER REFERENCES partners(id),
      partner_name TEXT,
      export_nature TEXT,
      vehicle_plate TEXT,
      driver_name TEXT,
      person_name TEXT,
      person_id_doc TEXT,
      gate_height_in REAL DEFAULT 0,
      gate_height_out REAL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'DA_GHI_SO',
      note TEXT,
      created_at TEXT DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS voucher_lines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      voucher_id INTEGER NOT NULL REFERENCES vouchers(id) ON DELETE CASCADE,
      item_id INTEGER NOT NULL REFERENCES items(id),
      tank_id INTEGER REFERENCES tanks(id),
      pump_id INTEGER REFERENCES pumps(id),
      dmn_lot_id INTEGER REFERENCES dmn_lots(id),
      qty_actual REAL DEFAULT 0,
      temp_c REAL DEFAULT 0,
      density_15 REAL DEFAULT 0,
      vcf REAL DEFAULT 1,
      qty_15 REAL DEFAULT 0,
      pump_meter_start REAL DEFAULT 0,
      pump_meter_end REAL DEFAULT 0,
      unit_price REAL DEFAULT 0,
      amount REAL DEFAULT 0,
      quality TEXT DEFAULT 'Loại 1',
      note TEXT
    );

    CREATE TABLE IF NOT EXISTS tank_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      log_date TEXT NOT NULL,
      measurer TEXT,
      tank_id INTEGER NOT NULL REFERENCES tanks(id),
      item_id INTEGER REFERENCES items(id),
      description TEXT,
      height_total_mm REAL DEFAULT 0,
      height_water_mm REAL DEFAULT 0,
      temp_c REAL DEFAULT 0,
      density_15 REAL DEFAULT 0,
      vcf REAL DEFAULT 1,
      vtt REAL DEFAULT 0,
      v15 REAL DEFAULT 0,
      book_v15 REAL DEFAULT 0,
      in_survey_l REAL DEFAULT 0,
      in_tank_l REAL DEFAULT 0,
      in_diff_l REAL DEFAULT 0,
      out_meter_l REAL DEFAULT 0,
      out_voucher_l REAL DEFAULT 0,
      out_tank_l REAL DEFAULT 0,
      storage_diff_l REAL DEFAULT 0,
      voucher_id INTEGER REFERENCES vouchers(id),
      note TEXT
    );

    CREATE TABLE IF NOT EXISTS gate_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      log_date TEXT NOT NULL,
      person_name TEXT,
      vehicle_plate TEXT,
      cccd TEXT,
      reason TEXT,
      time_in TEXT,
      time_out TEXT,
      guard_name TEXT,
      note TEXT,
      voucher_id INTEGER REFERENCES vouchers(id)
    );

    CREATE TABLE IF NOT EXISTS maintenance_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      log_date TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_name TEXT NOT NULL,
      task TEXT NOT NULL,
      result TEXT,
      recommendation TEXT,
      status TEXT DEFAULT 'Hoàn thành'
    );

    CREATE TABLE IF NOT EXISTS loss_norms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      stage TEXT NOT NULL,
      tank_group TEXT NOT NULL,
      gasoline_rate REAL DEFAULT 0,
      diesel_rate REAL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS inventories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      period TEXT NOT NULL,
      inv_no TEXT NOT NULL,
      inv_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'NHAP',
      members_json TEXT,
      note TEXT
    );

    CREATE TABLE IF NOT EXISTS inventory_lines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      inventory_id INTEGER NOT NULL REFERENCES inventories(id) ON DELETE CASCADE,
      tank_id INTEGER REFERENCES tanks(id),
      dmn_lot_id INTEGER REFERENCES dmn_lots(id),
      item_id INTEGER NOT NULL REFERENCES items(id),
      height_mm REAL DEFAULT 0,
      temp_c REAL DEFAULT 0,
      density_15 REAL DEFAULT 0,
      vcf REAL DEFAULT 1,
      vtt REAL DEFAULT 0,
      actual_qty REAL DEFAULT 0,
      book_qty REAL DEFAULT 0,
      diff_qty REAL DEFAULT 0,
      note TEXT
    );

    CREATE TABLE IF NOT EXISTS closed_periods (
      period TEXT PRIMARY KEY,
      closed_at TEXT DEFAULT (datetime('now', 'localtime')),
      note TEXT
    );

    CREATE TABLE IF NOT EXISTS order_deliveries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      delivery_date TEXT NOT NULL,
      vehicle_plate TEXT,
      driver_name TEXT,
      person_name TEXT,
      person_id_doc TEXT,
      item_id INTEGER NOT NULL REFERENCES items(id),
      tank_id INTEGER REFERENCES tanks(id),
      lot_no TEXT,
      mfg_date TEXT,
      exp_date TEXT,
      spec TEXT,
      location TEXT,
      qty_actual REAL DEFAULT 0,
      temp_c REAL DEFAULT 28,
      density_15 REAL DEFAULT 0.74,
      vcf REAL DEFAULT 0.984,
      qty_15 REAL DEFAULT 0,
      voucher_id INTEGER REFERENCES vouchers(id),
      note TEXT
    );
  `);

  // Safe migrations for existing DB
  const lotCols = db.prepare("PRAGMA table_info('dmn_lots')").all().map((c) => c.name);
  if (!lotCols.includes('is_reserve')) {
    db.exec('ALTER TABLE dmn_lots ADD COLUMN is_reserve INTEGER DEFAULT 0;');
  }
}

module.exports = { getDb, closeDb, initSchema, DB_PATH, DATA_DIR };
