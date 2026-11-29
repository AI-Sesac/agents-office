// CSV 읽고 쓰기.
var Csv = (function () {
  function cell(v) { v = String(v); return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
  function write(rows) { return rows.map(function (r) { return r.map(cell).join(","); }).join("\n"); }
  // 큰따옴표로 감싼 값 안의 쉼표, 줄바꿈, "" 를 읽는다.
  function read(text) {
    var rows = [], row = [], cur = "", quoted = false, i = 0, any = false;
    text = String(text).replace(/\r\n?/g, "\n");
    for (; i < text.length; i++) {
      var ch = text[i];
      if (quoted) {
        if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else quoted = false; }
        else cur += ch;
      } else if (ch === '"') { quoted = true; any = true; }
      else if (ch === ",") { row.push(cur); cur = ""; any = true; }
      else if (ch === "\n") { if (any || cur !== "") { row.push(cur); rows.push(row); } row = []; cur = ""; any = false; }
      else cur += ch;
    }
    if (any || cur !== "") { row.push(cur); rows.push(row); }
    return rows;
  }
  return { write: write, read: read };
})();
