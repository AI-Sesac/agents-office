import { useCallback, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { Backend } from "../backend";
import type { Room } from "../rooms";
import { seedSample } from "../sample";
import { readTour, shouldSeed, writeTour } from "../tour";

export function useRooms<Sheet extends string>(backend: Backend, { setView, setSheet }: {
  setView: (view: "chat") => void;
  setSheet: Dispatch<SetStateAction<Sheet | null>>;
}) {
  const [rooms, setRooms] = useState<Room[] | null>(null);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [initialTour] = useState(() => {
    try {
      return { saved: readTour(), keys: Object.keys(localStorage) };
    } catch {
      return null;
    }
  });
  const [welcome, setWelcome] = useState(false);
  const [tour, setTour] = useState<"first" | "replay" | null>(null);
  const seedingTour = useRef(false);
  const current = useRef<string | null>(null);
  current.current = currentId;
  // 방 목록을 읽지 못하면 가운데에 알리고 다시 읽을 단추를 둔다.
  const [loadFailed, setLoadFailed] = useState(false);
  const firstRooms = useRef<Promise<{ list: Room[]; id: string | null; welcome: boolean }> | null>(null);
  const loadRooms = useCallback(() => {
    setLoadFailed(false);
    firstRooms.current ??= backend.listRooms().then(async (list) => {
      const auto = initialTour && await backend.tourAuto().catch(() => false);
      const seed = auto && shouldSeed(list, initialTour.saved, true, initialTour.keys);
      if (seed === "old") writeTour("old");
      if (seed === true) {
        if (list[0]?.kind === "sample") return { list, id: list[0].id, welcome: true };
        try {
          const id = await seedSample(backend);
          const seeded = await backend.listRooms();
          return { list: seeded, id, welcome: true };
        } catch {
          // 다음 실행에 다시 시도한다.
        }
      }
      return { list, id: list[0]?.id ?? null, welcome: false };
    });
    firstRooms.current.then(({ list, id, welcome }) => {
      setRooms(list);
      setCurrentId(id);
      setWelcome(welcome);
    }).catch(() => {
      firstRooms.current = null;
      setLoadFailed(true);
    });
  }, [backend, initialTour]);
  const replayTour = async () => {
    if (!rooms || seedingTour.current) return;
    seedingTour.current = true;
    try {
      const id = await seedSample(backend);
      setRooms(await backend.listRooms());
      setCurrentId(id);
      setView("chat");
      setSheet((open) => open === "help" ? null : open);
      setWelcome(false);
      setTour("replay");
    } catch {
      // 다시 보기 버튼으로 시드를 다시 시도할 수 있다.
    } finally {
      seedingTour.current = false;
    }
  };

  return { rooms, setRooms, currentId, setCurrentId, current, loadRooms, loadFailed, welcome, setWelcome, tour, setTour, replayTour };
}
