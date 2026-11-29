// 자료 보관과 계산.
var Store = (function () {
  var KEY = "ledger-v1";
  var data = { entries: [], budgets: {}, seq: 0 };
  try { var saved = JSON.parse(localStorage.getItem(KEY)); if (saved && saved.entries) data = saved; } catch (e) {}
  function save() { localStorage.setItem(KEY, JSON.stringify(data)); }
  function parseAmount(text) {
    var s = String(text).trim().replace(/,/g, "");
    if (!/^\d+$/.test(s)) return null;
    var n = Number(s);
    return n >= 1 ? n : null;
  }
  // 올바르면 { entry }, 아니면 { error }.
  function check(raw) {
    var category = String(raw.category || "").trim();
    var memo = String(raw.memo || "");
    var amount = parseAmount(raw.amount);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raw.date || "")) return { error: "날짜를 넣어 주세요" };
    if (raw.type !== "income" && raw.type !== "expense") return { error: "구분이 올바르지 않아요" };
    if (!category) return { error: "분류를 넣어 주세요" };
    if (amount === null) return { error: "금액은 1 이상의 정수로 넣어 주세요" };
    if (Array.from(memo).length > 30) return { error: "메모는 30자까지예요" };
    return { entry: { date: raw.date, type: raw.type, category: category, amount: amount, memo: memo } };
  }
  function sorted() {
    return data.entries.slice().sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : b.seq - a.seq; });
  }
  function same(a, b) { return a.date === b.date && a.type === b.type && a.category === b.category && a.amount === b.amount && a.memo === b.memo; }
  return {
    check: check,
    all: sorted,
    add: function (e) { e.seq = ++data.seq; data.entries.push(e); save(); },
    update: function (seq, e) { data.entries.forEach(function (x) { if (x.seq === seq) Object.assign(x, e); }); save(); },
    remove: function (seq) { var gone = data.entries.filter(function (x) { return x.seq === seq; })[0]; data.entries = data.entries.filter(function (x) { return x.seq !== seq; }); save(); return gone; },
    restore: function (e) { data.entries.push(e); save(); },
    has: function (e) { return data.entries.some(function (x) { return same(x, e); }); },
    months: function () { var m = Object.create(null); data.entries.forEach(function (e) { m[e.date.slice(0, 7)] = 1; }); return Object.keys(m).sort().reverse(); },
    // 분류 이름이 constructor, __proto__ 같은 것이어도 되도록 목록으로 보관한다.
    budget: function (category) { var b = (data.budgetList || []).filter(function (x) { return x[0] === category; })[0]; return b ? b[1] : null; },
    setBudget: function (category, amount) { data.budgetList = (data.budgetList || []).filter(function (x) { return x[0] !== category; }).concat([[category, amount]]); save(); },
    parseAmount: parseAmount,
  };
})();
