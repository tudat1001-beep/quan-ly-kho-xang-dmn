const ExcelJS = require('exceljs');

const BORDER_THIN = {
  top: { style: 'thin' }, left: { style: 'thin' },
  bottom: { style: 'thin' }, right: { style: 'thin' },
};

function styleHeaderRow(row, fillHex = 'FFEDF4F5', textHex = 'FF103C45') {
  row.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: textHex }, name: 'Times New Roman', size: 11 };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fillHex } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = BORDER_THIN;
  });
  row.height = 28;
}

function styleDataRow(row) {
  row.eachCell((cell) => {
    cell.font = { name: 'Times New Roman', size: 11 };
    cell.border = BORDER_THIN;
    cell.alignment = { vertical: 'middle', wrapText: true };
  });
}

async function exportVoucherExcel(voucher, lines, settings) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(voucher.voucher_type === 'XUAT' ? 'Phiếu Xuất' : 'Phiếu Nhập');
  ws.pageSetup = { paperSize: 9, orientation: 'landscape' };

  ws.mergeCells('A1:D1');
  ws.getCell('A1').value = 'QC PHÒNG KHÔNG - KHÔNG QUÂN';
  ws.getCell('A1').font = { bold: true, size: 11, name: 'Times New Roman' };

  ws.mergeCells('E1:L1');
  ws.getCell('E1').value = voucher.voucher_type === 'XUAT' ? 'PHIẾU XUẤT XĂNG DẦU' : 'PHIẾU NHẬP XĂNG DẦU';
  ws.getCell('E1').font = { bold: true, size: 15, name: 'Times New Roman' };
  ws.getCell('E1').alignment = { horizontal: 'center' };

  ws.mergeCells('A2:D2');
  ws.getCell('A2').value = settings.unit_name || 'SƯ ĐOÀN - KHO XĂNG DẦU';
  ws.getCell('A2').font = { bold: true, size: 11, name: 'Times New Roman' };

  ws.getCell('A4').value = `Kho giao hàng: ${settings.unit_name || 'Kho Xăng dầu'}`;
  ws.getCell('F4').value = `Số: ${voucher.voucher_no}`;
  ws.getCell('J4').value = `Ngày: ${voucher.voucher_date}`;

  ws.getCell('A5').value = `${voucher.voucher_type === 'XUAT' ? 'Đơn vị nhận' : 'Nhà cung cấp'}: ${voucher.partner_name || ''}`;
  ws.getCell('J5').value = `Số xe: ${voucher.vehicle_plate || ''}`;

  ws.getCell('A6').value = `Tính chất ${voucher.voucher_type === 'XUAT' ? 'xuất' : 'nhập'}: ${voucher.export_nature || ''}`;
  ws.getCell('J6').value = `Lái xe: ${voucher.driver_name || voucher.person_name || ''}`;

  ws.getCell('A7').value = `Theo lệnh số: ${voucher.order_no || '...'}`;
  ws.getCell('F7').value = `Người giao/nhận: ${voucher.person_name || ''}`;
  ws.getCell('J7').value = `Giấy GT (CMT): ${voucher.person_id_doc || ''}`;

  const h1 = ws.getRow(9);
  h1.values = [
    'TT', 'MÃ SỐ', 'TÊN HÀNG', 'ĐVT', 'Chất lượng',
    voucher.voucher_type === 'XUAT' ? 'Phải xuất (lít TT, Kg)' : 'Theo CT (lít TT, Kg)',
    'T⁰ thực tế', 'Tỷ trọng 15ºC', 'Hệ số VCF',
    voucher.voucher_type === 'XUAT' ? 'Thực xuất (lít 15⁰C, Kg)' : 'Thực nhập (lít 15⁰C, Kg)',
    'Đơn giá (đồng)', 'Thành tiền (đồng)'
  ];
  styleHeaderRow(h1);

  let totalQty = 0;
  let totalAmount = 0;
  lines.forEach((l, idx) => {
    const r = ws.getRow(10 + idx);
    r.values = [
      idx + 1, l.item_code, l.item_name, l.unit, l.quality || 'Loại 1',
      l.qty_actual, l.temp_c || '', l.density_15 || '', l.vcf || '',
      l.qty_15, l.unit_price, l.amount
    ];
    styleDataRow(r);
    totalQty += Number(l.qty_15 || 0);
    totalAmount += Number(l.amount || 0);
  });

  const sumRow = ws.getRow(10 + lines.length);
  sumRow.values = ['', '', 'CỘNG', '', '', '', '', '', '', totalQty, '', totalAmount];
  styleDataRow(sumRow);
  sumRow.font = { bold: true, name: 'Times New Roman', size: 11 };

  ws.getCell(`A${12 + lines.length}`).value = `Ghi chú: ${voucher.note || ''}`;

  const signRow = ws.getRow(14 + lines.length);
  signRow.getCell(1).value = 'NGƯỜI NHẬN';
  signRow.getCell(4).value = 'NGƯỜI GIAO';
  signRow.getCell(8).value = 'NGƯỜI VIẾT PHIẾU';
  signRow.getCell(11).value = 'THỦ TRƯỞNG ĐƠN VỊ';
  signRow.font = { bold: true, name: 'Times New Roman', size: 11 };

  ws.columns.forEach((col, i) => {
    col.width = [5, 18, 28, 10, 11, 16, 10, 12, 10, 17, 14, 16][i] || 14;
  });

  return wb.xlsx.writeBuffer();
}

