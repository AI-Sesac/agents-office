"use strict";

const LedgerStore = (() => {
  const storageKey = "ledger-v1";
  const stored = localStorage.getItem(storageKey);
  const state = stored ? JSON.parse(stored) : { entries: [], budgets: [], nextId: 1 };
  let deletedEntry = null;

  const formatter = new Intl.NumberFormat("ko-KR");
  const categories = new Intl.Collator("ko-KR");

  function persist() {
    localStorage.setItem(storageKey, JSON.stringify(state));
  }

  function parseAmount(value) {
    const digits = value.trim().replaceAll(",", "");
    if (!/^\d+$/.test(digits)) return null;
    const amount = BigInt(digits);
    return amount > 0n ? amount.toString() : null;
  }

  function validate({ date, type, category, amount, memo }) {
    if (!date) return { error: "날짜를 입력해 주세요." };
    const day = new Date(date);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith("0000") ||
        Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== date) {
      return { error: "올바른 날짜를 입력해 주세요." };
    }
    if (type !== "income" && type !== "expense") {
      return { error: "수입 또는 지출을 선택해 주세요." };
    }
    if (!category.trim()) return { error: "분류를 입력해 주세요." };
    amount = parseAmount(amount);
    if (amount === null) return { error: "금액은 1 이상의 정수여야 합니다." };
    if ([...memo].length > 30) return { error: "메모는 30자까지 입력할 수 있습니다." };
    return { entry: { date, type, category, amount, memo } };
  }

  function orderedEntries() {
    return [...state.entries].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  }

  function saveEntry(entry, id) {
    if (id === null) {
      state.entries.push({ ...entry, id: state.nextId++ });
    } else {
      const index = state.entries.findIndex(item => item.id === id);
      state.entries[index] = { ...entry, id };
    }
    persist();
  }

  function signature({ date, type, category, amount, memo }) {
    return JSON.stringify([date, type, category, amount, memo]);
  }

  function importEntries(entries) {
    const seen = new Set(state.entries.map(signature));
    let added = 0;
    for (const entry of entries) {
      const key = signature(entry);
      if (seen.has(key)) continue;
      seen.add(key);
      state.entries.push({ ...entry, id: state.nextId++ });
      added++;
    }
    if (added) persist();
    return added;
  }

  function removeEntry(id) {
    const index = state.entries.findIndex(item => item.id === id);
    [deletedEntry] = state.entries.splice(index, 1);
    persist();
  }

  function undoDelete() {
    if (deletedEntry === null) return;
    state.entries.push(deletedEntry);
    deletedEntry = null;
    persist();
  }

  function saveBudget(category, amount) {
    if (!category.trim()) return "분류를 입력해 주세요.";
    amount = parseAmount(amount);
    if (amount === null) return "예산은 1 이상의 정수여야 합니다.";

    const budget = state.budgets.find(item => item.category === category);
    if (budget) {
      budget.amount = amount;
    } else {
      state.budgets.push({ category, amount });
    }
    persist();
    return "";
  }

  function summarize(entries) {
    let income = 0n;
    let expense = 0n;
    const spending = new Map();
    for (const { type, category, amount } of entries) {
      const value = BigInt(amount);
      if (type === "income") {
        income += value;
      } else {
        expense += value;
        spending.set(category, (spending.get(category) ?? 0n) + value);
      }
    }
    return { income, expense, balance: income - expense, spending };
  }

  function categoryRows(visibleSpending, monthlySpending) {
    const budgets = new Map(state.budgets.map(({ category, amount }) => [category, BigInt(amount)]));
    const rows = [...visibleSpending].map(([name, amount]) => {
      const budget = budgets.get(name);
      const spent = monthlySpending?.get(name);
      let status = "";
      if (budget !== undefined && spent !== undefined) {
        if (spent > budget) status = "over";
        else if (spent * 5n >= budget * 4n) status = "warn";
      }
      return { name, amount, status };
    });
    return rows.sort((a, b) => {
      if (a.amount === b.amount) return categories.compare(a.name, b.name);
      return a.amount > b.amount ? -1 : 1;
    });
  }

  return {
    validate, orderedEntries, saveEntry, importEntries, removeEntry, undoDelete,
    canUndo: () => deletedEntry !== null,
    saveBudget, summarize, categoryRows,
    formatAmount: amount => formatter.format(BigInt(amount)) + "원"
  };
})();
