// CSV 읽고 쓰기
(function () {
  'use strict';

  var HEADER = ['날짜', '구분', '분류', '금액', '메모'];

  function quote(v) {
    var s = String(v);
    if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function stringify(rows) {
    return rows.map(function (r) { return r.map(quote).join(','); }).join('\n');
  }

  // CSV 글을 줄(레코드) 배열로. 큰따옴표 안의 쉼표, 줄바꿈, "" 처리
  function parse(text) {
    var s = String(text || '');
    if (s.charCodeAt(0) === 0xFEFF) s = s.slice(1);
    var rows = [];
    var row = [];
    var field = '';
    var inQuotes = false;
    var i = 0;
    var n = s.length;
    while (i < n) {
      var ch = s[i];
      if (inQuotes) {
        if (ch === '"') {
          if (s[i + 1] === '"') { field += '"'; i += 2; continue; }
          inQuotes = false; i++; continue;
        }
        field += ch; i++; continue;
      }
      if (ch === '"') { inQuotes = true; i++; continue; }
      if (ch === ',') { row.push(field); field = ''; i++; continue; }
      if (ch === '\r' || ch === '\n') {
        row.push(field); rows.push(row); row = []; field = '';
        if (ch === '\r' && s[i + 1] === '\n') i++;
        i++; continue;
      }
      field += ch; i++;
    }
    if (field !== '' || row.length > 0) { row.push(field); rows.push(row); }
    return rows;
  }

  function isBlankRow(r) {
    return r.length === 1 && r[0].trim() === '';
  }

  function isHeader(r) {
    if (r.length !== HEADER.length) return false;
    for (var i = 0; i < HEADER.length; i++) {
      if (r[i].trim() !== HEADER[i]) return false;
    }
    return true;
  }

  function exportEntries(entries) {
    var rows = [HEADER.slice()];
    entries.forEach(function (e) {
      rows.push([e.date, e.type === 'income' ? '수입' : '지출', e.category, String(e.amount), e.memo]);
    });
    return stringify(rows);
  }

  window.CSV = {
    HEADER: HEADER,
    quote: quote,
    stringify: stringify,
    parse: parse,
    isBlankRow: isBlankRow,
    isHeader: isHeader,
    exportEntries: exportEntries
  };
})();
