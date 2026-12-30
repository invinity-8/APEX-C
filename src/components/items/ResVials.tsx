/** APEX 4.4 – resistances as small ampoules: the liquid stands as high as the share of the highest value that is reached; Endurance (plain blows) beside them. */
import { useId } from 'react';
import type { EffectiveStats } from '../../game/effectiveStats';
import { POWER_CAPS, type Element } from '../../game/items/modifiers';
import { MAX_RESISTANCE_CAP, RESISTANCE_DIVISOR } from '../../game/items/resistance';
import { ELEMENT_STYLE } from './StatsUi';

const SHIELD = 'M12 2.500 20 5.500V11.500C20 16.700 16.700 20 12 21.800 7.300 20 4 16.700 4 11.500V5.500Z';
interface Vial { id: string; label: string; color: string; path: string; points: number; reduction: number; /** 0–1 */ fill: number; best: number; against: string }

function Ampoule({ v }: { v: Vial }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, ''), top = 56 - 38 * v.fill, pct = Math.round(v.reduction * 1000) / 10;
  return (
    <li className="vial" data-element={v.id} data-on={v.points > 0} data-full={v.fill >= 1 || undefined} title={`${v.label}: ${v.points} points → ${pct} % less damage from ${v.against}\nFull at ${Math.round(v.best * 100)} %, the most there is${v.fill >= 1 ? ' – reached' : ''}`}>
      <svg viewBox="0 0 34 66" aria-hidden="true">
        <defs>
          <clipPath id={`c${id}`}><path d="M13 9V17C13 20 5.500 22.500 5.500 32V46C5.500 53.500 10.500 58 17 58S28.500 53.500 28.500 46V32C28.500 22.500 21 20 21 17V9Z" /></clipPath>
          <linearGradient id={`l${id}`} x1="0" x2="1"><stop offset="0" stopColor={v.color} stopOpacity=".75" /><stop offset=".45" stopColor={v.color} /><stop offset="1" stopColor={v.color} stopOpacity=".5" /></linearGradient>
          <linearGradient id={`g${id}`} x1="0" x2="1"><stop offset="0" stopColor="#fff" stopOpacity=".28" /><stop offset=".3" stopColor="#fff" stopOpacity=".04" /><stop offset="1" stopColor="#000" stopOpacity=".35" /></linearGradient>
        </defs>
        <g clipPath={`url(#c${id})`}>
          <rect width="34" height="66" fill="#12100d" />
          {v.fill > 0 && <g className="vial-liquid"><path d={`M-34 ${top}Q-25.500 ${top - 2.4} -17 ${top}T0 ${top}T17 ${top}T34 ${top}T51 ${top}T68 ${top}V66H-34Z`} fill={`url(#l${id})`} /></g>}
          {v.fill > 0 && [[12, 1], [20, 1.4], [16, .8]].map(([x, r], i) => <circle key={i} className="vial-bubble" style={{ animationDelay: `${i * 0.9}s` }} cx={x} cy={54} r={r} fill="#fff" fillOpacity=".55" />)}
          <path d={v.path} transform="translate(8.500 30) scale(.71)" fill={v.fill > 0 ? '#1b140c' : v.color} fillOpacity={v.fill > 0 ? 0.62 : 0.4} fillRule="evenodd" />
          <rect width="34" height="66" fill={`url(#g${id})`} /><path d="M9.500 31V44" stroke="#fff" strokeOpacity=".45" strokeWidth="1.800" strokeLinecap="round" />
        </g>
        <path d="M13 9V17C13 20 5.500 22.500 5.500 32V46C5.500 53.500 10.500 58 17 58S28.500 53.500 28.500 46V32C28.500 22.500 21 20 21 17V9" fill="none" stroke="#c9b98f" strokeOpacity=".75" strokeWidth="1.300" />
        <rect x="11.500" y="7" width="11" height="3.400" rx="1.200" fill="#b98d3e" stroke="#4d3510" strokeWidth=".6" /><path d="M13 7V3.200Q17 1.500 21 3.200V7Z" fill="#7a5330" stroke="#3d2714" strokeWidth=".7" />
        <path d="M10 59.500Q17 63.500 24 59.500" stroke="#b98d3e" strokeWidth="2" fill="none" strokeLinecap="round" />
      </svg>
      <b>{pct}<small>%</small></b><span>{v.label}</span>
    </li>
  );
}
export function ResVials({ resistances, endurance }: { resistances: EffectiveStats['resistances']; /** points of Endurance; left out: not shown */ endurance?: number }) {
  const best = MAX_RESISTANCE_CAP / RESISTANCE_DIVISOR, most = POWER_CAPS.endurance / 200, e = Math.min(POWER_CAPS.endurance, endurance ?? 0);
  const list: Vial[] = [...(endurance === undefined ? [] : [{ id: 'endurance', label: 'Endurance', color: '#c8b08a', path: SHIELD, points: e, reduction: e / 200, fill: e / POWER_CAPS.endurance, best: most, against: 'plain blows (bludgeoning, piercing, slashing)' }]),
    ...resistances.map((r) => ({ id: r.element, label: ELEMENT_STYLE[r.element as Element].label, color: ELEMENT_STYLE[r.element as Element].color, path: ELEMENT_STYLE[r.element as Element].path, points: r.points, reduction: r.reduction, fill: Math.min(1, r.reduction / best), best, against: `${r.element}` }))];
  return <ul className="vials" aria-label="Resistances" data-testid="resistances">{list.map((v) => <Ampoule key={v.id} v={v} />)}</ul>;
}
