/**
 * APEX 3.7 – the character at a glance: the figure in its class's world, health and resource orbs at its feet (with
 * their buttons), abilities with saving throws on the left, the other numbers as small seals on the right, resistances
 * and load below. Everything is worked out by the app (ownNumbers.ts, equipment.ts); a tooltip shows how.
 */
import { TempHp } from './TempHp';
import { activeMageArmor, isMageArmor } from '../game/spells';
import { lazy, Suspense, type ReactNode } from 'react';
import type { FigureLook } from '../game/figure';
import type { TokenView } from '../game/visibility';
import type { GameApi } from '../state/gameApi';
import { effectiveStats } from '../game/effectiveStats';
import { fmt } from '../game/equipment';
import { gearSheet, powersOf } from '../game/gearSheet';
import { ABILITY_IDS, ABILITY_LABEL, classesOf, modOf } from '../game/ownNumbers';
import { spellSlotLevels } from '../game/resources';
import { spellNumbers } from '../game/sceneActions';
import { CLASS_STYLE, classIn } from '../ui/classArt';
import { ORB_COLOURS, Orb, orbsOf, useVitals } from './ResourceOrbs';
import { CharacterPortrait } from './CharacterVisuals';
import { CosmeticTitle, DecoratedPortrait } from './Cosmetics';
import { ResVials } from './items/ResVials';

const FigurePreview = lazy(() => import('./FigurePreview'));
const SEAL: Record<string, string> = {
  ac: 'M12 2 20 5v7c0 5-4 8-8 10-4-2-8-5-8-10V5z', init: 'M13 2 5 14h6l-1 8 8-12h-6z', speed: 'M9 3h5l1 8 5 4v4H4v-4l5-2z', dc: 'M12 2l2.6 6.6L21 10l-5 4.4L17.4 21 12 17.2 6.6 21 8 14.4 3 10l6.4-1.4z',
  hit: 'M4 20 16 8l-3-3 7-2-2 7-3-3L7 21zM4 14l6 6', eye: 'M1.5 12S6 5 12 5s10.5 7 10.5 7S18 19 12 19 1.5 12 1.5 12zm10.5 3.4a3.4 3.4 0 1 0 0-6.8 3.4 3.4 0 0 0 0 6.8z', prof: 'M12 3a7 7 0 1 0 .1 0zM9 14l-2 8 5-3 5 3-2-8',
};
const steps = (list: Array<{ label: string; value: number; op: string }>) => list.map((s) => `${s.op === '=' ? '' : s.op === 'cap' ? '· ' : s.value >= 0 ? '+ ' : '− '}${s.op === 'cap' ? '' : `${s.op === '=' ? s.value : Math.abs(s.value)}  `}${s.label}`).join('\n');

function Seal({ icon, label, value, title, onClick, testId }: { icon: keyof typeof SEAL; label: string; value: ReactNode; title?: string; onClick?: () => void; testId?: string }) {
  const body = <><svg viewBox="0 0 24 24" width="17" height="17" aria-hidden><path d={SEAL[icon]} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" /></svg><b>{value}</b><span>{label}</span></>;
  return onClick ? <button type="button" className="hero-seal" title={title} onClick={onClick} data-testid={testId}>{body}</button> : <div className="hero-seal" title={title} data-testid={testId}>{body}</div>;
}

