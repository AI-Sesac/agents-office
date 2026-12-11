import type { ComponentProps } from "react";
import { Bar } from "../../components/Bar";
import { Glyph } from "../../icons";
import { AIS, AI_NAME, type Ai } from "../../roles";
import type { Statuses } from "../../status";
import type { RoomBrief } from "../../statusbar";
import { aiBrief, level, type UsageMap } from "../../usage";
import { Others } from "../status/Others";

export function StatusBar({
  sideRailed, statuses, usage, openAiSetup, onOpenUsage, firstConnected, usageOpen, brief, running, done, setCurrentId,
}: {
  sideRailed: boolean;
  statuses: Partial<Statuses>;
  usage: UsageMap;
  openAiSetup: () => void;
  onOpenUsage: () => void;
  firstConnected: Ai | undefined;
  usageOpen: boolean;
  brief: RoomBrief;
  running: ComponentProps<typeof Others>["running"];
  done: ComponentProps<typeof Others>["done"];
  setCurrentId: (id: string) => void;
}) {
  return (
      <footer id="statusbar" className="statusbar">
        {sideRailed ? (
          <div id="rail-ais" className="bar-start" role="group" aria-label="내 AI">
            <div className="usage-sum">
              {AIS.map((ai) => {
                const status = statuses[ai];
                const b = aiBrief(ai, status, usage[ai]);
                const open = b.kind === "off" ? () => openAiSetup() : status === "ok" ? onOpenUsage : undefined;
                return (
                  <button key={ai} type="button" className="rail-ai" id={ai === firstConnected ? "rail-usage-open" : undefined}
                    data-ai={ai} data-status={status ?? ""} data-used={b.used ?? undefined}
                    aria-label={b.label} title={b.title} aria-haspopup={b.kind === "ok" ? "dialog" : undefined}
                    aria-expanded={b.kind === "ok" ? usageOpen : undefined} disabled={b.kind === "checking" && !status} onClick={open}>
                    {b.kind === "off" ? <Glyph name="ban" size={16} className={"mark " + ai} /> : <i className={"dot " + (b.kind === "checking" ? "wait" : "mark " + ai)} />}
                    <span className="name">{AI_NAME[ai]}</span>
                    {b.used != null && <Bar ai={ai} used={b.used} />}
                    {b.pct && <span className={"pct " + level(b.used!)}>{b.pct}</span>}
                    {b.window && <span className="win">{b.window}</span>}
                  </button>
                );
              })}
            </div>
            <button type="button" id="rail-ai-manage" className="small with-icon" onClick={() => openAiSetup()}><Glyph name="plug" size={16} />관리</button>
          </div>
        ) : (
          <div id="bar-room" className="bar-start">
            {brief.work && <span className="bar-work"><i className="dot s-working" />{brief.work}</span>}
            {brief.cards && <span className="bar-cards"><i className="dot s-waiting" />{brief.cards}</span>}
            {brief.problem && <span className="bar-problem"><Glyph name="alert" size={16} className="warn" />{brief.problem}</span>}
          </div>
        )}
        <div id="bar-global" className="bar-end">
          {(running.length > 0 || done) && <Others running={running} done={done} onGo={setCurrentId} />}
        </div>
      </footer>
  );
}