async function exportNxtExcel(period, rows) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Nhập-xuất-Tồn');
  ws.mergeCells('A1:H1');
  ws.getCell('A1').value = `SỔ NHẬP - XUẤT - TỒN XĂNG DẦU & DMN (KỲ ${period})`;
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
  ws.pageSetup = { paperSize: 9, orientation: 'landscape' };

  ws.mergeCells('A1:M1');
  ws.getCell('A1').value = 'SỔ ĐĂNG KÝ GIAO / NHẬN XĂNG DẦU & DMN';
  ws.getCell('A1').font = { bold: true, size: 14, name: 'Times New Roman' };
  ws.getCell('A1').alignment = { horizontal: 'center' };

  ws.mergeCells('D2:E2'); ws.getCell('D2').value = 'Phương tiện';
  ws.mergeCells('F2:G2'); ws.getCell('F2').value = 'Chứng từ';
  ws.mergeCells('H2:J2'); ws.getCell('H2').value = 'Số lượng nhập, xuất';
  ws.mergeCells('K2:L2'); ws.getCell('K2').value = 'Chiều cao thùng chứa NL của PT';
  styleHeaderRow(ws.getRow(2));

  const h = ws.getRow(3);
  h.values = [
    'Ngày tháng đăng ký', 'Diễn giải (Loại / Đối tác)', 'Tên người Giao/Nhận',
    'Số xe', 'Tên lái xe', 'Số', 'Ngày',
    'Tên N. liệu, DMN', 'Lít TT, Kg', 'Lít 15⁰C, Kg',
    'Lúc vào', 'Lúc ra', 'Ký nhận'
  ];
  styleHeaderRow(h);

  rows.forEach((x, idx) => {
    const r = ws.getRow(4 + idx);
    r.values = [
      x.voucher_date,
      `${x.voucher_type === 'NHAP' ? 'Nhập' : 'Xuất'} - ${x.partner_name || ''}`,
      x.person_name || '',
      x.vehicle_plate || '',
      x.driver_name || x.person_name || '',
      x.voucher_no,
      x.voucher_date,
      x.item_name,
      x.qty_actual,
      x.qty_15,
      x.gate_height_in || '',
      x.gate_height_out || '',
      ''
    ];
    styleDataRow(r);
  });

  ws.columns.forEach((c, i) => { c.width = [14, 24, 18, 13, 15, 12, 12, 26, 13, 14, 10, 10, 12][i] || 14; });
  return wb.xlsx.writeBuffer();
}

