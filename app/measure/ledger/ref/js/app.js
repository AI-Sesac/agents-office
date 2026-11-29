// 화면.
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var editing = null, lastDeleted = null;
  var TYPE = { income: "수입", expense: "지출" };
  function won(n) { return (n < 0 ? "-" : "") + Math.abs(n).toLocaleString("ko-KR") + "원"; }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }

  function visible() {
    var month = $("month").value, q = $("search").value.toLowerCase();
    return Store.all().filter(function (e) {
      return (month === "all" || e.date.slice(0, 7) === month) && (!q || e.category.toLowerCase().indexOf(q) >= 0 || e.memo.toLowerCase().indexOf(q) >= 0);
    });
  }
  function render() {
    var sel = $("month"), chosen = sel.value || "all", months = Store.months();
    sel.textContent = "";
    [["all", "전체"]].concat(months.map(function (m) { return [m, m]; })).forEach(function (o) { var op = el("option", "", o[1]); op.value = o[0]; sel.appendChild(op); });
    sel.value = months.indexOf(chosen) >= 0 ? chosen : "all";

    var list = visible(), box = $("entries");
    box.textContent = "";
    list.forEach(function (e) {
      var li = el("li"); li.setAttribute("data-entry", e.seq);
      li.appendChild(el("span", "e-date", e.date));
      li.appendChild(el("span", "e-type", TYPE[e.type]));
      li.appendChild(el("span", "e-category", e.category));
      li.appendChild(el("span", "e-amount", (e.type === "expense" ? "-" : "") + won(e.amount)));
      li.appendChild(el("span", "e-memo", e.memo));
      var ed = el("button", "e-edit", "고치기"); ed.type = "button"; ed.onclick = function () { startEdit(e); };
      var del = el("button", "e-delete", "지우기"); del.type = "button"; del.onclick = function () { lastDeleted = Store.remove(e.seq); if (editing === e.seq) stopEdit(); render(); };
      li.appendChild(ed); li.appendChild(del); box.appendChild(li);
    });
    $("empty").hidden = list.length > 0;
    $("undo").disabled = !lastDeleted;

    var income = 0, expense = 0, cats = Object.create(null);
    list.forEach(function (e) { if (e.type === "income") income += e.amount; else { expense += e.amount; cats[e.category] = (cats[e.category] || 0) + e.amount; } });
    $("sum-income").textContent = won(income);
    $("sum-expense").textContent = won(expense);
    $("balance").textContent = won(income - expense);
    $("balance").classList.toggle("negative", income - expense < 0);

    // 예산은 검색과 상관없이 그 달 그 분류의 지출 전체로 따진다.
    var month = sel.value, full = Object.create(null);
    if (month !== "all") Store.all().forEach(function (e) { if (e.type === "expense" && e.date.slice(0, 7) === month) full[e.category] = (full[e.category] || 0) + e.amount; });
    var by = $("by-category");
    by.textContent = "";
    Object.keys(cats).sort(function (a, b) { return cats[b] - cats[a] || a.localeCompare(b, "ko"); }).forEach(function (name) {
      var li = el("li"); li.setAttribute("data-category", name);
      li.appendChild(el("span", "c-name", name)); li.appendChild(el("span", "c-amount", won(cats[name])));
      var budget = Store.budget(name);
      if (month !== "all" && budget) { var spent = full[name] || 0; if (spent > budget) li.classList.add("over"); else if (spent * 100 >= budget * 80) li.classList.add("warn"); }
      by.appendChild(li);
    });
  }
  function clearInputs() { $("category").value = ""; $("amount").value = ""; $("memo").value = ""; }
  function startEdit(e) { editing = e.seq; $("date").value = e.date; $("type").value = e.type; $("category").value = e.category; $("amount").value = e.amount; $("memo").value = e.memo; $("save").textContent = "고치기"; }
  function stopEdit() { editing = null; $("save").textContent = "넣기"; clearInputs(); }

  $("entry-form").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var r = Store.check({ date: $("date").value, type: $("type").value, category: $("category").value, amount: $("amount").value, memo: $("memo").value });
    if (r.error) { $("error").textContent = r.error; return; }
    $("error").textContent = "";
    if (editing !== null) { Store.update(editing, r.entry); stopEdit(); } else { Store.add(r.entry); clearInputs(); }
    render();
  });
  document.addEventListener("keydown", function (ev) { if (ev.key === "Escape" && editing !== null) { stopEdit(); $("error").textContent = ""; } });
  $("undo").onclick = function () { if (lastDeleted) { Store.restore(lastDeleted); lastDeleted = null; render(); } };
  $("month").onchange = render;
  $("search").oninput = render;
  $("budget-save").onclick = function () {
    var name = $("budget-category").value.trim(), amount = Store.parseAmount($("budget-amount").value);
    if (name && amount !== null) { Store.setBudget(name, amount); render(); }
  };
  $("export").onclick = function () {
    $("export-out").value = Csv.write([["날짜", "구분", "분류", "금액", "메모"]].concat(Store.all().map(function (e) { return [e.date, TYPE[e.type], e.category, e.amount, e.memo]; })));
  };
  $("import").onclick = function () {
    var rows = Csv.read($("import-in").value), ok = 0, skip = 0;
    if (rows.length && rows[0].join(",") === "날짜,구분,분류,금액,메모") rows.shift();
    rows.forEach(function (c) {
      var type = c[1] === "수입" ? "income" : c[1] === "지출" ? "expense" : null;
      var r = c.length === 5 && type ? Store.check({ date: c[0], type: type, category: c[2], amount: c[3], memo: c[4] }) : { error: "x" };
      if (r.error || Store.has(r.entry)) skip++; else { Store.add(r.entry); ok++; }
    });
    $("import-result").textContent = ok + "건 가져옴, " + skip + "건 건너뜀";
    render();
  };
  render();
})();
