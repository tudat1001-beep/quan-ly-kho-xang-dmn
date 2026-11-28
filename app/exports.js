const ExcelJS = require('exceljs');

function styleHeaderRow(row, fillHex = 'FF103C45') {
  row.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, name: 'Times New Roman', size: 11 };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fillHex } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = {
      top: { style: 'thin' }, left: { style: 'thin' },
      bottom: { style: 'thin' }, right: { style: 'thin' },
    };
  });
  row.height = 26;
}

function styleDataRow(row) {
  row.eachCell((cell) => {
    cell.font = { name: 'Times New Roman', size: 11 };
    cell.border = {
      top: { style: 'thin' }, left: { style: 'thin' },
      bottom: { style: 'thin' }, right: { style: 'thin' },
    };
  });
}

async function exportVoucherExcel(voucher, lines, settings) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Phiếu Xuất');
  ws.pageSetup = { paperSize: 9, orientation: 'portrait' };

  ws.mergeCells('A1:D1');
  ws.getCell('A1').value = settings.unit_name || 'KHO XĂNG DẦU & DMN';
  ws.getCell('A1').font = { bold: true, size: 11, name: 'Times New Roman' };

  ws.mergeCells('E1:L1');
  ws.getCell('E1').value = voucher.voucher_type === 'XUAT' ? 'PHIẾU XUẤT XĂNG DẦU' : 'PHIẾU NHẬP XĂNG DẦU';
  ws.getCell('E1').font = { bold: true, size: 15, name: 'Times New Roman' };
  ws.getCell('E1').alignment = { horizontal: 'center' };

  ws.getCell('A3').value = `Số phiếu: ${voucher.voucher_no}`;
  ws.getCell('E3').value = `Ngày: ${voucher.voucher_date}`;
  ws.getCell('I3').value = `Theo lệnh số: ${voucher.order_no || '...'}`;

  ws.getCell('A4').value = `${voucher.voucher_type === 'XUAT' ? 'Đơn vị nhận' : 'Nhà cung cấp'}: ${voucher.partner_name || ''}`;
  ws.getCell('I4').value = `Số xe: ${voucher.vehicle_plate || ''}`;

  ws.getCell('A5').value = `Người giao/nhận: ${voucher.person_name || ''}`;
  ws.getCell('E5').value = `Giấy GT/CMT: ${voucher.person_id_doc || ''}`;
  ws.getCell('I5').value = `Tính chất: ${voucher.export_nature || ''}`;

  const headerRow = ws.getRow(7);
  headerRow.values = [
    'TT', 'Mã số', 'Tên hàng', 'ĐVT', 'Chất lượng',
    voucher.voucher_type === 'XUAT' ? 'Phải xuất (TT/Kg)' : 'Theo CT (TT/Kg)',
    'T° thực tế', 'Tỷ trọng 15°C', 'Hệ số VCF',
    voucher.voucher_type === 'XUAT' ? 'Thực xuất (15°C/Kg)' : 'Thực nhập (15°C/Kg)',
    'Đơn giá (đ)', 'Thành tiền (đ)'
  ];
  styleHeaderRow(headerRow);

  let totalQty = 0;
  let totalAmount = 0;
  lines.forEach((l, idx) => {
    const r = ws.getRow(8 + idx);
    r.values = [
      idx + 1, l.item_code, l.item_name, l.unit, l.quality || 'Loại 1',
      l.qty_actual, l.temp_c || '', l.density_15 || '', l.vcf || '',
      l.qty_15, l.unit_price, l.amount
    ];
    styleDataRow(r);
    totalQty += Number(l.qty_15 || 0);
    totalAmount += Number(l.amount || 0);
  });

  const sumRow = ws.getRow(8 + lines.length);
  sumRow.values = ['', '', 'TỔNG CỘNG', '', '', '', '', '', '', totalQty, '', totalAmount];
  styleDataRow(sumRow);
  sumRow.font = { bold: true, name: 'Times New Roman', size: 11 };

  const signRow = ws.getRow(11 + lines.length);
  signRow.getCell(1).value = 'NGƯỜI NHẬN';
  signRow.getCell(4).value = 'NGƯỜI GIAO';
  signRow.getCell(8).value = 'THỦ KHO';
  signRow.getCell(11).value = 'THỦ TRƯỞNG ĐƠN VỊ';
  signRow.font = { bold: true, name: 'Times New Roman', size: 11 };

  ws.columns.forEach((col, i) => {
    col.width = [6, 18, 28, 10, 10, 15, 10, 12, 10, 16, 14, 16][i] || 14;
  });

  return wb.xlsx.writeBuffer();
}

