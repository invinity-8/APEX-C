/**
 * APEX 4.10 – a guardian of the Obelisk takes the stage: he shows himself when the fight begins, his life stands over the map
 * with the marks where he changes, his tricks are spoken out loud, and while he sings his words can be read.
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { play, speak, sungNow, type Sfx } from '../audio/sound';
import { GUARDIANS, type Trick } from '../game/obeliskBosses';
import { shake, usePrefs } from '../state/prefs';
import './guardian.css';

export interface GuardianNow { id: string; name: string; share: number; done: string[]; fighting: boolean; enemyId?: string }
/** What he says when he first sees you, and the colour he burns in. */
const WORDS: Record<string, [string, string]> = {
  gatewolf: ['He smelled you three tiers ago.', '#d8a04a'], bonewarden: ['“Lie down. You will, in the end.”', '#9fe0c0'], spidermother: ['Something counts your heartbeats.', '#b070ff'], forgemaster: ['“Cold little thing. Come closer.”', '#ff7a2a'],
  hagqueen: ['“Oh, I know what you want. Everybody does.”', '#8fd05a'], ironking: ['He has not bowed in a thousand years.', '#c8d4e8'], dragon: ['“Ashes. All of you taste of ashes.”', '#ff4a2a'], lich: ['“I was the first to climb. Ask me what is at the top.”', '#7fd6ff'],
};
export const guardianColour = (id: string) => WORDS[id]?.[1] ?? '#ffb050';
const CRY: Record<Trick['kind'], Sfx[]> = { call: ['growl'], rage: ['growl', 'thunder'], ward: ['ward', 'void'], mend: ['fire', 'heal'], hex: ['necrotic', 'psychic'], vanish: ['void'] };

export function GuardianStage({ boss, won }: { boss: GuardianNow | null; won: boolean }) {
  const g = GUARDIANS.find((x) => x.id === boss?.id), [intro, setIntro] = useState(false), [cry, setCry] = useState<{ text: string; n: number } | null>(null), met = useRef(''), told = useRef<Set<string> | null>(null), [line, setLine] = useState<string | null>(null), { songText } = usePrefs(), fighting = !!boss?.fighting && !won, key = boss ? `${boss.id}:${boss.enemyId ?? ''}` : '';
  useEffect(() => { if (!fighting || met.current === key) return; met.current = key; setIntro(true); play('void'); play('thunder', 0.9); void speak(boss!.id, 0.7); const a = window.setTimeout(() => shake(0.7), 950), b = window.setTimeout(() => setIntro(false), 5600); return () => { clearTimeout(a); clearTimeout(b); setIntro(false); }; }, [fighting, key]);
  const done = (boss?.done ?? []).join('|');
  useEffect(() => { if (!boss || !g) { told.current = null; return; } if (!told.current) { told.current = new Set(boss.done); return; } const news = boss.done.filter((d) => !told.current!.has(d)); for (const d of news) told.current.add(d); const t = g.tricks.find((x) => news.includes(x.id)); if (!t) return; setCry({ text: t.say, n: Date.now() }); CRY[t.kind].forEach((s, i) => play(s, i * 0.25)); shake(t.kind === 'rage' ? 0.8 : 0.45); const w = window.setTimeout(() => setCry(null), 4200); return () => clearTimeout(w); }, [done, key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!fighting || !songText) { setLine(null); return; } const t = setInterval(() => setLine(sungNow()), 150); return () => clearInterval(t); }, [fighting, songText]);
  // over the map, not over the menu: where the map lies in the window
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  useEffect(() => { if (!fighting) return; const look = () => { const f = [...document.querySelectorAll('.hex-scene-frame')].find((x) => (x as HTMLElement).offsetParent)?.getBoundingClientRect(); setBox((b) => (!f ? b : b && Math.abs(b.x - f.x) + Math.abs(b.y - f.y) + Math.abs(b.w - f.width) + Math.abs(b.h - f.height) < 2 ? b : { x: f.x, y: f.y, w: f.width, h: f.height })); }; look(); const t = setInterval(look, 700); return () => clearInterval(t); }, [fighting]);
  if (!boss || !g || won) return null; const [word, colour] = WORDS[g.id] ?? ['', '#ffb050'], style = { ['--g' as string]: colour, ...(box ? { ['--mx' as string]: `${box.x + box.w / 2}px`, ['--my' as string]: `${Math.max(0, box.y)}px`, ['--mw' as string]: `${box.w}px`, ['--mb' as string]: `${Math.max(0, window.innerHeight - box.y - box.h)}px` } : {}) };
  return createPortal(<div className="guardian" style={style}>
    {intro && <div className="g-intro" role="status" data-testid="guardian-intro"><i /><div><p>{g.title}</p><h2>{g.name}</h2><q>{word.replace(/[“”]/g, '')}</q></div><i /></div>}
    {fighting && !intro && <div className={`g-bar${boss.share <= 0.25 ? ' is-low' : ''}`} role="meter" aria-label={`${g.name}, life`} aria-valuenow={Math.round(boss.share * 100)} aria-valuemin={0} aria-valuemax={100} data-testid="guardian-bar">
      <p><b>{g.name}</b> <span>{g.title}</span></p><div><u style={{ width: `${boss.share * 100}%` }} /><s style={{ width: `${boss.share * 100}%` }} />{g.tricks.map((t) => <em key={t.id} className={boss.done.includes(t.id) ? 'is-done' : ''} style={{ left: `${t.at * 100}%` }} />)}</div></div>}
    {cry && !intro && <p key={cry.n} className="g-cry" role="status" data-testid="guardian-cry">{cry.text}</p>}
    {line && !intro && !cry && <p key={line} className="g-song" aria-hidden data-testid="guardian-song">♪ {line}</p>}
  </div>, document.body);
}
