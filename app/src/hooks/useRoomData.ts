import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { Backend, SessionUsage, TermInfo } from "../backend";
import { keep } from "../chatview";
import type { Confirm } from "../confirm";
import { parseRefs } from "../ref";
import type { Message } from "../rooms";

export function useRoomData(backend: Backend, { currentId, current }: {
  currentId: string | null;
  current: RefObject<string | null>;
}) {
  // 읽어 온 말과 카드. 방을 바꾼 직후에는 앞 방의 것이 잠깐 남아 있을 수 있어, 화면에는 지금 방의 것만 보인다.
  const [loaded, setMessages] = useState<Message[]>([]);
  // 이 방에서 이어가는 대화들의 크기. 팀장의 원그래프에 쓴다.
  const [talkUsage, setTalkUsage] = useState<SessionUsage[]>([]);
  const messages = useMemo(() => loaded.filter((m) => m.roomId === currentId), [loaded, currentId]);
  // 답글로 가리킨 말. 보내거나 방을 바꾸면 비운다.
  const [reply, setReply] = useState<Message | null>(null);
  const [terms, setTerms] = useState<TermInfo[]>([]);
  const isCurrent = (roomId: string) => roomId === current.current;
  const loadTermsFor = (roomId: string) => backend.listTerms(roomId).then((list) => isCurrent(roomId) && setTerms(list)).catch(() => {});
  const [allCards, setCards] = useState<Confirm[]>([]);
  const lastWaiting = useRef<{ room: string | null; n: number }>({ room: null, n: 0 });
  const cards = useMemo(() => allCards.filter((c) => c.roomId === currentId), [allCards, currentId]);
  // 글에서 가리킨 다른 방의 말. 아이디(앞 여덟 글자)로 찾아 둔다. 없으면 null.
  const [foreignRefs, setForeignRefs] = useState<Record<string, Message | null>>({});
  useEffect(() => {
    setMessages([]);
    setCards([]);
    setReply(null);
    setTalkUsage([]);
    if (!currentId) return;
    let stale = false;
    backend.listMessages(currentId).then((list) => { if (!stale) setMessages((prev) => keep(prev, list)); });
    backend.listConfirms(currentId).then((list) => {
      if (stale) return;
      // 방을 열며 읽어 온 카드는 새 카드 도착의 기준으로 삼는다.
      lastWaiting.current = { room: currentId, n: list.filter((card) => card.status === "pending").length };
      setCards(list);
    });
    backend.listUsage(currentId).then((list) => { if (!stale) setTalkUsage(list); });
    return () => { stale = true; };
  }, [backend, currentId]);

  // 지금 방의 터미널. 방을 바꾸면 다시 읽고, 터미널이 끝나면 다시 읽는다(끝남 표시).
  useEffect(() => {
    setTerms([]);
    if (currentId) void loadTermsFor(currentId);
  }, [backend, currentId]);
  useEffect(() => backend.onTerm((e) => { if ("exit" in e && current.current) void loadTermsFor(current.current); }), [backend]);
  const loadTerms = () => { if (current.current) void loadTermsFor(current.current); };

  const refMsg = (key: string) => messages.find((m) => m.id.startsWith(key)) ?? foreignRefs[key] ?? null;
  useEffect(() => {
    const keys = messages.flatMap((m) => (m.author === "user" ? parseRefs(m.body) : [])).filter((r) => r.kind === "msg" && !(r.key in foreignRefs) && !messages.some((m) => m.id.startsWith(r.key))).map((r) => r.key);
    if (!keys.length) return;
    const lookups = [...new Set(keys)].map(async (key) => [key, await backend.findMessage(key).catch(() => null)] as const);
    // 방을 지우며 캐시를 비웠으면 그 전에 시작한 조회 결과도 버린다.
    void Promise.all(lookups).then((entries) => setForeignRefs((f) =>
      f === foreignRefs ? { ...f, ...Object.fromEntries(entries) } : f));
  }, [backend, messages, foreignRefs]);
  const clearRefs = () => setForeignRefs({});
  return { clearRefs, messages, setMessages, talkUsage, setTalkUsage, reply, setReply, cards, setCards, terms, loadTermsFor, loadTerms, foreignRefs, refMsg, lastWaiting };
}
