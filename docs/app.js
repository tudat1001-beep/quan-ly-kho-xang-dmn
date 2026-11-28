const NAV_ITEMS = [
  { id: 'overview', label: '1. Tổng quan', desc: 'Tồn kho xăng dầu, DMN, tình trạng 32 bể chứa và 3 trụ bơm.' },
  { id: 'orders', label: '2. Phiếu / Lệnh trên', desc: 'Tiếp nhận lệnh nhập và lệnh cấp phát từ cấp trên.' },
  { id: 'inbound', label: '3. Nhập kho', desc: 'Danh sách phiếu nhập và nhập xăng dầu / DMN theo lô.' },
  { id: 'outbound', label: '4. Xuất kho', desc: 'Danh sách phiếu xuất và cấp phát qua trụ bơm / lô DMN.' },
  { id: 'tanks', label: '5. Bể chứa (32 bể)', desc: 'Theo dõi tồn bể, đo bể (BE CHUA A 3) và chuyển bể.' },
  { id: 'pumps', label: '6. Trụ bơm (3 trụ)', desc: 'Theo dõi công tơ, bể nguồn và lịch hiệu chuẩn 3 trụ bơm.' },
  { id: 'dmn', label: '7. Kho DMN (Thẻ kho)', desc: 'Quản lý dầu mỡ nhờn theo số lô, ngày sản xuất, hạn dùng và vị trí.' },
  { id: 'gate', label: '8. Xe & Ra vào kho', desc: 'Sổ đăng ký phương tiện, người ra/vào cổng kho.' },
  { id: 'maintenance', label: '9. Bảo quản', desc: 'Nhật ký kiểm tra chất lượng, bảo dưỡng bể, trụ và DMN.' },
  { id: 'inventory', label: '10. Kiểm kê tháng', desc: 'Đo kiểm cuối tháng, đối chiếu tồn sổ sách (KK 26) và khóa sổ kỳ.' },
  { id: 'loss', label: '11. Hao hụt tháng', desc: 'Phân tích hao hụt theo định mức Phụ lục 1B (BAO CAO HH).' },
  { id: 'reports', label: '12. Sổ sách & Báo cáo', desc: 'Xem trực tiếp và xuất Excel các loại sổ sách & báo cáo NCC/Công ty.' },
  { id: 'settings', label: '13. Cài đặt & Sao lưu', desc: 'Định mức hao hụt, đối tác, mở khóa kỳ và sao lưu/phục hồi.' },
];

const IS_STATIC_DEMO = location.hostname.endsWith('github.io') || location.protocol === 'file:';

let state = {
  tab: 'overview',
  subReportTab: 'partner',
  master: null,
  dashboard: null,
};

const fmt = (n) => Number(n || 0).toLocaleString('vi-VN', { maximumFractionDigits: 2 });
const todayStr = () => new Date().toISOString().slice(0, 10);

// Phân tách hàng nghìn kiểu Việt Nam (dấu chấm ngăn nghìn, dấu phẩy thập phân)
function formatNumStr(val) {
  if (val === null || val === undefined || val === '') return '';
  let s = String(val).replace(/[^\d,]/g, '');
  if (!s) return '';
  const parts = s.split(',');
  const intPart = parts[0].replace(/^0+(?=\d)/, '');
  const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return parts.length > 1 ? `${formattedInt},${parts[1].slice(0, 3)}` : formattedInt;
}

function fmtInput(n) {
  if (n === null || n === undefined || n === '') return '';
  const num = Number(n);
  if (Number.isNaN(num)) return '';
  return num.toLocaleString('vi-VN', { maximumFractionDigits: 3 });
}

function parseNum(val) {
  if (typeof val === 'number') return val;
  const s = String(val || '').trim().replace(/\./g, '').replace(/,/g, '.');
  const n = Number(s);
  return Number.isNaN(n) ? 0 : n;
}

window.onNumInput = (el) => {
  const pos = el.selectionStart;
  const oldLen = el.value.length;
  el.value = formatNumStr(el.value);
  const diff = el.value.length - oldLen;
  try { el.setSelectionRange(Math.max(0, pos + diff), Math.max(0, pos + diff)); } catch {}
};

function numInputHtml(attrs, val) {
  return `<input type="text" inputmode="decimal" ${attrs} value="${fmtInput(val)}" oninput="onNumInput(this);${attrs.includes('oninput=') ? '' : ''}" />`;
}

function openModal(title, html) {
  document.getElementById('modalTitle').textContent = title;
  document.getElementById('modalBody').innerHTML = html;
  document.getElementById('modalBackdrop').classList.remove('hidden');
}

window.closeModal = () => {
  document.getElementById('modalBackdrop').classList.add('hidden');
  document.getElementById('modalBody').innerHTML = '';
};

function showToast(msg, isError = false) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = `toast ${isError ? 'error' : ''}`;
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.add('hidden'), 4500);
}

// ============================================================
// STATIC DEMO STORAGE ENGINE (dùng khi chạy trên GitHub Pages)
// ============================================================
const DEMO_KEY = 'kho_xang_dau_demo_v1';
async function getDemoDb() {
  const raw = localStorage.getItem(DEMO_KEY);
  if (raw) return JSON.parse(raw);
  const res = await fetch('demo-data.json');
  const base = await res.json();
  const db = {
    ...base,
    orders: [],
    vouchers: [],
    tank_logs: [],
    gate_logs: [],
    maintenance_logs: [],
    inventories: [],
    closed_periods: [],
  };
  localStorage.setItem(DEMO_KEY, JSON.stringify(db));
  return db;
}
function saveDemoDb(db) {
  localStorage.setItem(DEMO_KEY, JSON.stringify(db));
}