async function exportTankLogsExcel(rows) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('BE CHUA A 3');
  ws.pageSetup = { paperSize: 9, orientation: 'landscape' };

  ws.mergeCells('A1:R1');
  ws.getCell('A1').value = 'SỔ THEO DÕI BỂ CHỨA XĂNG DẦU';
  ws.getCell('A1').font = { bold: true, size: 14, name: 'Times New Roman' };
  ws.getCell('A1').alignment = { horizontal: 'center' };

  ws.mergeCells('D2:J2'); ws.getCell('D2').value = 'Số liệu đo tính xăng dầu tại bể chứa';
  ws.mergeCells('K2:M2'); ws.getCell('K2').value = 'Số lượng nhập vào';
  ws.mergeCells('N2:P2'); ws.getCell('N2').value = 'Số lượng xuất ra theo';
  styleHeaderRow(ws.getRow(2));

  const h = ws.getRow(3);
  h.values = [
    'Ngày, tháng', 'Người đo', 'Diễn giải (Bể / Mặt hàng)',
    'Cao toàn phần (mm)', 'Cao nước (mm)', 'T° thực tế', 'Tỷ trọng 15⁰C', 'Hệ số VCF',
    'Thể tích thực tế', 'Thể tích 15⁰C',
    'Theo giám định (L)', 'Thực nhập tại bể (L)', 'Chênh lệch (+/-)',
    'Đồng hồ lưu lượng (L)', 'Chứng từ (L)', 'Tại bể (L)',
    'Tồn sổ (L)', 'Chênh lệch (L)'
  ];
  styleHeaderRow(h);

  rows.forEach((x, idx) => {
    const r = ws.getRow(4 + idx);
    r.values = [
      x.log_date, x.measurer || 'Trường', `${x.tank_name} - ${x.description || ''}`,
      x.height_total_mm || '', x.height_water_mm || '', x.temp_c || '', x.density_15 || '', x.vcf || '',
      x.vtt || '', x.v15 || '',
      x.in_survey_l || '', x.in_tank_l || '', x.in_diff_l || '',
      x.out_meter_l || '', x.out_voucher_l || '', x.out_tank_l || '',
      x.book_v15 || '', Number(((x.v15 || 0) - (x.book_v15 || 0)).toFixed(2))
    ];
    styleDataRow(r);
  });

  ws.columns.forEach((c) => { c.width = 14; });
  return wb.xlsx.writeBuffer();
}

async function exportDmnLotsExcel(lots) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('THE KHO');
  ws.mergeCells('A1:K1');
  ws.getCell('A1').value = 'THẺ KHO DẦU MỠ NHỜN (THEO LÔ)';
  ws.getCell('A1').font = { bold: true, size: 14, name: 'Times New Roman' };
  ws.getCell('A1').alignment = { horizontal: 'center' };

  const h = ws.getRow(3);
  h.values = [
    'Thẻ kho số', 'Tên DMN', 'Số lô', 'Chế độ', 'Ngày SX', 'Hạn dùng',
    'Ngày nhập', 'Quy cách', 'Vị trí', 'Tồn đầu (Kg)', 'Tồn hiện tại (Kg)'
  ];
  styleHeaderRow(h);

  lots.forEach((x, idx) => {
    const r = ws.getRow(4 + idx);
    r.values = [
      x.card_no, x.item_name, x.lot_no, x.is_reserve ? 'Dự trữ' : 'Thường xuyên',
      x.mfg_date, x.exp_date || '', x.import_date, x.spec, x.location, x.opening_qty, x.current_qty
    ];
    styleDataRow(r);
  });

  ws.columns.forEach((c, i) => { c.width = [14, 28, 16, 13, 12, 12, 12, 16, 14, 14, 16][i] || 14; });
  return wb.xlsx.writeBuffer();
}

async function exportGateLogsExcel(rows) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('DANG KY PT');
  ws.mergeCells('A1:I1');
  ws.getCell('A1').value = 'SỔ ĐĂNG KÝ PHƯƠNG TIỆN, NGƯỜI RA VÀO KHO';
  ws.getCell('A1').font = { bold: true, size: 14, name: 'Times New Roman' };
  ws.getCell('A1').alignment = { horizontal: 'center' };

  const h = ws.getRow(3);
  h.values = ['Ngày, tháng', 'Tên người', 'Phương tiện', 'CMND, CCCD', 'Lý do vào, ra cổng', 'Giờ vào', 'Giờ ra', 'Người gác', 'Ký nhận / Ghi chú'];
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
  ws.pageSetup = { paperSize: 9, orientation: 'landscape' };

  ws.getCell('A1').value = 'PHÒNG HẬU CẦN KỸ THUẬT - SƯ ĐOÀN';
  ws.getCell('A2').value = 'BAN XĂNG DẦU';
  ws.getCell('K1').value = 'Số 1-08/XD-14';
  ws.getCell('A3').value = `Số: ${inv.inv_no}`;
  ws.mergeCells('E1:I1'); ws.getCell('E1').value = 'CỘNG HOÀ XÃ HỘI CHỦ NGHĨA VIỆT NAM';
  ws.mergeCells('E2:I2'); ws.getCell('E2').value = 'Độc lập - Tự do - Hạnh phúc';
  ws.mergeCells('D4:I4'); ws.getCell('D4').value = 'BIÊN BẢN KIỂM KÊ XĂNG DẦU';
  ws.getCell('D4').font = { bold: true, size: 14, name: 'Times New Roman' };
  ws.getCell('D4').alignment = { horizontal: 'center' };
  ws.getCell('A5').value = `Ngày kiểm kê: ${inv.inv_date} (Kỳ ${inv.period})`;

  const h = ws.getRow(7);
  h.values = [
    'Tên bể', 'Tên xăng dầu', 'Chiều cao (mm)', 'T° thực tế', 'Tỷ trọng 15°C',
    'Hệ số VCF', 'Vtt', 'V15°C thực tế', 'Tồn sổ sách', 'Thừa', 'Thiếu', 'Ghi chú'
  ];
  styleHeaderRow(h);

  lines.forEach((x, idx) => {
    const r = ws.getRow(8 + idx);
    const diff = Number((x.actual_qty - x.book_qty).toFixed(2));
    r.values = [
      x.tank_name || x.lot_no || '-', x.item_name,
      x.height_mm || '', x.temp_c || '', x.density_15 || '',
      x.vcf || '', x.vtt || '', x.actual_qty, x.book_qty,
      diff > 0 ? diff : 0, diff < 0 ? Math.abs(diff) : 0, x.note || ''
    ];
    styleDataRow(r);
  });

  ws.columns.forEach((c) => { c.width = 14; });
  return wb.xlsx.writeBuffer();
}

