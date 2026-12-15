import { useT } from "../../hooks/useT";
import type { ComponentProps } from "react";
import { Bar } from "../../components/Bar";
import type { CliVersion } from "../../cliUpdate";
import { Glyph } from "../../icons";
import { AIS, AI_NAME, type Ai } from "../../roles";
import type { Statuses } from "../../status";
import type { RoomBrief } from "../../statusbar";
import { aiBrief, level, type UsageMap } from "../../usage";
import { Others } from "../status/Others";

export function StatusBar({
  inert, cliVersions, sideRailed, statuses, usage, openAiSetup, onOpenUsage, firstConnected, usageOpen, brief, running, done, setCurrentId,
}: {
  inert: boolean;
  cliVersions: Partial<Record<Ai, CliVersion>>;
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
  const t = useT();
  const canUpdate = AIS.some((ai) => cliVersions[ai]?.phase === "available");
  return (
      <footer inert={inert} id="statusbar" className="statusbar">
        {sideRailed ? (
          <div id="rail-ais" className="bar-start" role="group" aria-label={t.common.myAis}>
            <div className="usage-sum">
              {AIS.map((ai) => {
                const status = statuses[ai];
                const aiLine = aiBrief(ai, status, usage[ai]);
                const available = cliVersions[ai]?.phase === "available";
                const label = available ? `${aiLine.label} (${t.cliUpdate.available})` : aiLine.label;
                const open = aiLine.kind === "off" ? () => openAiSetup() : status === "ok" ? onOpenUsage : undefined;
                return (
                  <button key={ai} type="button" className="rail-ai" id={ai === firstConnected ? "rail-usage-open" : undefined}
                    data-ai={ai} data-status={status ?? ""} data-used={aiLine.used ?? undefined} data-cli-available={available || undefined}
                    aria-label={label} title={available ? `${aiLine.title} (${t.cliUpdate.available})` : aiLine.title} aria-haspopup={aiLine.kind === "ok" ? "dialog" : undefined}
                    aria-expanded={aiLine.kind === "ok" ? usageOpen : undefined} disabled={aiLine.kind === "checking" && !status} onClick={open}>
                    {aiLine.kind === "off" ? <Glyph name="ban" size={16} className={"mark " + ai} /> : <i className={"dot " + (aiLine.kind === "checking" ? "wait" : "mark " + ai)} />}
                    <span className="name">{AI_NAME[ai]}</span>
                    {available && <Glyph name="download" size={16} className="rail-update" />}
                    {aiLine.used != null && <Bar ai={ai} used={aiLine.used} />}
                    {aiLine.pct && <span className={"pct " + level(aiLine.used!)}>{aiLine.pct}</span>}
                    {aiLine.window && <span className="win">{aiLine.window}</span>}
                  </button>
                );
              })}
            </div>
            <button type="button" id="rail-ai-manage" className="small with-icon" title={canUpdate ? t.cliUpdate.available : undefined}
              onClick={() => openAiSetup()}><Glyph name={canUpdate ? "download" : "plug"} size={16} />{t.common.manage}</button>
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