async function exportNxtExcel(period, rows) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Nhap-Xuat-Ton');
  ws.mergeCells('A1:H1');
  ws.getCell('A1').value = `BÁO CÁO NHẬP - XUẤT - TỒN KHO (KỲ ${period})`;
  ws.getCell('A1').font = { bold: true, size: 14, name: 'Times New Roman' };
  ws.getCell('A1').alignment = { horizontal: 'center' };

  const h = ws.getRow(3);
  h.values = ['STT', 'Mã hàng', 'Tên hàng', 'ĐVT', 'Tồn đầu kỳ', 'Nhập trong kỳ', 'Xuất trong kỳ', 'Tồn cuối kỳ'];
  styleHeaderRow(h);

  rows.forEach((item, idx) => {
    const r = ws.getRow(4 + idx);
    r.values = [idx + 1, item.code, item.name, item.unit, item.opening_qty, item.in_qty, item.out_qty, item.closing_qty];
    styleDataRow(r);
  });

  ws.columns = [
    { width: 6 }, { width: 22 }, { width: 32 }, { width: 12 },
    { width: 15 }, { width: 15 }, { width: 15 }, { width: 15 }
  ];
  return wb.xlsx.writeBuffer();
}

async function exportGiaoNhanExcel(rows) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('SO GIAO, NHAN');
  ws.mergeCells('A1:L1');
  ws.getCell('A1').value = 'SỔ ĐĂNG KÝ GIAO / NHẬN XĂNG DẦU & DMN';
  ws.getCell('A1').font = { bold: true, size: 14, name: 'Times New Roman' };
  ws.getCell('A1').alignment = { horizontal: 'center' };

  const h = ws.getRow(3);
  h.values = [
    'Ngày', 'Loại', 'Số CT', 'Diễn giải / Đối tác', 'Người giao/nhận',
    'Số xe', 'Lái xe', 'Tên hàng', 'ĐVT', 'SL TT / Kg', 'SL 15°C / Kg', 'Ghi chú'
  ];
  styleHeaderRow(h);

  rows.forEach((x, idx) => {
    const r = ws.getRow(4 + idx);
    r.values = [
      x.voucher_date, x.voucher_type === 'NHAP' ? 'Nhập' : 'Xuất', x.voucher_no,
      x.partner_name, x.person_name, x.vehicle_plate, x.driver_name,
      x.item_name, x.unit, x.qty_actual, x.qty_15, x.note || ''
    ];
    styleDataRow(r);
  });

  ws.columns.forEach((c, i) => { c.width = [12, 8, 12, 24, 18, 14, 16, 26, 10, 14, 14, 18][i] || 14; });
  return wb.xlsx.writeBuffer();
}

async function exportTankLogsExcel(rows) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('BE CHUA A 3');
  ws.mergeCells('A1:N1');
  ws.getCell('A1').value = 'SỔ THEO DÕI BỂ CHỨA XĂNG DẦU';
  ws.getCell('A1').font = { bold: true, size: 14, name: 'Times New Roman' };
  ws.getCell('A1').alignment = { horizontal: 'center' };

  const h = ws.getRow(3);
  h.values = [
    'Ngày đo', 'Bể', 'Nhiên liệu', 'Người đo', 'Diễn giải',
    'Chiều cao (mm)', 'Nước (mm)', 'Nhiệt độ', 'Tỷ trọng 15°C', 'VCF',
    'Vtt (L)', 'V15°C (L)', 'Tồn sổ (L)', 'Chênh lệch (L)'
  ];
  styleHeaderRow(h);

  rows.forEach((x, idx) => {
    const r = ws.getRow(4 + idx);
    r.values = [
      x.log_date, x.tank_name, x.item_name, x.measurer, x.description,
      x.height_total_mm, x.height_water_mm, x.temp_c, x.density_15, x.vcf,
      x.vtt, x.v15, x.book_v15, Number((x.v15 - x.book_v15).toFixed(2))
    ];
    styleDataRow(r);
  });

  ws.columns.forEach((c) => { c.width = 14; });
  return wb.xlsx.writeBuffer();
}

