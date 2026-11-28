const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { URL } = require('node:url');
const { getDb, initSchema, DB_PATH, closeDb } = require('./db');
const exportsMod = require('./exports');

const PORT = process.env.PORT || 3456;
const PUBLIC_DIR = path.join(__dirname, 'public');

initSchema();

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (e) {
        reject(new Error('Dữ liệu JSON không hợp lệ'));
      }
    });
    req.on('error', reject);
  });
}

function getSettingsMap(db) {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const map = {};
  for (const r of rows) map[r.key] = r.value;
  return map;
}

function checkPeriodOpen(db, dateStr) {
  const period = String(dateStr || '').slice(0, 7);
  if (!period) return;
  const locked = db.prepare('SELECT period FROM closed_periods WHERE period = ?').get(period);
  if (locked) {
    throw new Error(`Kỳ ${period} đã khóa sổ. Vui lòng mở khóa kỳ có căn cứ trước khi ghi nhận chứng từ.`);
  }
}

function computeNxtForPeriod(db, period) {
  const items = db.prepare('SELECT * FROM items ORDER BY stt, id').all();
  const start = `${period}-01`;
  const end = `${period}-31`;

  const priorRows = db.prepare(`
    SELECT vl.item_id,
      SUM(CASE WHEN v.voucher_type = 'NHAP' THEN vl.qty_15 ELSE 0 END) AS p_in,
      SUM(CASE WHEN v.voucher_type = 'XUAT' THEN vl.qty_15 ELSE 0 END) AS p_out
    FROM voucher_lines vl
    JOIN vouchers v ON v.id = vl.voucher_id
    WHERE v.status = 'DA_GHI_SO' AND v.voucher_date < ?
    GROUP BY vl.item_id
  `).all(start);
  const priorMap = new Map(priorRows.map((r) => [r.item_id, r]));

  const curRows = db.prepare(`
    SELECT vl.item_id,
      SUM(CASE WHEN v.voucher_type = 'NHAP' THEN vl.qty_15 ELSE 0 END) AS c_in,
      SUM(CASE WHEN v.voucher_type = 'XUAT' THEN vl.qty_15 ELSE 0 END) AS c_out
    FROM voucher_lines vl
    JOIN vouchers v ON v.id = vl.voucher_id
    WHERE v.status = 'DA_GHI_SO' AND v.voucher_date >= ? AND v.voucher_date <= ?
    GROUP BY vl.item_id
  `).all(start, end);
  const curMap = new Map(curRows.map((r) => [r.item_id, r]));

  return items.map((it) => {
    const pr = priorMap.get(it.id) || { p_in: 0, p_out: 0 };
    const cu = curMap.get(it.id) || { c_in: 0, c_out: 0 };
    const opening = Number((it.opening_qty + pr.p_in - pr.p_out).toFixed(2));
    const inQty = Number((cu.c_in || 0).toFixed(2));
    const outQty = Number((cu.c_out || 0).toFixed(2));
    const closing = Number((opening + inQty - outQty).toFixed(2));
    return {
      ...it,
      opening_qty: opening,
      in_qty: inQty,
      out_qty: outQty,
      closing_qty: closing,
    };
  });
}

function computeLossReport(db, period) {
  const start = `${period}-01`;
  const end = `${period}-31`;
  const norms = db.prepare('SELECT * FROM loss_norms').all();
  const tanks = db.prepare(`
    SELECT t.*, i.name AS item_name, i.code AS item_code
    FROM tanks t LEFT JOIN items i ON i.id = t.item_id
  `).all();

  const isDiesel = (name) => String(name || '').toLowerCase().includes('diesel');

  // KLCT Bảo quản theo nhóm bể & chế độ
  const storageRows = norms.filter((n) => n.stage.startsWith('BAO_QUAN')).map((n) => {
    const isLong = n.stage === 'BAO_QUAN_DAI_HAN';
    const matchedTanks = tanks.filter((t) => {
      const modeMatch = isLong ? t.mode === 'Dự trữ' : t.mode === 'Thường xuyên';
      return modeMatch && t.loss_category === n.tank_group;
    });
    let gasQty = 0;
    let dieselQty = 0;
    for (const t of matchedTanks) {
      if (isDiesel(t.item_name)) dieselQty += t.current_qty_l15;
      else gasQty += t.current_qty_l15;
    }
    const gasAllowed = Number(((gasQty * n.gasoline_rate) / 100).toFixed(2));
    const dieselAllowed = Number(((dieselQty * n.diesel_rate) / 100).toFixed(2));
    return {
      stage: n.stage,
      label: `${isLong ? 'Bảo quản dài hạn (Dự trữ)' : 'Bảo quản ngắn hạn (Thường xuyên)'} - ${n.tank_group}`,
      gasoline_qty: Number(gasQty.toFixed(2)),
      gasoline_rate: n.gasoline_rate,
      gasoline_allowed: gasAllowed,
      diesel_qty: Number(dieselQty.toFixed(2)),
      diesel_rate: n.diesel_rate,
      diesel_allowed: dieselAllowed,
      total_allowed: Number((gasAllowed + dieselAllowed).toFixed(2)),
      actual_loss: 0,
    };
  });

  // KLCT Nhập & Xuất trong kỳ
  const ioSums = db.prepare(`
    SELECT v.voucher_type, i.name AS item_name, SUM(vl.qty_15) AS total_qty
    FROM voucher_lines vl
    JOIN vouchers v ON v.id = vl.voucher_id
    JOIN items i ON i.id = vl.item_id
    WHERE v.status = 'DA_GHI_SO' AND i.group_type = 'FUEL' AND v.voucher_date >= ? AND v.voucher_date <= ?
    GROUP BY v.voucher_type, i.name
  `).all(start, end);

  const stageRows = ['NHAP', 'XUAT'].map((stg) => {
    const norm = norms.find((n) => n.stage === stg) || { gasoline_rate: 0, diesel_rate: 0 };
    let gasQty = 0;
    let dieselQty = 0;
    for (const r of ioSums.filter((x) => x.voucher_type === stg)) {
      if (isDiesel(r.item_name)) dieselQty += r.total_qty;
      else gasQty += r.total_qty;
    }
    const gasAllowed = Number(((gasQty * norm.gasoline_rate) / 100).toFixed(2));
    const dieselAllowed = Number(((dieselQty * norm.diesel_rate) / 100).toFixed(2));
    return {
      stage: stg,
      label: stg === 'NHAP' ? 'Công đoạn Nhập xăng dầu' : 'Công đoạn Xuất xăng dầu',
      gasoline_qty: Number(gasQty.toFixed(2)),
      gasoline_rate: norm.gasoline_rate,
      gasoline_allowed: gasAllowed,
      diesel_qty: Number(dieselQty.toFixed(2)),
      diesel_rate: norm.diesel_rate,
      diesel_allowed: dieselAllowed,
      total_allowed: Number((gasAllowed + dieselAllowed).toFixed(2)),
      actual_loss: 0,
    };
  });

  // Actual loss from latest inventory of the period if available
  const inv = db.prepare('SELECT * FROM inventories WHERE period = ? ORDER BY id DESC LIMIT 1').get(period);
  let totalActualLoss = 0;
  if (inv) {
    const diffRow = db.prepare(`
      SELECT SUM(CASE WHEN il.diff_qty < 0 THEN -il.diff_qty ELSE 0 END) AS shortage
      FROM inventory_lines il
      JOIN items i ON i.id = il.item_id
      WHERE il.inventory_id = ? AND i.group_type = 'FUEL'
    `).get(inv.id);
    totalActualLoss = Number((diffRow?.shortage || 0).toFixed(2));
  }

  const allRows = [...storageRows, ...stageRows];
  const totalAllowed = Number(allRows.reduce((s, r) => s + r.total_allowed, 0).toFixed(2));
  return {
    period,
    rows: allRows,
    total_allowed: totalAllowed,
    total_actual_loss: totalActualLoss,
    diff: Number((totalAllowed - totalActualLoss).toFixed(2)), // > 0 là Rút (tiết kiệm), < 0 là Quá định mức
  };
}

