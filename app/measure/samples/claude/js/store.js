// 자료 보관과 계산
(function () {
  'use strict';

  var KEY = 'ledger-v1';
  var TYPE_LABEL = { income: '수입', expense: '지출' };

  var state = { entries: [], budgets: {}, nextSeq: 1 };

  function load() {
    var raw = null;
    try { raw = localStorage.getItem(KEY); } catch (e) { raw = null; }
    var data = null;
    if (raw) {
      try { data = JSON.parse(raw); } catch (e) { data = null; }
    }
    var entries = [];
    var budgets = {};
    if (Array.isArray(data)) {
      entries = data;
    } else if (data && typeof data === 'object') {
      if (Array.isArray(data.entries)) entries = data.entries;
      if (data.budgets && typeof data.budgets === 'object') budgets = data.budgets;
    }
    var maxSeq = 0;
    state.entries = [];
    entries.forEach(function (e) {
      if (!e || typeof e !== 'object') return;
      var r = validate({
        date: e.date, type: e.type, category: e.category,
        amount: e.amount, memo: e.memo == null ? '' : e.memo
      });
      if (!r.ok) return;
      var seq = Number(e.seq);
      if (!isFinite(seq) || seq <= 0) seq = 0;
      r.value.seq = seq;
      state.entries.push(r.value);
      if (seq > maxSeq) maxSeq = seq;
    });
    // seq가 없는 항목에는 순서대로 붙인다
    state.entries.forEach(function (e) {
      if (!e.seq) { maxSeq += 1; e.seq = maxSeq; }
    });
    state.nextSeq = Math.max(maxSeq + 1, Number(data && data.nextSeq) || 1);
    state.budgets = {};
    Object.keys(budgets).forEach(function (k) {
      var n = parseAmount(budgets[k]);
      if (n !== null && k.trim()) state.budgets[k.trim()] = n;
    });
  }

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify({
        entries: state.entries,
        budgets: state.budgets,
        nextSeq: state.nextSeq
      }));
    } catch (e) { /* 저장 실패는 무시 */ }
  }

  // 금액 읽기: 앞뒤 공백 무시, 쉼표 허용, 1 이상의 정수만
  function parseAmount(v) {
    if (typeof v === 'number') {
      return (Number.isInteger(v) && v >= 1 && v <= Number.MAX_SAFE_INTEGER) ? v : null;
    }
    if (typeof v !== 'string') return null;
    var s = v.trim().replace(/,/g, '');
    if (!/^\d+$/.test(s)) return null;
    var n = Number(s);
    if (!Number.isSafeInteger(n) || n < 1) return null;
    return n;
  }

  function isValidDate(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    var y = +s.slice(0, 4), m = +s.slice(5, 7), d = +s.slice(8, 10);
    if (m < 1 || m > 12 || d < 1) return false;
    var dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return d <= dim;
  }

  function charLen(s) { return Array.from(s).length; }

  // 항목 검사. { ok, value } 또는 { ok:false, error }
  function validate(input) {
    var date = typeof input.date === 'string' ? input.date.trim() : '';
    var type = input.type;
    var category = typeof input.category === 'string' ? input.category.trim() : '';
    var memo = typeof input.memo === 'string' ? input.memo.trim() : '';
    if (!date) return { ok: false, error: '날짜를 넣어 주세요.' };
    if (!isValidDate(date)) return { ok: false, error: '날짜가 올바르지 않습니다.' };
    if (type !== 'income' && type !== 'expense') return { ok: false, error: '구분을 골라 주세요.' };
    if (!category) return { ok: false, error: '분류를 넣어 주세요.' };
    var amount = parseAmount(input.amount);
    if (amount === null) return { ok: false, error: '금액은 1 이상의 정수로 넣어 주세요.' };
    if (charLen(memo) > 30) return { ok: false, error: '메모는 30자까지 넣을 수 있습니다.' };
    return { ok: true, value: { date: date, type: type, category: category, amount: amount, memo: memo } };
  }

  function sorted(list) {
    return list.slice().sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return b.seq - a.seq;
    });
  }

  function all() { return sorted(state.entries); }

  function find(seq) {
    for (var i = 0; i < state.entries.length; i++) {
      if (state.entries[i].seq === seq) return state.entries[i];
    }
    return null;
  }

  function add(value) {
    var e = {
      date: value.date, type: value.type, category: value.category,
      amount: value.amount, memo: value.memo, seq: state.nextSeq++
    };
    state.entries.push(e);
    save();
    return e;
  }

  function update(seq, value) {
    var e = find(seq);
    if (!e) return false;
    e.date = value.date; e.type = value.type; e.category = value.category;
    e.amount = value.amount; e.memo = value.memo;
    save();
    return true;
  }

  function remove(seq) {
    for (var i = 0; i < state.entries.length; i++) {
      if (state.entries[i].seq === seq) {
        var e = state.entries.splice(i, 1)[0];
        save();
        return e;
      }
    }
    return null;
  }

  // 지운 항목을 그대로(seq 포함) 되돌린다
  function restore(e) {
    if (!e || find(e.seq)) return false;
    state.entries.push(e);
    if (e.seq >= state.nextSeq) state.nextSeq = e.seq + 1;
    save();
    return true;
  }

  function sameKey(e) {
    return [e.date, e.type, e.category, String(e.amount), e.memo].join('\u0000');
  }

  function months() {
    var set = {};
    state.entries.forEach(function (e) { set[e.date.slice(0, 7)] = true; });
    return Object.keys(set).sort().reverse();
  }

  function filter(list, month, search) {
    var q = (search || '').toLowerCase();
    return list.filter(function (e) {
      if (month && month !== 'all' && e.date.slice(0, 7) !== month) return false;
      if (q) {
        var c = e.category.toLowerCase(), m = e.memo.toLowerCase();
        if (c.indexOf(q) === -1 && m.indexOf(q) === -1) return false;
      }
      return true;
    });
  }

  function totals(list) {
    var income = 0, expense = 0;
    list.forEach(function (e) {
      if (e.type === 'income') income += e.amount; else expense += e.amount;
    });
    return { income: income, expense: expense, balance: income - expense };
  }

  function byCategory(list) {
    var map = {};
    list.forEach(function (e) {
      if (e.type !== 'expense') return;
      map[e.category] = (map[e.category] || 0) + e.amount;
    });
    return Object.keys(map).map(function (k) { return { name: k, amount: map[k] }; })
      .sort(function (a, b) {
        if (a.amount !== b.amount) return b.amount - a.amount;
        return a.name.localeCompare(b.name, 'ko');
      });
  }

  // 그 달 그 분류의 지출 전체(검색과 무관)
  function monthCategoryExpense(month, category) {
    var sum = 0;
    state.entries.forEach(function (e) {
      if (e.type === 'expense' && e.category === category && e.date.slice(0, 7) === month) sum += e.amount;
    });
    return sum;
  }

  // 'warn' | 'over' | ''
  function budgetStatus(month, category) {
    if (!month || month === 'all') return '';
    var budget = state.budgets[category];
    if (!budget) return '';
    var spent = monthCategoryExpense(month, category);
    if (spent > budget) return 'over';
    if (spent * 100 >= budget * 80) return 'warn';
    return '';
  }

  function setBudget(category, amountInput) {
    var c = typeof category === 'string' ? category.trim() : '';
    if (!c) return { ok: false, error: '예산의 분류를 넣어 주세요.' };
    var n = parseAmount(amountInput);
    if (n === null) return { ok: false, error: '예산은 1 이상의 정수로 넣어 주세요.' };
    state.budgets[c] = n;
    save();
    return { ok: true };
  }

  function budgets() { return Object.assign({}, state.budgets); }

  function formatNumber(n) {
    var s = String(Math.abs(n));
    return s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  // 부호 있는 금액: 음수면 앞에 -
  function formatWon(n) {
    return (n < 0 ? '-' : '') + formatNumber(n) + '원';
  }

  window.Store = {
    TYPE_LABEL: TYPE_LABEL,
    load: load,
    save: save,
    parseAmount: parseAmount,
    validate: validate,
    all: all,
    find: find,
    add: add,
    update: update,
    remove: remove,
    restore: restore,
    sameKey: sameKey,
    months: months,
    filter: filter,
    totals: totals,
    byCategory: byCategory,
    budgetStatus: budgetStatus,
    setBudget: setBudget,
    budgets: budgets,
    formatNumber: formatNumber,
    formatWon: formatWon
  };
})();