async function exportLossReportExcel(report) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('BAO CAO HH');
  ws.pageSetup = { paperSize: 9, orientation: 'landscape' };

  ws.getCell('A1').value = 'Phụ lục 1B';
  ws.mergeCells('C1:H1');
  ws.getCell('C1').value = `PHÂN TÍCH HAO HỤT XĂNG DẦU SO VỚI ĐỊNH MỨC (KỲ ${report.period})`;
  ws.getCell('C1').font = { bold: true, size: 14, name: 'Times New Roman' };
  ws.getCell('C1').alignment = { horizontal: 'center' };
  ws.getCell('I1').value = 'Số 2-03/XD-14';
  ws.getCell('H2').value = 'Đơn vị tính: Lít 15⁰C';

  const h = ws.getRow(4);
  h.values = [
    'DIỄN GIẢI (Công đoạn / Nhóm bể)', 'KLCT Xăng (L)', 'ĐM Xăng (%)', 'HH ĐM Xăng (L)',
    'KLCT Diesel (L)', 'ĐM Diesel (%)', 'HH ĐM Diesel (L)', 'Tổng HH ĐM (L)', 'HH Thực tế (L)'
  ];
  styleHeaderRow(h);

  report.rows.forEach((x, idx) => {
    const r = ws.getRow(5 + idx);
    r.values = [
      x.label, x.gasoline_qty, x.gasoline_rate, x.gasoline_allowed,
      x.diesel_qty, x.diesel_rate, x.diesel_allowed, x.total_allowed, x.actual_loss || 0
    ];
    styleDataRow(r);
  });

  ws.columns.forEach((c, i) => { c.width = i === 0 ? 40 : 16; });
  return wb.xlsx.writeBuffer();
}

async function exportDuTruExcel(rows) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('SO Dutru');
  ws.getCell('G1').value = 'Số 3-07/XD-14';
  ws.mergeCells('A1:F1');
  ws.getCell('A1').value = 'SỔ DỰ TRỮ XĂNG DẦU & DMN';
  ws.getCell('A1').font = { bold: true, size: 14, name: 'Times New Roman' };
  ws.getCell('A1').alignment = { horizontal: 'center' };
  ws.getCell('F2').value = 'ĐVT: N.liệu; Lít 15⁰C. Dầu mỡ; Kg';

  const h = ws.getRow(3);
  h.values = ['TT', 'DIỄN GIẢI (Tên hàng)', 'ĐVT', 'Phải có (Dự trữ ĐM)', 'Đang giữ Dự trữ', 'Tổng hiện có', 'Được phép xuất'];
  styleHeaderRow(h);

  rows.forEach((x, idx) => {
    const r = ws.getRow(4 + idx);
    r.values = [idx + 1, x.name, x.unit, x.reserve_required, x.reserve_held || 0, x.current_qty, x.allowed_export || 0];
    styleDataRow(r);
  });

  ws.columns = [{ width: 6 }, { width: 32 }, { width: 12 }, { width: 18 }, { width: 18 }, { width: 18 }, { width: 18 }];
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
