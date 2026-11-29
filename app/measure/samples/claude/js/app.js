// 화면
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };

  var form = $('entry-form');
  var dateEl = $('date');
  var typeEl = $('type');
  var categoryEl = $('category');
  var amountEl = $('amount');
  var memoEl = $('memo');
  var saveEl = $('save');
  var errorEl = $('error');
  var entriesEl = $('entries');
  var emptyEl = $('empty');
  var undoEl = $('undo');
  var monthEl = $('month');
  var searchEl = $('search');
  var sumIncomeEl = $('sum-income');
  var sumExpenseEl = $('sum-expense');
  var balanceEl = $('balance');
  var byCategoryEl = $('by-category');
  var budgetCategoryEl = $('budget-category');
  var budgetAmountEl = $('budget-amount');
  var budgetSaveEl = $('budget-save');
  var budgetErrorEl = $('budget-error');
  var exportEl = $('export');
  var exportOutEl = $('export-out');
  var importInEl = $('import-in');
  var importEl = $('import');
  var importResultEl = $('import-result');

  var editingSeq = null;
  var lastDeleted = null;

  function today() {
    var d = new Date();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return d.getFullYear() + '-' + m + '-' + day;
  }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function clearInputs() {
    categoryEl.value = '';
    amountEl.value = '';
    memoEl.value = '';
  }

  function stopEditing() {
    editingSeq = null;
    saveEl.textContent = '넣기';
  }

  function renderMonths() {
    var months = Store.months();
    var current = monthEl.value;
    while (monthEl.options.length > 1) monthEl.remove(1);
    months.forEach(function (m) {
      var o = document.createElement('option');
      o.value = m;
      o.textContent = m;
      monthEl.appendChild(o);
    });
    monthEl.value = months.indexOf(current) !== -1 ? current : 'all';
  }

  function renderEntries(list) {
    entriesEl.textContent = '';
    list.forEach(function (e) {
      var li = el('li', 'entry ' + (e.type === 'income' ? 'is-income' : 'is-expense'));
      li.setAttribute('data-entry', String(e.seq));
      li.appendChild(el('span', 'e-date', e.date));
      li.appendChild(el('span', 'e-type', Store.TYPE_LABEL[e.type]));
      li.appendChild(el('span', 'e-category', e.category));
      li.appendChild(el('span', 'e-amount', Store.formatWon(e.type === 'expense' ? -e.amount : e.amount)));
      var edit = el('button', 'e-edit', '고치기');
      edit.type = 'button';
      edit.setAttribute('data-seq', String(e.seq));
      var del = el('button', 'e-delete', '지우기');
      del.type = 'button';
      del.setAttribute('data-seq', String(e.seq));
      li.appendChild(edit);
      li.appendChild(del);
      li.appendChild(el('span', 'e-memo', e.memo));
      entriesEl.appendChild(li);
    });
    emptyEl.hidden = list.length > 0;
  }

  function renderTotals(list) {
    var t = Store.totals(list);
    sumIncomeEl.textContent = Store.formatWon(t.income);
    sumExpenseEl.textContent = Store.formatWon(t.expense);
    balanceEl.textContent = Store.formatWon(t.balance);
    balanceEl.classList.toggle('negative', t.balance < 0);
  }

  function renderByCategory(list, month) {
    byCategoryEl.textContent = '';
    Store.byCategory(list).forEach(function (c) {
      var li = el('li', 'cat');
      li.setAttribute('data-category', c.name);
      li.appendChild(el('span', 'c-name', c.name));
      li.appendChild(el('span', 'c-amount', Store.formatWon(c.amount)));
      var status = Store.budgetStatus(month, c.name);
      if (status) li.classList.add(status);
      byCategoryEl.appendChild(li);
    });
  }

  function render() {
    renderMonths();
    var month = monthEl.value;
    var list = Store.filter(Store.all(), month, searchEl.value);
    renderEntries(list);
    renderTotals(list);
    renderByCategory(list, month);
    undoEl.disabled = !lastDeleted;
  }

  form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var r = Store.validate({
      date: dateEl.value,
      type: typeEl.value,
      category: categoryEl.value,
      amount: amountEl.value,
      memo: memoEl.value
    });
    if (!r.ok) {
      errorEl.textContent = r.error;
      return;
    }
    errorEl.textContent = '';
    if (editingSeq !== null && Store.find(editingSeq)) {
      Store.update(editingSeq, r.value);
    } else {
      Store.add(r.value);
    }
    stopEditing();
    clearInputs();
    render();
  });

  entriesEl.addEventListener('click', function (ev) {
    var btn = ev.target.closest('button');
    if (!btn || !entriesEl.contains(btn)) return;
    var seq = Number(btn.getAttribute('data-seq'));
    if (btn.classList.contains('e-edit')) {
      var e = Store.find(seq);
      if (!e) return;
      editingSeq = seq;
      dateEl.value = e.date;
      typeEl.value = e.type;
      categoryEl.value = e.category;
      amountEl.value = String(e.amount);
      memoEl.value = e.memo;
      saveEl.textContent = '고치기';
      errorEl.textContent = '';
      categoryEl.focus();
    } else if (btn.classList.contains('e-delete')) {
      var removed = Store.remove(seq);
      if (!removed) return;
      lastDeleted = removed;
      if (editingSeq === seq) {
        stopEditing();
        clearInputs();
      }
      render();
    }
  });

  undoEl.addEventListener('click', function () {
    if (!lastDeleted) return;
    Store.restore(lastDeleted);
    lastDeleted = null;
    render();
  });

  document.addEventListener('keydown', function (ev) {
    if ((ev.key === 'Escape' || ev.key === 'Esc') && editingSeq !== null) {
      stopEditing();
      clearInputs();
      errorEl.textContent = '';
    }
  });

  monthEl.addEventListener('change', render);
  searchEl.addEventListener('input', render);

  budgetSaveEl.addEventListener('click', function () {
    var r = Store.setBudget(budgetCategoryEl.value, budgetAmountEl.value);
    if (!r.ok) {
      budgetErrorEl.textContent = r.error;
      return;
    }
    budgetErrorEl.textContent = '';
    budgetCategoryEl.value = '';
    budgetAmountEl.value = '';
    render();
  });

  exportEl.addEventListener('click', function () {
    exportOutEl.value = CSV.exportEntries(Store.all());
  });

  importEl.addEventListener('click', function () {
    var rows = CSV.parse(importInEl.value);
    var seen = {};
    Store.all().forEach(function (e) { seen[Store.sameKey(e)] = true; });
    var added = 0, skipped = 0, first = true;
    rows.forEach(function (r) {
      if (CSV.isBlankRow(r)) return;
      if (first) {
        first = false;
        if (CSV.isHeader(r)) return;
      }
      if (r.length !== 5) { skipped++; return; }
      var t = r[1].trim();
      var type = t === '수입' ? 'income' : t === '지출' ? 'expense' : null;
      if (!type) { skipped++; return; }
      var v = Store.validate({ date: r[0], type: type, category: r[2], amount: r[3], memo: r[4] });
      if (!v.ok) { skipped++; return; }
      var key = Store.sameKey(v.value);
      if (seen[key]) { skipped++; return; }
      seen[key] = true;
      Store.add(v.value);
      added++;
    });
    importResultEl.textContent = added + '건 가져옴, ' + skipped + '건 건너뜀';
    render();
  });

  Store.load();
  dateEl.value = today();
  typeEl.value = 'expense';
  saveEl.textContent = '넣기';
  render();
})();