async function demoApi(url, opts = {}) {
  const db = await getDemoDb();
  const method = (opts.method || 'GET').toUpperCase();
  const body = opts.body ? JSON.parse(opts.body) : {};
  const u = new URL(url, 'http://localhost');
  const path = u.pathname;

  if (method === 'GET' && path === '/api/master') {
    return {
      items: db.items, tanks: db.tanks, pumps: db.pumps, partners: db.partners,
      vehicles: [], dmn_lots: db.dmn_lots, loss_norms: db.loss_norms,
      settings: db.settings, closed_periods: db.closed_periods,
    };
  }
  if (method === 'GET' && path === '/api/dashboard') {
    const period = db.settings.current_period || '2026-01';
    const fuelTotal = db.items.filter((i) => i.group_type === 'FUEL').reduce((s, i) => s + i.current_qty, 0);
    const dmnTotal = db.items.filter((i) => i.group_type === 'DMN').reduce((s, i) => s + i.current_qty, 0);
    const monthIn = db.vouchers.filter((v) => v.voucher_type === 'NHAP').reduce((s, v) => s + v.lines.reduce((a, l) => a + l.qty_15, 0), 0);
    const monthOut = db.vouchers.filter((v) => v.voucher_type === 'XUAT').reduce((s, v) => s + v.lines.reduce((a, l) => a + l.qty_15, 0), 0);
    return {
      period, fuelTotal, dmnTotal, monthIn, monthOut,
      openOrders: db.orders.filter((o) => o.status === 'DANG_THUC_HIEN').length,
      tanks: db.tanks, pumps: db.pumps, recentVouchers: db.vouchers.slice(0, 8),
    };
  }
  if (method === 'GET' && path === '/api/orders') return db.orders;
  if (method === 'POST' && path === '/api/orders') {
    const p = db.partners.find((x) => x.id === Number(body.partner_id));
    const order = {
      id: Date.now(), ...body, partner_name: p?.name || '', status: 'DANG_THUC_HIEN',
      items: body.items.map((l) => {
        const it = db.items.find((x) => x.id === l.item_id);
        return { ...l, item_name: it.name, unit: it.unit, fulfilled_qty: 0 };
      }),
    };
    db.orders.unshift(order);
    saveDemoDb(db);
    return { id: order.id };
  }
  if (method === 'GET' && path === '/api/vouchers') return db.vouchers;
  if (method === 'POST' && path === '/api/vouchers') {
    const period = String(body.voucher_date).slice(0, 7);
    if (db.closed_periods.some((c) => c.period === period)) throw new Error(`Kỳ ${period} đã khóa sổ.`);
    const p = db.partners.find((x) => x.id === Number(body.partner_id));
    const lines = body.lines.map((l) => {
      const item = db.items.find((x) => x.id === l.item_id);
      const qty15 = Number(l.qty_15);
      if (item.group_type === 'FUEL') {
        const tank = db.tanks.find((t) => t.id === l.tank_id);
        if (body.voucher_type === 'NHAP') {
          if (tank.current_qty_l15 + qty15 > tank.safe_capacity_l) throw new Error(`${tank.name} vượt dung tích an toàn.`);
          tank.current_qty_l15 += qty15;
          tank.item_id = item.id; tank.item_name = item.name;
          item.current_qty += qty15;
        } else {
          if (tank.current_qty_l15 < qty15) throw new Error(`${tank.name} không đủ tồn.`);
          if (l.pump_id) {
            const pump = db.pumps.find((x) => x.id === l.pump_id);
            if (l.pump_meter_end < l.pump_meter_start) throw new Error('Công tơ cuối nhỏ hơn công tơ đầu.');
            pump.meter_reading = l.pump_meter_end;
          }
          tank.current_qty_l15 -= qty15;
          item.current_qty -= qty15;
        }
        db.tank_logs.unshift({
          id: Date.now(), log_date: body.voucher_date, tank_name: tank.name, item_name: item.name,
          description: `${body.voucher_type === 'NHAP' ? 'Nhập' : 'Xuất'} ${body.voucher_no}`,
          temp_c: l.temp_c, vcf: l.vcf, vtt: l.qty_actual, v15: tank.current_qty_l15, book_v15: tank.current_qty_l15,
        });
      } else {
        if (body.voucher_type === 'NHAP') {
          db.dmn_lots.unshift({
            id: Date.now(), card_no: `TK-${String(db.dmn_lots.length + 1).padStart(3, '0')}`,
            item_id: item.id, item_name: item.name, lot_no: l.lot_no, mfg_date: l.mfg_date,
            exp_date: l.exp_date, import_date: body.voucher_date, spec: l.spec, location: l.location,
            opening_qty: qty15, current_qty: qty15,
          });
          item.current_qty += qty15;
        } else {
          const lot = db.dmn_lots.find((x) => x.id === l.dmn_lot_id);
          if (!lot || lot.current_qty < qty15) throw new Error('Lô DMN không đủ tồn.');
          lot.current_qty -= qty15;
          item.current_qty -= qty15;
        }
      }
      const price = body.voucher_type === 'NHAP' ? item.price_in : item.price_out;
      return { ...l, item_name: item.name, unit: item.unit, amount: Math.round(qty15 * price) };
    });
    const ord = body.order_id ? db.orders.find((o) => o.id === body.order_id) : null;
    if (ord) {
      lines.forEach((l) => {
        const oi = ord.items.find((x) => x.item_id === l.item_id);
        if (oi) oi.fulfilled_qty += l.qty_15;
      });
      if (ord.items.every((x) => x.fulfilled_qty >= x.planned_qty)) ord.status = 'HOAN_THANH';
    }
    const v = { id: Date.now(), ...body, order_no: ord?.order_no || '', partner_name: p?.name || '', lines };
    db.vouchers.unshift(v);
    if (body.vehicle_plate || body.person_name) {
      db.gate_logs.unshift({
        id: Date.now() + 1, log_date: body.voucher_date, person_name: body.person_name || '',
        vehicle_plate: body.vehicle_plate || '', cccd: body.person_id_doc || '',
        reason: `${body.voucher_type === 'NHAP' ? 'Nhập' : 'Xuất'} (${body.voucher_no})`,
        time_in: new Date().toTimeString().slice(0, 5), time_out: '', guard_name: 'Trường',
      });
    }
    saveDemoDb(db);
    return { id: v.id };
  }
  if (method === 'GET' && path === '/api/tank-logs') return db.tank_logs;
  if (method === 'POST' && path === '/api/tank-logs') {
    const t = db.tanks.find((x) => x.id === Number(body.tank_id));
    const v15 = Number((Number(body.vtt) * Number(body.vcf || 1)).toFixed(2));
    db.tank_logs.unshift({
      id: Date.now(), ...body, tank_name: t.name, item_name: t.item_name,
      description: 'Đo kiểm tra bể định kỳ', v15, book_v15: t.current_qty_l15,
    });
    saveDemoDb(db);
    return { ok: true, v15, diff: v15 - t.current_qty_l15 };
  }
  if (method === 'POST' && path === '/api/tank-transfer') {
    const qty = Number(body.qty_l15);
    const f = db.tanks.find((x) => x.id === Number(body.from_tank_id));
    const t = db.tanks.find((x) => x.id === Number(body.to_tank_id));
    if (f.current_qty_l15 < qty) throw new Error('Bể nguồn không đủ.');
    if (t.current_qty_l15 + qty > t.safe_capacity_l) throw new Error('Bể đích vượt dung tích an toàn.');
    f.current_qty_l15 -= qty; t.current_qty_l15 += qty;
    saveDemoDb(db);
    return { ok: true };
  }
  if (method === 'PUT' && path.startsWith('/api/pumps/')) {
    const id = Number(path.split('/').pop());
    const p = db.pumps.find((x) => x.id === id);
    Object.assign(p, body);
    const t = db.tanks.find((x) => x.id === p.tank_id);
    const it = db.items.find((x) => x.id === p.item_id);
    p.tank_name = t?.name; p.item_name = it?.name;
    saveDemoDb(db);
    return { ok: true };
  }
  if (method === 'GET' && path === '/api/gate-logs') return db.gate_logs;
  if (method === 'POST' && path === '/api/gate-logs') {
    db.gate_logs.unshift({ id: Date.now(), ...body, guard_name: 'Trường' });
    saveDemoDb(db);
    return { ok: true };
  }
  if (method === 'PUT' && path.startsWith('/api/gate-logs/')) {
    const id = Number(path.split('/').pop());
    const g = db.gate_logs.find((x) => x.id === id);
    if (g) g.time_out = body.time_out;
    saveDemoDb(db);
    return { ok: true };
  }
  if (method === 'GET' && path === '/api/maintenance-logs') return db.maintenance_logs;
  if (method === 'POST' && path === '/api/maintenance-logs') {
    db.maintenance_logs.unshift({ id: Date.now(), ...body });
    saveDemoDb(db);
    return { ok: true };
  }
  if (method === 'GET' && path === '/api/inventories') return db.inventories;
  if (method === 'POST' && path === '/api/inventories') {
    const inv = { id: Date.now(), ...body, inv_date: body.inv_date, status: 'NHAP' };
    db.inventories.unshift(inv);
    saveDemoDb(db);
    return { id: inv.id };
  }
  if (method === 'POST' && path.match(/^\/api\/inventories\/\d+\/close$/)) {
    const id = Number(path.split('/')[3]);
    const inv = db.inventories.find((x) => x.id === id);
    inv.status = 'DA_CHOT';
    db.closed_periods.push({ period: inv.period, closed_at: todayStr(), note: body.reason || 'Khóa sổ' });
    saveDemoDb(db);
    return { ok: true };
  }
  if (method === 'POST' && path === '/api/periods/reopen') {
    db.closed_periods = db.closed_periods.filter((c) => c.period !== body.period);
    saveDemoDb(db);
    return { ok: true };
  }
  if (method === 'POST' && path === '/api/settings') {
    Object.assign(db.settings, body);
    saveDemoDb(db);
    return { ok: true };
  }
  if (method === 'POST' && path === '/api/partners') {
    db.partners.push({ id: Date.now(), ...body });
    saveDemoDb(db);
    return { ok: true };
  }
  if (method === 'GET' && path === '/api/reports/giao-nhan') {
    const rows = [];
    db.vouchers.forEach((v) => v.lines.forEach((l) => rows.push({
      voucher_date: v.voucher_date, voucher_type: v.voucher_type, voucher_no: v.voucher_no,
      partner_name: v.partner_name, person_name: v.person_name, vehicle_plate: v.vehicle_plate,
      item_name: l.item_name, unit: l.unit, qty_actual: l.qty_actual, qty_15: l.qty_15,
    })));
    return rows;
  }
  if (method === 'GET' && path === '/api/reports/du-tru') {
    return db.items.filter((i) => i.reserve_required > 0 || i.group_type === 'FUEL').map((i) => ({
      ...i,
      tank_reserve_qty: db.tanks.filter((t) => t.item_id === i.id && t.mode === 'Dự trữ').reduce((s, t) => s + t.current_qty_l15, 0),
    }));
  }
  if (method === 'GET' && path === '/api/reports/nxt') {
    const period = u.searchParams.get('period') || '2026-01';
    return {
      period,
      rows: db.items.map((it) => {
        let inQ = 0, outQ = 0;
        db.vouchers.filter((v) => v.voucher_date.startsWith(period)).forEach((v) => {
          v.lines.filter((l) => l.item_id === it.id).forEach((l) => {
            if (v.voucher_type === 'NHAP') inQ += l.qty_15; else outQ += l.qty_15;
          });
        });
        return { ...it, in_qty: inQ, out_qty: outQ, closing_qty: it.opening_qty + inQ - outQ };
      }),
    };
  }
  if (method === 'GET' && path === '/api/reports/loss') {
    const period = u.searchParams.get('period') || '2026-01';
    const isD = (n) => String(n || '').toLowerCase().includes('diesel');
    const rows = db.loss_norms.map((n) => {
      let g = 0, d = 0;
      if (n.stage.startsWith('BAO_QUAN')) {
        const isLong = n.stage === 'BAO_QUAN_DAI_HAN';
        db.tanks.filter((t) => (isLong ? t.mode === 'Dự trữ' : t.mode === 'Thường xuyên') && t.loss_category === n.tank_group)
          .forEach((t) => { if (isD(t.item_name)) d += t.current_qty_l15; else g += t.current_qty_l15; });
      } else {
        db.vouchers.filter((v) => v.voucher_type === n.stage && v.voucher_date.startsWith(period)).forEach((v) => {
          v.lines.forEach((l) => { if (isD(l.item_name)) d += l.qty_15; else g += l.qty_15; });
        });
      }
      const ga = Number((g * n.gasoline_rate / 100).toFixed(2));
      const da = Number((d * n.diesel_rate / 100).toFixed(2));
      return {
        label: `${n.stage} - ${n.tank_group}`,
        gasoline_qty: g, gasoline_rate: n.gasoline_rate, gasoline_allowed: ga,
        diesel_qty: d, diesel_rate: n.diesel_rate, diesel_allowed: da,
        total_allowed: Number((ga + da).toFixed(2)),
      };
    });
    const total_allowed = Number(rows.reduce((s, r) => s + r.total_allowed, 0).toFixed(2));
    return { period, rows, total_allowed, total_actual_loss: 0, diff: total_allowed };
  }
  if (method === 'GET' && path === '/api/reports/partners') {
    const from = u.searchParams.get('from') || '2000-01-01';
    const to = u.searchParams.get('to') || '2099-12-31';
    const pid = u.searchParams.get('partner_id');
    const type = u.searchParams.get('type');
    const map = new Map();
    db.vouchers.filter((v) => v.voucher_date >= from && v.voucher_date <= to && (!pid || v.partner_id === Number(pid)) && (!type || v.voucher_type === type))
      .forEach((v) => v.lines.forEach((l) => {
        const k = `${v.partner_name}|${v.voucher_type}|${l.item_name}`;
        if (!map.has(k)) map.set(k, { partner_name: v.partner_name, voucher_type: v.voucher_type, item_name: l.item_name, unit: l.unit, voucher_count: 0, total_qty: 0, total_amount: 0 });
        const obj = map.get(k);
        obj.voucher_count += 1; obj.total_qty += l.qty_15; obj.total_amount += l.amount || 0;
      }));
    return { summary: [...map.values()], details: [] };
  }
  return {};
}

async function api(url, opts = {}) {
  if (IS_STATIC_DEMO) return demoApi(url, opts);
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Lỗi xử lý');
  return data;
}

function exportLink(href, label = 'Xuất Excel', cls = 'btn btn-sec') {
  if (IS_STATIC_DEMO) {
    return `<button class="${cls}" onclick="showToast('Bản Demo trên GitHub hỗ trợ xem trực tiếp; bản cài tại kho hỗ trợ xuất file .xlsx chuẩn mẫu!')">${label}</button>`;
  }
  return `<a class="${cls}" href="${href}">${label}</a>`;
}

async function loadMaster() {
  state.master = await api('/api/master');
  const s = state.master.settings || {};
  const modeTag = IS_STATIC_DEMO ? ' · [Bản Demo]' : '';
  document.getElementById('sidebarMeta').textContent = `Thủ kho: ${s.manager_name || 'Trường'} · Kỳ ${s.current_period || '2026-01'}${modeTag}`;
}

function renderNav() {
  const nav = document.getElementById('nav');
  nav.innerHTML = NAV_ITEMS.map((t) =>
    `<button class="${state.tab === t.id ? 'active' : ''}" onclick="switchTab('${t.id}')">${t.label}</button>`
  ).join('');
}

