/**
 * APEX 2.1 – low-poly figure editor: build a miniature from the parts kit (game/figure.ts). Players use it for
 * their hero, the GM for NPCs and enemy stat blocks. Left: live 3D preview (drag to turn). Right: tabs with every
 * part (◀ ▶ to flip through, or pick directly), colour swatches, presets and a dice button.
 */
import { ANCESTRIES } from '../game/traits';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { HistoryButtons, useEditHistory } from '../state/editHistory';
import {
  BODY_TYPES_3D, CIVIL_PARTS, civil, SHAPE_KEYS, SHAPE_LABELS, CLOTH_COLOURS, COLOUR_LABELS, DEFAULT_LOOK, EYE_COLOURS, FIGURE_PARTS, FIGURE_PRESETS, HAIR_COLOURS, lookFromPreset, METAL_COLOURS, PART_LABELS, partLabel, randomLook, SKIN_TONES,
  type FigureColourKey, type FigureLook, type FigurePartKey, type FigurePreset,
  FACES, faceOf,
} from '../game/figure';

const FigurePreview = lazy(() => import('./FigurePreview'));

const TABS: Array<{ id: string; label: string; parts: FigurePartKey[]; colours: FigureColourKey[] }> = [
  { id: 'body', label: 'Body', parts: ['body', 'sex', 'build', 'head', 'ears', 'horns'], colours: ['skin'] },
  { id: 'face', label: 'Face', parts: ['face', 'eyes', 'brows', 'nose', 'mouth', 'extra'], colours: ['eyeColor'] },
  { id: 'hair', label: 'Hair', parts: ['hair', 'beard'], colours: ['hairColor'] },
  { id: 'clothes', label: 'Clothes', parts: ['hat', 'torso', 'shoulders', 'belt', 'legs', 'boots', 'cloak'], colours: ['primary', 'secondary', 'leather'] },
  { id: 'gear', label: 'Gear', parts: ['main', 'off', 'back'], colours: ['metal'] },
  { id: 'mount', label: 'Mount', parts: ['mount'], colours: [] },
];
/** A player character's Appearance (APEX 3.8): the person and their clothes. Armour, helmets and weapons come from the equipment. */
const HERO_TABS: typeof TABS = [...TABS.slice(0, 3), { id: 'clothes', label: 'Clothes', parts: ['hat', 'torso', 'belt', 'legs', 'boots', 'cloak', 'back'], colours: ['primary', 'secondary', 'leather'] }]; // mounts are given by the GM (4.8)
const SWATCHES: Record<FigureColourKey, readonly string[]> = { skin: SKIN_TONES, hairColor: HAIR_COLOURS, primary: CLOTH_COLOURS, secondary: CLOTH_COLOURS, leather: ['#6b4a2b', '#4a3220', '#8a6a45', '#3a2a1a', '#2a2a2a', '#a07850', '#5a2a1a'], metal: METAL_COLOURS, eyeColor: EYE_COLOURS };