async function exportDmnLotsExcel(lots) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('THE KHO DMN');
  ws.mergeCells('A1:K1');
  ws.getCell('A1').value = 'THẺ KHO DẦU MỠ NHỜN (THEO LÔ)';
  ws.getCell('A1').font = { bold: true, size: 14, name: 'Times New Roman' };
  ws.getCell('A1').alignment = { horizontal: 'center' };

  const h = ws.getRow(3);
  h.values = [
    'Thẻ kho số', 'Tên DMN', 'Số lô', 'Ngày SX', 'Hạn dùng',
    'Ngày nhập', 'Quy cách', 'Chất lượng', 'Vị trí', 'Tồn đầu (Kg)', 'Tồn hiện tại (Kg)'
  ];
  styleHeaderRow(h);

  lots.forEach((x, idx) => {
    const r = ws.getRow(4 + idx);
    r.values = [
      x.card_no, x.item_name, x.lot_no, x.mfg_date, x.exp_date || '',
      x.import_date, x.spec, x.quality, x.location, x.opening_qty, x.current_qty
    ];
    styleDataRow(r);
  });

  ws.columns.forEach((c, i) => { c.width = [14, 28, 16, 12, 12, 12, 16, 12, 14, 14, 16][i] || 14; });
  return wb.xlsx.writeBuffer();
}

async function exportGateLogsExcel(rows) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('DANG KY RA VAO');
  ws.mergeCells('A1:I1');
  ws.getCell('A1').value = 'SỔ ĐĂNG KÝ PHƯƠNG TIỆN, NGƯỜI RA VÀO KHO';
  ws.getCell('A1').font = { bold: true, size: 14, name: 'Times New Roman' };
  ws.getCell('A1').alignment = { horizontal: 'center' };

  const h = ws.getRow(3);
  h.values = ['Ngày', 'Tên người', 'Phương tiện', 'CMND/CCCD', 'Lý do vào/ra', 'Giờ vào', 'Giờ ra', 'Người gác', 'Ghi chú'];
  styleHeaderRow(h);

  rows.forEach((x, idx) => {
    const r = ws.getRow(4 + idx);
    r.values = [x.log_date, x.person_name, x.vehicle_plate, x.cccd, x.reason, x.time_in, x.time_out, x.guard_name, x.note];
    styleDataRow(r);
  });

  ws.columns.forEach((c) => { c.width = 16; });
  return wb.xlsx.writeBuffer();
}

async function exportPartnerReportExcel(rows, title) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Bao_Cao_Doi_Tac');
  ws.mergeCells('A1:F1');
  ws.getCell('A1').value = title || 'BÁO CÁO NHẬP / XUẤT THEO ĐỐI TÁC';
  ws.getCell('A1').font = { bold: true, size: 14, name: 'Times New Roman' };
  ws.getCell('A1').alignment = { horizontal: 'center' };

  const h = ws.getRow(3);
  h.values = ['STT', 'Đối tác (NCC / Công ty)', 'Loại giao dịch', 'Mặt hàng', 'ĐVT', 'Tổng số lượng (15°C / Kg)'];
  styleHeaderRow(h);

  rows.forEach((x, idx) => {
    const r = ws.getRow(4 + idx);
    r.values = [idx + 1, x.partner_name, x.voucher_type === 'NHAP' ? 'Nhập từ NCC' : 'Xuất cho ĐV', x.item_name, x.unit, x.total_qty];
    styleDataRow(r);
  });

  ws.columns = [{ width: 6 }, { width: 28 }, { width: 16 }, { width: 30 }, { width: 12 }, { width: 22 }];
  return wb.xlsx.writeBuffer();
}

