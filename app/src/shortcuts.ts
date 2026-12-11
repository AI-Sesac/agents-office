import { tr } from "./i18n/lang";
export function shortcuts(windows: boolean) {
  const t = tr();
  const mod = windows ? "Ctrl" : "⌘";
  return [
    { group: t.shortcuts.window, label: t.shortcuts.toggleSettings, keys: [[mod, ","]] },
    { group: t.shortcuts.window, label: t.shortcuts.closeWindow, keys: [["Esc"]] },
    { group: t.shortcuts.screen, label: t.shortcuts.larger, keys: [[mod, "+"]] },
    { group: t.shortcuts.screen, label: t.shortcuts.smaller, keys: [[mod, "-"]] },
    { group: t.shortcuts.screen, label: t.shortcuts.reset, keys: [[mod, "0"]] },
    { group: t.shortcuts.screen, label: t.shortcuts.backToChat, keys: [["Esc"]] },
    { group: t.shortcuts.input, label: t.chat.send, keys: [["Enter"]] },
    { group: t.shortcuts.input, label: t.shortcuts.newline, keys: [["Shift", "Enter"]] },
    { group: t.shortcuts.input, label: t.shortcuts.suggestion, keys: [["Tab"]] },
    { group: t.shortcuts.input, label: t.shortcuts.skills, keys: [["/"]] },
    { group: t.shortcuts.input, label: t.shortcuts.files, keys: [["@"]] },
    { group: t.shortcuts.input, label: t.shortcuts.choose, keys: [["↑", "↓", "Enter"], ["↑", "↓", "Tab"]] },
    { group: t.shortcuts.input, label: t.chat.cancelReply, keys: [["Esc"]] },
    { group: t.common.chat, label: t.shortcuts.stop, keys: [["Esc"]] },
  ];
}
