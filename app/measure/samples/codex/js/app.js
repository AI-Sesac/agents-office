"use strict";

(() => {
  const get = id => document.getElementById(id);
  const form = get("entry-form");
  const fields = Object.fromEntries(
    ["date", "type", "category", "amount", "memo"].map(id => [id, get(id)])
  );
  const month = get("month");
  const search = get("search");
  const save = get("save");
  const error = get("error");
  const undo = get("undo");
  const balance = get("balance");
  const format = LedgerStore.formatAmount;
  let editingId = null;

  function element(tag, text, className) {
    const node = document.createElement(tag);
    node.textContent = text;
    node.className = className;
    return node;
  }

  function option(value, label) {
    const node = document.createElement("option");
    node.value = value;
    node.textContent = label;
    return node;
  }

  function resetEntryForm() {
    editingId = null;
    save.textContent = "넣기";
    error.textContent = "";
    for (const key of ["category", "amount", "memo"]) fields[key].value = "";
  }

  function editEntry(entry) {
    editingId = entry.id;
    for (const [key, input] of Object.entries(fields)) input.value = entry[key];
    save.textContent = "고치기";
    error.textContent = "";
    fields.category.focus();
  }

  function entryRow(entry) {
    const row = document.createElement("li");
    row.dataset.entry = entry.id;
    const isIncome = entry.type === "income";
    const edit = element("button", "고치기", "e-edit");
    const remove = element("button", "지우기", "e-delete");
    edit.type = remove.type = "button";
    edit.addEventListener("click", () => editEntry(entry));
    remove.addEventListener("click", () => {
      LedgerStore.removeEntry(entry.id);
      if (editingId === entry.id) resetEntryForm();
      render();
    });
    const actions = document.createElement("div");
    actions.className = "actions";
    actions.append(edit, remove);
    row.append(
      element("time", entry.date, "e-date"),
      element("span", isIncome ? "수입" : "지출", "e-type"),
      element("span", entry.category, "e-category"),
      element("span", (isIncome ? "" : "-") + format(entry.amount), "e-amount"),
      element("span", entry.memo, "e-memo"),
      actions
    );
    return row;
  }

  function categoryRow({ name, amount, status }) {
    const row = document.createElement("li");
    row.dataset.category = name;
    if (status) row.classList.add(status);
    row.append(element("span", name, "c-name"), element("span", format(amount), "c-amount"));
    return row;
  }

  function render() {
    const entries = LedgerStore.orderedEntries();
    const months = [...new Set(entries.map(entry => entry.date.slice(0, 7)))];
    const selected = months.includes(month.value) ? month.value : "all";
    month.replaceChildren(option("all", "전체"), ...months.map(value => option(value, value)));
    month.value = selected;

    const monthlyEntries = selected === "all"
      ? entries
      : entries.filter(entry => entry.date.startsWith(selected));
    const query = search.value.toLowerCase();
    const visible = monthlyEntries.filter(({ category, memo }) =>
      category.toLowerCase().includes(query) || memo.toLowerCase().includes(query)
    );
    const totals = LedgerStore.summarize(visible);
    const monthlySpending = selected === "all" ? null : LedgerStore.summarize(monthlyEntries).spending;

    get("entries").replaceChildren(...visible.map(entryRow));
    get("empty").hidden = visible.length > 0;
    undo.disabled = !LedgerStore.canUndo();

    get("sum-income").textContent = format(totals.income);
    get("sum-expense").textContent = format(totals.expense);
    balance.textContent = format(totals.balance);
    balance.classList.toggle("negative", totals.balance < 0n);

    const categories = LedgerStore.categoryRows(totals.spending, monthlySpending);
    get("by-category").replaceChildren(...categories.map(categoryRow));
  }

  form.addEventListener("submit", event => {
    event.preventDefault();
    const values = Object.fromEntries(Object.entries(fields).map(([key, input]) => [key, input.value]));
    const result = LedgerStore.validate(values);
    if (result.error) {
      error.textContent = result.error;
      return;
    }
    LedgerStore.saveEntry(result.entry, editingId);
    resetEntryForm();
    render();
  });

  form.addEventListener("keydown", event => {
    const tag = event.target.tagName;
    if (event.key === "Enter" && !event.isComposing &&
        (tag === "INPUT" || (tag === "TEXTAREA" && !event.shiftKey))) {
      event.preventDefault();
      form.requestSubmit(save);
    }
  });

  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && editingId !== null && !event.isComposing) resetEntryForm();
  });

  undo.addEventListener("click", () => {
    LedgerStore.undoDelete();
    render();
  });
  month.addEventListener("change", render);
  search.addEventListener("input", render);

  get("budget-form").addEventListener("submit", event => {
    event.preventDefault();
    const result = LedgerStore.saveBudget(get("budget-category").value, get("budget-amount").value);
    get("budget-message").textContent = result || "예산을 저장했습니다.";
    if (!result) render();
  });

  get("export").addEventListener("click", () => {
    get("export-out").value = LedgerCsv.encode(LedgerStore.orderedEntries());
  });

  get("import").addEventListener("click", () => {
    const { entries, count } = LedgerCsv.decode(get("import-in").value);
    const added = LedgerStore.importEntries(entries);
    get("import-result").textContent = added + "건 가져옴, " + (count - added) + "건 건너뜀";
    render();
  });

  render();
})();