export function HeroBoard({ game, token, look, canEdit, onNumbers, children }: { game: GameApi; token: TokenView; look: FigureLook; canEdit: boolean; onNumbers: () => void; /** small buttons under the figure */ children?: ReactNode }) {
  const v = useVitals(game, token.id), sheet = v.data?.sheet, d = token.details, rules = game.view.itemRules;
  const gear = sheet && d ? gearSheet(sheet, { inventory: d.inventory ?? [], equipment: d.equipment, armorWornAt: d.armorWornAt }, rules) : null;
  const eff = sheet && d ? effectiveStats(sheet, { inventory: d.inventory ?? [], equipment: d.equipment, armorWornAt: d.armorWornAt, currency: d.currency, speedFt: d.speedFt }, rules) : null;
  const o = sheet ? orbsOf(game, token, sheet) : null, hp = sheet?.hitPoints, ws = sheet?.wildShape;
  const build = sheet?.details.find((x) => /race, class|class & level|^class$/i.test(x.label))?.value ?? '';
  const cls = (sheet && classesOf(sheet)[0]) || classIn(`${build} ${token.title}`), style = cls ? CLASS_STYLE[cls as keyof typeof CLASS_STYLE] : null;
  const caster = gear && gear.spellcasting.length ? spellNumbers(gear) : null, passive = gear?.combat.find((c) => /^passive/i.test(c.label))?.value, pb = gear?.combat.find((c) => /^proficiency/i.test(c.label))?.value;
  const resource = (i: 'primary' | 'secondary') => { const src = o?.orbs[i]; return src?.type === 'resource' ? sheet!.resources.find((r) => r.id === src.resourceId) : undefined; };
  const slots = sheet ? spellSlotLevels(sheet) : [], may = canEdit && !!sheet, main = resource('primary');
  const ward = sheet?.spells.find((x) => isMageArmor(x.name)) ?? (sheet && activeMageArmor(sheet) ? { id: '', prepared: false } : undefined), warded = !!sheet && !!activeMageArmor(sheet);
  const step = (n: number) => (e: React.MouseEvent) => (e.shiftKey ? n * 5 : n);
  return (
    <section className="hero-board" aria-label={token.name} data-testid="hero-board">
      <header className="hero-name">
        <DecoratedPortrait cosmetics={token.cosmetics} size={46}><CharacterPortrait tokenId={token.id} portraitV={token.portraitV} online={game.mode === 'online'} color={token.color} accent={token.accent} initials={token.initials} name={token.name} size={46} zoomable /></DecoratedPortrait>
        <div><h2 className="font-display">{token.name}<CosmeticTitle cosmetics={token.cosmetics} /></h2><p data-testid="header-tagline">{build || token.title}</p></div>
        <i className="hero-emblem" aria-hidden />
      </header>
      <div className="hero-abilities" aria-label="Abilities and saving throws">
        {ABILITY_IDS.map((a) => {
          const s = eff?.abilities[a], n = s?.value ?? null, save = gear?.saves.find((x) => x.name.toLowerCase().startsWith(a));
          return <div key={a} className="hero-ability" data-raised={!!s?.bonus} title={`${ABILITY_LABEL[a]} ${n ?? '–'}${s?.bonus ? ` (${s.base} and +${s.bonus} from items)` : ''}\nSaving throw ${save?.value ?? '–'}${save?.proficient ? ' – proficient' : ''}`}>
            <span>{a.toUpperCase()}</span><b>{n === null ? '–' : fmt(modOf(n))}</b><small>{n ?? ''}</small><em data-proficient={!!save?.proficient}><svg viewBox="0 0 24 24" width="11" height="11" aria-hidden><path d={SEAL.ac} fill={save?.proficient ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" /></svg>{save?.value ?? '–'}</em></div>;
        })}
      </div>
      <div className="hero-figure"><Suspense fallback={<div className="grid h-[420px] place-items-center text-marble-500">…</div>}><FigurePreview look={look} ring={token.color} size={360} big /></Suspense></div>
      <div className="hero-seals" aria-label="Values">
        <Seal icon="ac" label="Armour" value={eff?.ac.value ?? '–'} title={eff ? `Armor Class\n${steps(eff.ac.steps)}` : undefined} onClick={onNumbers} testId="bag-ac" />
        <Seal icon="init" label="Initiative" value={eff ? fmt(eff.initiative.value) : '–'} title={eff?.initiative.bonus ? `${fmt(eff.initiative.base)} Dexterity, ${fmt(eff.initiative.bonus)} from items` : 'Dexterity'} testId="eff-init" />
        <Seal icon="speed" label="Speed" value={eff ? <>{eff.speed.value}<small> ft</small></> : '–'} title={eff ? steps(eff.speed.steps) : undefined} testId="eff-speed" />
        <Seal icon="eye" label="Perception" value={passive ?? '–'} title="Passive Perception" />
        <Seal icon="prof" label="Proficiency" value={pb ?? '–'} title="Proficiency bonus of your level" />
        {caster?.dc != null && <Seal icon="dc" label="Spell DC" value={caster.dc} title={`Spell save DC ${caster.dc}\nSpell attack ${caster.attack !== null ? fmt(caster.attack) : '–'}`} />}
        {eff?.derived.attacks[0]?.toHit != null && <Seal icon="hit" label="To hit" value={fmt(eff.derived.attacks[0].toHit)} title={eff.derived.attacks.map((a) => `${a.name}: ${fmt(a.toHit ?? 0)}, ${a.damage}`).join('\n')} />}
      </div>
      <div className="hero-orb hero-orb-hp">
        {ws ? <Orb label={ws.formName} testId="orb-health" size={118} shield={hp && ws.maxHp ? hp.temp / ws.maxHp : 0} halves={[{ value: { label: ws.formName, current: ws.hp, max: ws.maxHp, fill: ws.hp / ws.maxHp, source: { type: 'spellSlots' } }, palette: ORB_COLOURS.beast }]} />
          : <Orb label="Health" testId="orb-health" size={118} es={o?.es} shield={hp?.max ? hp.temp / hp.max : 0} halves={[{ value: hp ? { label: 'HP', current: hp.current, max: hp.max + (o?.extraHp ?? 0), fill: hp.max ? hp.current / (hp.max + (o?.extraHp ?? 0)) : 0, source: { type: 'spellSlots' } } : null, palette: ORB_COLOURS.health }]} />}
        <p>{ws ? `🐾 ${ws.formName}` : ''}{o?.es ? <span className="text-sky-300" title="Energy Shield: takes damage first, full again after every fight"> ◐ {o.es.value}/{o.es.max}</span> : null}{hp?.temp ? <span className="text-[#8cc4ec]" title="Temporary hit points"> 🛡 {hp.temp}</span> : null}</p>
        {may && hp && !o?.inTrial && <div className="hero-buttons" title="Shift: five at once">
          <button type="button" aria-label="Lose 1 hit point" onClick={(e) => void v.hpChange('damage', step(1)(e))}>−1</button>
          {game.view.role === 'gm' && <button type="button" aria-label="Heal 1 hit point" onClick={(e) => void v.hpChange('heal', step(1)(e))}>+1</button>}
          <TempHp now={hp.temp ?? 0} grant={v.grantTemp} clear={() => v.temp(0)} /></div>}
      </div>
      <div className="hero-orb hero-orb-res">
        <Orb label="Main resource" testId="orb-resource" size={118} halves={o?.secondary ? [{ value: o.primary, palette: ORB_COLOURS.arcane }, { value: o.secondary, palette: ORB_COLOURS.verdant }] : [{ value: o?.primary ?? null, palette: ORB_COLOURS.arcane }]} />
        <p className="truncate" title={o?.primary?.label}>{o?.primary?.label ?? 'No resource'}</p>
        {may && slots.length > 0 && o?.orbs.primary?.type === 'spellSlots' ? <div className="hero-slots" aria-label="Spell slots">{slots.map(({ level, resource: r }) => <button key={r.id} type="button" title={`Level ${level} slots: ${r.current} of ${r.max ?? '–'}. Click: spend one${game.view.role === 'gm' ? ', right-click: give one back' : ''}`} onClick={() => r.current > 0 && void v.adjust('resource', -1, r.id)} onContextMenu={(e) => { e.preventDefault(); if (game.view.role === 'gm' && (r.max === null || r.current < r.max)) void v.adjust('resource', 1, r.id); }}>
          <small>{level}</small>{Array.from({ length: Math.min(6, r.max ?? r.current) }, (_, i) => <i key={i} data-full={i < r.current} />)}</button>)}</div>
          : may && main ? <div className="hero-buttons"><button type="button" aria-label={`Use 1 ${main.name}`} onClick={() => void v.adjust('resource', -1, main.id)}>−1</button><button type="button" aria-label={`Regain 1 ${main.name}`} onClick={() => void v.adjust('resource', 1, main.id)}>+1</button></div> : null}
      </div>
      {sheet && ward && <div className="hero-ward">{warded ? <span className="is-on" title="13 + Dexterity + half Intelligence. Counts whenever it is higher than what you wear." data-testid="mage-armor-on">✦ Mage Armor · until your long rest</span> : null}{may && <button type="button" className="btn btn-ghost" disabled={!ward.prepared || !slots.some((x) => x.resource.current > 0)} title={!ward.prepared ? 'Prepare Mage Armor first' : slots.some((x) => x.resource.current > 0) ? 'Costs your smallest free spell slot, lasts until your long rest – also under armour, the higher Armor Class counts' : 'No spell slot left'} onClick={() => void v.mageArmor(ward.id)} data-testid="mage-armor">{warded ? 'Renew' : '✦ Mage Armor'}</button>}</div>}
      <div className="hero-foot">
        <ResVials resistances={eff?.resistances ?? []} endurance={powersOf({ inventory: d?.inventory ?? [], equipment: d?.equipment }).endurance ?? 0} />
        <div className="hero-actions">{children}</div>
        {style && <p className="hero-motto">{style.motto}</p>}
        {v.err && <p role="alert" className="text-blood-400">{v.err}</p>}
      </div>
    </section>
  );
}
