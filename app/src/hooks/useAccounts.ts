import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { Backend } from "../backend";
import { EMPTY, changedAis, loadCatalog, type Catalog } from "../models";
import { AIS, type Ai } from "../roles";
import { checkAll, type AiStatus, type Statuses } from "../status";
import { readUsage, type UsageMap } from "../usage";
import { listen } from "../listen";

export function useAccounts(backend: Backend, { sheet, setDayTick, redraw }: {
  sheet: string | null;
  setDayTick: Dispatch<SetStateAction<string>>;
  redraw: Dispatch<SetStateAction<number>>;
}) {
  // AI마다 확인이 끝나는 대로 채운다. 제미나이는 5초 남짓 걸려 다른 AI를 기다리게 하지 않는다.
  const [checked, setStatuses] = useState<Partial<Statuses>>({});
  // 대화가 로그인 실패로 끝난 AI. 상태 확인은 저장된 로그인이 있는지만 봐서 "연결됨"으로 나올 수 있다.
  // 다시 로그인할 때까지 "로그인 필요"로 보여, AI 연결 창에 로그인 버튼이 나오게 한다.
  const [authBad, setAuthBad] = useState<Ai[]>([]);
  const statuses = useMemo<Partial<Statuses>>(() => ({ ...checked, ...Object.fromEntries(authBad.filter((ai) => checked[ai] && checked[ai] !== "verify").map((ai) => [ai, "login" as AiStatus])) }), [checked, authBad]);
  const findRun = useRef(0);
  // 각 AI에서 고를 수 있는 모델. 한 번만 묻는다. 대화를 띄울 때의 추천과 역할 화면이 같은 목록을 쓴다.
  // 목록은 앱을 켤 때, 역할을 고르는 창을 열 때, 고른 모델이 거절됐을 때 다시 읽는다. 로그인하거나 다시 찾을 때, 다른 곳에 다녀와 앱으로 돌아왔을 때도
  // 다시 읽는다(아래 accountsChanged). 플랜이 바뀌어도 앱을 다시 켜지 않고 맞춰진다. AI를 부르지 않는다.
  const [catalog, setCatalog] = useState<Catalog>(EMPTY);
  const catalogNow = useRef<Promise<Catalog> | null>(null);
  /** 마지막으로 화면에 반영한 목록. 다시 읽은 목록과 견주어 계정이 바뀐 AI를 안다. */
  const catalogShown = useRef<Catalog>(EMPTY);
  const reloadCatalog = useCallback(() => {
    const p = loadCatalog(backend).catch(() => EMPTY);
    catalogNow.current = p;
    // 늦게 온 앞의 답이 새 답을 덮지 않게 한다.
    void p.then((c) => { if (catalogNow.current === p) { catalogShown.current = c; setCatalog(c); } });
    return p;
  }, [backend]);
  // 대화가 첫 말부터 같은 목록을 쓰도록, 그리기 전에 읽기 시작한다.
  if (!catalogNow.current) reloadCatalog();
  useEffect(() => { if (sheet === "room" || sheet === "roles" || sheet === "solo" || sheet === "toteam") void reloadCatalog(); }, [sheet, reloadCatalog]);
  // 사용량. 아직 읽지 않은 AI는 없고(undefined), 읽지 못하면 null이다. 다시 읽는 동안에는 앞의 값을 그대로 보인다.
  const [usage, setUsage] = useState<UsageMap>({});
  // 마지막으로 다 읽은 때. 사용량 창 머리에 "오후 4:12 기준"으로 보인다.
  const [usageAt, setUsageAt] = useState<number | null>(null);
  const [reading, setReading] = useState<Ai[]>([]);
  const readingNow = useRef(new Set<Ai>());
  const [usageOpen, setUsageOpen] = useState(false);
  const [focusLogin, setFocusLogin] = useState<Ai | null>(null);
  const closeUsage = useCallback(() => setUsageOpen(false), []);
  const refreshUsage = useCallback((ais: Ai[]) => {
    for (const ai of ais) {
      if (readingNow.current.has(ai)) continue;
      readingNow.current.add(ai);
      setReading([...readingNow.current]);
      readUsage(backend, ai)
        .catch(() => null)
        .then((u) => setUsage((prev) => ({ ...prev, [ai]: u })))
        .finally(() => {
          readingNow.current.delete(ai);
          setReading([...readingNow.current]);
          if (readingNow.current.size === 0) setUsageAt(Date.now());
        });
    }
  }, [backend]);

  /** 마지막으로 로그인 상태를 확인한 때. 앱으로 돌아올 때마다 확인하지 않도록 간격을 둔다. */
  const checkedAt = useRef(0);
  const geminiTurn = useRef(0);
  const markGeminiVerify = useCallback(() => {
    geminiTurn.current++;
    checkedAt.current = 0;
    setStatuses((prev) => ({ ...prev, gemini: "verify" }));
  }, []);
  const find = useCallback(() => {
    const run = ++findRun.current;
    checkedAt.current = Date.now();
    const turn = geminiTurn.current;
    setStatuses((prev) => prev.gemini === "verify" ? { gemini: "verify" } : {});
    return checkAll(backend, (ai, status) => {
      if (run === findRun.current && (ai !== "gemini" || turn === geminiTurn.current)) {
        setStatuses((prev) => ({ ...prev, [ai]: status }));
      }
    }).then<Statuses>((found) => turn === geminiTurn.current ? found : { ...found, gemini: "verify" });
  }, [backend]);
  // 계정이 바뀌었을 수 있을 때(로그인, 다시 찾기, 앱으로 돌아옴) 모델 목록을 다시 읽는다. 유료에서 무료로 바꿔 로그인하면 고를 수 있는 모델과 한도가 달라진다.
  // 사용량은 all이면 연결된 AI 모두, 아니면 목록이나 연결 상태가 달라진 AI만 다시 읽는다. AI를 부르지 않는다.
  const accountsChanged = useCallback(async (found: Partial<Statuses>, before: Partial<Statuses>, all: boolean) => {
    const prevCatalog = catalogShown.current;
    const now = await reloadCatalog();
    const moved = changedAis(prevCatalog, now);
    refreshUsage(AIS.filter((ai) => found[ai] === "ok" && (all || moved.includes(ai) || before[ai] !== "ok")));
  }, [reloadCatalog, refreshUsage]);
  /** 다시 찾기와 로그인 뒤. 상태를 처음부터 다시 확인하고 계정에 딸린 것을 다시 읽는다. */
  const findAgain = useCallback(async () => {
    const found = await find();
    void accountsChanged(found, found, true);
    return found;
  }, [find, accountsChanged]);
  // 다른 곳(터미널, 공식 앱, 브라우저)에서 로그인하거나 계정을 바꾸고 돌아오면 맞춘다. 화면을 비우지 않고 조용히 확인한다. 15초 안에 다시 확인하지 않는다.
  const checkedNow = useRef(checked);
  checkedNow.current = checked;
  useEffect(() => {
    const back = () => {
      if (Date.now() - checkedAt.current < 15000) return;
      checkedAt.current = Date.now();
      const run = ++findRun.current;
      const before = checkedNow.current;
      const turn = geminiTurn.current;
      void checkAll(backend).then((found) => {
        if (run !== findRun.current) return;
        const next: Statuses = turn === geminiTurn.current ? found : { ...found, gemini: "verify" };
        setStatuses(next);
        void accountsChanged(next, before, false);
      });
    };
    return listen(window, "focus", back);
  }, [backend, accountsChanged]);

  const okAis = useMemo(() => AIS.filter((ai) => statuses[ai] === "ok"), [statuses]);
  const refreshAllUsage = useCallback(() => refreshUsage(okAis), [okAis, refreshUsage]);
  // 연결이 확인된 AI는 한 번 읽고, 어느 방이든 일이 끝나면 다시 읽고, 10분마다 다시 읽는다. 초기화까지 남은 시간은 1분마다 다시 그린다.
  const askedUsage = useRef(new Set<Ai>());
  useEffect(() => {
    const newAis = okAis.filter((ai) => !askedUsage.current.has(ai));
    newAis.forEach((ai) => askedUsage.current.add(ai));
    refreshUsage(newAis);
  }, [okAis, refreshUsage]);
  useEffect(() => {
    const usageTimer = setInterval(refreshAllUsage, 600000);
    const clockTimer = setInterval(() => {
      setDayTick(new Date().toDateString());
      redraw((n) => n + 1);
    }, 60000);
    return () => { clearInterval(usageTimer); clearInterval(clockTimer); };
  }, [refreshAllUsage]);
  return {
    statuses, checked, authBad, setAuthBad, markGeminiVerify, catalog, reloadCatalog, catalogNow, find, findAgain, okAis,
    usage, usageAt, reading, refreshUsage, refreshAllUsage, usageOpen, setUsageOpen, closeUsage, focusLogin, setFocusLogin,
  };
}