async function switchTab(id) {
  state.tab = id;
  renderNav();
  const item = NAV_ITEMS.find((x) => x.id === id);
  document.getElementById('pageTitle').textContent = item.label.replace(/^\d+\.\s*/, '');
  document.getElementById('pageDesc').textContent = item.desc;
  document.getElementById('topbarActions').innerHTML = '';
  const content = document.getElementById('content');
  content.innerHTML = '<div class="card">Đang tải dữ liệu...</div>';
  try {
    if (!state.master) await loadMaster();
    await renderTab(id, content);
  } catch (e) {
    content.innerHTML = `<div class="card notice warn">Lỗi: ${e.message}</div>`;
  }
}

async function renderTab(id, el) {
  switch (id) {
    case 'overview': return renderOverview(el);
    case 'orders': return renderOrders(el);
    case 'inbound': return renderVoucherList(el, 'NHAP');
    case 'outbound': return renderVoucherList(el, 'XUAT');
    case 'tanks': return renderTanks(el);
    case 'pumps': return renderPumps(el);
    case 'dmn': return renderDmn(el);
    case 'gate': return renderGate(el);
    case 'maintenance': return renderMaintenance(el);
    case 'inventory': return renderInventory(el);
    case 'loss': return renderLoss(el);
    case 'reports': return renderReports(el);
    case 'settings': return renderSettings(el);
  }
}

// 1. TỔNG QUAN
async function renderOverview(el) {
  const d = await api('/api/dashboard');
  state.dashboard = d;
  document.getElementById('topbarActions').innerHTML = `
    <button class="btn" onclick="openVoucherModal('NHAP')">+ Nhập kho</button>
    <button class="btn btn-sec" onclick="openVoucherModal('XUAT')">- Xuất kho</button>
  `;
  const kpis = `
    <div class="grid">
      <div class="card kpi"><small>Tồn xăng dầu (15°C)</small><strong>${fmt(d.fuelTotal)} L</strong></div>
      <div class="card kpi"><small>Tồn dầu mỡ nhờn</small><strong>${fmt(d.dmnTotal)} Kg</strong></div>
      <div class="card kpi"><small>Nhập kỳ ${d.period}</small><strong>${fmt(d.monthIn)} L</strong></div>
      <div class="card kpi"><small>Xuất kỳ ${d.period}</small><strong>${fmt(d.monthOut)} L</strong></div>
      <div class="card kpi"><small>Lệnh đang thực hiện</small><strong>${d.openOrders}</strong></div>
    </div>
  `;

  const pumpsHtml = `
    <div class="card">
      <h3>3 Trụ bơm đang theo dõi</h3>
      <div class="grid">
        ${d.pumps.map((p) => `
          <div class="card" style="margin:0">
            <div style="display:flex;justify-content:space-between"><strong>${p.name}</strong><span class="badge">${p.status}</span></div>
            <div class="muted">${p.item_name || 'Chưa gắn hàng'} (${p.tank_name || '-'})</div>
            <div style="margin-top:8px">Công tơ: <b>${fmt(p.meter_reading)}</b></div>
          </div>
        `).join('')}
      </div>
    </div>
  `;

  const activeTanks = d.tanks.filter((t) => t.current_qty_l15 > 0 || t.mode !== 'Sửa chữa').slice(0, 12);
  const tanksHtml = `
    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
        <h3 style="margin:0">Tình trạng Bể chứa (12 bể tiêu biểu / tổng ${d.tanks.length} bể)</h3>
        <button class="btn btn-sec btn-sm" onclick="switchTab('tanks')">Xem tất cả 32 bể</button>
      </div>
      <div class="grid">
        ${activeTanks.map((t) => {
          const pct = Math.min(100, Math.round((t.current_qty_l15 / t.capacity_l) * 100));
          const cls = t.mode === 'Sửa chữa' ? 'repair' : pct > 90 ? 'warn' : '';
          return `
            <div class="card" style="margin:0">
              <div style="display:flex;justify-content:space-between">
                <b>${t.name}</b>
                <span class="badge ${t.mode === 'Dự trữ' ? 'warn' : t.mode === 'Sửa chữa' ? 'muted' : ''}">${t.mode}</span>
              </div>
              <small class="muted">${t.item_name || 'Trống'} · ${fmt(t.capacity_l)} L</small>
              <div class="tank-bar ${cls}"><i style="width:${pct}%"></i></div>
              <b>${fmt(t.current_qty_l15)} L</b> <small class="muted">(${pct}%)</small>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;

  const recentHtml = `
    <div class="card">
      <h3>Chứng từ gần đây</h3>
      <div class="scroll">
        <table>
          <thead><tr><th>Ngày</th><th>Loại</th><th>Số phiếu</th><th>Đối tác</th><th>Số xe</th><th>Lệnh</th><th>Xuất Excel</th></tr></thead>
          <tbody>
            ${d.recentVouchers.length ? d.recentVouchers.map((v) => `
              <tr>
                <td>${v.voucher_date}</td>
                <td><span class="badge ${v.voucher_type === 'XUAT' ? 'warn' : ''}">${v.voucher_type === 'NHAP' ? 'Nhập' : 'Xuất'}</span></td>
                <td><b>${v.voucher_no}</b></td>
                <td>${v.partner_name || '-'}</td>
                <td>${v.vehicle_plate || '-'}</td>
                <td>${v.order_no || '-'}</td>
                <td>${exportLink(`/api/export/phieu/${v.id}`, 'Tải Phiếu', 'btn btn-sec btn-sm')}</td>
              </tr>
            `).join('') : '<tr><td colspan="7" class="muted">Chưa có chứng từ phát sinh.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>
  `;

  el.innerHTML = kpis + pumpsHtml + tanksHtml + recentHtml;
}

