// Alpha Diwan calculator: Excel export with live formulas.
// No libraries: builds a plain .xlsx (zip, stored) in the browser.
(function (root) {
  'use strict';

  // ---------- zip (stored, no compression) ----------
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  function zip(files) {
    const enc = new TextEncoder(), parts = [], central = []; let off = 0;
    for (const [name, text] of files) {
      const nb = enc.encode(name), data = enc.encode(text), crc = crc32(data);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
      h.setUint16(10, 0, true); h.setUint16(12, 0x21, true); h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true);
      h.setUint16(26, nb.length, true); h.setUint16(28, 0, true);
      parts.push(new Uint8Array(h.buffer), nb, data);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
      c.setUint16(12, 0, true); c.setUint16(14, 0x21, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true);
      c.setUint16(28, nb.length, true); c.setUint32(42, off, true);
      central.push(new Uint8Array(c.buffer), nb);
      off += 30 + nb.length + data.length;
    }
    const cdSize = central.reduce((s, p) => s + p.length, 0);
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cdSize, true); e.setUint32(16, off, true);
    const all = parts.concat(central, [new Uint8Array(e.buffer)]);
    const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0)); let p = 0;
    for (const a of all) { out.set(a, p); p += a.length; }
    return out;
  }

  // ---------- sheet helpers ----------
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const col = n => { let s = ''; n++; while (n) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
  // style ids (see styles below)
  const S = { def: 0, title: 1, sub: 2, head: 3, label: 4, inNum: 5, inPct: 6, outNum: 7, outPct: 8, note: 9, num: 10, inText: 11, sect: 12, outBig: 13, pct: 14, link: 15, outText: 16 };
  function Sheet(name, opts) { this.name = name; this.rows = {}; this.cols = opts.cols || []; this.rtl = !!opts.rtl; this.merges = []; }
  Sheet.prototype.set = function (r, c, v, s) { (this.rows[r] = this.rows[r] || {})[c] = { v, s: s ?? 0 }; return `${col(c)}${r}`; };
  Sheet.prototype.xml = function () {
    const rowsXml = Object.keys(this.rows).map(Number).sort((a, b) => a - b).map(r => {
      const cells = Object.keys(this.rows[r]).map(Number).sort((a, b) => a - b).map(c => {
        const { v, s } = this.rows[r][c], ref = `${col(c)}${r}`;
        if (v === null || v === undefined || v === '') return `<c r="${ref}" s="${s}"/>`;
        if (typeof v === 'number') return `<c r="${ref}" s="${s}"><v>${v}</v></c>`;
        if (typeof v === 'object' && v.f) return `<c r="${ref}" s="${s}"><f>${esc(v.f)}</f></c>`;
        return `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
      }).join('');
      return `<row r="${r}">${cells}</row>`;
    }).join('');
    const cols = this.cols.length ? `<cols>${this.cols.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : '';
    const merges = this.merges.length ? `<mergeCells count="${this.merges.length}">${this.merges.map(m => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : '';
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetViews><sheetView workbookViewId="0" showGridLines="0"${this.rtl ? ' rightToLeft="1"' : ''}/></sheetViews><sheetFormatPr defaultRowHeight="16"/>${cols}<sheetData>${rowsXml}</sheetData>${merges}<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/></worksheet>`;
  };

  const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="2"><numFmt numFmtId="164" formatCode="#,##0"/><numFmt numFmtId="165" formatCode="0.00%"/></numFmts>
<fonts count="8">
<font><sz val="11"/><color rgb="FF1C1515"/><name val="Calibri"/><family val="2"/></font>
<font><b/><sz val="18"/><color rgb="FFEFE2C7"/><name val="Calibri"/><family val="2"/></font>
<font><sz val="10"/><color rgb="FFD9756D"/><name val="Calibri"/><family val="2"/></font>
<font><b/><sz val="11"/><color rgb="FFEFE2C7"/><name val="Calibri"/><family val="2"/></font>
<font><b/><sz val="11"/><color rgb="FF1C1515"/><name val="Calibri"/><family val="2"/></font>
<font><i/><sz val="9"/><color rgb="FF7A6E6E"/><name val="Calibri"/><family val="2"/></font>
<font><b/><sz val="12"/><color rgb="FFB4443B"/><name val="Calibri"/><family val="2"/></font>
<font><u/><sz val="9"/><color rgb="FFB4443B"/><name val="Calibri"/><family val="2"/></font>
</fonts>
<fills count="5">
<fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF171111"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFFFF4DC"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFF3E9D4"/><bgColor indexed="64"/></patternFill></fill>
</fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>
<border><left style="thin"><color rgb="FFD9C7A3"/></left><right style="thin"><color rgb="FFD9C7A3"/></right><top style="thin"><color rgb="FFD9C7A3"/></top><bottom style="thin"><color rgb="FFD9C7A3"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="17">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"><alignment vertical="center"/></xf>
<xf numFmtId="0" fontId="2" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
<xf numFmtId="0" fontId="3" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"><alignment wrapText="1" vertical="center"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"><alignment wrapText="1" vertical="center"/></xf>
<xf numFmtId="164" fontId="4" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="165" fontId="4" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="164" fontId="4" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>
<xf numFmtId="165" fontId="4" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>
<xf numFmtId="0" fontId="5" fillId="0" borderId="0" xfId="0" applyFont="1"><alignment wrapText="1" vertical="center"/></xf>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="0" fontId="4" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="0" fontId="6" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="164" fontId="6" fillId="4" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"/>
<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="0" fontId="7" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="4" fillId="4" borderId="0" xfId="0" applyFont="1" applyFill="1"><alignment wrapText="1" vertical="center"/></xf>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

  // ---------- the workbook ----------
  // o = {lang, market, cur, s (state), ltv (at target), exempt, vat, L (label fn), sources:[[text,url]], date}
  function build(o) {
    const L = o.L, s = o.s, rtl = o.lang === 'ar', names = [];
    const nm = (name, sheet, ref) => names.push([name, `'${sheet}'!$${ref.replace(/(\d+)/, '$$$1')}`]);
    const title = (sh, text, sub) => { sh.set(1, 0, text, S.title); for (let c = 1; c < sh.cols.length; c++) sh.set(1, c, '', S.title); sh.set(2, 0, sub, S.sub); for (let c = 1; c < sh.cols.length; c++) sh.set(2, c, '', S.sub); };
    const cur = o.cur;

    // Inputs
    const In = new Sheet(L('xShInputs'), { cols: [44, 18, 12, 70], rtl });
    title(In, 'Alpha Diwan · ' + L('xTitle'), `${L(o.market === 'ae' ? 'mAE' : 'mSA')} · ${o.date} · ${L('xInNote')}`);
    let r = 4;
    In.set(r, 0, L('xLabel'), S.head); In.set(r, 1, L('xValue'), S.head); In.set(r, 2, L('xUnit'), S.head); In.set(r, 3, L('xNote'), S.head); r++;
    const sect = t => { r++; In.set(r, 0, t, S.sect); r++; };
    const inp = (key, name, label, val, unit, note, pct) => {
      In.set(r, 0, label, S.label); In.set(r, 1, pct ? val / 100 : val, pct ? S.inPct : S.inNum); In.set(r, 2, unit, S.note); In.set(r, 3, note || '', S.note);
      nm(name, In.name, `B${r}`); r++;
    };
    const yrs = L('yrs');
    sect(L('gHome'));
    inp('price', 'in_Price', L('price'), s.price, cur, L(o.help.price));
    inp('rent', 'in_Rent', L('rent'), s.rent, `${cur} ${L('perYr')}`, L(o.help.rent));
    inp('years', 'in_Years', L('years'), Math.min(30, Math.max(1, Math.round(s.years))), yrs, L('xYearsNote'));
    sect(L('gLoan'));
    In.set(r, 0, L('buyerType'), S.label); In.set(r, 1, o.buyerLabel, S.inText); In.set(r, 3, L('xBuyerNote'), S.note); r++;
    inp('down', 'in_Down', L('down'), s.down, '%', L('xMinDown') + ' ' + Math.round((1 - o.ltv) * 100) + '%', true);
    inp('rate', 'in_Rate', L('rate'), s.rate, '%', L(o.help.rate), true);
    inp('tenor', 'in_Tenor', L('tenor'), s.tenor, yrs, L(o.help.tenor));
    sect(L('gCosts'));
    inp('transfer', 'in_Transfer', L(o.market === 'ae' ? 'transferAE' : 'transferSA'), s.transfer, '%', L(o.help.transfer), true);
    inp('exempt', 'in_Exempt', L('xExempt'), o.exempt, cur, L('xExemptNote'));
    inp('agent', 'in_Agent', L('agent'), s.agent, '%', L(o.help.agent), true);
    inp('vat', 'in_VAT', L('xVat'), o.vat * 100, '%', L('xVatNote'), true);
    inp('mreg', 'in_MReg', L('mreg'), o.market === 'ae' ? s.mreg : 0, '%', o.market === 'ae' ? L('hMreg') : '', true);
    inp('bank', 'in_Bank', L('bank'), s.bank, '%', L('hBank'), true);
    inp('fixed', 'in_Fixed', L('fixed'), s.fixed, cur, L(o.help.fixed));
    sect(L('gOwn'));
    inp('svc', 'in_Svc', L('svc'), s.svc, `${cur} ${L('perYr')}`, L(o.help.svc));
    inp('mnt', 'in_Mnt', L('mnt'), s.mnt, `${cur} ${L('perYr')}`, L('hMnt'));
    sect(L('gAssume'));
    inp('pg', 'in_PG', L('pg'), s.pg, '%', L('hPg'), true);
    inp('rg', 'in_RG', L('rg'), s.rg, '%', L('hRg'), true);
    inp('inv', 'in_Inv', L('inv'), s.inv, '%', L('hInv'), true);
    inp('sell', 'in_Sell', L('sell'), s.sell, '%', L('hSell'), true);
    sect(L('gYou'));
    inp('income', 'in_Income', L('income'), s.income, `${cur} ${L('perMo')}`, L('hIncome'));
    inp('debts', 'in_Debts', L('debts'), s.debts, `${cur} ${L('perMo')}`, '');
    inp('cash', 'in_Cash', L('cash'), s.cash, cur, '');
    inp('reserve', 'in_Reserve', L('reserve'), s.reserve, cur, L('hReserve'));
    inp('dbr', 'in_DBR', L('dbr'), s.dbr, '%', L(o.help.dbr), true);
    inp('ltv', 'in_LTV', L('xLtv'), o.ltv * 100, '%', L('xLtvNote'), true);
    inp('target', 'in_Target', L('target'), s.target, cur, L('hTarget'));
    r++; In.set(r, 0, L('xYellow'), S.note);

    // Model (monthly)
    const M = new Sheet(L('xShModel'), { cols: [8, 7, 15, 13, 13, 15, 14, 13, 16, 16, 16], rtl });
    title(M, L('xShModel'), L('xModelNote'));
    const mh = ['xMonth', 'xYear', 'xOpen', 'xInt', 'xPay', 'xClose', 'xOwn', 'xRentM', 'xPort', 'xValue2', 'xBuyNet'];
    mh.forEach((k, i) => M.set(4, i, L(k), S.head));
    const R0 = 5, N = 360, RN = R0 + N - 1;
    for (let i = 0; i < N; i++) {
      const rr = R0 + i, prev = rr - 1;
      M.set(rr, 0, i + 1, S.def);
      M.set(rr, 1, { f: `INT((A${rr}-1)/12)` }, S.def);
      M.set(rr, 2, { f: i === 0 ? 'calc_Loan' : `F${prev}` }, S.num);
      M.set(rr, 3, { f: `IF(AND(A${rr}<=in_Tenor*12,C${rr}>0.005),C${rr}*in_Rate/12,0)` }, S.num);
      M.set(rr, 4, { f: `IF(AND(A${rr}<=in_Tenor*12,C${rr}>0.005),MIN(calc_Pay,C${rr}+D${rr}),0)` }, S.num);
      M.set(rr, 5, { f: `C${rr}+D${rr}-E${rr}` }, S.num);
      M.set(rr, 6, { f: `E${rr}+(in_Svc+in_Mnt)/12` }, S.num);
      M.set(rr, 7, { f: `in_Rent/12*(1+in_RG)^B${rr}` }, S.num);
      M.set(rr, 8, { f: `${i === 0 ? 'calc_Upfront' : `I${prev}`}*(1+in_Inv/12)+(G${rr}-H${rr})` }, S.num);
      M.set(rr, 9, { f: `in_Price*(1+in_PG)^(A${rr}/12)` }, S.num);
      M.set(rr, 10, { f: `J${rr}*(1-in_Sell*(1+in_VAT))-F${rr}` }, S.num);
    }
    const rng = c => `'${M.name}'!$${c}$${R0}:$${c}$${RN}`;

    // Summary
    const Su = new Sheet(L('xShSummary'), { cols: [46, 20, 60], rtl });
    title(Su, 'Alpha Diwan · ' + L('xTitle'), L('xSumNote'));
    r = 4;
    const out = (label, f, style, name, note) => { Su.set(r, 0, label, S.label); Su.set(r, 1, { f }, style ?? S.outNum); if (note) Su.set(r, 2, note, S.note); if (name) nm(name, Su.name, `B${r}`); r++; };
    Su.set(r, 0, L('tRvb'), S.sect); r++;
    out(L('xLoan'), 'in_Price*(1-in_Down)', S.outNum, 'calc_Loan');
    out(L('sPay'), 'IF(calc_Loan>0,PMT(in_Rate/12,in_Tenor*12,-calc_Loan),0)', S.outNum, 'calc_Pay');
    out(L('xFees'), 'MAX(0,in_Price-in_Exempt)*in_Transfer+in_Price*in_Agent*(1+in_VAT)+calc_Loan*(in_MReg+in_Bank)+in_Fixed', S.outNum, 'calc_Fees');
    out(L('sUp'), 'in_Price*in_Down+calc_Fees', S.outNum, 'calc_Upfront');
    out(L('sOwnY1'), 'calc_Pay*12+in_Svc+in_Mnt');
    out(L('sRentY1'), 'in_Rent');
    out(L('xIntH'), `SUMIF(${rng('A')},"<="&in_Years*12,${rng('D')})`);
    out(L('buyer'), `INDEX(${rng('K')},in_Years*12)`, S.outBig, 'calc_Buyer', L('buyerD'));
    out(L('renter'), `INDEX(${rng('I')},in_Years*12)`, S.outBig, 'calc_Renter', L('renterD'));
    out(L('xDiff'), 'calc_Buyer-calc_Renter', S.outNum, 'calc_Diff', L('xDiffNote'));
    Su.set(r, 0, L('xVerdict'), S.label);
    Su.set(r, 1, { f: `IF(ABS(calc_Diff)<MAX(5000,in_Price*0.005),"${L('wEven')}",IF(calc_Diff>0,"${L('wBuy')}","${L('wRent')}"))` }, S.outText); r++;
    out(L('xBe'), `((calc_Renter+INDEX(${rng('F')},in_Years*12))/(in_Price*(1-in_Sell*(1+in_VAT))))^(1/in_Years)-1`, S.outPct, null, L('xBeNote'));
    out(L('sPtr'), 'IF(in_Rent>0,in_Price/in_Rent,0)', S.outNum, null, `${L('ptrLo')} · ${L('ptrMid')} · ${L('ptrHi')}`);
    r++;
    Su.set(r, 0, L('tAff'), S.sect); r++;
    out(L('xMaxPay'), 'in_Income*in_DBR-in_Debts', S.outNum, 'calc_MaxPay');
    out(L('aLoan'), 'IF(calc_MaxPay>0,PV(in_Rate/12,in_Tenor*12,-calc_MaxPay),0)', S.outNum, 'calc_LoanCap');
    out(L('aCashAvail'), 'MAX(0,in_Cash-in_Reserve)', S.outNum, 'calc_Avail');
    // cash-limited price, assuming the bank lends the full LTV
    Su.set(r, 0, L('xPa'), S.label); Su.set(r, 1, { f: 'IF((calc_Avail-in_Fixed)/((1-in_LTV)+in_Agent*(1+in_VAT)+in_LTV*(in_MReg+in_Bank))<=in_Exempt,(calc_Avail-in_Fixed)/((1-in_LTV)+in_Agent*(1+in_VAT)+in_LTV*(in_MReg+in_Bank)),(calc_Avail-in_Fixed+in_Transfer*in_Exempt)/((1-in_LTV)+in_Agent*(1+in_VAT)+in_LTV*(in_MReg+in_Bank)+in_Transfer))' }, S.num); nm('calc_Pa', Su.name, `B${r}`); r++;
    // income-limited price, when the loan is capped by the payment limit
    Su.set(r, 0, L('xPb'), S.label); Su.set(r, 1, { f: 'IF((calc_Avail+calc_LoanCap*(1-in_MReg-in_Bank)-in_Fixed)/(1+in_Agent*(1+in_VAT))<=in_Exempt,(calc_Avail+calc_LoanCap*(1-in_MReg-in_Bank)-in_Fixed)/(1+in_Agent*(1+in_VAT)),(calc_Avail+calc_LoanCap*(1-in_MReg-in_Bank)-in_Fixed+in_Transfer*in_Exempt)/(1+in_Agent*(1+in_VAT)+in_Transfer))' }, S.num); nm('calc_Pb', Su.name, `B${r}`); r++;
    out(L('xMaxPrice'), 'MAX(0,IF(in_LTV*calc_Pa<=calc_LoanCap,calc_Pa,calc_Pb))', S.outBig, null, L('xMaxPriceNote'));
    out(L('aTPay'), 'IF(MIN(in_LTV*in_Target,calc_LoanCap)>0,PMT(in_Rate/12,in_Tenor*12,-MIN(in_LTV*in_Target,calc_LoanCap)),0)', S.outNum, 'calc_TPay', L('aTarget'));
    out(L('aTDbr'), 'IF(in_Income>0,(calc_TPay+in_Debts)/in_Income,0)', S.outPct);
    r++;
    Su.set(r, 0, L('stressH'), S.sect); r++;
    ['thVal', 'thLoan', 'thCash', 'thGap'].forEach((k, i) => Su.set(r, i, L(k), S.head));
    Su.cols = [46, 20, 20, 20]; r++;
    [[1, 'atPrice'], [0.95, 'lower5'], [0.9, 'lower10']].forEach(([f, lab]) => {
      Su.set(r, 0, `${L(lab)}`, S.label);
      const V = `in_Target*${f}`, Ln = `MIN(in_LTV*${V},calc_LoanCap)`;
      Su.set(r, 1, { f: Ln }, S.outNum);
      Su.set(r, 2, { f: `in_Target-B${r}+MAX(0,in_Target-in_Exempt)*in_Transfer+in_Target*in_Agent*(1+in_VAT)+B${r}*(in_MReg+in_Bank)+in_Fixed` }, S.outNum);
      Su.set(r, 3, { f: `calc_Avail-C${r}` }, S.outNum);
      r++;
    });
    Su.set(r, 0, L('xGapNote'), S.note); r += 2;
    Su.set(r, 0, L('legal'), S.note); Su.merges.push(`A${r}:D${r}`);

    // Yearly
    const Y = new Sheet(L('xShYearly'), { cols: [10, 20, 20, 20], rtl });
    title(Y, L('xShYearly'), L('xYearlyNote'));
    ['xYear', 'buyer', 'renter', 'xDiff'].forEach((k, i) => Y.set(4, i, L(k), S.head));
    for (let y = 0; y <= 30; y++) {
      const rr = 5 + y;
      Y.set(rr, 0, y, S.def);
      Y.set(rr, 1, { f: y === 0 ? 'in_Price*(1-in_Sell*(1+in_VAT))-calc_Loan' : `INDEX(${rng('K')},${y * 12})` }, S.num);
      Y.set(rr, 2, { f: y === 0 ? 'calc_Upfront' : `INDEX(${rng('I')},${y * 12})` }, S.num);
      Y.set(rr, 3, { f: `B${rr}-C${rr}` }, S.num);
    }

    // Sources
    const So = new Sheet(L('xShSources'), { cols: [6, 110], rtl });
    title(So, L('srcH'), L('srcP'));
    o.sources.forEach(([t, u], i) => { So.set(4 + i * 2, 0, i + 1, S.def); So.set(4 + i * 2, 1, t, S.label); So.set(5 + i * 2, 1, u, S.link); });

    const sheets = [Su, In, Y, M, So];
    const wb = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView${rtl ? ' rightToLeft="1"' : ''}/></bookViews><sheets>${sheets.map((sh, i) => `<sheet name="${esc(sh.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><definedNames>${names.map(([n, ref]) => `<definedName name="${n}">${esc(ref)}</definedName>`).join('')}</definedNames><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`;
    const files = [
      ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`],
      ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`],
      ['docProps/core.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc('Alpha Diwan · ' + L('xTitle'))}</dc:title><dc:creator>Alpha Diwan</dc:creator></cp:coreProperties>`],
      ['xl/workbook.xml', wb],
      ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
      ['xl/styles.xml', STYLES],
      ...sheets.map((sh, i) => [`xl/worksheets/sheet${i + 1}.xml`, sh.xml()]),
    ];
    return zip(files);
  }

  root.ADExcel = { build };
})(typeof window !== 'undefined' ? window : globalThis);
