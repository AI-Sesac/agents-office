import { useSyncExternalStore } from "react";
import { en } from "../i18n/en";
import { ko } from "../i18n/ko";
import { lang, subscribe, type Lang } from "../i18n/lang";

const serverLang = (): Lang => "ko";

export function useT() {
  return useSyncExternalStore(subscribe, lang, serverLang) === "ko" ? ko : en;
}