async function exportInventoryExcel(inv, lines) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('KK 26');
  ws.mergeCells('A1:L1');
  ws.getCell('A1').value = `BIÊN BẢN KIỂM KÊ XĂNG DẦU & DMN - SỐ ${inv.inv_no} (${inv.inv_date})`;
  ws.getCell('A1').font = { bold: true, size: 14, name: 'Times New Roman' };
  ws.getCell('A1').alignment = { horizontal: 'center' };

  const h = ws.getRow(3);
  h.values = [
    'Bể / Lô', 'Mặt hàng', 'ĐVT', 'Chiều cao (mm)', 'T° thực tế', 'Tỷ trọng 15°C',
    'VCF', 'Vtt (L)', 'Tồn thực tế', 'Tồn sổ sách', 'Chênh lệch (+/-)', 'Ghi chú'
  ];
  styleHeaderRow(h);

  lines.forEach((x, idx) => {
    const r = ws.getRow(4 + idx);
    r.values = [
      x.tank_name || x.lot_no || '-', x.item_name, x.unit,
      x.height_mm || '', x.temp_c || '', x.density_15 || '',
      x.vcf || '', x.vtt || '', x.actual_qty, x.book_qty, x.diff_qty, x.note || ''
    ];
    styleDataRow(r);
  });

  ws.columns.forEach((c) => { c.width = 15; });
  return wb.xlsx.writeBuffer();
}

async function exportLossReportExcel(report) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('BAO CAO HH');
  ws.mergeCells('A1:I1');
  ws.getCell('A1').value = `PHÂN TÍCH HAO HỤT XĂNG DẦU SO VỚI ĐỊNH MỨC - KỲ ${report.period}`;
  ws.getCell('A1').font = { bold: true, size: 14, name: 'Times New Roman' };
  ws.getCell('A1').alignment = { horizontal: 'center' };

  const h = ws.getRow(3);
  h.values = [
    'Công đoạn / Nhóm bể', 'KLCT Xăng (L)', 'ĐM Xăng (%)', 'HH ĐM Xăng (L)',
    'KLCT Diesel (L)', 'ĐM Diesel (%)', 'HH ĐM Diesel (L)', 'Tổng HH ĐM (L)', 'HH Thực tế (L)'
  ];
  styleHeaderRow(h);

  report.rows.forEach((x, idx) => {
    const r = ws.getRow(4 + idx);
    r.values = [
      x.label, x.gasoline_qty, x.gasoline_rate, x.gasoline_allowed,
      x.diesel_qty, x.diesel_rate, x.diesel_allowed, x.total_allowed, x.actual_loss || 0
    ];
    styleDataRow(r);
  });

  ws.columns.forEach((c, i) => { c.width = i === 0 ? 36 : 16; });
  return wb.xlsx.writeBuffer();
}

async function exportDuTruExcel(rows) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('SO Dutru');
  ws.mergeCells('A1:G1');
  ws.getCell('A1').value = 'SỔ DỰ TRỮ XĂNG DẦU & DMN (Số 3-07/XD-14)';
  ws.getCell('A1').font = { bold: true, size: 14, name: 'Times New Roman' };
  ws.getCell('A1').alignment = { horizontal: 'center' };

  const h = ws.getRow(3);
  h.values = ['TT', 'Tên hàng', 'ĐVT', 'Phải có (Định mức)', 'Hiện có', 'Chênh lệch (+/-)', 'Ghi chú'];
  styleHeaderRow(h);

  rows.forEach((x, idx) => {
    const r = ws.getRow(4 + idx);
    r.values = [idx + 1, x.name, x.unit, x.reserve_required, x.current_qty, Number((x.current_qty - x.reserve_required).toFixed(2)), x.note || ''];
    styleDataRow(r);
  });

  ws.columns = [{ width: 6 }, { width: 32 }, { width: 12 }, { width: 18 }, { width: 18 }, { width: 18 }, { width: 22 }];
  return wb.xlsx.writeBuffer();
}

module.exports = {
  exportVoucherExcel,
  exportNxtExcel,
  exportGiaoNhanExcel,
  exportTankLogsExcel,
  exportDmnLotsExcel,
  exportGateLogsExcel,
  exportPartnerReportExcel,
  exportInventoryExcel,
  exportLossReportExcel,
  exportDuTruExcel,
};
