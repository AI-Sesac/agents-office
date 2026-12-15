import { lang, tr } from "./i18n/lang";
import start from "./help/start.md?raw";
import rooms from "./help/rooms.md?raw";
import chat from "./help/chat.md?raw";
import confirm from "./help/confirm.md?raw";
import office from "./help/office.md?raw";
import settings from "./help/settings.md?raw";
import faq from "./help/faq.md?raw";
import startEn from "./help/start.en.md?raw";
import roomsEn from "./help/rooms.en.md?raw";
import chatEn from "./help/chat.en.md?raw";
import confirmEn from "./help/confirm.en.md?raw";
import officeEn from "./help/office.en.md?raw";
import settingsEn from "./help/settings.en.md?raw";
import faqEn from "./help/faq.en.md?raw";
import { shortcuts } from "./shortcuts";

export const HELP_TABS = {
  get start() { return tr().helpTabs.start; },
  get rooms() { return tr().helpTabs.rooms; },
  get chat() { return tr().helpTabs.chat; },
  get confirm() { return tr().helpTabs.confirm; },
  get office() { return tr().helpTabs.office; },
  get settings() { return tr().helpTabs.settings; },
  get keys() { return tr().helpTabs.keys; },
  get faq() { return tr().helpTabs.faq; },
};

export type HelpTab = keyof typeof HELP_TABS;
type HelpEntry = { title: string; text: string; id: string };
type HelpDoc = HelpEntry & { tab: HelpTab };

function sections(text: string, heading: RegExp) {
  return text.replace(/\r\n/g, "\n").trim().split(heading).filter(Boolean).map((section, index) => {
    const [title, ...body] = section.split("\n");
    return { title: title.replace(/^#+ /, ""), text: body.join("\n").trim(), id: String(index), level: title.startsWith("## ") ? 2 : 1 };
  });
}

const parseManual = (manual: Record<string, string>) => Object.fromEntries(
  Object.entries(manual).map(([tab, md]) => [
    tab, sections(md, /(?=^#{1,2} )/m).map((entry, index) => ({
      ...entry, id: `help-${tab}-${index}`,
    })),
  ]),
);

export function parseFaq(md: string) {
  return sections(md, /(?=^# )/m).map((group) => ({
    title: group.title,
    questions: sections(group.text, /(?=^## )/m).map((question) => ({
      ...question, id: `help-faq-${group.id}-${question.id}`,
    })),
  }));
}

export const HELP_MANUAL = parseManual({ start, rooms, chat, confirm, office, settings });
export const HELP_FAQ = parseFaq(faq);

const MANUAL_EN = parseManual({ start: startEn, rooms: roomsEn, chat: chatEn, confirm: confirmEn, office: officeEn, settings: settingsEn });
const FAQ_EN = parseFaq(faqEn);

export function helpContent() {
  return lang() === "en" ? { manual: MANUAL_EN, faq: FAQ_EN } : { manual: HELP_MANUAL, faq: HELP_FAQ };
}

export function helpKeys(windows: boolean) {
  const rows = shortcuts(windows).map((row, index) => ({ ...row, id: `help-key-${index}` }));
  return [...new Set(rows.map((row) => row.group))].map((group) => ({
    group, rows: rows.filter((row) => row.group === group),
  }));
}

export function helpDocs(windows: boolean): HelpDoc[] {
  const { manual, faq } = helpContent();
  return [
    ...Object.entries(manual).flatMap(([tab, entries]) => entries.map((entry) => ({ ...entry, tab: tab as HelpTab }))),
    ...helpKeys(windows).flatMap(({ rows }) => rows.map(({ label, keys, id }) => ({
      title: label, text: keys.map((chord) => chord.join(" ")).join(` ${tr().help.or} `), tab: "keys" as const, id,
    }))),
    ...faq.flatMap(({ questions }) => questions.map((question) => ({ ...question, tab: "faq" as const }))),
  ];
}

function plain(text: string) {
  return text.replace(/^\s*(?:#{1,6}|[-+*]|\d+\.|>) +/gm, "")
    .replace(/!?\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__|~~|\*|_|\x60+)(\S(?:[^\n]*?\S)?)\1/g, "$2")
    .replace(/\s+/g, " ").trim();
}

export function searchHelp(query: string, docs: HelpDoc[]) {
  const needle = plain(query).replace(/\s/g, "").toLowerCase();
  if (!needle) return [];
  return docs.flatMap((doc) => {
    const title = plain(doc.title);
    const excerpt = [title, plain(doc.text)].join(" ");
    const positions: number[] = [];
    const haystack = excerpt.replace(/\S/g, (char, index) => {
      const lower = char.toLowerCase();
      for (let i = 0; i < lower.length; i++) positions.push(index);
      return lower;
    }).replace(/\s/g, "");
    const index = haystack.indexOf(needle);
    if (index < 0) return [];
    const start = positions[index];
    const end = positions[index + needle.length - 1] + 1;
    const before = (start > 40 ? "…" : "") + excerpt.slice(Math.max(0, start - 40), start);
    const after = excerpt.slice(end, end + 40) + (end + 40 < excerpt.length ? "…" : "");
    const rank = end === title.length && start === 0 ? 0 : start < title.length ? 1 : 2;
    return [{ ...doc, title, before, match: excerpt.slice(start, end), after, rank }];
  }).sort((a, b) => a.rank - b.rank);
}
