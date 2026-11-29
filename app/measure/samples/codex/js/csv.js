"use strict";

const LedgerCsv = (() => {
  const header = ["날짜", "구분", "분류", "금액", "메모"];
  const types = new Map([["수입", "income"], ["지출", "expense"]]);

  function escape(value) {
    return /[",\r\n]/.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value;
  }

  function encode(entries) {
    const rows = entries.map(({ date, type, category, amount, memo }) => [
      date, type === "income" ? "수입" : "지출", category, amount, memo
    ]);
    return [header, ...rows].map(row => row.map(escape).join(",")).join("\n");
  }

  function* records(source) {
    let fields = [];
    let field = "";
    let mode = "plain";
    let start = 0;

    for (let index = 0; index <= source.length; index++) {
      const char = source[index];
      if (mode === "quoted") {
        if (char === '"') {
          if (source[index + 1] === '"') {
            field += '"';
            index++;
          } else {
            mode = "closed";
          }
        } else if (char !== undefined) {
          field += char;
        } else {
          const nextLine = source.slice(start).search(/[\r\n]/);
          if (nextLine !== -1) {
            index = start + nextLine;
            mode = "invalid";
          }
        }
        if (mode !== "invalid" && char !== undefined) continue;
      }

      const boundary = source[index];
      if (boundary === "\r" || boundary === "\n" || boundary === undefined) {
        if (source.slice(start, index).trim()) {
          yield mode === "invalid" || mode === "quoted" ? null : [...fields, field];
        }
        if (boundary === "\r" && source[index + 1] === "\n") index++;
        fields = [];
        field = "";
        mode = "plain";
        start = index + 1;
      } else if (mode !== "invalid") {
        if (boundary === ",") {
          fields.push(field);
          field = "";
          mode = "plain";
        } else if (mode === "closed") {
          mode = "invalid";
        } else if (boundary === '"') {
          mode = field === "" ? "quoted" : "invalid";
        } else {
          field += boundary;
        }
      }
    }
  }

  function decode(source) {
    const entries = [];
    let count = 0;
    let first = true;
    for (const row of records(source.replace(/^\uFEFF/, ""))) {
      const isHeader = first && row?.length === header.length &&
        header.every((value, index) => value === row[index]);
      first = false;
      if (isHeader) continue;
      count++;
      if (row?.length !== 5) continue;
      const [date, label, category, amount, memo] = row;
      const { entry } = LedgerStore.validate({ date, type: types.get(label), category, amount, memo });
      if (entry) entries.push(entry);
    }
    return { entries, count };
  }

  return { encode, decode };
})();
