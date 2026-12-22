import { useT } from "../hooks/useT";
import { MODES, SOLO_TASKS, TEAM_TASKS, setMode, setTask, type Mode, type Task } from "../recommend";
import type { Team } from "../roles";

/** 추천 방식의 단추 넷. mode가 null이면 아무것도 눌려 있지 않다(추천을 고르기 전부터 있던 방). */
export function ModeButtons({ id, label, mode, onPick }: { id: string; label: string; mode: Mode | null; onPick: (mode: Mode) => void }) {
  const t = useT();
  return (
    <div className="views modes" role="group" aria-labelledby={label}>
      {MODES.map((m) => <button key={m} type="button" id={`${id}-${m}`} aria-pressed={mode === m} onClick={() => onPick(m)}>{t.pick.modes[m]}</button>)}
    </div>
  );
}

/** 추천 방식과 작업. 작업은 자동 추천에서만 고른다. */
export function PickBar({ id, team, setTeam, solo = false }: { id: string; team: Team; setTeam: (team: Team) => void; solo?: boolean }) {
  const t = useT();
  return (
    <div className="pickbar">
      <div className="field">
        <span id={`${id}-label`}>{t.pick.mode}</span>
        <ModeButtons id={id} label={`${id}-label`} mode={team.choice?.mode ?? null} onPick={(m) => setTeam(setMode(team, m))} />
      </div>
      {team.choice?.mode === "auto" && (
        <label className="field">
          <span>{t.pick.task}</span>
          <select id={`${id}-task`} value={team.choice.task ?? ""} onChange={(e) => setTeam(setTask(team, (e.target.value || null) as Task | null))}>
            <option value="">{t.pick.detect}</option>
            {(solo ? SOLO_TASKS : TEAM_TASKS).map((task) => <option key={task} value={task}>{t.pick.tasks[task]}</option>)}
          </select>
        </label>
      )}
    </div>
  );
}