// 2. PHIẾU / LỆNH TRÊN
async function renderOrders(el) {
  const orders = await api('/api/orders');
  document.getElementById('topbarActions').innerHTML = `<button class="btn" onclick="openOrderModal()">+ Tạo Lệnh mới</button>`;

  el.innerHTML = `
    <div class="card">
      <h3>Danh sách Lệnh của trên (${orders.length})</h3>
      <div class="scroll">
        <table>
          <thead><tr><th>Số lệnh</th><th>Loại</th><th>Ngày</th><th>Hạn</th><th>Đối tác</th><th>Chi tiết hàng (Đã TH / Kế hoạch)</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
          <tbody>
            ${orders.length ? orders.map((o) => `
              <tr>
                <td><b>${o.order_no}</b></td>
                <td><span class="badge ${o.order_type === 'XUAT' ? 'warn' : ''}">${o.order_type}</span></td>
                <td>${o.order_date}</td>
                <td>${o.valid_until || '-'}</td>
                <td>${o.partner_name || '-'}</td>
                <td>${o.items.map((i) => `${i.item_name}: <b>${fmt(i.fulfilled_qty)}</b>/${fmt(i.planned_qty)} ${i.unit}`).join('<br>')}</td>
                <td><span class="badge ${o.status === 'HOAN_THANH' ? '' : 'warn'}">${o.status}</span></td>
                <td>
                  ${o.status === 'DANG_THUC_HIEN' ? `<button class="btn btn-sm" onclick="openVoucherModal('${o.order_type}', ${o.id})">Thực hiện</button>` : ''}
                </td>
              </tr>
            `).join('') : '<tr><td colspan="8" class="muted">Chưa có lệnh nào. Bấm "+ Tạo Lệnh mới" để thêm.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

window.openOrderModal = () => {
  const m = state.master;
  openModal('Tạo Lệnh Nhập / Cấp phát mới', `
    <form id="orderForm" class="form-grid">
      <div><label>Số lệnh *</label><input name="order_no" required placeholder="VD: L-01/2026" /></div>
      <div><label>Loại lệnh</label><select name="order_type"><option value="XUAT">Lệnh Xuất (Cấp phát)</option><option value="NHAP">Lệnh Nhập</option></select></div>
      <div><label>Ngày lệnh</label><input type="date" name="order_date" value="${todayStr()}" /></div>
      <div><label>Có giá trị đến</label><input type="date" name="valid_until" /></div>
      <div><label>Đối tác (NCC / Đơn vị nhận)</label>
        <select name="partner_id">
          <option value="">-- Chọn đối tác --</option>
          ${m.partners.map((p) => `<option value="${p.id}">${p.name} (${p.type})</option>`).join('')}
        </select>
      </div>
      <div><label>Mặt hàng</label>
        <select name="item_id">${m.items.map((i) => `<option value="${i.id}">${i.name} (${i.unit})</option>`).join('')}</select>
      </div>
      <div><label>Số lượng theo lệnh</label>${numInputHtml('name="planned_qty" required', 5000)}</div>
      <div><label>Ghi chú</label><input name="note" placeholder="Ghi chú lệnh..." /></div>
    </form>
    <div style="margin-top:16px;display:flex;gap:8px;justify-content:flex-end">
      <button class="btn btn-sec" onclick="closeModal()">Hủy</button>
      <button class="btn" onclick="submitOrder()">Lưu Lệnh</button>
    </div>
  `);
};

window.submitOrder = async () => {
  const fd = new FormData(document.getElementById('orderForm'));
  try {
    await api('/api/orders', {
      method: 'POST',
      body: JSON.stringify({
        order_no: fd.get('order_no'),
        order_type: fd.get('order_type'),
        order_date: fd.get('order_date'),
        valid_until: fd.get('valid_until'),
        partner_id: fd.get('partner_id') || null,
        note: fd.get('note'),
        items: [{ item_id: Number(fd.get('item_id')), planned_qty: parseNum(fd.get('planned_qty')) }],
      }),
    });
    closeModal();
    showToast('Đã tạo lệnh thành công!');
    switchTab('orders');
  } catch (e) { showToast(e.message, true); }
};

// 3 & 4. NHẬP KHO / XUẤT KHO (DANH SÁCH + POPUP)
async function renderVoucherList(el, type) {
  const isOut = type === 'XUAT';
  const vouchers = (await api('/api/vouchers')).filter((v) => v.voucher_type === type);
  document.getElementById('topbarActions').innerHTML = `
    <button class="btn" onclick="openVoucherModal('${type}')">${isOut ? '+ Lập Phiếu Xuất' : '+ Lập Phiếu Nhập'}</button>
    ${exportLink('/api/export/giao-nhan', 'Xuất Sổ Giao/Nhận')}
  `;

  el.innerHTML = `
    <div class="card">
      <h3>Danh sách Phiếu ${isOut ? 'Xuất kho' : 'Nhập kho'} (${vouchers.length})</h3>
      <div class="scroll">
        <table>
          <thead><tr><th>Số phiếu</th><th>Ngày</th><th>Theo Lệnh</th><th>${isOut ? 'Đơn vị nhận' : 'Nhà cung cấp'}</th><th>Số xe</th><th>Mặt hàng</th><th>SL thực tế</th><th>SL 15°C / Kg</th><th>Xuất Excel</th></tr></thead>
          <tbody>
            ${vouchers.length ? vouchers.map((v) => `
              <tr>
                <td><b>${v.voucher_no}</b></td>
                <td>${v.voucher_date}</td>
                <td>${v.order_no || '-'}</td>
                <td>${v.partner_name || '-'}</td>
                <td>${v.vehicle_plate || '-'}</td>
                <td>${v.lines.map((l) => l.item_name).join('<br>')}</td>
                <td>${v.lines.map((l) => fmt(l.qty_actual)).join('<br>')}</td>
                <td><b>${v.lines.map((l) => `${fmt(l.qty_15)} ${l.unit}`).join('<br>')}</b></td>
                <td>${exportLink(`/api/export/phieu/${v.id}`, 'Tải Phiếu', 'btn btn-sec btn-sm')}</td>
              </tr>
            `).join('') : `<tr><td colspan="9" class="muted">Chưa có phiếu ${isOut ? 'xuất' : 'nhập'} nào. Bấm nút phía trên để lập phiếu.</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

window.openVoucherModal = async (type, prefillOrderId = null) => {
  const m = state.master;
  const isOut = type === 'XUAT';
  const orders = (await api('/api/orders')).filter((o) => o.order_type === type && o.status === 'DANG_THUC_HIEN');
  const partners = m.partners.filter((p) => isOut ? p.type !== 'NCC' : p.type === 'NCC' || p.type === 'CA_HAI');

  openModal(isOut ? 'Lập Phiếu Xuất Kho' : 'Lập Phiếu Nhập Kho', `
    <form id="vForm">
      <div class="form-grid">
        <div><label>Số phiếu *</label><input name="voucher_no" required value="${isOut ? 'PX' : 'PN'}-${new Date().toISOString().slice(2,10).replace(/-/g,'')}-${Math.floor(Math.random()*90+10)}" /></div>
        <div><label>Ngày chứng từ *</label><input type="date" name="voucher_date" required value="${todayStr()}" /></div>
        <div><label>Theo Lệnh của trên</label>
          <select name="order_id" id="vOrderId">
            <option value="">-- Không theo lệnh / Trực tiếp --</option>
            ${orders.map((o) => `<option value="${o.id}" ${prefillOrderId === o.id ? 'selected' : ''}>${o.order_no} - ${o.partner_name}</option>`).join('')}
          </select>
        </div>
        <div><label>${isOut ? 'Đơn vị / Công ty nhận *' : 'Nhà cung cấp *'}</label>
          <select name="partner_id" id="vPartnerId">
            <option value="">-- Chọn --</option>
            ${partners.map((p) => `<option value="${p.id}">${p.name}</option>`).join('')}
          </select>
        </div>
        <div><label>Biển số xe</label><input name="vehicle_plate" placeholder="VD: 37C-123.45" /></div>
        <div><label>Lái xe / Người giao nhận</label><input name="person_name" placeholder="Họ tên" /></div>
        <div><label>Giấy giới thiệu / CCCD</label><input name="person_id_doc" placeholder="Số CCCD / Giấy GT" /></div>
        <div><label>Tính chất ${isOut ? 'xuất' : 'nhập'}</label><input name="export_nature" value="${isOut ? 'Cấp phát thường xuyên' : 'Nhập mua từ NCC'}" /></div>
      </div>

      <hr style="border:0;border-top:1px solid #e2e9ec;margin:14px 0" />
      <h4 style="margin:0 0 10px">Chi tiết hàng hóa</h4>
      <div class="form-grid">
        <div style="grid-column: 1 / -1"><label>Mặt hàng *</label>
          <select name="item_id" id="vItemId" onchange="onVoucherItemChange('${type}')">
            ${m.items.map((i) => `<option value="${i.id}" data-group="${i.group_type}">${i.name} (${i.unit} · Tồn: ${fmt(i.current_qty)})</option>`).join('')}
          </select>
        </div>

        <div id="fuelFields" class="form-grid" style="grid-column: 1 / -1">
          <div><label>Bể chứa *</label>
            <select name="tank_id" id="vTankId">
              ${m.tanks.map((t) => `<option value="${t.id}">${t.name} (${t.item_name || 'Trống'} · Tồn: ${fmt(t.current_qty_l15)}/${fmt(t.safe_capacity_l)} L)</option>`).join('')}
            </select>
          </div>
          ${isOut ? `
            <div><label>Trụ bơm (nếu xuất qua trụ)</label>
              <select name="pump_id" id="vPumpId" onchange="onPumpSelect(this.value)">
                <option value="">-- Không qua trụ --</option>
                ${m.pumps.map((p) => `<option value="${p.id}">${p.name} (CT: ${fmt(p.meter_reading)})</option>`).join('')}
              </select>
            </div>
            <div><label>Công tơ đầu</label><input type="text" inputmode="decimal" name="pump_meter_start" id="mStart" oninput="onNumInput(this);calcPumpDiff()" /></div>
            <div><label>Công tơ cuối</label><input type="text" inputmode="decimal" name="pump_meter_end" id="mEnd" oninput="onNumInput(this);calcPumpDiff()" /></div>
          ` : ''}
          <div><label>Số lượng thực tế (Lít TT)</label><input type="text" inputmode="decimal" name="qty_actual" id="qtyActual" value="1.000" oninput="onNumInput(this);calcV15()" /></div>
          <div><label>Nhiệt độ (°C)</label><input type="number" step="0.1" name="temp_c" value="28" /></div>
          <div><label>Tỷ trọng 15°C</label><input type="number" step="0.0001" name="density_15" value="0.74" /></div>
          <div><label>Hệ số VCF</label><input type="number" step="0.0001" name="vcf" id="vcfInput" value="0.984" oninput="calcV15()" /></div>
          <div><label>Quy đổi Lít 15°C *</label><input type="text" inputmode="decimal" name="qty_15" id="qty15" value="984" oninput="onNumInput(this)" /></div>
        </div>

        <div id="dmnFields" class="form-grid hidden" style="grid-column: 1 / -1">
          ${isOut ? `
            <div><label>Chọn Lô DMN xuất (FIFO/FEFO) *</label><select name="dmn_lot_id" id="vLotId"></select></div>
          ` : `
            <div><label>Số lô *</label><input name="lot_no" placeholder="VD: LO-2026-01" /></div>
            <div><label>Ngày sản xuất</label><input type="date" name="mfg_date" value="${todayStr()}" /></div>
            <div><label>Hạn sử dụng</label><input type="date" name="exp_date" /></div>
            <div><label>Quy cách</label><input name="spec" value="Phuy / Thùng" /></div>
            <div><label>Vị trí kho</label><input name="location" value="Kho DMN" /></div>
          `}
          <div><label>Số lượng (Kg) *</label><input type="text" inputmode="decimal" name="dmn_qty" id="dmnQty" value="100" oninput="onNumInput(this)" /></div>
        </div>
      </div>

      <div style="margin-top:16px;display:flex;gap:8px;justify-content:flex-end">
        <button type="button" class="btn btn-sec" onclick="closeModal()">Hủy</button>
        <button type="button" class="btn" onclick="submitVoucher('${type}')">${isOut ? 'Xác nhận Xuất kho' : 'Xác nhận Nhập kho'}</button>
      </div>
    </form>
  `);
  onVoucherItemChange(type);
};

window.onVoucherItemChange = (type) => {
  const sel = document.getElementById('vItemId');
  const group = sel.options[sel.selectedIndex].getAttribute('data-group');
  const fuelDiv = document.getElementById('fuelFields');
  const dmnDiv = document.getElementById('dmnFields');
  if (group === 'FUEL') {
    fuelDiv.classList.remove('hidden');
    dmnDiv.classList.add('hidden');
  } else {
    fuelDiv.classList.add('hidden');
    dmnDiv.classList.remove('hidden');
    if (type === 'XUAT') {
      const lotSel = document.getElementById('vLotId');
      const lots = state.master.dmn_lots.filter((l) => l.item_id === Number(sel.value) && l.current_qty > 0);
      lotSel.innerHTML = lots.length
        ? lots.map((l) => `<option value="${l.id}">${l.lot_no} (NSX: ${l.mfg_date || '-'} · Tồn: ${fmt(l.current_qty)} Kg)</option>`).join('')
        : '<option value="">-- Hết tồn kho mặt hàng này --</option>';
    }
  }
};

window.onPumpSelect = (pumpId) => {
  const p = state.master.pumps.find((x) => x.id === Number(pumpId));
  if (p) {
    document.getElementById('mStart').value = fmtInput(p.meter_reading);
    if (p.tank_id) document.getElementById('vTankId').value = p.tank_id;
  }
};

window.calcPumpDiff = () => {
  const s = parseNum(document.getElementById('mStart')?.value);
  const e = parseNum(document.getElementById('mEnd')?.value);
  if (e > s) {
    document.getElementById('qtyActual').value = fmtInput(Number((e - s).toFixed(2)));
    calcV15();
  }
};

window.calcV15 = () => {
  const tt = parseNum(document.getElementById('qtyActual').value);
  const vcf = Number(document.getElementById('vcfInput').value || 1);
  document.getElementById('qty15').value = fmtInput(Number((tt * vcf).toFixed(2)));
};

window.submitVoucher = async (type) => {
  const fd = new FormData(document.getElementById('vForm'));
  const itemSel = document.getElementById('vItemId');
  const group = itemSel.options[itemSel.selectedIndex].getAttribute('data-group');
  const line = { item_id: Number(fd.get('item_id')) };

  if (group === 'FUEL') {
    line.tank_id = Number(fd.get('tank_id'));
    line.pump_id = fd.get('pump_id') ? Number(fd.get('pump_id')) : null;
    line.pump_meter_start = parseNum(fd.get('pump_meter_start'));
    line.pump_meter_end = parseNum(fd.get('pump_meter_end'));
    line.qty_actual = parseNum(fd.get('qty_actual'));
    line.temp_c = Number(fd.get('temp_c') || 0);
    line.density_15 = Number(fd.get('density_15') || 0);
    line.vcf = Number(fd.get('vcf') || 1);
    line.qty_15 = parseNum(fd.get('qty_15'));
  } else {
    line.qty_actual = parseNum(fd.get('dmn_qty'));
    line.qty_15 = line.qty_actual;
    if (type === 'XUAT') line.dmn_lot_id = fd.get('dmn_lot_id') ? Number(fd.get('dmn_lot_id')) : null;
    else {
      line.lot_no = fd.get('lot_no');
      line.mfg_date = fd.get('mfg_date');
      line.exp_date = fd.get('exp_date');
      line.spec = fd.get('spec');
      line.location = fd.get('location');
    }
  }

  try {
    await api('/api/vouchers', {
      method: 'POST',
      body: JSON.stringify({
        voucher_no: fd.get('voucher_no'),
        voucher_type: type,
        voucher_date: fd.get('voucher_date'),
        order_id: fd.get('order_id') ? Number(fd.get('order_id')) : null,
        partner_id: fd.get('partner_id') ? Number(fd.get('partner_id')) : null,
        vehicle_plate: fd.get('vehicle_plate'),
        person_name: fd.get('person_name'),
        person_id_doc: fd.get('person_id_doc'),
        export_nature: fd.get('export_nature'),
        lines: [line],
      }),
    });
    closeModal();
    await loadMaster();
    showToast(`Đã ghi sổ phiếu ${type === 'NHAP' ? 'nhập' : 'xuất'} thành công!`);
    switchTab(state.tab === 'overview' ? 'overview' : type === 'NHAP' ? 'inbound' : 'outbound');
  } catch (e) { showToast(e.message, true); }
};

// 5. BỂ CHỨA
async function renderTanks(el) {
  const m = state.master;
  const logs = await api('/api/tank-logs');
  document.getElementById('topbarActions').innerHTML = `
    <button class="btn" onclick="openTankLogModal()">+ Ghi đo bể</button>
    <button class="btn btn-sec" onclick="openTransferModal()">Chuyển bể nội bộ</button>
    ${exportLink('/api/export/be-chua', 'Xuất Sổ Bể (Excel)')}
  `;

  el.innerHTML = `
    <div class="card">
      <h3>Danh sách 32 Bể chứa</h3>
      <div class="scroll">
        <table>
          <thead><tr><th>Bể</th><th>Loại bể</th><th>Chế độ</th><th>Mặt hàng</th><th>Dung tích</th><th>An toàn</th><th>Tồn sổ (15°C)</th><th>Tỷ lệ</th></tr></thead>
          <tbody>
            ${m.tanks.map((t) => `
              <tr>
                <td><b>${t.name}</b></td>
                <td>${t.tank_type}</td>
                <td><span class="badge ${t.mode === 'Dự trữ' ? 'warn' : t.mode === 'Sửa chữa' ? 'muted' : ''}">${t.mode}</span></td>
                <td>${t.item_name || '-'}</td>
                <td>${fmt(t.capacity_l)} L</td>
                <td>${fmt(t.safe_capacity_l)} L</td>
                <td><b>${fmt(t.current_qty_l15)} L</b></td>
                <td>${Math.round((t.current_qty_l15 / t.capacity_l) * 100)}%</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>

    <div class="card">
      <h3>Nhật ký Sổ Theo dõi bể chứa gần đây</h3>
      <div class="scroll">
        <table>
          <thead><tr><th>Ngày</th><th>Bể</th><th>Diễn giải</th><th>Cao (mm)</th><th>T°</th><th>VCF</th><th>Vtt</th><th>V15°C đo</th><th>Tồn sổ</th></tr></thead>
          <tbody>
            ${logs.slice(0, 20).map((l) => `
              <tr>
                <td>${l.log_date}</td><td><b>${l.tank_name}</b></td><td>${l.description || ''}</td>
                <td>${fmt(l.height_total_mm) || '-'}</td><td>${l.temp_c || '-'}</td><td>${l.vcf || '-'}</td>
                <td>${fmt(l.vtt)}</td><td>${fmt(l.v15)}</td><td>${fmt(l.book_v15)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

window.openTankLogModal = () => {
  const m = state.master;
  openModal('Ghi nhận Đo bể định kỳ (BE CHUA A 3)', `
    <form id="tankLogForm" class="form-grid">
      <div><label>Bể chứa</label><select name="tank_id">${m.tanks.map((t) => `<option value="${t.id}">${t.name} (${t.item_name || 'Trống'})</option>`).join('')}</select></div>
      <div><label>Ngày đo</label><input type="date" name="log_date" value="${todayStr()}" /></div>
      <div><label>Chiều cao toàn phần (mm)</label>${numInputHtml('name="height_total_mm"', 1800)}</div>
      <div><label>Chiều cao nước (mm)</label>${numInputHtml('name="height_water_mm"', 0)}</div>
      <div><label>Nhiệt độ (°C)</label><input type="number" step="0.1" name="temp_c" value="28" /></div>
      <div><label>Tỷ trọng 15°C</label><input type="number" step="0.0001" name="density_15" value="0.74" /></div>
      <div><label>Hệ số VCF</label><input type="number" step="0.0001" name="vcf" value="0.984" /></div>
      <div><label>Thể tích thực tế Vtt (L)</label>${numInputHtml('name="vtt" required', 15000)}</div>
    </form>
    <div style="margin-top:16px;display:flex;gap:8px;justify-content:flex-end">
      <button class="btn btn-sec" onclick="closeModal()">Hủy</button>
      <button class="btn" onclick="submitTankLog()">Lưu số đo bể</button>
    </div>
  `);
};

window.openTransferModal = () => {
  const m = state.master;
  openModal('Chuyển bể nội bộ', `
    <form id="transferForm" class="form-grid">
      <div><label>Từ bể</label><select name="from_tank_id">${m.tanks.filter((t) => t.current_qty_l15 > 0).map((t) => `<option value="${t.id}">${t.name} (${fmt(t.current_qty_l15)} L)</option>`).join('')}</select></div>
      <div><label>Sang bể</label><select name="to_tank_id">${m.tanks.map((t) => `<option value="${t.id}">${t.name} (${fmt(t.current_qty_l15)}/${fmt(t.safe_capacity_l)} L)</option>`).join('')}</select></div>
      <div><label>Số lượng chuyển (Lít 15°C)</label>${numInputHtml('name="qty_l15"', 2000)}</div>
      <div><label>Ngày chuyển</label><input type="date" name="log_date" value="${todayStr()}" /></div>
    </form>
    <div style="margin-top:16px;display:flex;gap:8px;justify-content:flex-end">
      <button class="btn btn-sec" onclick="closeModal()">Hủy</button>
      <button class="btn" onclick="submitTransfer()">Thực hiện chuyển bể</button>
    </div>
  `);
};

window.submitTankLog = async () => {
  const fd = new FormData(document.getElementById('tankLogForm'));
  const obj = Object.fromEntries(fd);
  obj.height_total_mm = parseNum(obj.height_total_mm);
  obj.height_water_mm = parseNum(obj.height_water_mm);
  obj.vtt = parseNum(obj.vtt);
  try {
    const r = await api('/api/tank-logs', { method: 'POST', body: JSON.stringify(obj) });
    closeModal();
    showToast(`Đã lưu số đo bể (V15°C = ${fmt(r.v15)} L, chênh lệch ${fmt(r.diff)} L)`);
    switchTab('tanks');
  } catch (e) { showToast(e.message, true); }
};

window.submitTransfer = async () => {
  const fd = new FormData(document.getElementById('transferForm'));
  const obj = Object.fromEntries(fd);
  obj.qty_l15 = parseNum(obj.qty_l15);
  try {
    await api('/api/tank-transfer', { method: 'POST', body: JSON.stringify(obj) });
    closeModal();
    await loadMaster();
    showToast('Đã chuyển bể thành công!');
    switchTab('tanks');
  } catch (e) { showToast(e.message, true); }
};

// 6. TRỤ BƠM
async function renderPumps(el) {
  const m = state.master;
  el.innerHTML = `
    <div class="card">
      <h3>Cấu hình & Chỉ số 3 Trụ bơm</h3>
      <div class="scroll">
        <table>
          <thead><tr><th>Tên trụ</th><th>Bể nguồn</th><th>Mặt hàng</th><th>Chỉ số công tơ</th><th>Trạng thái</th><th>Ngày kiểm định</th><th>Lưu</th></tr></thead>
          <tbody>
            ${m.pumps.map((p) => `
              <tr>
                <td><b>${p.name}</b></td>
                <td><select id="pt_${p.id}">${m.tanks.map((t) => `<option value="${t.id}" ${p.tank_id === t.id ? 'selected' : ''}>${t.name}</option>`).join('')}</select></td>
                <td><select id="pi_${p.id}">${m.items.filter((i) => i.group_type === 'FUEL').map((i) => `<option value="${i.id}" ${p.item_id === i.id ? 'selected' : ''}>${i.name}</option>`).join('')}</select></td>
                <td><input type="text" inputmode="decimal" id="pm_${p.id}" value="${fmtInput(p.meter_reading)}" oninput="onNumInput(this)" style="width:125px" /></td>
                <td><select id="ps_${p.id}"><option ${p.status === 'Hoạt động' ? 'selected' : ''}>Hoạt động</option><option ${p.status === 'Bảo trì' ? 'selected' : ''}>Bảo trì</option></select></td>
                <td><input type="date" id="pc_${p.id}" value="${p.last_calibrated_at || ''}" /></td>
                <td><button class="btn btn-sm" onclick="savePump(${p.id})">Cập nhật</button></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

window.savePump = async (id) => {
  try {
    await api(`/api/pumps/${id}`, {
      method: 'PUT',
      body: JSON.stringify({
        tank_id: Number(document.getElementById(`pt_${id}`).value),
        item_id: Number(document.getElementById(`pi_${id}`).value),
        meter_reading: parseNum(document.getElementById(`pm_${id}`).value),
        status: document.getElementById(`ps_${id}`).value,
        last_calibrated_at: document.getElementById(`pc_${id}`).value,
      }),
    });
    await loadMaster();
    showToast('Đã cập nhật trụ bơm!');
  } catch (e) { showToast(e.message, true); }
};

// 7. KHO DMN
async function renderDmn(el) {
  const lots = state.master.dmn_lots;
  document.getElementById('topbarActions').innerHTML = exportLink('/api/export/the-kho', 'Xuất Thẻ Kho DMN (Excel)');
  el.innerHTML = `
    <div class="card">
      <h3>Thẻ kho Dầu mỡ nhờn theo Lô & Ngày sản xuất (${lots.length} lô)</h3>
      <div class="scroll">
        <table>
          <thead><tr><th>Thẻ kho</th><th>Tên DMN</th><th>Số lô</th><th>Ngày SX</th><th>Hạn dùng</th><th>Ngày nhập</th><th>Quy cách</th><th>Vị trí</th><th>Tồn đầu</th><th>Tồn hiện tại</th></tr></thead>
          <tbody>
            ${lots.map((l) => `
              <tr>
                <td><b>${l.card_no || '-'}</b></td>
                <td>${l.item_name}</td>
                <td><span class="badge">${l.lot_no}</span></td>
                <td>${l.mfg_date || '-'}</td>
                <td>${l.exp_date || '-'}</td>
                <td>${l.import_date || '-'}</td>
                <td>${l.spec || '-'}</td>
                <td>${l.location || '-'}</td>
                <td>${fmt(l.opening_qty)} Kg</td>
                <td><b>${fmt(l.current_qty)} Kg</b></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

// 8. XE & RA VÀO KHO
async function renderGate(el) {
  const rows = await api('/api/gate-logs');
  document.getElementById('topbarActions').innerHTML = `
    <button class="btn" onclick="openGateModal()">+ Đăng ký xe / người</button>
    ${exportLink('/api/export/dang-ky-pt', 'Xuất Sổ Xe Ra/Vào (Excel)')}
  `;
  el.innerHTML = `
    <div class="card">
      <h3>Sổ Đăng ký Phương tiện, Người ra vào kho (${rows.length})</h3>
      <div class="scroll">
        <table>
          <thead><tr><th>Ngày</th><th>Tên người</th><th>Phương tiện</th><th>CCCD</th><th>Lý do</th><th>Giờ vào</th><th>Giờ ra</th><th>Thao tác</th></tr></thead>
          <tbody>
            ${rows.length ? rows.map((r) => `
              <tr>
                <td>${r.log_date}</td><td><b>${r.person_name}</b></td><td>${r.vehicle_plate || '-'}</td>
                <td>${r.cccd || '-'}</td><td>${r.reason}</td><td>${r.time_in || '-'}</td><td>${r.time_out || '-'}</td>
                <td>${!r.time_out ? `<button class="btn btn-sec btn-sm" onclick="markGateOut(${r.id})">Ghi giờ ra</button>` : ''}</td>
              </tr>
            `).join('') : '<tr><td colspan="8" class="muted">Chưa có lượt đăng ký ra vào nào.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

window.openGateModal = () => {
  openModal('Đăng ký Phương tiện / Người ra vào kho', `
    <form id="gateForm" class="form-grid">
      <div><label>Ngày</label><input type="date" name="log_date" value="${todayStr()}" /></div>
      <div><label>Tên người *</label><input name="person_name" required /></div>
      <div><label>Biển số xe / Phương tiện</label><input name="vehicle_plate" /></div>
      <div><label>CMND / CCCD</label><input name="cccd" /></div>
      <div><label>Lý do vào / ra</label><input name="reason" required value="Giao nhận hàng" /></div>
      <div><label>Giờ vào</label><input name="time_in" value="${new Date().toTimeString().slice(0,5)}" /></div>
      <div><label>Giờ ra</label><input name="time_out" /></div>
    </form>
    <div style="margin-top:16px;display:flex;gap:8px;justify-content:flex-end">
      <button class="btn btn-sec" onclick="closeModal()">Hủy</button>
      <button class="btn" onclick="submitGate()">Ghi sổ cổng</button>
    </div>
  `);
};

window.submitGate = async () => {
  const fd = new FormData(document.getElementById('gateForm'));
  try {
    await api('/api/gate-logs', { method: 'POST', body: JSON.stringify(Object.fromEntries(fd)) });
    closeModal();
    showToast('Đã ghi sổ ra vào kho!');
    switchTab('gate');
  } catch (e) { showToast(e.message, true); }
};

window.markGateOut = async (id) => {
  await api(`/api/gate-logs/${id}`, { method: 'PUT', body: JSON.stringify({ time_out: new Date().toTimeString().slice(0, 5) }) });
  switchTab('gate');
};

// 9. BẢO QUẢN
async function renderMaintenance(el) {
  const rows = await api('/api/maintenance-logs');
  document.getElementById('topbarActions').innerHTML = `<button class="btn" onclick="openMaintModal()">+ Ghi nhật ký bảo quản</button>`;
  el.innerHTML = `
    <div class="card">
      <h3>Nhật ký Bảo quản & Kiểm tra (${rows.length})</h3>
      <div class="scroll">
        <table>
          <thead><tr><th>Ngày</th><th>Loại</th><th>Đối tượng</th><th>Công việc</th><th>Kết quả</th><th>Kiến nghị</th></tr></thead>
          <tbody>
            ${rows.length ? rows.map((r) => `<tr><td>${r.log_date}</td><td>${r.target_type}</td><td><b>${r.target_name}</b></td><td>${r.task}</td><td>${r.result}</td><td>${r.recommendation || '-'}</td></tr>`).join('') : '<tr><td colspan="6" class="muted">Chưa có nhật ký bảo quản.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

window.openMaintModal = () => {
  openModal('Ghi Nhật ký Bảo quản & Kiểm tra', `
    <form id="maintForm" class="form-grid">
      <div><label>Ngày</label><input type="date" name="log_date" value="${todayStr()}" /></div>
      <div><label>Đối tượng</label><select name="target_type"><option value="BE">Bể chứa</option><option value="TRU">Trụ bơm</option><option value="DMN">Kho DMN</option><option value="KHO">An toàn PCCC / Kho</option></select></div>
      <div><label>Tên cụ thể *</label><input name="target_name" required placeholder="VD: Bể 10 / Trụ 01" /></div>
      <div><label>Nội dung công việc *</label><input name="task" required placeholder="Kiểm tra van, vệ sinh, lấy mẫu..." /></div>
      <div><label>Kết quả</label><input name="result" value="Đạt yêu cầu" /></div>
      <div><label>Kiến nghị</label><input name="recommendation" /></div>
    </form>
    <div style="margin-top:16px;display:flex;gap:8px;justify-content:flex-end">
      <button class="btn btn-sec" onclick="closeModal()">Hủy</button>
      <button class="btn" onclick="submitMaint()">Lưu nhật ký</button>
    </div>
  `);
};

window.submitMaint = async () => {
  const fd = new FormData(document.getElementById('maintForm'));
  await api('/api/maintenance-logs', { method: 'POST', body: JSON.stringify(Object.fromEntries(fd)) });
  closeModal();
  showToast('Đã lưu nhật ký bảo quản!');
  switchTab('maintenance');
};

// 10. KIỂM KÊ CUỐI THÁNG
async function renderInventory(el) {
  const invs = await api('/api/inventories');
  document.getElementById('topbarActions').innerHTML = `<button class="btn" onclick="openInventoryModal()">+ Lập Biên bản Kiểm kê (KK 26)</button>`;

  el.innerHTML = `
    <div class="card">
      <h3>Danh sách Biên bản Kiểm kê cuối tháng (${invs.length})</h3>
      <div class="scroll">
        <table>
          <thead><tr><th>Kỳ</th><th>Số BB</th><th>Ngày kiểm kê</th><th>Số bể/mục</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
          <tbody>
            ${invs.length ? invs.map((inv) => `
              <tr>
                <td><b>${inv.period}</b></td>
                <td>${inv.inv_no}</td>
                <td>${inv.inv_date}</td>
                <td>${inv.lines.length} mục</td>
                <td><span class="badge ${inv.status === 'DA_CHOT' ? '' : 'warn'}">${inv.status}</span></td>
                <td>
                  ${exportLink(`/api/export/kiem-ke/${inv.id}`, 'Xuất KK 26', 'btn btn-sec btn-sm')}
                  ${inv.status !== 'DA_CHOT' ? `<button class="btn btn-sm" onclick="closeInventory(${inv.id})">Chốt & Khóa sổ kỳ</button>` : ''}
                </td>
              </tr>
            `).join('') : '<tr><td colspan="6" class="muted">Chưa có biên bản kiểm kê nào. Bấm "+ Lập Biên bản Kiểm kê" để thực hiện.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

window.openInventoryModal = () => {
  const m = state.master;
  const period = m.settings.current_period || todayStr().slice(0, 7);
  const activeTanks = m.tanks.filter((t) => t.current_qty_l15 > 0 || t.mode !== 'Sửa chữa');

  openModal('Lập Biên bản Kiểm kê cuối tháng (KK 26)', `
    <div class="form-grid" style="margin-bottom:12px">
      <div><label>Kỳ kiểm kê (YYYY-MM)</label><input id="invPeriod" value="${period}" /></div>
      <div><label>Số biên bản</label><input id="invNo" value="01/BB-XD" /></div>
      <div><label>Ngày kiểm kê</label><input type="date" id="invDate" value="${todayStr()}" /></div>
    </div>
    <div class="scroll">
      <table>
        <thead><tr><th>Bể chứa</th><th>Mặt hàng</th><th>Cao (mm)</th><th>T°</th><th>VCF</th><th>Vtt (L)</th><th>Thực tế (15°C)</th><th>Tồn sổ</th><th>Chênh lệch</th></tr></thead>
        <tbody>
          ${activeTanks.map((t) => `
            <tr data-tank="${t.id}" data-item="${t.item_id || ''}" data-book="${t.current_qty_l15}">
              <td><b>${t.name}</b></td>
              <td>${t.item_name || '-'}</td>
              <td><input type="text" inputmode="decimal" class="inv-h" value="${fmtInput(t.last_height_mm || 0)}" oninput="onNumInput(this)" style="width:80px" /></td>
              <td><input type="number" step="0.1" class="inv-t" value="${t.last_temp || 28}" style="width:65px" /></td>
              <td><input type="number" step="0.0001" class="inv-vcf" value="${t.last_vcf || 0.984}" style="width:75px" /></td>
              <td><input type="text" inputmode="decimal" class="inv-vtt" value="${fmtInput(t.last_vtt || Math.round(t.current_qty_l15 / (t.last_vcf || 0.984)))}" style="width:95px" oninput="onNumInput(this);recalcInvRow(this)" /></td>
              <td><input type="text" inputmode="decimal" class="inv-act" value="${fmtInput(t.current_qty_l15)}" style="width:100px" oninput="onNumInput(this);recalcInvDiff(this)" /></td>
              <td>${fmt(t.current_qty_l15)}</td>
              <td class="inv-diff">0</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
    <div style="margin-top:16px;display:flex;gap:8px;justify-content:flex-end">
      <button class="btn btn-sec" onclick="closeModal()">Hủy</button>
      <button class="btn" onclick="saveInventory()">Lưu Biên bản Kiểm kê</button>
    </div>
  `);
};

window.recalcInvRow = (inp) => {
  const tr = inp.closest('tr');
  const vtt = parseNum(inp.value);
  const vcf = Number(tr.querySelector('.inv-vcf').value || 1);
  const actInp = tr.querySelector('.inv-act');
  actInp.value = fmtInput(Number((vtt * vcf).toFixed(2)));
  recalcInvDiff(actInp);
};

window.recalcInvDiff = (inp) => {
  const tr = inp.closest('tr');
  const book = Number(tr.getAttribute('data-book') || 0);
  const act = parseNum(inp.value);
  tr.querySelector('.inv-diff').textContent = fmt(act - book);
};

window.saveInventory = async () => {
  const rows = [...document.querySelectorAll('tr[data-tank]')].filter((tr) => tr.getAttribute('data-item'));
  const lines = rows.map((tr) => ({
    tank_id: Number(tr.getAttribute('data-tank')),
    item_id: Number(tr.getAttribute('data-item')),
    height_mm: parseNum(tr.querySelector('.inv-h').value),
    temp_c: Number(tr.querySelector('.inv-t').value || 0),
    vcf: Number(tr.querySelector('.inv-vcf').value || 1),
    vtt: parseNum(tr.querySelector('.inv-vtt').value),
    actual_qty: parseNum(tr.querySelector('.inv-act').value),
    book_qty: Number(tr.getAttribute('data-book') || 0),
  }));
  try {
    await api('/api/inventories', {
      method: 'POST',
      body: JSON.stringify({
        period: document.getElementById('invPeriod').value,
        inv_no: document.getElementById('invNo').value,
        inv_date: document.getElementById('invDate').value,
        lines,
      }),
    });
    closeModal();
    showToast('Đã lưu biên bản kiểm kê!');
    switchTab('inventory');
  } catch (e) { showToast(e.message, true); }
};

window.closeInventory = async (id) => {
  const adjust = confirm('Bạn có muốn điều chỉnh tồn sổ sách theo số kiểm kê thực tế không?\n(OK = Điều chỉnh & Khóa sổ | Cancel = Chỉ khóa sổ giữ nguyên tồn)');
  let reason = 'Khóa sổ định kỳ cuối tháng';
  if (adjust) {
    reason = prompt('Nhập căn cứ / lý do điều chỉnh tồn theo kiểm kê:', 'Theo Biên bản kiểm kê đã được thủ trưởng duyệt');
    if (!reason) return;
  }
  try {
    await api(`/api/inventories/${id}/close`, {
      method: 'POST',
      body: JSON.stringify({ apply_adjustment: adjust, reason }),
    });
    await loadMaster();
    showToast('Đã chốt kiểm kê & khóa sổ kỳ!');
    switchTab('inventory');
  } catch (e) { showToast(e.message, true); }
};

// 11. HAO HỤT THÁNG
async function renderLoss(el) {
  const period = state.master.settings.current_period || '2026-01';
  const r = await api(`/api/reports/loss?period=${period}`);
  document.getElementById('topbarActions').innerHTML = exportLink(`/api/export/hao-hut?period=${period}`, 'Xuất Báo cáo Hao hụt (Excel)');

  el.innerHTML = `
    <div class="grid">
      <div class="card kpi"><small>Tổng hao hụt định mức</small><strong>${fmt(r.total_allowed)} L</strong></div>
      <div class="card kpi"><small>Hao hụt thực tế (từ Kiểm kê)</small><strong>${fmt(r.total_actual_loss)} L</strong></div>
      <div class="card kpi"><small>So sánh (Rút + / Quá -)</small><strong style="color:${r.diff >= 0 ? '#087e70' : '#b91c1c'}">${r.diff >= 0 ? 'Rút ' : 'Quá '}${fmt(Math.abs(r.diff))} L</strong></div>
    </div>
    <div class="card">
      <h3>Phân tích hao hụt theo công đoạn & loại bể (Phụ lục 1B - Kỳ ${r.period})</h3>
      <div class="scroll">
        <table>
          <thead><tr><th>Công đoạn / Nhóm bể</th><th>KLCT Xăng (L)</th><th>ĐM Xăng (%)</th><th>HH ĐM Xăng (L)</th><th>KLCT Diesel (L)</th><th>ĐM Diesel (%)</th><th>HH ĐM Diesel (L)</th><th>Tổng HH ĐM (L)</th></tr></thead>
          <tbody>
            ${r.rows.map((x) => `
              <tr>
                <td><b>${x.label}</b></td>
                <td>${fmt(x.gasoline_qty)}</td><td>${x.gasoline_rate}%</td><td>${fmt(x.gasoline_allowed)}</td>
                <td>${fmt(x.diesel_qty)}</td><td>${x.diesel_rate}%</td><td>${fmt(x.diesel_allowed)}</td>
                <td><b>${fmt(x.total_allowed)} L</b></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

// 12. SỔ SÁCH & BÁO CÁO (XEM TRỰC TIẾP + XUẤT EXCEL)
async function renderReports(el) {
  const books = [
    { id: 'partner', label: 'Báo cáo NCC / Công ty' },
    { id: 'giao-nhan', label: '1. Sổ Giao / Nhận' },
    { id: 'nxt', label: '2. Sổ Nhập - Xuất - Tồn' },
    { id: 'be-chua', label: '3. Sổ Theo dõi bể' },
    { id: 'the-kho', label: '4. Thẻ kho DMN' },
    { id: 'dang-ky-pt', label: '5. Sổ Xe ra/vào' },
    { id: 'du-tru', label: '6. Sổ Dự trữ' },
  ];

  el.innerHTML = `
    <div class="tabs">
      ${books.map((b) => `<button class="${state.subReportTab === b.id ? 'active' : ''}" onclick="switchBookTab('${b.id}')">${b.label}</button>`).join('')}
    </div>
    <div id="bookView"></div>
  `;
  await renderBookView(state.subReportTab);
}

window.switchBookTab = async (id) => {
  state.subReportTab = id;
  document.querySelectorAll('.tabs button').forEach((btn, idx) => {
    const ids = ['partner', 'giao-nhan', 'nxt', 'be-chua', 'the-kho', 'dang-ky-pt', 'du-tru'];
    btn.classList.toggle('active', ids[idx] === id);
  });
  await renderBookView(id);
};

async function renderBookView(id) {
  const m = state.master;
  const period = m.settings.current_period || '2026-01';
  const box = document.getElementById('bookView');
  box.innerHTML = '<div class="card">Đang tải sổ...</div>';

  if (id === 'partner') {
    box.innerHTML = `
      <div class="card">
        <h3>Tra cứu Nhập theo NCC / Xuất theo Công ty</h3>
        <div class="form-grid">
          <div><label>Từ ngày</label><input type="date" id="rFrom" value="${period}-01" /></div>
          <div><label>Đến ngày</label><input type="date" id="rTo" value="${todayStr()}" /></div>
          <div><label>Đối tác (NCC / Công ty)</label>
            <select id="rPartner">
              <option value="">-- Tất cả đối tác --</option>
              ${m.partners.map((p) => `<option value="${p.id}">${p.name} (${p.type})</option>`).join('')}
            </select>
          </div>
          <div><label>Loại giao dịch</label>
            <select id="rType">
              <option value="">Tất cả (Nhập & Xuất)</option>
              <option value="NHAP">Chỉ Nhập từ NCC</option>
              <option value="XUAT">Chỉ Xuất cho Công ty / ĐV</option>
            </select>
          </div>
        </div>
        <div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn" onclick="runPartnerReport()">Xem báo cáo</button>
          ${exportLink('/api/export/bao-cao-doi-tac', 'Xuất Excel Báo cáo Đối tác')}
        </div>
        <div id="partnerResult" style="margin-top:14px"></div>
      </div>
    `;
    return runPartnerReport();
  }

  if (id === 'giao-nhan') {
    const rows = await api('/api/reports/giao-nhan');
    box.innerHTML = `
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
          <h3 style="margin:0">Sổ Đăng ký Giao / Nhận (${rows.length} dòng)</h3>
          ${exportLink('/api/export/giao-nhan', 'Xuất Excel Sổ Giao/Nhận', 'btn')}
        </div>
        <div class="scroll">
          <table>
            <thead><tr><th>Ngày</th><th>Loại</th><th>Số CT</th><th>Đối tác</th><th>Người giao/nhận</th><th>Số xe</th><th>Mặt hàng</th><th>ĐVT</th><th>SL TT</th><th>SL 15°C / Kg</th></tr></thead>
            <tbody>
              ${rows.length ? rows.map((r) => `
                <tr>
                  <td>${r.voucher_date}</td>
                  <td><span class="badge ${r.voucher_type === 'XUAT' ? 'warn' : ''}">${r.voucher_type === 'NHAP' ? 'Nhập' : 'Xuất'}</span></td>
                  <td><b>${r.voucher_no}</b></td><td>${r.partner_name || '-'}</td><td>${r.person_name || '-'}</td>
                  <td>${r.vehicle_plate || '-'}</td><td>${r.item_name}</td><td>${r.unit}</td>
                  <td>${fmt(r.qty_actual)}</td><td><b>${fmt(r.qty_15)}</b></td>
                </tr>
              `).join('') : '<tr><td colspan="10" class="muted">Chưa có phát sinh giao nhận.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;
  } else if (id === 'nxt') {
    const data = await api(`/api/reports/nxt?period=${period}`);
    box.innerHTML = `
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;flex-wrap:wrap;gap:8px">
          <h3 style="margin:0">Sổ Nhập - Xuất - Tồn (Kỳ <input id="nxtPeriodInp" value="${period}" style="width:90px;display:inline;padding:4px 8px" onchange="reloadNxtBook(this.value)" />)</h3>
          ${exportLink(`/api/export/nxt?period=${period}`, 'Xuất Excel Sổ NXT', 'btn')}
        </div>
        <div class="scroll" id="nxtBookTable">${renderNxtTable(data.rows)}</div>
      </div>
    `;
  } else if (id === 'be-chua') {
    const rows = await api('/api/tank-logs');
    box.innerHTML = `
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
          <h3 style="margin:0">Sổ Theo dõi bể chứa (${rows.length} dòng)</h3>
          ${exportLink('/api/export/be-chua', 'Xuất Excel Sổ Bể chứa', 'btn')}
        </div>
        <div class="scroll">
          <table>
            <thead><tr><th>Ngày đo</th><th>Bể</th><th>Nhiên liệu</th><th>Diễn giải</th><th>Cao (mm)</th><th>T°</th><th>VCF</th><th>Vtt (L)</th><th>V15°C (L)</th><th>Tồn sổ (L)</th></tr></thead>
            <tbody>
              ${rows.length ? rows.map((l) => `
                <tr>
                  <td>${l.log_date}</td><td><b>${l.tank_name}</b></td><td>${l.item_name || '-'}</td>
                  <td>${l.description || ''}</td><td>${fmt(l.height_total_mm) || '-'}</td><td>${l.temp_c || '-'}</td>
                  <td>${l.vcf || '-'}</td><td>${fmt(l.vtt)}</td><td>${fmt(l.v15)}</td><td>${fmt(l.book_v15)}</td>
                </tr>
              `).join('') : '<tr><td colspan="10" class="muted">Chưa có nhật ký đo bể.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;
  } else if (id === 'the-kho') {
    const lots = m.dmn_lots;
    box.innerHTML = `
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
          <h3 style="margin:0">Thẻ kho Dầu mỡ nhờn (${lots.length} lô)</h3>
          ${exportLink('/api/export/the-kho', 'Xuất Excel Thẻ kho DMN', 'btn')}
        </div>
        <div class="scroll">
          <table>
            <thead><tr><th>Thẻ kho</th><th>Tên DMN</th><th>Số lô</th><th>Ngày SX</th><th>Hạn dùng</th><th>Quy cách</th><th>Vị trí</th><th>Tồn đầu</th><th>Tồn hiện tại</th></tr></thead>
            <tbody>
              ${lots.map((l) => `
                <tr>
                  <td><b>${l.card_no || '-'}</b></td><td>${l.item_name}</td><td><span class="badge">${l.lot_no}</span></td>
                  <td>${l.mfg_date || '-'}</td><td>${l.exp_date || '-'}</td><td>${l.spec || '-'}</td>
                  <td>${l.location || '-'}</td><td>${fmt(l.opening_qty)} Kg</td><td><b>${fmt(l.current_qty)} Kg</b></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  } else if (id === 'dang-ky-pt') {
    const rows = await api('/api/gate-logs');
    box.innerHTML = `
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
          <h3 style="margin:0">Sổ Đăng ký Phương tiện, Người ra vào kho (${rows.length})</h3>
          ${exportLink('/api/export/dang-ky-pt', 'Xuất Excel Sổ Ra/Vào', 'btn')}
        </div>
        <div class="scroll">
          <table>
            <thead><tr><th>Ngày</th><th>Tên người</th><th>Phương tiện</th><th>CCCD</th><th>Lý do</th><th>Giờ vào</th><th>Giờ ra</th><th>Người gác</th></tr></thead>
            <tbody>
              ${rows.length ? rows.map((r) => `
                <tr>
                  <td>${r.log_date}</td><td><b>${r.person_name}</b></td><td>${r.vehicle_plate || '-'}</td>
                  <td>${r.cccd || '-'}</td><td>${r.reason}</td><td>${r.time_in || '-'}</td><td>${r.time_out || '-'}</td><td>${r.guard_name || '-'}</td>
                </tr>
              `).join('') : '<tr><td colspan="8" class="muted">Chưa có lượt đăng ký ra vào kho.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;
  } else if (id === 'du-tru') {
    const rows = await api('/api/reports/du-tru');
    box.innerHTML = `
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
          <h3 style="margin:0">Sổ Dự trữ Xăng dầu & DMN (3-07/XD-14)</h3>
          ${exportLink('/api/export/du-tru', 'Xuất Excel Sổ Dự trữ', 'btn')}
        </div>
        <div class="scroll">
          <table>
            <thead><tr><th>STT</th><th>Mã hàng</th><th>Tên hàng</th><th>ĐVT</th><th>Phải có (ĐM)</th><th>Tồn bể Dự trữ</th><th>Tổng hiện có</th></tr></thead>
            <tbody>
              ${rows.map((r, i) => `
                <tr>
                  <td>${i + 1}</td><td>${r.code}</td><td><b>${r.name}</b></td><td>${r.unit}</td>
                  <td>${fmt(r.reserve_required)}</td><td>${fmt(r.tank_reserve_qty)}</td><td><b>${fmt(r.current_qty)}</b></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }
}

function renderNxtTable(rows) {
  return `
    <table>
      <thead><tr><th>STT</th><th>Mã hàng</th><th>Tên hàng</th><th>ĐVT</th><th>Tồn đầu kỳ</th><th>Nhập</th><th>Xuất</th><th>Tồn cuối kỳ</th></tr></thead>
      <tbody>
        ${rows.map((r, i) => `
          <tr>
            <td>${i + 1}</td><td>${r.code}</td><td><b>${r.name}</b></td><td>${r.unit}</td>
            <td>${fmt(r.opening_qty)}</td><td>${fmt(r.in_qty)}</td><td>${fmt(r.out_qty)}</td><td><b>${fmt(r.closing_qty)}</b></td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}

window.reloadNxtBook = async (p) => {
  const data = await api(`/api/reports/nxt?period=${p}`);
  document.getElementById('nxtBookTable').innerHTML = renderNxtTable(data.rows);
};

window.runPartnerReport = async () => {
  const from = document.getElementById('rFrom').value;
  const to = document.getElementById('rTo').value;
  const pid = document.getElementById('rPartner').value;
  const type = document.getElementById('rType').value;
  const qs = new URLSearchParams({ from, to, ...(pid ? { partner_id: pid } : {}), ...(type ? { type } : {}) }).toString();

  const data = await api(`/api/reports/partners?${qs}`);
  const box = document.getElementById('partnerResult');
  if (!data.summary.length) {
    box.innerHTML = '<div class="notice">Không có phát sinh nào trong khoảng thời gian đã chọn.</div>';
    return;
  }
  box.innerHTML = `
    <h4>Tổng hợp theo Đối tác & Mặt hàng</h4>
    <div class="scroll">
      <table>
        <thead><tr><th>Đối tác</th><th>Loại</th><th>Mặt hàng</th><th>ĐVT</th><th>Số chứng từ</th><th>Tổng số lượng</th><th>Thành tiền</th></tr></thead>
        <tbody>
          ${data.summary.map((s) => `
            <tr>
              <td><b>${s.partner_name}</b></td>
              <td><span class="badge ${s.voucher_type === 'XUAT' ? 'warn' : ''}">${s.voucher_type === 'NHAP' ? 'Nhập NCC' : 'Xuất ĐV'}</span></td>
              <td>${s.item_name}</td><td>${s.unit}</td><td>${s.voucher_count}</td>
              <td><b>${fmt(s.total_qty)}</b></td><td>${fmt(s.total_amount)} đ</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
};

// 13. CÀI ĐẶT & SAO LƯU
async function renderSettings(el) {
  const m = state.master;
  document.getElementById('topbarActions').innerHTML = `<button class="btn" onclick="openPartnerModal()">+ Thêm Đối tác (NCC / Công ty)</button>`;

  el.innerHTML = `
    <div class="card">
      <h3>Thông tin Kho & Kỳ làm việc</h3>
      <form id="setForm" class="form-grid">
        <div><label>Tên thủ kho</label><input name="manager_name" value="${m.settings.manager_name || 'Trường'}" /></div>
        <div><label>Tên đơn vị / Kho</label><input name="unit_name" value="${m.settings.unit_name || 'KHO XĂNG DẦU & DMN'}" /></div>
        <div><label>Kỳ đang làm việc (YYYY-MM)</label><input name="current_period" value="${m.settings.current_period || '2026-01'}" /></div>
      </form>
      <div style="margin-top:10px"><button class="btn" onclick="saveSettings()">Lưu cài đặt</button></div>
    </div>

    <div class="card">
      <h3>Sao lưu & Phục hồi Dữ liệu</h3>
      ${IS_STATIC_DEMO ? `
        <p class="muted">Đang chạy bản Demo trên GitHub Pages (dữ liệu lưu trên trình duyệt).</p>
        <button class="btn btn-sec" onclick="localStorage.removeItem('${DEMO_KEY}');location.reload()">Đặt lại dữ liệu Demo ban đầu</button>
      ` : `
        <p class="muted">Toàn bộ dữ liệu kho được lưu trong 1 file cơ sở dữ liệu SQLite nội bộ.</p>
        <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:center">
          <a class="btn" href="/api/backup">Tải file Sao lưu (.db)</a>
          <label style="margin:0"><input type="file" id="restoreFile" accept=".db" onchange="restoreDb(this)" /></label>
        </div>
      `}
    </div>

    <div class="card">
      <h3>Kỳ đã khóa sổ (${m.closed_periods.length})</h3>
      <div class="scroll">
        <table>
          <thead><tr><th>Kỳ</th><th>Thời điểm khóa</th><th>Ghi chú</th><th>Mở lại</th></tr></thead>
          <tbody>
            ${m.closed_periods.length ? m.closed_periods.map((c) => `
              <tr><td><b>${c.period}</b></td><td>${c.closed_at}</td><td>${c.note || ''}</td><td><button class="btn btn-sec btn-sm" onclick="reopenPeriod('${c.period}')">Mở khóa</button></td></tr>
            `).join('') : '<tr><td colspan="4" class="muted">Chưa có kỳ nào bị khóa.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

window.openPartnerModal = () => {
  openModal('Thêm Đối tác (NCC / Công ty)', `
    <form id="newPartnerForm" class="form-grid">
      <div><label>Tên NCC / Công ty *</label><input name="name" required /></div>
      <div><label>Loại</label><select name="type"><option value="NCC">Nhà cung cấp (NCC)</option><option value="KHACH">Công ty / Đơn vị nhận</option><option value="NOI_BO">Nội bộ</option></select></div>
      <div><label>Số điện thoại</label><input name="phone" /></div>
      <div><label>Địa chỉ</label><input name="address" /></div>
    </form>
    <div style="margin-top:16px;display:flex;gap:8px;justify-content:flex-end">
      <button class="btn btn-sec" onclick="closeModal()">Hủy</button>
      <button class="btn" onclick="addPartner()">+ Thêm đối tác</button>
    </div>
  `);
};

window.saveSettings = async () => {
  const fd = new FormData(document.getElementById('setForm'));
  await api('/api/settings', { method: 'POST', body: JSON.stringify(Object.fromEntries(fd)) });
  await loadMaster();
  showToast('Đã lưu cài đặt!');
};

window.addPartner = async () => {
  const fd = new FormData(document.getElementById('newPartnerForm'));
  try {
    await api('/api/partners', { method: 'POST', body: JSON.stringify(Object.fromEntries(fd)) });
    closeModal();
    await loadMaster();
    showToast('Đã thêm đối tác!');
    switchTab('settings');
  } catch (e) { showToast(e.message, true); }
};

window.reopenPeriod = async (period) => {
  const reason = prompt(`Nhập lý do mở lại kỳ ${period}:`);
  if (!reason) return;
  await api('/api/periods/reopen', { method: 'POST', body: JSON.stringify({ period, reason }) });
  await loadMaster();
  showToast(`Đã mở lại kỳ ${period}`);
  switchTab('settings');
};

window.restoreDb = async (input) => {
  const file = input.files[0];
  if (!file || !confirm('Phục hồi sẽ ghi đè dữ liệu hiện tại. Tiếp tục?')) return;
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  try {
    await api('/api/restore', { method: 'POST', body: JSON.stringify({ base64: btoa(bin) }) });
    await loadMaster();
    showToast('Đã phục hồi dữ liệu thành công!');
    switchTab('overview');
  } catch (e) { showToast(e.message, true); }
};

switchTab('overview');