async function handleApi(req, res, urlObj) {
  const db = getDb();
  const pathname = urlObj.pathname;
  const method = req.method;

  // 1. Dashboard
  if (method === 'GET' && pathname === '/api/dashboard') {
    const settings = getSettingsMap(db);
    const period = settings.current_period || new Date().toISOString().slice(0, 7);
    const start = `${period}-01`;
    const end = `${period}-31`;

    const fuelTotal = db.prepare("SELECT COALESCE(SUM(current_qty),0) AS s FROM items WHERE group_type='FUEL'").get().s;
    const dmnTotal = db.prepare("SELECT COALESCE(SUM(current_qty),0) AS s FROM items WHERE group_type='DMN'").get().s;
    const monthIn = db.prepare("SELECT COALESCE(SUM(vl.qty_15),0) AS s FROM voucher_lines vl JOIN vouchers v ON v.id=vl.voucher_id JOIN items i ON i.id=vl.item_id WHERE v.voucher_type='NHAP' AND i.group_type='FUEL' AND v.voucher_date BETWEEN ? AND ?").get(start, end).s;
    const monthOut = db.prepare("SELECT COALESCE(SUM(vl.qty_15),0) AS s FROM voucher_lines vl JOIN vouchers v ON v.id=vl.voucher_id JOIN items i ON i.id=vl.item_id WHERE v.voucher_type='XUAT' AND i.group_type='FUEL' AND v.voucher_date BETWEEN ? AND ?").get(start, end).s;
    const openOrders = db.prepare("SELECT COUNT(*) AS c FROM orders WHERE status='DANG_THUC_HIEN'").get().c;
    const tanks = db.prepare('SELECT t.*, i.name AS item_name FROM tanks t LEFT JOIN items i ON i.id=t.item_id ORDER BY t.id').all();
    const pumps = db.prepare('SELECT p.*, t.name AS tank_name, i.name AS item_name FROM pumps p LEFT JOIN tanks t ON t.id=p.tank_id LEFT JOIN items i ON i.id=p.item_id ORDER BY p.id').all();
    const recentVouchers = db.prepare('SELECT * FROM vouchers ORDER BY id DESC LIMIT 8').all();
    return json(res, 200, { period, fuelTotal, dmnTotal, monthIn, monthOut, openOrders, tanks, pumps, recentVouchers });
  }

  // 2. Master data
  if (method === 'GET' && pathname === '/api/master') {
    return json(res, 200, {
      items: db.prepare('SELECT * FROM items ORDER BY stt, id').all(),
      tanks: db.prepare('SELECT t.*, i.name AS item_name FROM tanks t LEFT JOIN items i ON i.id=t.item_id ORDER BY t.id').all(),
      pumps: db.prepare('SELECT p.*, t.name AS tank_name, i.name AS item_name FROM pumps p LEFT JOIN tanks t ON t.id=p.tank_id LEFT JOIN items i ON i.id=p.item_id ORDER BY p.id').all(),
      partners: db.prepare('SELECT * FROM partners ORDER BY type, name').all(),
      vehicles: db.prepare('SELECT * FROM vehicles ORDER BY plate_no').all(),
      dmn_lots: db.prepare('SELECT l.*, i.name AS item_name, i.code AS item_code FROM dmn_lots l JOIN items i ON i.id=l.item_id ORDER BY l.id DESC').all(),
      loss_norms: db.prepare('SELECT * FROM loss_norms ORDER BY id').all(),
      settings: getSettingsMap(db),
      closed_periods: db.prepare('SELECT * FROM closed_periods ORDER BY period DESC').all(),
    });
  }

  // Settings & Master CRUD
  if (method === 'POST' && pathname === '/api/settings') {
    const body = await readBody(req);
    const stmt = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
    for (const [k, v] of Object.entries(body)) stmt.run(k, String(v ?? ''));
    return json(res, 200, { ok: true });
  }

  if (method === 'POST' && pathname === '/api/partners') {
    const b = await readBody(req);
    if (!b.name) return json(res, 400, { error: 'Thiếu tên đối tác' });
    const info = db.prepare('INSERT INTO partners (name, type, phone, address, note) VALUES (?, ?, ?, ?, ?)').run(b.name, b.type || 'KHACH', b.phone || '', b.address || '', b.note || '');
    return json(res, 201, { id: Number(info.lastInsertRowid) });
  }

  if (method === 'POST' && pathname === '/api/vehicles') {
    const b = await readBody(req);
    if (!b.plate_no) return json(res, 400, { error: 'Thiếu biển số xe' });
    const info = db.prepare('INSERT INTO vehicles (plate_no, driver_name, cccd, capacity_l, note) VALUES (?, ?, ?, ?, ?)').run(b.plate_no, b.driver_name || '', b.cccd || '', Number(b.capacity_l) || 0, b.note || '');
    return json(res, 201, { id: Number(info.lastInsertRowid) });
  }

  if (method === 'PUT' && pathname.startsWith('/api/tanks/')) {
    const id = Number(pathname.split('/').pop());
    const b = await readBody(req);
    db.prepare('UPDATE tanks SET mode = ?, item_id = ?, safe_capacity_l = ? WHERE id = ?').run(b.mode, b.item_id || null, Number(b.safe_capacity_l) || 25000, id);
    return json(res, 200, { ok: true });
  }

  if (method === 'PUT' && pathname.startsWith('/api/pumps/')) {
    const id = Number(pathname.split('/').pop());
    const b = await readBody(req);
    db.prepare('UPDATE pumps SET tank_id = ?, item_id = ?, meter_reading = ?, status = ?, last_calibrated_at = ? WHERE id = ?').run(b.tank_id || null, b.item_id || null, Number(b.meter_reading) || 0, b.status || 'Hoạt động', b.last_calibrated_at || '', id);
    return json(res, 200, { ok: true });
  }

  if (method === 'PUT' && pathname.startsWith('/api/items/')) {
    const id = Number(pathname.split('/').pop());
    const b = await readBody(req);
    db.prepare('UPDATE items SET price_in = ?, price_out = ?, reserve_required = ? WHERE id = ?').run(Number(b.price_in) || 0, Number(b.price_out) || 0, Number(b.reserve_required) || 0, id);
    return json(res, 200, { ok: true });
  }

  if (method === 'PUT' && pathname.startsWith('/api/dmn-lots/')) {
    const id = Number(pathname.split('/').pop());
    const b = await readBody(req);
    db.prepare('UPDATE dmn_lots SET is_reserve = ?, exp_date = ?, location = ?, spec = ? WHERE id = ?')
      .run(b.is_reserve ? 1 : 0, b.exp_date || '', b.location || '', b.spec || '', id);
    return json(res, 200, { ok: true });
  }

  if (method === 'PUT' && pathname.startsWith('/api/norms/')) {
    const id = Number(pathname.split('/').pop());
    const b = await readBody(req);
    db.prepare('UPDATE loss_norms SET gasoline_rate = ?, diesel_rate = ? WHERE id = ?').run(Number(b.gasoline_rate) || 0, Number(b.diesel_rate) || 0, id);
    return json(res, 200, { ok: true });
  }

  // 3. Orders (Phiếu / Lệnh của trên)
  if (method === 'GET' && pathname === '/api/orders') {
    const orders = db.prepare('SELECT * FROM orders ORDER BY id DESC').all();
    const lines = db.prepare('SELECT oi.*, i.name AS item_name, i.unit FROM order_items oi JOIN items i ON i.id=oi.item_id').all();
    const map = new Map();
    for (const l of lines) {
      if (!map.has(l.order_id)) map.set(l.order_id, []);
      map.get(l.order_id).push(l);
    }
    return json(res, 200, orders.map((o) => ({ ...o, items: map.get(o.id) || [] })));
  }

  if (method === 'POST' && pathname === '/api/orders') {
    const b = await readBody(req);
    if (!b.order_no || !b.order_type || !Array.isArray(b.items) || b.items.length === 0) {
      return json(res, 400, { error: 'Thiếu số lệnh, loại lệnh hoặc danh sách hàng' });
    }
    const partner = b.partner_id ? db.prepare('SELECT name FROM partners WHERE id=?').get(b.partner_id) : null;
    db.exec('BEGIN IMMEDIATE');
    try {
      const info = db.prepare(`
        INSERT INTO orders (order_no, order_type, order_date, valid_until, partner_id, partner_name, issuer, status, note)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'DANG_THUC_HIEN', ?)
      `).run(b.order_no, b.order_type, b.order_date || new Date().toISOString().slice(0, 10), b.valid_until || '', b.partner_id || null, partner?.name || b.partner_name || '', b.issuer || 'Cấp trên', b.note || '');
      const orderId = Number(info.lastInsertRowid);
      const insLine = db.prepare('INSERT INTO order_items (order_id, item_id, planned_qty, fulfilled_qty) VALUES (?, ?, ?, 0)');
      for (const line of b.items) {
        insLine.run(orderId, Number(line.item_id), Number(line.planned_qty) || 0);
      }
      db.exec('COMMIT');
      return json(res, 201, { id: orderId });
    } catch (e) {
      db.exec('ROLLBACK');
      return json(res, 400, { error: e.message });
    }
  }

  // Multi-trip deliveries for an order
  if (method === 'GET' && pathname.match(/^\/api\/orders\/\d+\/deliveries$/)) {
    const orderId = Number(pathname.split('/')[3]);
    const rows = db.prepare(`
      SELECT d.*, i.name AS item_name, i.unit, i.group_type, t.name AS tank_name
      FROM order_deliveries d
      JOIN items i ON i.id = d.item_id
      LEFT JOIN tanks t ON t.id = d.tank_id
      WHERE d.order_id = ?
      ORDER BY d.delivery_date, d.id
    `).all(orderId);
    return json(res, 200, rows);
  }

  if (method === 'POST' && pathname.match(/^\/api\/orders\/\d+\/deliveries$/)) {
    const orderId = Number(pathname.split('/')[3]);
    const b = await readBody(req);
    const item = db.prepare('SELECT * FROM items WHERE id=?').get(b.item_id);
    if (!item) return json(res, 400, { error: 'Thiếu mặt hàng' });
    const qtyActual = Number(b.qty_actual) || 0;
    const vcf = item.group_type === 'FUEL' ? (Number(b.vcf) || 1) : 1;
    const qty15 = Number(b.qty_15) || Number((qtyActual * vcf).toFixed(2));
    if (qty15 <= 0) return json(res, 400, { error: 'Số lượng phải > 0' });

    db.exec('BEGIN IMMEDIATE');
    try {
      const info = db.prepare(`
        INSERT INTO order_deliveries (
          order_id, delivery_date, vehicle_plate, driver_name, person_name, person_id_doc,
          item_id, tank_id, lot_no, mfg_date, exp_date, spec, location,
          qty_actual, temp_c, density_15, vcf, qty_15, note
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        orderId, b.delivery_date || new Date().toISOString().slice(0, 10),
        b.vehicle_plate || '', b.driver_name || '', b.person_name || '', b.person_id_doc || '',
        item.id, b.tank_id || null, b.lot_no || '', b.mfg_date || '', b.exp_date || '', b.spec || 'Phuy / Thùng', b.location || 'Kho DMN',
        qtyActual, Number(b.temp_c) || 28, Number(b.density_15) || 0.74, vcf, qty15, b.note || ''
      );
      if (b.vehicle_plate || b.person_name) {
        const ord = db.prepare('SELECT order_no, partner_name FROM orders WHERE id=?').get(orderId);
        db.prepare(`
          INSERT INTO gate_logs (log_date, person_name, vehicle_plate, cccd, reason, time_in, guard_name, note)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          b.delivery_date || new Date().toISOString().slice(0, 10),
          b.person_name || b.driver_name || '', b.vehicle_plate || '', b.person_id_doc || '',
          `Chuyến nhập theo lệnh ${ord?.order_no || orderId}`, new Date().toTimeString().slice(0, 5), 'Trường', ord?.partner_name || ''
        );
      }
      db.exec('COMMIT');
      return json(res, 201, { id: Number(info.lastInsertRowid) });
    } catch (e) {
      db.exec('ROLLBACK');
      return json(res, 400, { error: e.message });
    }
  }

  if (method === 'POST' && pathname.match(/^\/api\/orders\/\d+\/consolidate$/)) {
    const orderId = Number(pathname.split('/')[3]);
    const b = await readBody(req);
    const ord = db.prepare('SELECT * FROM orders WHERE id=?').get(orderId);
    if (!ord) return json(res, 404, { error: 'Không tìm thấy lệnh' });
    const trips = db.prepare('SELECT * FROM order_deliveries WHERE order_id = ? AND voucher_id IS NULL').all(orderId);
    if (!trips.length) return json(res, 400, { error: 'Không có chuyến nhập nào chưa tổng hợp!' });

    db.exec('BEGIN IMMEDIATE');
    try {
      const vDate = b.voucher_date || new Date().toISOString().slice(0, 10);
      checkPeriodOpen(db, vDate);
      const vNo = b.voucher_no || `PN-${ord.order_no}-${Date.now().toString().slice(-3)}`;
      const plates = [...new Set(trips.map((t) => t.vehicle_plate).filter(Boolean))].join(', ');
      const vInfo = db.prepare(`
        INSERT INTO vouchers (
          voucher_no, voucher_type, voucher_date, order_id, order_no, partner_id, partner_name,
          export_nature, vehicle_plate, person_name, status, note
        ) VALUES (?, 'NHAP', ?, ?, ?, ?, ?, 'Tổng hợp nhiều chuyến nhập theo lệnh', ?, ?, 'DA_GHI_SO', ?)
      `).run(vNo, vDate, ord.id, ord.order_no, ord.partner_id, ord.partner_name, plates, b.person_name || 'Tổng hợp nhiều xe', b.note || `Tổng hợp ${trips.length} chuyến`);
      const voucherId = Number(vInfo.lastInsertRowid);

      // Group trips by item + tank/lot
      for (const tr of trips) {
        const item = db.prepare('SELECT * FROM items WHERE id=?').get(tr.item_id);
        let lotId = null;
        if (item.group_type === 'FUEL') {
          if (!tr.tank_id) throw new Error(`Chuyến ngày ${tr.delivery_date} thiếu bể nhận.`);
          const tank = db.prepare('SELECT * FROM tanks WHERE id=?').get(tr.tank_id);
          if (tank.current_qty_l15 + tr.qty_15 > tank.safe_capacity_l) {
            throw new Error(`${tank.name} vượt dung tích an toàn khi tổng hợp.`);
          }
          db.prepare('UPDATE tanks SET current_qty_l15 = current_qty_l15 + ?, item_id = ? WHERE id = ?').run(tr.qty_15, item.id, tank.id);
          db.prepare('UPDATE items SET current_qty = current_qty + ? WHERE id = ?').run(tr.qty_15, item.id);
          const updatedTank = db.prepare('SELECT current_qty_l15 FROM tanks WHERE id=?').get(tank.id);
          db.prepare(`
            INSERT INTO tank_logs (log_date, measurer, tank_id, item_id, description, temp_c, density_15, vcf, vtt, v15, book_v15, in_survey_l, in_tank_l, voucher_id)
            VALUES (?, 'Trường', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(tr.delivery_date, tank.id, item.id, `Nhập chuyến ${tr.vehicle_plate || ''} (Phiếu ${vNo})`, tr.temp_c, tr.density_15, tr.vcf, tr.qty_actual, updatedTank.current_qty_l15, updatedTank.current_qty_l15, tr.qty_actual, tr.qty_15, voucherId);
        } else {
          const lotInfo = db.prepare(`
            INSERT INTO dmn_lots (card_no, item_id, lot_no, mfg_date, exp_date, import_date, spec, quality, location, opening_qty, current_qty, note)
            VALUES (?, ?, ?, ?, ?, ?, ?, 'Loại 1', ?, ?, ?, ?)
          `).run(`TK-${Date.now().toString().slice(-4)}`, item.id, tr.lot_no || `LO-${tr.id}`, tr.mfg_date || '', tr.exp_date || '', tr.delivery_date, tr.spec || 'Phuy', tr.location || 'Kho DMN', tr.qty_15, tr.qty_15, `Tổng hợp phiếu ${vNo}`);
          lotId = Number(lotInfo.lastInsertRowid);
          db.prepare('UPDATE items SET current_qty = current_qty + ? WHERE id = ?').run(tr.qty_15, item.id);
        }

        const amount = Math.round(tr.qty_15 * item.price_in);
        db.prepare(`
          INSERT INTO voucher_lines (voucher_id, item_id, tank_id, dmn_lot_id, qty_actual, temp_c, density_15, vcf, qty_15, unit_price, amount, note)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(voucherId, item.id, tr.tank_id || null, lotId, tr.qty_actual, tr.temp_c, tr.density_15, tr.vcf, tr.qty_15, item.price_in, amount, `Chuyến ${tr.delivery_date} - ${tr.vehicle_plate || ''}`);

        db.prepare('UPDATE order_items SET fulfilled_qty = fulfilled_qty + ? WHERE order_id = ? AND item_id = ?').run(tr.qty_15, ord.id, item.id);
        db.prepare('UPDATE order_deliveries SET voucher_id = ? WHERE id = ?').run(voucherId, tr.id);
      }

      const rem = db.prepare('SELECT COUNT(*) AS c FROM order_items WHERE order_id = ? AND fulfilled_qty < planned_qty').get(ord.id).c;
      if (rem === 0) db.prepare("UPDATE orders SET status = 'HOAN_THANH' WHERE id = ?").run(ord.id);
      db.exec('COMMIT');
      return json(res, 201, { id: voucherId, voucher_no: vNo, trip_count: trips.length });
    } catch (e) {
      db.exec('ROLLBACK');
      return json(res, 400, { error: e.message });
    }
  }

  // 4. Vouchers (Nhập / Xuất)
  if (method === 'GET' && pathname === '/api/vouchers') {
    const vouchers = db.prepare('SELECT * FROM vouchers ORDER BY voucher_date DESC, id DESC').all();
    const lines = db.prepare(`
      SELECT vl.*, i.name AS item_name, i.code AS item_code, i.unit, i.group_type,
             t.name AS tank_name, p.name AS pump_name, l.lot_no
      FROM voucher_lines vl
      JOIN items i ON i.id = vl.item_id
      LEFT JOIN tanks t ON t.id = vl.tank_id
      LEFT JOIN pumps p ON p.id = vl.pump_id
      LEFT JOIN dmn_lots l ON l.id = vl.dmn_lot_id
    `).all();
    const map = new Map();
    for (const l of lines) {
      if (!map.has(l.voucher_id)) map.set(l.voucher_id, []);
      map.get(l.voucher_id).push(l);
    }
    return json(res, 200, vouchers.map((v) => ({ ...v, lines: map.get(v.id) || [] })));
  }

  if (method === 'POST' && pathname === '/api/vouchers') {
    const b = await readBody(req);
    if (!b.voucher_no || !b.voucher_type || !b.voucher_date || !Array.isArray(b.lines) || b.lines.length === 0) {
      return json(res, 400, { error: 'Vui lòng nhập đủ Số phiếu, Loại phiếu, Ngày và ít nhất 1 dòng hàng.' });
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      checkPeriodOpen(db, b.voucher_date);

      let partnerName = b.partner_name || '';
      if (b.partner_id) {
        const p = db.prepare('SELECT name FROM partners WHERE id=?').get(b.partner_id);
        if (p) partnerName = p.name;
      }

      const vInfo = db.prepare(`
        INSERT INTO vouchers (
          voucher_no, voucher_type, voucher_date, order_id, order_no, partner_id, partner_name,
          export_nature, vehicle_plate, driver_name, person_name, person_id_doc,
          gate_height_in, gate_height_out, status, note
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DA_GHI_SO', ?)
      `).run(
        b.voucher_no, b.voucher_type, b.voucher_date,
        b.order_id || null, b.order_no || '', b.partner_id || null, partnerName,
        b.export_nature || '', b.vehicle_plate || '', b.driver_name || '',
        b.person_name || '', b.person_id_doc || '',
        Number(b.gate_height_in) || 0, Number(b.gate_height_out) || 0,
        b.note || ''
      );
      const voucherId = Number(vInfo.lastInsertRowid);

      for (const l of b.lines) {
        const item = db.prepare('SELECT * FROM items WHERE id=?').get(l.item_id);
        if (!item) throw new Error('Không tìm thấy mặt hàng.');
        const qtyActual = Number(l.qty_actual) || 0;
        const vcf = item.group_type === 'FUEL' ? (Number(l.vcf) || 1) : 1;
        const qty15 = Number(l.qty_15) || (item.group_type === 'FUEL' ? Number((qtyActual * vcf).toFixed(2)) : qtyActual);
        if (qty15 <= 0) throw new Error(`Số lượng mặt hàng ${item.name} phải > 0.`);

        const unitPrice = Number(l.unit_price) || (b.voucher_type === 'NHAP' ? item.price_in : item.price_out);
        const amount = Math.round(qty15 * unitPrice);
        let lotId = l.dmn_lot_id ? Number(l.dmn_lot_id) : null;

        if (item.group_type === 'FUEL') {
          if (!l.tank_id) throw new Error(`Vui lòng chọn bể chứa cho ${item.name}.`);
          const tank = db.prepare('SELECT * FROM tanks WHERE id=?').get(l.tank_id);
          if (!tank) throw new Error('Không tìm thấy bể chứa.');

          if (b.voucher_type === 'NHAP') {
            if (tank.current_qty_l15 + qty15 > tank.safe_capacity_l) {
              throw new Error(`${tank.name} vượt dung tích an toàn (${tank.safe_capacity_l.toLocaleString('vi-VN')} L).`);
            }
            db.prepare('UPDATE tanks SET current_qty_l15 = current_qty_l15 + ?, item_id = ? WHERE id = ?').run(qty15, item.id, tank.id);
            db.prepare('UPDATE items SET current_qty = current_qty + ? WHERE id = ?').run(qty15, item.id);
          } else {
            if (tank.mode === 'Dự trữ') {
              throw new Error(`${tank.name} đang ở chế độ DỰ TRỮ, không được phép xuất trực tiếp!`);
            }
            if (item.current_qty - qty15 < item.reserve_required) {
              const allowed = Math.max(0, item.current_qty - item.reserve_required);
              throw new Error(`${item.name} chỉ được phép xuất tối đa ${allowed.toLocaleString('vi-VN')} ${item.unit} (lượng dự trữ bắt buộc: ${item.reserve_required.toLocaleString('vi-VN')} ${item.unit}).`);
            }
            if (tank.current_qty_l15 < qty15) {
              throw new Error(`${tank.name} không đủ tồn (hiện có ${tank.current_qty_l15.toLocaleString('vi-VN')} L).`);
            }
            if (l.pump_id) {
              const pump = db.prepare('SELECT * FROM pumps WHERE id=?').get(l.pump_id);
              const mStart = Number(l.pump_meter_start ?? pump.meter_reading);
              const mEnd = Number(l.pump_meter_end ?? (mStart + qtyActual));
              if (mEnd < mStart) throw new Error(`Chỉ số công tơ cuối (${mEnd}) nhỏ hơn công tơ đầu (${mStart}) tại ${pump.name}.`);
              db.prepare('UPDATE pumps SET meter_reading = ? WHERE id = ?').run(mEnd, pump.id);
            }
            db.prepare('UPDATE tanks SET current_qty_l15 = current_qty_l15 - ? WHERE id = ?').run(qty15, tank.id);
            db.prepare('UPDATE items SET current_qty = current_qty - ? WHERE id = ?').run(qty15, item.id);
          }

          const updatedTank = db.prepare('SELECT current_qty_l15 FROM tanks WHERE id=?').get(tank.id);
          db.prepare(`
            INSERT INTO tank_logs (
              log_date, measurer, tank_id, item_id, description,
              temp_c, density_15, vcf, vtt, v15, book_v15,
              in_survey_l, in_tank_l, out_meter_l, out_voucher_l, voucher_id
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            b.voucher_date, 'Trường', tank.id, item.id,
            `${b.voucher_type === 'NHAP' ? 'Nhập' : 'Xuất'} theo phiếu ${b.voucher_no} (${partnerName})`,
            Number(l.temp_c) || 28, Number(l.density_15) || 0.74, vcf,
            qtyActual, updatedTank.current_qty_l15, updatedTank.current_qty_l15,
            b.voucher_type === 'NHAP' ? qtyActual : 0, b.voucher_type === 'NHAP' ? qty15 : 0,
            b.voucher_type === 'XUAT' && l.pump_id ? qtyActual : 0, b.voucher_type === 'XUAT' ? qty15 : 0,
            voucherId
          );
        } else {
          // DMN
          if (b.voucher_type === 'NHAP') {
            if (!l.lot_no) throw new Error(`Vui lòng nhập Số lô cho ${item.name}.`);
            const lotInfo = db.prepare(`
              INSERT INTO dmn_lots (card_no, item_id, lot_no, mfg_date, exp_date, import_date, spec, quality, location, opening_qty, current_qty, note)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `).run(
              l.card_no || `TK-${Date.now().toString().slice(-4)}`,
              item.id, l.lot_no, l.mfg_date || '', l.exp_date || '', b.voucher_date,
              l.spec || 'Phuy / Thùng', l.quality || 'Loại 1', l.location || 'Kho DMN',
              qty15, qty15, `Nhập phiếu ${b.voucher_no}`
            );
            lotId = Number(lotInfo.lastInsertRowid);
            db.prepare('UPDATE items SET current_qty = current_qty + ? WHERE id = ?').run(qty15, item.id);
          } else {
            if (!lotId) throw new Error(`Vui lòng chọn Lô xuất cho ${item.name}.`);
            const lot = db.prepare('SELECT * FROM dmn_lots WHERE id=?').get(lotId);
            if (!lot) throw new Error('Không tìm thấy lô DMN.');
            if (lot.is_reserve) {
              throw new Error(`Lô ${lot.lot_no} là hàng DỰ TRỮ, không được phép xuất trực tiếp!`);
            }
            if (item.current_qty - qty15 < item.reserve_required) {
              const allowed = Math.max(0, item.current_qty - item.reserve_required);
              throw new Error(`${item.name} chỉ được xuất tối đa ${allowed.toLocaleString('vi-VN')} Kg (cần giữ dự trữ ${item.reserve_required.toLocaleString('vi-VN')} Kg).`);
            }
            if (lot.current_qty < qty15) {
              throw new Error(`Lô ${lot.lot_no} không đủ tồn (còn ${lot.current_qty} Kg).`);
            }
            db.prepare('UPDATE dmn_lots SET current_qty = current_qty - ? WHERE id = ?').run(qty15, lotId);
            db.prepare('UPDATE items SET current_qty = current_qty - ? WHERE id = ?').run(qty15, item.id);
          }
        }

        db.prepare(`
          INSERT INTO voucher_lines (
            voucher_id, item_id, tank_id, pump_id, dmn_lot_id,
            qty_actual, temp_c, density_15, vcf, qty_15,
            pump_meter_start, pump_meter_end, unit_price, amount, quality, note
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          voucherId, item.id, l.tank_id || null, l.pump_id || null, lotId,
          qtyActual, Number(l.temp_c) || 0, Number(l.density_15) || 0, vcf, qty15,
          Number(l.pump_meter_start) || 0, Number(l.pump_meter_end) || 0,
          unitPrice, amount, l.quality || 'Loại 1', l.note || ''
        );

        if (b.order_id) {
          db.prepare('UPDATE order_items SET fulfilled_qty = fulfilled_qty + ? WHERE order_id = ? AND item_id = ?').run(qty15, b.order_id, item.id);
        }
      }

      if (b.order_id) {
        const rem = db.prepare('SELECT COUNT(*) AS c FROM order_items WHERE order_id = ? AND fulfilled_qty < planned_qty').get(b.order_id).c;
        if (rem === 0) db.prepare("UPDATE orders SET status = 'HOAN_THANH' WHERE id = ?").run(b.order_id);
      }

      if (b.vehicle_plate || b.person_name) {
        db.prepare(`
          INSERT INTO gate_logs (log_date, person_name, vehicle_plate, cccd, reason, time_in, time_out, guard_name, voucher_id, note)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          b.voucher_date, b.person_name || b.driver_name || '', b.vehicle_plate || '',
          b.person_id_doc || '', `${b.voucher_type === 'NHAP' ? 'Nhập' : 'Xuất'} hàng (${b.voucher_no})`,
          b.time_in || '', b.time_out || '', 'Trường', voucherId, partnerName
        );
      }

      db.exec('COMMIT');
      return json(res, 201, { id: voucherId });
    } catch (e) {
      db.exec('ROLLBACK');
      return json(res, 400, { error: e.message });
    }
  }

  // 5. Tank logs & Transfer
  if (method === 'GET' && pathname === '/api/tank-logs') {
    const rows = db.prepare(`
      SELECT tl.*, t.name AS tank_name, i.name AS item_name
      FROM tank_logs tl
      JOIN tanks t ON t.id = tl.tank_id
      LEFT JOIN items i ON i.id = tl.item_id
      ORDER BY tl.log_date DESC, tl.id DESC
    `).all();
    return json(res, 200, rows);
  }

  if (method === 'POST' && pathname === '/api/tank-logs') {
    const b = await readBody(req);
    const tank = db.prepare('SELECT * FROM tanks WHERE id=?').get(b.tank_id);
    if (!tank) return json(res, 404, { error: 'Không tìm thấy bể' });
    const vtt = Number(b.vtt) || 0;
    const vcf = Number(b.vcf) || 1;
    const v15 = Number(b.v15) || Number((vtt * vcf).toFixed(2));
    db.prepare(`
      INSERT INTO tank_logs (
        log_date, measurer, tank_id, item_id, description,
        height_total_mm, height_water_mm, temp_c, density_15, vcf, vtt, v15, book_v15, note
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      b.log_date || new Date().toISOString().slice(0, 10), b.measurer || 'Trường',
      tank.id, tank.item_id, b.description || 'Đo kiểm tra bể định kỳ',
      Number(b.height_total_mm) || 0, Number(b.height_water_mm) || 0,
      Number(b.temp_c) || 28, Number(b.density_15) || 0.74, vcf, vtt, v15, tank.current_qty_l15, b.note || ''
    );
    db.prepare('UPDATE tanks SET last_height_mm=?, last_temp=?, last_density=?, last_vcf=?, last_vtt=? WHERE id=?')
      .run(Number(b.height_total_mm) || 0, Number(b.temp_c) || 28, Number(b.density_15) || 0.74, vcf, vtt, tank.id);
    return json(res, 201, { ok: true, v15, diff: Number((v15 - tank.current_qty_l15).toFixed(2)) });
  }

  if (method === 'POST' && pathname === '/api/tank-transfer') {
    const b = await readBody(req);
    const qty = Number(b.qty_l15) || 0;
    if (!b.from_tank_id || !b.to_tank_id || b.from_tank_id === b.to_tank_id || qty <= 0) {
      return json(res, 400, { error: 'Thông tin chuyển bể không hợp lệ' });
    }
    db.exec('BEGIN IMMEDIATE');
    try {
      const fromT = db.prepare('SELECT * FROM tanks WHERE id=?').get(b.from_tank_id);
      const toT = db.prepare('SELECT * FROM tanks WHERE id=?').get(b.to_tank_id);
      if (fromT.current_qty_l15 < qty) throw new Error(`${fromT.name} không đủ lượng tồn để chuyển.`);
      if (toT.current_qty_l15 + qty > toT.safe_capacity_l) throw new Error(`${toT.name} vượt dung tích an toàn.`);
      db.prepare('UPDATE tanks SET current_qty_l15 = current_qty_l15 - ? WHERE id = ?').run(qty, fromT.id);
      db.prepare('UPDATE tanks SET current_qty_l15 = current_qty_l15 + ?, item_id = COALESCE(item_id, ?) WHERE id = ?').run(qty, fromT.item_id, toT.id);
      const today = b.log_date || new Date().toISOString().slice(0, 10);
      db.prepare('INSERT INTO tank_logs (log_date, measurer, tank_id, item_id, description, out_tank_l, book_v15) VALUES (?, ?, ?, ?, ?, ?, ?)').run(today, 'Trường', fromT.id, fromT.item_id, `Chuyển sang ${toT.name}`, qty, fromT.current_qty_l15 - qty);
      db.prepare('INSERT INTO tank_logs (log_date, measurer, tank_id, item_id, description, in_tank_l, book_v15) VALUES (?, ?, ?, ?, ?, ?, ?)').run(today, 'Trường', toT.id, fromT.item_id, `Nhận chuyển từ ${fromT.name}`, qty, toT.current_qty_l15 + qty);
      db.exec('COMMIT');
      return json(res, 200, { ok: true });
    } catch (e) {
      db.exec('ROLLBACK');
      return json(res, 400, { error: e.message });
    }
  }

  // 6. Gate logs & Maintenance logs & DMN lots
  if (method === 'GET' && pathname === '/api/gate-logs') {
    return json(res, 200, db.prepare('SELECT * FROM gate_logs ORDER BY log_date DESC, id DESC').all());
  }
  if (method === 'POST' && pathname === '/api/gate-logs') {
    const b = await readBody(req);
    const info = db.prepare('INSERT INTO gate_logs (log_date, person_name, vehicle_plate, cccd, reason, time_in, time_out, guard_name, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(b.log_date || new Date().toISOString().slice(0, 10), b.person_name || '', b.vehicle_plate || '', b.cccd || '', b.reason || '', b.time_in || '', b.time_out || '', b.guard_name || 'Trường', b.note || '');
    return json(res, 201, { id: Number(info.lastInsertRowid) });
  }
  if (method === 'PUT' && pathname.startsWith('/api/gate-logs/')) {
    const id = Number(pathname.split('/').pop());
    const b = await readBody(req);
    db.prepare('UPDATE gate_logs SET time_out = ?, note = COALESCE(?, note) WHERE id = ?').run(b.time_out || '', b.note || null, id);
    return json(res, 200, { ok: true });
  }

  if (method === 'GET' && pathname === '/api/maintenance-logs') {
    return json(res, 200, db.prepare('SELECT * FROM maintenance_logs ORDER BY log_date DESC, id DESC').all());
  }
  if (method === 'POST' && pathname === '/api/maintenance-logs') {
    const b = await readBody(req);
    const info = db.prepare('INSERT INTO maintenance_logs (log_date, target_type, target_name, task, result, recommendation, status) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(b.log_date || new Date().toISOString().slice(0, 10), b.target_type || 'BE', b.target_name || '', b.task || '', b.result || '', b.recommendation || '', b.status || 'Hoàn thành');
    return json(res, 201, { id: Number(info.lastInsertRowid) });
  }

  // 7. Inventories & Period closing
  if (method === 'GET' && pathname === '/api/inventories') {
    const invs = db.prepare('SELECT * FROM inventories ORDER BY id DESC').all();
    const lines = db.prepare(`
      SELECT il.*, t.name AS tank_name, l.lot_no, i.name AS item_name, i.unit
      FROM inventory_lines il
      JOIN items i ON i.id = il.item_id
      LEFT JOIN tanks t ON t.id = il.tank_id
      LEFT JOIN dmn_lots l ON l.id = il.dmn_lot_id
    `).all();
    const map = new Map();
    for (const l of lines) {
      if (!map.has(l.inventory_id)) map.set(l.inventory_id, []);
      map.get(l.inventory_id).push(l);
    }
    return json(res, 200, invs.map((inv) => ({ ...inv, lines: map.get(inv.id) || [] })));
  }

  if (method === 'POST' && pathname === '/api/inventories') {
    const b = await readBody(req);
    if (!b.period || !b.inv_no || !Array.isArray(b.lines)) {
      return json(res, 400, { error: 'Thiếu kỳ kiểm kê, số biên bản hoặc chi tiết kiểm kê' });
    }
    db.exec('BEGIN IMMEDIATE');
    try {
      const info = db.prepare('INSERT INTO inventories (period, inv_no, inv_date, status, members_json, note) VALUES (?, ?, ?, ?, ?, ?)')
        .run(b.period, b.inv_no, b.inv_date || new Date().toISOString().slice(0, 10), 'NHAP', JSON.stringify(b.members || []), b.note || '');
      const invId = Number(info.lastInsertRowid);
      const ins = db.prepare(`
        INSERT INTO inventory_lines (inventory_id, tank_id, dmn_lot_id, item_id, height_mm, temp_c, density_15, vcf, vtt, actual_qty, book_qty, diff_qty, note)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const l of b.lines) {
        const actual = Number(l.actual_qty) || 0;
        const book = Number(l.book_qty) || 0;
        ins.run(invId, l.tank_id || null, l.dmn_lot_id || null, l.item_id, Number(l.height_mm) || 0, Number(l.temp_c) || 0, Number(l.density_15) || 0, Number(l.vcf) || 1, Number(l.vtt) || 0, actual, book, Number((actual - book).toFixed(2)), l.note || '');
      }
      db.exec('COMMIT');
      return json(res, 201, { id: invId });
    } catch (e) {
      db.exec('ROLLBACK');
      return json(res, 400, { error: e.message });
    }
  }

  if (method === 'POST' && pathname.match(/^\/api\/inventories\/\d+\/close$/)) {
    const id = Number(pathname.split('/')[3]);
    const b = await readBody(req);
    db.exec('BEGIN IMMEDIATE');
    try {
      const inv = db.prepare('SELECT * FROM inventories WHERE id=?').get(id);
      if (!inv) throw new Error('Không tìm thấy biên bản kiểm kê');
      if (b.apply_adjustment) {
        if (!b.reason) throw new Error('Phải ghi rõ căn cứ/lý do khi điều chỉnh tồn sổ theo kiểm kê.');
        const lines = db.prepare('SELECT * FROM inventory_lines WHERE inventory_id=?').all(id);
        for (const l of lines) {
          if (l.tank_id) {
            db.prepare('UPDATE tanks SET current_qty_l15 = ? WHERE id = ?').run(l.actual_qty, l.tank_id);
          } else if (l.dmn_lot_id) {
            db.prepare('UPDATE dmn_lots SET current_qty = ? WHERE id = ?').run(l.actual_qty, l.dmn_lot_id);
          }
        }
        // Recalculate items.current_qty from tanks (FUEL) and dmn_lots (DMN)
        db.exec(`
          UPDATE items SET current_qty = COALESCE((SELECT SUM(current_qty_l15) FROM tanks WHERE tanks.item_id = items.id), 0) WHERE group_type = 'FUEL';
          UPDATE items SET current_qty = COALESCE((SELECT SUM(current_qty) FROM dmn_lots WHERE dmn_lots.item_id = items.id), 0) WHERE group_type = 'DMN';
        `);
      }
      db.prepare("UPDATE inventories SET status = 'DA_CHOT', note = COALESCE(?, note) WHERE id = ?").run(b.reason || null, id);
      db.prepare('INSERT OR REPLACE INTO closed_periods (period, note) VALUES (?, ?)').run(inv.period, b.reason || `Khóa sổ theo BB ${inv.inv_no}`);
      db.exec('COMMIT');
      return json(res, 200, { ok: true });
    } catch (e) {
      db.exec('ROLLBACK');
      return json(res, 400, { error: e.message });
    }
  }

  if (method === 'POST' && pathname === '/api/periods/reopen') {
    const b = await readBody(req);
    if (!b.period || !b.reason) return json(res, 400, { error: 'Cần nêu rõ kỳ và căn cứ mở lại sổ' });
    db.prepare('DELETE FROM closed_periods WHERE period = ?').run(b.period);
    return json(res, 200, { ok: true });
  }

  // 8. Reports (NXT, Loss, Partners, Giao-Nhan, Du-Tru)
  if (method === 'GET' && pathname === '/api/reports/giao-nhan') {
    const rows = db.prepare(`
      SELECT v.id, v.voucher_date, v.voucher_type, v.voucher_no, v.partner_name, v.person_name,
             v.vehicle_plate, v.driver_name, i.name AS item_name, i.unit, vl.qty_actual, vl.qty_15, vl.note
      FROM voucher_lines vl JOIN vouchers v ON v.id=vl.voucher_id JOIN items i ON i.id=vl.item_id
      ORDER BY v.voucher_date DESC, v.id DESC
    `).all();
    return json(res, 200, rows);
  }

  if (method === 'GET' && pathname === '/api/reports/du-tru') {
    const rows = db.prepare(`
      SELECT i.id, i.code, i.name, i.unit, i.group_type, i.reserve_required, i.current_qty,
             COALESCE((SELECT SUM(t.current_qty_l15) FROM tanks t WHERE t.item_id = i.id AND t.mode = 'Dự trữ'), 0) AS tank_reserve_qty,
             COALESCE((SELECT SUM(l.current_qty) FROM dmn_lots l WHERE l.item_id = i.id AND l.is_reserve = 1), 0) AS dmn_reserve_qty
      FROM items i
      WHERE i.reserve_required > 0 OR i.group_type = 'FUEL'
         OR EXISTS (SELECT 1 FROM dmn_lots l WHERE l.item_id = i.id AND l.is_reserve = 1)
      ORDER BY i.stt, i.id
    `).all().map((r) => {
      const reserveHeld = r.group_type === 'FUEL' ? Math.max(r.reserve_required, r.tank_reserve_qty) : Math.max(r.reserve_required, r.dmn_reserve_qty);
      return {
        ...r,
        reserve_held: reserveHeld,
        allowed_export: Math.max(0, Number((r.current_qty - reserveHeld).toFixed(2))),
      };
    });
    return json(res, 200, rows);
  }

  if (method === 'GET' && pathname === '/api/reports/nxt') {
    const period = urlObj.searchParams.get('period') || '2026-01';
    return json(res, 200, { period, rows: computeNxtForPeriod(db, period) });
  }

  if (method === 'GET' && pathname === '/api/reports/loss') {
    const period = urlObj.searchParams.get('period') || '2026-01';
    return json(res, 200, computeLossReport(db, period));
  }

  if (method === 'GET' && pathname === '/api/reports/partners') {
    const from = urlObj.searchParams.get('from') || '2000-01-01';
    const to = urlObj.searchParams.get('to') || '2099-12-31';
    const partnerId = urlObj.searchParams.get('partner_id');
    const vType = urlObj.searchParams.get('type');

    let where = 'v.status = \'DA_GHI_SO\' AND v.voucher_date >= ? AND v.voucher_date <= ?';
    const params = [from, to];
    if (partnerId) {
      where += ' AND v.partner_id = ?';
      params.push(Number(partnerId));
    }
    if (vType) {
      where += ' AND v.voucher_type = ?';
      params.push(vType);
    }

    const summary = db.prepare(`
      SELECT v.partner_id, v.partner_name, v.voucher_type, i.id AS item_id, i.name AS item_name, i.unit,
             SUM(vl.qty_15) AS total_qty, SUM(vl.amount) AS total_amount, COUNT(DISTINCT v.id) AS voucher_count
      FROM voucher_lines vl
      JOIN vouchers v ON v.id = vl.voucher_id
      JOIN items i ON i.id = vl.item_id
      WHERE ${where}
      GROUP BY v.partner_id, v.partner_name, v.voucher_type, i.id, i.name, i.unit
      ORDER BY v.partner_name, v.voucher_type, i.name
    `).all(...params);

    const details = db.prepare(`
      SELECT v.id, v.voucher_no, v.voucher_date, v.voucher_type, v.partner_name, v.vehicle_plate,
             i.name AS item_name, i.unit, vl.qty_actual, vl.qty_15, vl.amount
      FROM voucher_lines vl
      JOIN vouchers v ON v.id = vl.voucher_id
      JOIN items i ON i.id = vl.item_id
      WHERE ${where}
      ORDER BY v.voucher_date DESC, v.id DESC
    `).all(...params);

    return json(res, 200, { summary, details });
  }

  // 9. Excel Exports & DB Backup
  if (method === 'GET' && pathname.startsWith('/api/export/')) {
    const kind = pathname.replace('/api/export/', '');
    let buf;
    let filename = `${kind}.xlsx`;

    if (kind === 'nxt') {
      const period = urlObj.searchParams.get('period') || '2026-01';
      buf = await exportsMod.exportNxtExcel(period, computeNxtForPeriod(db, period));
      filename = `So_NXT_${period}.xlsx`;
    } else if (kind === 'giao-nhan') {
      const rows = db.prepare(`
        SELECT v.voucher_date, v.voucher_type, v.voucher_no, v.partner_name, v.person_name,
               v.vehicle_plate, v.driver_name, i.name AS item_name, i.unit, vl.qty_actual, vl.qty_15, vl.note
        FROM voucher_lines vl JOIN vouchers v ON v.id=vl.voucher_id JOIN items i ON i.id=vl.item_id
        ORDER BY v.voucher_date DESC, v.id DESC
      `).all();
      buf = await exportsMod.exportGiaoNhanExcel(rows);
      filename = 'So_Giao_Nhan.xlsx';
    } else if (kind === 'be-chua') {
      const rows = db.prepare('SELECT tl.*, t.name AS tank_name, i.name AS item_name FROM tank_logs tl JOIN tanks t ON t.id=tl.tank_id LEFT JOIN items i ON i.id=tl.item_id ORDER BY tl.log_date DESC, tl.id DESC').all();
      buf = await exportsMod.exportTankLogsExcel(rows);
      filename = 'So_Theo_Doi_Be_Chua.xlsx';
    } else if (kind === 'the-kho') {
      const rows = db.prepare('SELECT l.*, i.name AS item_name FROM dmn_lots l JOIN items i ON i.id=l.item_id ORDER BY l.id DESC').all();
      buf = await exportsMod.exportDmnLotsExcel(rows);
      filename = 'The_Kho_DMN.xlsx';
    } else if (kind === 'dang-ky-pt') {
      const rows = db.prepare('SELECT * FROM gate_logs ORDER BY log_date DESC, id DESC').all();
      buf = await exportsMod.exportGateLogsExcel(rows);
      filename = 'So_Dang_Ky_Xe_Ra_Vao.xlsx';
    } else if (kind === 'du-tru') {
      const rows = db.prepare("SELECT i.name, i.unit, i.reserve_required, i.current_qty FROM items i WHERE i.reserve_required > 0 OR i.group_type = 'FUEL' ORDER BY i.stt, i.id").all();
      buf = await exportsMod.exportDuTruExcel(rows);
      filename = 'So_Du_Tru.xlsx';
    } else if (kind === 'bao-cao-doi-tac') {
      const from = urlObj.searchParams.get('from') || '2000-01-01';
      const to = urlObj.searchParams.get('to') || '2099-12-31';
      const partnerId = urlObj.searchParams.get('partner_id');
      const vType = urlObj.searchParams.get('type');
      let where = 'v.status = \'DA_GHI_SO\' AND v.voucher_date >= ? AND v.voucher_date <= ?';
      const params = [from, to];
      if (partnerId) { where += ' AND v.partner_id = ?'; params.push(Number(partnerId)); }
      if (vType) { where += ' AND v.voucher_type = ?'; params.push(vType); }
      const rows = db.prepare(`
        SELECT v.partner_name, v.voucher_type, i.name AS item_name, i.unit, SUM(vl.qty_15) AS total_qty
        FROM voucher_lines vl JOIN vouchers v ON v.id=vl.voucher_id JOIN items i ON i.id=vl.item_id
        WHERE ${where} GROUP BY v.partner_name, v.voucher_type, i.name, i.unit
      `).all(...params);
      buf = await exportsMod.exportPartnerReportExcel(rows, `BÁO CÁO NHẬP XUẤT THEO ĐỐI TÁC (${from} - ${to})`);
      filename = 'Bao_Cao_Doi_Tac.xlsx';
    } else if (kind === 'hao-hut') {
      const period = urlObj.searchParams.get('period') || '2026-01';
      buf = await exportsMod.exportLossReportExcel(computeLossReport(db, period));
      filename = `Bao_Cao_Hao_Hut_${period}.xlsx`;
    } else if (kind.startsWith('phieu/')) {
      const id = Number(kind.split('/')[1]);
      const v = db.prepare('SELECT * FROM vouchers WHERE id=?').get(id);
      if (!v) return json(res, 404, { error: 'Không tìm thấy phiếu' });
      const lines = db.prepare('SELECT vl.*, i.code AS item_code, i.name AS item_name, i.unit FROM voucher_lines vl JOIN items i ON i.id=vl.item_id WHERE vl.voucher_id=?').all(id);
      buf = await exportsMod.exportVoucherExcel(v, lines, getSettingsMap(db));
      filename = `Phieu_${v.voucher_no}.xlsx`;
    } else if (kind.startsWith('kiem-ke/')) {
      const id = Number(kind.split('/')[1]);
      const inv = db.prepare('SELECT * FROM inventories WHERE id=?').get(id);
      if (!inv) return json(res, 404, { error: 'Không tìm thấy biên bản kiểm kê' });
      const lines = db.prepare('SELECT il.*, t.name AS tank_name, l.lot_no, i.name AS item_name, i.unit FROM inventory_lines il JOIN items i ON i.id=il.item_id LEFT JOIN tanks t ON t.id=il.tank_id LEFT JOIN dmn_lots l ON l.id=il.dmn_lot_id WHERE il.inventory_id=?').all(id);
      buf = await exportsMod.exportInventoryExcel(inv, lines);
      filename = `Bien_Ban_Kiem_Ke_${inv.period}.xlsx`;
    } else {
      return json(res, 404, { error: 'Loại xuất không hỗ trợ' });
    }

    res.writeHead(200, {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${encodeURIComponent(filename)}"`,
    });
    return res.end(buf);
  }

  if (method === 'GET' && pathname === '/api/backup') {
    const data = fs.readFileSync(DB_PATH);
    res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename="kho_xang_dau_backup_${new Date().toISOString().slice(0, 10)}.db"`,
    });
    return res.end(data);
  }

  if (method === 'POST' && pathname === '/api/restore') {
    const b = await readBody(req);
    if (!b.base64) return json(res, 400, { error: 'Thiếu dữ liệu sao lưu' });
    const buf = Buffer.from(b.base64, 'base64');
    if (buf.slice(0, 15).toString('utf8') !== 'SQLite format 3') {
      return json(res, 400, { error: 'File không đúng định dạng SQLite (.db)' });
    }
    closeDb();
    fs.writeFileSync(DB_PATH, buf);
    getDb();
    return json(res, 200, { ok: true });
  }

  return json(res, 404, { error: 'API không tồn tại' });
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

const server = http.createServer(async (req, res) => {
  try {
    const urlObj = new URL(req.url, `http://localhost:${PORT}`);
    if (urlObj.pathname.startsWith('/api/')) {
      return await handleApi(req, res, urlObj);
    }

    let reqPath = urlObj.pathname === '/' ? '/index.html' : urlObj.pathname;
    const filePath = path.normalize(path.join(PUBLIC_DIR, reqPath));
    if (!filePath.startsWith(PUBLIC_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      res.writeHead(404);
      return res.end('Not found');
    }
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
  } catch (err) {
    console.error(err);
    json(res, 500, { error: err.message || 'Lỗi máy chủ' });
  }
});

server.listen(PORT, () => {
  console.log(`Kho Xăng dầu & DMN đang chạy tại http://localhost:${PORT}`);
});
