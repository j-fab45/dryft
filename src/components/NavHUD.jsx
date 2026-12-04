import { ArrowUp, ArrowUpLeft, ArrowUpRight, ArrowLeft, ArrowRight, Flag, Volume2, VolumeX, AlertTriangle, Compass, LocateFixed } from 'lucide-react';
import { say } from '../lib/useNav';
import { DEPTHS } from '../lib/passability';

const ICON = { left: ArrowLeft, right: ArrowRight, 'slight left': ArrowUpLeft, 'slight right': ArrowUpRight, 'sharp left': ArrowLeft, 'sharp right': ArrowRight, uturn: ArrowLeft };
const dist = d => (d >= 1000 ? `${(d / 1000).toFixed(1)} km` : `${Math.max(5, Math.round(d / 10) * 10)} m`);

export default function NavHUD({ glass, ns, sim, muted, onMute, onExit, tier, alert, follow, onRecenter, headingUp, onToggleHeading }) {
  const { info, err } = ns, s = info?.step;
  const Icon = !s ? ArrowUp : s.type === 'arrive' ? Flag : ICON[s.mod] || ArrowUp;
  return (
    <>
      <div className="pointer-events-none absolute inset-x-0 top-0 z-[1000] space-y-2 p-3 pt-[max(0.75rem,env(safe-area-inset-top))] [&>*]:pointer-events-auto">
        <div className={`${glass} flex items-center gap-3 px-4 py-3`}>
          <Icon className="h-10 w-10 shrink-0 text-[#10F5A0]" />
          <div className="min-w-0 flex-1">
            <div className="font-mono text-2xl font-bold tabular-nums">{info && !info.arrived ? dist(info.toStep) : '\u00a0'}</div>
            <div className="truncate text-sm font-semibold">{err || (!info ? 'Acquiring GPS…' : info.arrived ? "You've arrived" : info.off ? 'Off route — rerouting…' : say(s))}</div>
          </div>
        </div>
        {info?.hazard && <div className="flex items-center gap-2 rounded-xl bg-[#FF6B00] px-3 py-2 text-xs font-bold text-black"><AlertTriangle className="h-4 w-4 shrink-0" />Flooded road ahead in {dist(info.hazard.dist)} · {DEPTHS[info.hazard.p.eff].label}</div>}
        {tier && <div className="rounded-xl px-3 py-1.5 text-xs font-bold" style={{ background: tier.color, color: tier.name === 'Red' ? '#fff' : '#000' }}>{tier.name} warning · model estimate</div>}
        {alert && <div className="rounded-xl bg-[#FF2E4C] px-3 py-2 text-xs font-semibold text-white">{alert}</div>}
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[1000] p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] [&>*]:pointer-events-auto">
        {!follow && <button onClick={onRecenter} className="mb-2 ml-auto flex w-fit items-center gap-1 rounded-full bg-[#00E5FF] px-4 py-2 text-sm font-bold text-black shadow-2xl"><LocateFixed className="h-4 w-4" />Re-center</button>}
        <div className={`${glass} flex items-center gap-3 px-4 py-2`}>
          <div className="flex-1 font-mono text-sm tabular-nums">{info ? `${Math.max(1, Math.round(info.eta / 60))} min · ${(info.left / 1000).toFixed(1)} km` : '—'}{sim && <span className="ml-2 text-[10px] opacity-60">SIMULATED</span>}</div>
          <button onClick={onToggleHeading} title={headingUp ? 'Heading-up (tap for north-up)' : 'North-up (tap for heading-up)'} className={`grid h-11 w-11 place-items-center rounded-lg border border-black/10 dark:border-white/10 ${headingUp ? 'bg-cyan-400/20 text-cyan-400' : ''}`}><Compass className="h-5 w-5" /></button>
          <button onClick={onMute} title={muted ? 'Unmute voice' : 'Mute voice'} className="grid h-11 w-11 place-items-center rounded-lg border border-black/10 dark:border-white/10">{muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}</button>
          <button onClick={onExit} className="h-11 rounded-xl bg-[#FF2E4C] px-5 text-sm font-bold text-white">Exit</button>
        </div>
      </div>
    </>
  );
}
