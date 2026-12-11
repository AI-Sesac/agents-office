import { useSyncExternalStore } from "react";
import { lang, subscribe, tr } from "../i18n/lang";

export function useT() {
  useSyncExternalStore(subscribe, lang);
  return tr();
}