export function FigureEditor({ value, onSave, onCancel, gm = false, busy = false, title = '3D figure', ring, onLook }: {
  /** APEX 4.3 – part of a larger form: every change is told at once, no buttons of its own */ onLook?: (look: FigureLook) => void;
  value: FigureLook | null | undefined; onSave: (look: FigureLook | null) => void | Promise<void>; onCancel?: () => void; gm?: boolean; busy?: boolean; title?: string; ring?: string;
}) {
  const [look, putLook] = useState<FigureLook>(() => ({ ...DEFAULT_LOOK, ...(value ?? {}) }));
  const history = useEditHistory(look, putLook), tell = useRef(onLook); tell.current = onLook; useEffect(() => { tell.current?.(look); }, [look]);
  const setLook = (next: FigureLook | ((l: FigureLook) => FigureLook)) => { history.track(look); putLook(next); };
  const [tab, setTab] = useState(TABS[0].id);
  const [group, setGroup] = useState<'hero' | 'npc' | 'monster'>('hero');
  // APEX 2.8 – every preset as a man or a woman: the last preset and its seed, so switching re-dresses it
  const [presetSex, setPresetSex] = useState<'male' | 'female' | null>(null);
  const [lastPreset, setLastPreset] = useState<{ preset: FigurePreset; seed: number } | null>(null);
  // a hero's preset brings the person and the clothes, never armour
  const dressed = (l: FigureLook) => (gm ? l : civil(l));
  const usePreset = (preset: FigurePreset, seed: number, sex: 'male' | 'female' | null) => { setLastPreset({ preset, seed }); setLook(dressed(lookFromPreset(preset, seed, sex ?? undefined))); };
  const chooseSex = (sex: 'male' | 'female' | null) => { setPresetSex(sex); if (lastPreset) usePreset(lastPreset.preset, lastPreset.seed, sex); };
  const dirty = useMemo(() => JSON.stringify(look) !== JSON.stringify({ ...DEFAULT_LOOK, ...(value ?? {}) }), [look, value]);
  const set = <K extends keyof FigureLook>(k: K, v: FigureLook[K]) => setLook((l) => ({ ...l, [k]: v }));
  const options = (k: FigurePartKey): readonly string[] => (gm ? undefined : CIVIL_PARTS[k]) ?? FIGURE_PARTS[k];
  const flip = (k: FigurePartKey, dir: 1 | -1) => { const list = options(k); const i = list.indexOf(look[k] as string); set(k, list[(i + dir + list.length) % list.length] as never); };
  const tabs = gm ? TABS : HERO_TABS, current = tabs.find((t) => t.id === tab) ?? tabs[0];
  const total = tabs.flatMap((t) => t.parts).reduce((n, k) => n + options(k).length, 0);
  return (
    <section className="space-y-2 rounded-xl border border-gold-400/30 bg-ink-950/80 p-3 text-xs" aria-label={title} data-testid="figure-editor">
      <div className="flex flex-wrap items-center gap-2">
        <b className="font-display text-sm text-gold-200">🧍 {title}</b>
        <span className="text-marble-500">{gm ? `${total} parts · miniature for the 3D battle map` : 'The person and their clothes. Armour and weapons come from what is equipped.'}</span>
      </div>
      <div className="flex flex-col gap-3 md:flex-row">
        <div className="flex shrink-0 flex-col items-center gap-2">
          <Suspense fallback={<div className="grid place-items-center rounded-xl border border-ink-700 bg-ink-900 text-marble-500" style={{ width: 260, height: 299 }}>Loading 3D…</div>}>
            <FigurePreview look={look} ring={ring} size={260} />
          </Suspense>
          <div className="flex flex-wrap justify-center gap-1">
            <button type="button" className="btn btn-ghost px-2 py-0.5" onClick={() => setLook(dressed(randomLook(Math.floor(Math.random() * 1e9), !gm)))} data-testid="figure-random">🎲 Random</button>
            <button type="button" className="btn btn-ghost px-2 py-0.5" onClick={() => setLook({ ...DEFAULT_LOOK, ...(value ?? {}) })} disabled={!dirty} title="Back to the saved figure">↺ Reset</button>
            <HistoryButtons history={history} />
          </div>
          <p className="max-w-[260px] text-center text-[10px] text-marble-500">Drag to turn · double-click: stop/start turning</p>
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          <div className="space-y-1">
            <div className="flex items-center gap-1">
              <span className="text-marble-400">{gm ? 'Presets' : 'Start from'}</span>
              {gm && (['hero', 'npc', 'monster'] as const).map((g) => <button key={g} type="button" aria-pressed={group === g} className={`rounded px-1.5 ${group === g ? 'bg-gold-500/25 text-gold-100' : 'text-marble-400 hover:text-gold-200'}`} onClick={() => setGroup(g)}>{g === 'hero' ? 'Heroes' : g === 'npc' ? 'NPCs' : 'Monsters'}</button>)}
              <span className="ml-auto flex items-center gap-0.5 rounded-md border border-ink-700 p-px" role="radiogroup" aria-label="Presets as" data-testid="preset-sex">
                {([[null, 'As preset'], ['male', '♂ Man'], ['female', '♀ Woman']] as const).map(([v, l]) => <button key={l} type="button" role="radio" aria-checked={presetSex === v} className={`rounded px-1.5 ${presetSex === v ? 'bg-gold-500/25 text-gold-100' : 'text-marble-400 hover:text-gold-200'}`} onClick={() => chooseSex(v)} data-testid={`preset-sex-${v ?? 'auto'}`}>{l}</button>)}
              </span>
            </div>
            <div className="flex flex-wrap gap-1" data-testid="figure-presets">
              {FIGURE_PRESETS.filter((p) => p.group === (gm ? group : 'hero')).map((p) => (
                <button key={p.id} type="button" aria-pressed={lastPreset?.preset.id === p.id} className={`rounded-md border bg-ink-900 px-1.5 py-0.5 hover:border-gold-400/60 ${lastPreset?.preset.id === p.id ? 'border-gold-400/70 text-gold-100' : 'border-ink-600'}`} title={p.vary ? 'Click again for a variation' : undefined} onClick={() => usePreset(p, Math.floor(Math.random() * 1e9), presetSex)}>{p.label}</button>
              ))}
            </div>
          </div>
          <div className="flex gap-1 border-b border-ink-700" role="tablist">
            {tabs.map((t) => <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={`rounded-t-md px-2 py-1 ${tab === t.id ? 'bg-ink-800 text-gold-100' : 'text-marble-400 hover:text-gold-200'}`} onClick={() => setTab(t.id)} data-testid={`figure-tab-${t.id}`}>{t.label}</button>)}
          </div>
          <div className="max-h-[22rem] space-y-2 overflow-y-auto pr-1">
            {tab === 'body' && (
              <div className="grid grid-cols-3 gap-1" role="radiogroup" aria-label="Body type" data-testid="body-types">
                {BODY_TYPES_3D.map((t) => <button key={t.id} type="button" role="radio" aria-checked={look.sex === t.sex && look.build === t.build} className={`rounded-md border px-1.5 py-1 text-left ${look.sex === t.sex && look.build === t.build ? 'border-gold-400 bg-gold-500/20 text-gold-100' : 'border-ink-600 bg-ink-900/70 text-marble-200 hover:border-gold-400/50'}`} onClick={() => setLook((l) => (t.sex === 'female' && l.sex !== 'female' ? { ...l, sex: 'female', build: t.build, beard: 'none' } : { ...l, sex: t.sex, build: t.build }))}>{t.sex === 'female' ? '♀' : '♂'} {t.label.split(' · ')[1]}</button>)}
              </div>
            )}
            {tab === 'body' && (
              // APEX 2.12 – fine proportions on top of the build
              <div className="space-y-1 rounded-md border border-ink-700 bg-ink-900/60 p-2" data-testid="figure-shape">
              <div className="flex items-center gap-1.5 rounded-md border border-ink-700 bg-ink-900/60 p-2 text-xs" data-testid="figure-face" title="The fine differences between two people: width of the head, eyes, nose, jaw, mouth">
                <span className="label flex-1">Face {faceOf(look)} of {FACES}</span>
                <button type="button" className="btn btn-ghost px-2 py-0.5" aria-label="Previous face" onClick={() => setLook((l) => ({ ...l, faceNo: ((faceOf(l) + FACES - 2) % FACES) + 1 }))}>◀</button>
                <button type="button" className="btn btn-ghost px-2 py-0.5" aria-label="Next face" onClick={() => setLook((l) => ({ ...l, faceNo: (faceOf(l) % FACES) + 1 }))}>▶</button>
                <button type="button" className="btn btn-ghost px-2 py-0.5" aria-label="Random face" onClick={() => setLook((l) => ({ ...l, faceNo: 1 + Math.floor(Math.random() * FACES) }))}>🎲</button>
              </div>
                <div className="flex items-center justify-between"><span className="label">Proportions</span>{look.shape && <button type="button" className="text-[10px] text-marble-400 hover:text-gold-200" onClick={() => setLook((l) => { const { shape: _s, ...rest } = l; return rest as FigureLook; })}>Reset</button>}</div>
                {SHAPE_KEYS.map((k) => (
                  <label key={k} className="grid grid-cols-[6.5rem_1fr_2.2rem] items-center gap-2">
                    <span className="text-marble-300">{SHAPE_LABELS[k]}</span>
                    <input type="range" min={-1} max={1} step={0.1} value={look.shape?.[k] ?? 0} aria-label={SHAPE_LABELS[k]} className="w-full accent-[var(--color-gold-400)]"
                      onChange={(e) => { const v = Math.round(Number(e.target.value) * 10) / 10; setLook((l) => { const sh = { ...(l.shape ?? {}), [k]: v }; if (!v) delete sh[k]; const { shape: _o, ...rest } = l; return (Object.keys(sh).length ? { ...rest, shape: sh } : rest) as FigureLook; }); }} />
                    <span className="text-right tabular-nums text-marble-400">{(look.shape?.[k] ?? 0) > 0 ? '+' : ''}{look.shape?.[k] ?? 0}</span>
                  </label>
                ))}
              </div>
            )}
            {current.parts.map((k) => (
              <div key={k} className="space-y-0.5">
                <div className="flex items-center gap-1">
                  <span className="w-24 shrink-0 text-marble-300">{PART_LABELS[k]}</span>
                  <button type="button" className="rounded px-1 text-marble-400 hover:text-gold-200" aria-label={`Previous ${PART_LABELS[k]}`} onClick={() => flip(k, -1)}>◀</button>
                  <b className="min-w-[5.5rem] text-center text-gold-100" data-testid={`figure-value-${k}`}>{partLabel(look[k] as string)}</b>
                  <button type="button" className="rounded px-1 text-marble-400 hover:text-gold-200" aria-label={`Next ${PART_LABELS[k]}`} onClick={() => flip(k, 1)}>▶</button>
                  {k === 'body' && <label className="ml-2 flex items-center gap-1 text-marble-400"><input type="checkbox" checked={!!look.tail} onChange={(e) => set('tail', e.target.checked)} />tail</label>}
                </div>
                <div className="flex flex-wrap gap-0.5">
                  {options(k).map((v) => (
                    <button key={v} type="button" aria-pressed={look[k] === v} className={`rounded border px-1 py-px text-[11px] ${look[k] === v ? 'border-gold-400 bg-gold-500/20 text-gold-100' : 'border-ink-700 bg-ink-900/70 text-marble-300 hover:border-gold-400/50'}`} onClick={() => set(k, v as never)}>{partLabel(v)}</button>
                  ))}
                </div>
              </div>
            ))}
            {current.colours.map((k) => (
              <div key={k} className="flex flex-wrap items-center gap-1">
                <span className="w-24 shrink-0 text-marble-300">{COLOUR_LABELS[k]}</span>
                {k === 'skin' && look.body === 'dragonborn' ? ANCESTRIES.map((a) => <button key={a.id} type="button" className="dragon-chip" aria-pressed={look.skin === a.look[0]} title={`Breath weapon: ${a.type}, ${a.shape === 'cone' ? '15-ft cone' : '30-ft line'}`} style={{ '--scale': a.look[0], '--belly': a.look[1], '--eye': a.look[3] } as React.CSSProperties} onClick={() => set(k, a.look[0])}><i aria-hidden data-metal={a.kin === 'metallic' || undefined} /><b>{a.name}</b><small>{a.type}</small></button>) : SWATCHES[k].map((c) => <button key={c} type="button" aria-label={`${COLOUR_LABELS[k]} ${c}`} aria-pressed={look[k] === c} className={`h-5 w-5 rounded-full border ${look[k] === c ? 'border-gold-200 ring-2 ring-gold-400/70' : 'border-ink-600'}`} style={{ background: c }} onClick={() => set(k, c)} />)}
                <input type="color" aria-label={`${COLOUR_LABELS[k]} – any colour`} className="h-5 w-7 cursor-pointer rounded border border-ink-600 bg-transparent" value={look[k]} onChange={(e) => set(k, e.target.value.toLowerCase())} />
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5" hidden={!!onLook}>
        <button type="button" className="btn btn-gold px-3 py-1" disabled={busy || !dirty} onClick={() => void onSave(look)} data-testid="figure-save">Save figure</button>
        {value && <button type="button" className="btn btn-ghost px-2 py-1" disabled={busy} onClick={() => void onSave(null)} title="Back to the automatic look (or the portrait standee)">Remove figure</button>}
        {onCancel && <button type="button" className="btn btn-ghost px-2 py-1" onClick={onCancel}>Close</button>}
        {dirty && <span className="text-amber-200">unsaved changes</span>}
      </div>
    </section>
  );
}
