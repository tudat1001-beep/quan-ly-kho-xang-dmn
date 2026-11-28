const path = require('node:path');
const ExcelJS = require('exceljs');
const { getDb, initSchema, closeDb } = require('./db');

function cellVal(cell) {
  if (!cell || cell.value === null || cell.value === undefined) return null;
  const v = cell.value;
  if (typeof v === 'object') {
    if (v.result !== undefined) return v.result;
    if (v.richText) return v.richText.map((r) => r.text).join('');
    if (v.text) return v.text;
  }
  return v;
}

function normalizeName(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

async function seed() {
  initSchema();
  const db = getDb();

  const existingItems = db.prepare('SELECT COUNT(*) AS c FROM items').get().c;
  if (existingItems > 0) {
    console.log(`Database đã có ${existingItems} mặt hàng. Bỏ qua seed mặc định.`);
    return;
  }

  const dmPath = path.join(__dirname, '..', 'DM-Hang_Be.xlsx');
  const ssPath = path.join(__dirname, '..', 'Sổ Sách 2026 làm mới.xlsx');

  const wbDm = new ExcelJS.Workbook();
  await wbDm.xlsx.readFile(dmPath);

  const wsHang = wbDm.getWorksheet('DM_Hang');
  const insertItem = db.prepare(`
    INSERT INTO items (stt, code, name, group_type, unit, price_in, price_out, opening_qty, current_qty)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const codeCounts = new Map();
  const itemByCode = new Map();
  const itemList = [];

  for (let r = 7; r <= wsHang.rowCount; r++) {
    const row = wsHang.getRow(r);
    const stt = Number(cellVal(row.getCell(1))) || null;
    const rawCode = String(cellVal(row.getCell(2)) || '').trim();
    const name = String(cellVal(row.getCell(3)) || '').trim();
    const unit = String(cellVal(row.getCell(4)) || '').trim() || 'Kg';
    const priceOut = Number(cellVal(row.getCell(5))) || 0;
    const priceIn = Number(cellVal(row.getCell(6))) || priceOut;
    if (!rawCode || !name) continue;

    const cnt = (codeCounts.get(rawCode) || 0) + 1;
    codeCounts.set(rawCode, cnt);
    const code = cnt > 1 ? `${rawCode}#${cnt}` : rawCode;
    const groupType = unit.toLowerCase().includes('lít') ? 'FUEL' : 'DMN';

    const info = insertItem.run(stt, code, name, groupType, unit, priceIn, priceOut, 0, 0);
    const item = { id: Number(info.lastInsertRowid), code, rawCode, name, groupType, unit };
    if (!itemByCode.has(rawCode)) itemByCode.set(rawCode, item);
    itemList.push(item);
  }
  console.log(`Đã import ${itemList.length} mặt hàng từ DM_Hang.`);

  // Import opening balances from NXT sheet
  const wbSs = new ExcelJS.Workbook();
  await wbSs.xlsx.readFile(ssPath);
  const wsNxt = wbSs.getWorksheet('NXT');
  if (wsNxt) {
    const rHeader = wsNxt.getRow(3);
    const rOpen = wsNxt.getRow(5);
    const updateOpen = db.prepare('UPDATE items SET opening_qty = ?, current_qty = ? WHERE id = ?');
    const insertLot = db.prepare(`
      INSERT INTO dmn_lots (card_no, item_id, lot_no, mfg_date, import_date, spec, quality, location, opening_qty, current_qty, note)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const aliasMap = {
      xangron95: 'xangron95iii',
      xange5ron92: 'xange5ron92ii',
      xang83: 'xangron83',
      diezel005: 'diesel005sii',
      sae40: 'milpc01sae4015w40',
      quazt20w50: 'quartvnm20w50',
      rimula: 'rimular4x15w40',
      quazt9000: 'quart9000enrgyow30',
      gl480w90: 'nanogl480w90pc02',
      gl485w140: 'nanogl485w140pc03',
      gearlube90: 'gearlube90ep5pc02',
      transmission90: 'transmission90epgl4',
      transmission140: 'transmission140epgl4',
      no2: 'greaseno2',
      no3: 'greaseno3',
      aerosell: 'aeroshellfrease22',
      fluidot4: 'fluiddot4',
    };

    let lotCounter = 1;
    for (let c = 4; c <= 95; c += 3) {
      const colName = String(cellVal(rHeader.getCell(c)) || '').trim();
      const qty = Number(cellVal(rOpen.getCell(c + 2))) || 0;
      if (!colName || qty <= 0) continue;

      const norm = normalizeName(colName);
      const targetNorm = aliasMap[norm] || norm;
      const matched = itemList.find((it) => normalizeName(it.name) === targetNorm || normalizeName(it.name).includes(targetNorm));
      if (matched) {
        updateOpen.run(qty, qty, matched.id);
        if (matched.groupType === 'DMN') {
          insertLot.run(
            `TK-${String(lotCounter++).padStart(3, '0')}`,
            matched.id,
            `LO-2025-${String(lotCounter).padStart(2, '0')}`,
            '2025-06-01',
            '2025-12-31',
            'Phuy / Thùng',
            'Loại 1',
            'Kho DMN',
            qty,
            qty,
            'Tồn đầu kỳ 01/2026'
          );
        }
      }
    }
    console.log('Đã cập nhật tồn đầu kỳ 01/2026 từ sheet NXT.');
  }

  // Import 32 tanks from DM_Be
  const wsBe = wbDm.getWorksheet('DM_Be');
  const insertTank = db.prepare(`
    INSERT INTO tanks (name, tank_type, loss_category, capacity_l, safe_capacity_l, mode, item_id, current_qty_l15)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  let tankCount = 0;
  for (let r = 5; r <= wsBe.rowCount; r++) {
    const row = wsBe.getRow(r);
    const name = String(cellVal(row.getCell(2)) || '').trim();
    const tankType = String(cellVal(row.getCell(3)) || '').trim();
    const cap = Number(cellVal(row.getCell(4))) || 25000;
    const fuelName = String(cellVal(row.getCell(5)) || '').trim();
    const mode = String(cellVal(row.getCell(6)) || '').trim() || 'Thường xuyên';
    const fuelCode = String(cellVal(row.getCell(7)) || '').trim();
    const safeCap = Number(cellVal(row.getCell(8))) || cap;
    if (!name) continue;

    let lossCat = 'Bể trụ nằm nửa nổi, nửa chìm có mái che';
    if (tankType.toLowerCase().includes('chôn ngầm')) lossCat = 'Bể trụ nằm chôn ngầm';
    else if (tankType.toLowerCase().includes('trụ đứng')) lossCat = 'Bể trụ đứng ngoài trời';

    const matchedItem = itemByCode.get(fuelCode) || itemList.find((it) => it.name === fuelName);
    insertTank.run(name, tankType, lossCat, cap, safeCap, mode, matchedItem ? matchedItem.id : null, 0);
    tankCount++;
  }
  console.log(`Đã import ${tankCount} bể chứa từ DM_Be.`);

  // Distribute fuel opening qty across active tanks reasonably for initial view
  const fuels = db.prepare("SELECT id, name, current_qty FROM items WHERE group_type = 'FUEL' AND current_qty > 0").all();
  const updateTankQty = db.prepare('UPDATE tanks SET current_qty_l15 = ? WHERE id = ?');
  for (const f of fuels) {
    const tanksForFuel = db.prepare("SELECT id, capacity_l FROM tanks WHERE item_id = ? AND mode != 'Sửa chữa' ORDER BY id").all(f.id);
    let rem = f.current_qty;
    for (let i = 0; i < tanksForFuel.length && rem > 0; i++) {
      const t = tanksForFuel[i];
      const put = i === tanksForFuel.length - 1 ? rem : Math.min(rem, Math.round(t.capacity_l * 0.85));
      updateTankQty.run(put, t.id);
      rem -= put;
    }
  }

  // Seed 3 pumps
  const findTank = (name) => db.prepare('SELECT id, item_id FROM tanks WHERE name = ?').get(name);
  const insertPump = db.prepare('INSERT INTO pumps (name, tank_id, item_id, meter_reading, status, last_calibrated_at) VALUES (?, ?, ?, ?, ?, ?)');
  const t10 = findTank('Bể 10');
  const t2 = findTank('Bể 2');
  const t18 = findTank('Bể 18');
  insertPump.run('Trụ 01', t10?.id || null, t10?.item_id || null, 104000, 'Hoạt động', '2026-01-01');
  insertPump.run('Trụ 02', t2?.id || null, t2?.item_id || null, 125000, 'Hoạt động', '2026-01-01');
  insertPump.run('Trụ 03', t18?.id || null, t18?.item_id || null, 85000, 'Hoạt động', '2026-01-01');

  // Seed default partners
  const insertPartner = db.prepare('INSERT INTO partners (name, type, note) VALUES (?, ?, ?)');
  const defaultPartners = [
    ['Tổng kho Xăng dầu', 'NCC', 'Nhà cung cấp chính'],
    ['Công ty Xăng dầu Khu vực', 'NCC', 'Nhà cung cấp'],
    ['e 263', 'KHACH', 'Đơn vị nhận'],
    ['e 261', 'KHACH', 'Đơn vị nhận'],
    ['e 272', 'KHACH', 'Đơn vị nhận'],
    ['e 264', 'KHACH', 'Đơn vị nhận'],
    ['Kho B', 'NOI_BO', 'Cấp nội bộ'],
    ['Trạm 77', 'KHACH', 'Đơn vị nhận'],
    ['Kho K334', 'KHACH', 'Đơn vị nhận'],
  ];
  for (const [n, t, note] of defaultPartners) insertPartner.run(n, t, note);

  // Seed loss norms (Phụ lục 1B Số 2-03/XD-14 from BAO CAO HH)
  const insertNorm = db.prepare('INSERT INTO loss_norms (stage, tank_group, gasoline_rate, diesel_rate) VALUES (?, ?, ?, ?)');
  const norms = [
    ['BAO_QUAN_DAI_HAN', 'Bể trụ đứng ngoài trời', 0.18, 0.012],
    ['BAO_QUAN_DAI_HAN', 'Bể trụ nằm ngoài trời', 0.15, 0.015],
    ['BAO_QUAN_DAI_HAN', 'Bể trụ nằm nửa nổi, nửa chìm có mái che', 0.075, 0.0075],
    ['BAO_QUAN_DAI_HAN', 'Bể trụ nằm chôn ngầm', 0.05, 0.005],
    ['BAO_QUAN_DAI_HAN', 'Vật chứa nhỏ', 0.30, 0.03],
    ['BAO_QUAN_NGAN_HAN', 'Bể trụ đứng ngoài trời', 0.30, 0.02],
    ['BAO_QUAN_NGAN_HAN', 'Bể trụ nằm ngoài trời', 0.25, 0.02],
    ['BAO_QUAN_NGAN_HAN', 'Bể trụ nằm nửa nổi, nửa chìm có mái che', 0.125, 0.01],
    ['BAO_QUAN_NGAN_HAN', 'Bể trụ nằm chôn ngầm', 0.10, 0.01],
    ['BAO_QUAN_NGAN_HAN', 'Vật chứa nhỏ', 0.30, 0.03],
    ['NHAP', 'Qua bể chứa / đường ống', 0.12, 0.05],
    ['XUAT', 'Qua trụ bơm / bể chứa', 0.10, 0.04],
  ];
  for (const row of norms) insertNorm.run(...row);

  // Seed settings
  db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run('manager_name', 'Trường');
  db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run('unit_name', 'KHO XĂNG DẦU & DMN');
  db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run('current_period', '2026-01');

  console.log('Seed hoàn tất!');
}

seed()
  .catch((err) => {
    console.error('Lỗi seed:', err);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
