/** Brand elements shared by the game UI and the login screens. */
import { useId } from 'react';
import { BEAK, blade, BREAST, BROW, COVERTS, CREST, EYE, HEAD, JAW, LEG, NECK, PLATE, PRIMARIES, SHOULDER, SHOULDER_EDGE, TAIL, TAIL_MID, TALONS } from './eagle';

/**
 * APEX 4.3 – the emblem: a heavy two-headed war eagle (eagle.ts) in the campaign's main colour. `loading`: a light runs along
 * the blades of the wings and the rune in the breast beats – the sign that something is under way.
 */
export function ApexEmblem({ className = '', loading = false }: { className?: string; loading?: boolean }) {
  const id = useId().replace(/:/g, ''), g = `url(#${id}g)`, d = `url(#${id}d)`, h = `url(#${id}h)`, line = { stroke: '#0b0a0e', strokeLinejoin: 'round' as const };
  const half = (
    <g>
      {PRIMARIES.map(([a, b, w], i) => <path key={i} d={blade(a, b, w)} fill={i % 2 ? d : g} strokeWidth={2} {...line} className={loading ? 'eagle-blade' : undefined} style={loading ? { animationDelay: `${i * 0.11}s` } : undefined} />)}
      {TAIL.map(([a, b, w], i) => <path key={`t${i}`} d={blade(a, b, w, 0.05)} fill={i ? g : d} strokeWidth={2} {...line} />)}
      {COVERTS.map(([a, b, w], i) => <path key={`c${i}`} d={blade(a, b, w)} fill={i % 2 ? g : h} strokeWidth={1.8} {...line} />)}
      <path d={LEG} fill={d} strokeWidth={2} {...line} />{TALONS.map((t) => <path key={t} d={t} fill={h} strokeWidth={1.4} {...line} />)}
      <path d={SHOULDER} fill={g} strokeWidth={2.4} {...line} /><path d={SHOULDER_EDGE} fill="none" stroke="#fff4cf" strokeOpacity={0.55} strokeWidth={1.8} strokeLinecap="round" />
      {[[55, 72], [58, 84], [70, 90]].map(([x, y]) => <circle key={x} cx={x} cy={y} r={2} fill="#1a140c" />)}
      {CREST.map(([a, b, w], i) => <path key={`k${i}`} d={blade(a, b, w, 0.05)} fill={i % 2 ? g : d} strokeWidth={1.6} {...line} />)}
      <path d={NECK} fill={d} strokeWidth={2.2} {...line} /><path d="M99 52 L84 46 M100 61 L83 56 M100 70 L82 67 M100 79 L83 78" stroke="#0b0a0e" strokeWidth={1.7} fill="none" />
      <path d={JAW} fill={d} strokeWidth={1.6} {...line} /><path d={HEAD} fill={g} strokeWidth={2.4} {...line} /><path d={BEAK} fill={h} strokeWidth={1.8} {...line} /><path d={BROW} fill={h} strokeWidth={1.2} {...line} />
      <path d={EYE} fill="#8fe6ff" stroke="#0b0a0e" strokeWidth={1} className={loading ? 'eagle-eye' : undefined} />
    </g>
  );
  return (
    <svg viewBox="-8 -4 216 206" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`${id}g`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" style={{ stopColor: 'var(--color-gold-200)' }} /><stop offset="1" style={{ stopColor: 'var(--color-gold-500)' }} /></linearGradient>
        <linearGradient id={`${id}d`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" style={{ stopColor: 'var(--color-gold-500)' }} /><stop offset="1" style={{ stopColor: 'var(--color-gold-700)' }} /></linearGradient>
        <linearGradient id={`${id}h`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff3cc" /><stop offset="1" style={{ stopColor: 'var(--color-gold-400)' }} /></linearGradient>
        <radialGradient id={`${id}r`}><stop offset="0" stopColor="#eafcff" /><stop offset=".35" stopColor="#7fd6ff" stopOpacity=".9" /><stop offset="1" stopColor="#2f7fe0" stopOpacity="0" /></radialGradient>
      </defs>
      {half}<g transform="translate(200 0) scale(-1 1)">{half}</g>
      <path d={blade(TAIL_MID[0], TAIL_MID[1], TAIL_MID[2], 0)} fill={g} strokeWidth={2} {...line} />
      <path d={BREAST} fill={g} strokeWidth={2.6} {...line} /><path d={PLATE} fill="#15110d" stroke="#0b0a0e" strokeWidth={1.4} />
      <circle cx={100} cy={111} r={25} fill={`url(#${id}r)`} className={loading ? 'eagle-rune' : 'obelisk-rune'} />
      <path d="M100 91 L108 109 L100 131 L92 109Z M100 100 L96 109 L100 120 L104 109Z" fillRule="evenodd" fill="#eafcff" /><path d="M86 103 L92 109 L86 116 M114 103 L108 109 L114 116" stroke="#bdeeff" strokeWidth={2.4} fill="none" strokeLinecap="round" />
    </svg>
  );
}

export function Spinner({ className = 'h-3.5 w-3.5' }: { className?: string }) {
  return <span className={`inline-block animate-spin rounded-full border-2 border-current border-t-transparent ${className}`} aria-hidden="true" />;
}

