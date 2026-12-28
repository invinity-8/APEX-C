/**
 * APEX 3.4 – the journal that writes itself. `witness` compares two states of the campaign and notes what a character
 * lived through (fights, trials, finds, camps, journeys); `tellStory` turns those notes into chapters in the first
 * person. Nothing here is random at reading time: a fact always becomes the same sentence. No AI service is involved –
 * the prose is composed from many building blocks, woven around the real names and numbers, and around what the
 * player writes in between.
 */
import type { GameState, Item, Token } from './types.js';

export type Voice = 'heroic' | 'wry' | 'grim';
export const VOICES: Record<Voice, string> = { heroic: 'Heroic', wry: 'Wry', grim: 'Grim' };
export interface Fact {
  id: string; day: number;
  kind: 'fight' | 'trial' | 'find' | 'camp' | 'home' | 'leave' | 'place' | 'note';
  /** fight: foes; find: item; place: name */ what?: string[];
  /** companions */ with?: string[];
  n?: number; how?: string; text?: string;
}
export const MAX_FACTS = 120;
const LAST = (l: string[]) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`);

/** Adds a fact to a character (the oldest go first, the player's own words last). Mutates the token. */
export function remember(t: Token, f: Fact) {
  const list = [...(t.chronicle ?? []).filter((x) => x.id !== f.id), f];
  while (list.length > MAX_FACTS) { const i = list.findIndex((x) => x.kind !== 'note'); list.splice(Math.max(0, i), 1); }
  t.chronicle = list;
}

const worthy = (i: Item) => i.identified !== false && (i.rarity === 'unique' || i.rarity === 'rare' || !!i.quest);
/** What happened between two states, noted for everybody it happened to. Mutates `next`. */
export function witness(prev: GameState, next: GameState): void {
  const own = (id: string): Token | null => { if (next.tokens === prev.tokens) next.tokens = { ...prev.tokens }; const t = next.tokens[id]; if (!t || t.kind !== 'player') return null; if (t === prev.tokens[id]) next.tokens[id] = { ...t }; return next.tokens[id]; };
  const day = next.day;
  if (prev.tokens !== next.tokens) {
    for (const [id, t] of Object.entries(next.tokens)) {
      const old = prev.tokens[id];
      if (!old || t.kind !== 'player' || t.inventory === old.inventory) continue;
      const had = new Map([...old.inventory, ...(old.stash ?? [])].map((i) => [i.id, i]));
      const finds = t.inventory.filter((i) => worthy(i) && (!had.has(i.id) || (had.get(i.id)!.identified === false)) && !(t.chronicle ?? []).some((f) => f.id === `find-${i.id}`));
      for (const i of finds.slice(0, 4)) {
        const o = own(id); if (o) remember(o, { id: `find-${i.id}`, day, kind: 'find', what: [i.name], how: i.quest ? 'quest' : i.rarity });
      }
    }
  }
  for (const [sceneId, e] of Object.entries(next.sceneEncounters ?? {})) {
    const was = prev.sceneEncounters?.[sceneId];
    if (was?.status !== 'active' || e.status === 'active' || Object.values(next.obelisk?.runs ?? {}).some((r) => r.sceneId === sceneId)) continue;
    const heroes = was.participants.filter((p) => p.id.startsWith('pc-')), foes = (next.sceneEnemies?.[sceneId] ?? []).filter((x) => x.side !== 'ally' && !x.told && (x.defeated || was.participants.some((p) => p.id === `npc-${x.id}`)));
    if (!heroes.length || !foes.length) continue;
    const beaten = foes.filter((x) => x.defeated || x.hp <= 0 || x.morale?.surrendered), log = (next.sceneCombatLog?.[sceneId] ?? []).map((l) => l.text);
    // the fallen of this fight are not counted again in the next one
    next.sceneEnemies = { ...next.sceneEnemies, [sceneId]: next.sceneEnemies![sceneId].map((x) => (x.defeated && !x.told ? { ...x, told: true } : x)) };
    for (const h of heroes) {
      const t = own(h.id.slice(3)); if (!t) continue;
      const crit = log.some((l) => l.startsWith(`${t.name} attacks`) && /crit/i.test(l)), last = [...log].reverse().find((l) => l.startsWith(`${t.name} `) && /defeated|slain|falls\b/i.test(l));
      remember(t, { id: `fight-${e.id}`, day, kind: 'fight', what: foes.slice(0, 6).map((x) => x.name), with: heroes.filter((x) => x !== h).map((x) => x.name).slice(0, 6), n: e.round, how: beaten.length === foes.length ? (last ? 'final' : crit ? 'crit' : 'won') : beaten.length ? 'part' : 'fled' });
    }
  }
  for (const [id, r] of Object.entries(next.obelisk?.records ?? {})) {
    const last = (r as { last?: { at: string; tier: number; outcome: string; boss?: string; ms?: number; recap?: { killer?: string } } }).last, before = (prev.obelisk?.records[id] as { last?: { at: string } } | undefined)?.last;
    if (!last || last.at === before?.at) continue;
    const t = own(id); if (t) remember(t, { id: `trial-${last.at}`, day, kind: 'trial', n: last.tier, how: last.outcome, ...(last.boss ? { what: [last.boss] } : {}), ...(last.recap?.killer ? { text: last.recap.killer } : {}) });
  }
  const a = prev.downtime, b = next.downtime;
  if (!!a?.active !== !!b?.active) for (const id of Object.keys(next.tokens)) { const t = own(id); if (t) remember(t, { id: `rest-${b?.active ? b.since : a?.since}-${b?.active ? 'in' : 'out'}`, day, kind: b?.active ? (b.mode === 'road' ? 'camp' : 'home') : 'leave' }); }
}

const hash = (s: string) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
const pick = <T,>(list: T[], seed: string, salt = ''): T => list[hash(seed + salt) % list.length];
/** “3 goblins and a wolf” from single names. */
export function crowd(names: string[]): string {
  const kinds = new Map<string, number>();
  for (const n of names) { const k = n.replace(/\s+\d+$/, ''); kinds.set(k, (kinds.get(k) ?? 0) + 1); }
  return LAST([...kinds].map(([k, c]) => (c > 1 ? `${c} × ${k}` : k)));
}

const FIGHT: Record<Voice, Record<string, string[]>> = {
  heroic: {
    final: ['{foes} stood against us, and it was my blow that ended it.', 'Steel sang. When the noise died, {foes} lay still, and the last of them had fallen by my hand.'],
    crit: ['There was one strike in that fight with {foes} I will tell my grandchildren about. Everything opened, and I went through.', 'Against {foes} my arm knew what to do before I did.'],
    won: ['We met {foes} and did not give a step.', '{foes} barred our way. They do not any more.', 'It took all we had, but {foes} are beaten.'],
    part: ['We broke {foes}, though not all of them stayed to see the end.'], fled: ['{foes} still stand. We live, and that must do for today.'],
  },
  wry: {
    final: ['{foes} had plans for the day. I had a better one, and the last word.', 'I would like it noted that the final blow against {foes} was mine. Nobody else will write it down.'],
    crit: ['I hit something so well while fighting {foes} that I nearly apologised.', 'For one glorious heartbeat against {foes} I looked as if I had meant to do that.'],
    won: ['{foes}. Loud, rude, and now very quiet.', 'We argued with {foes}. We won the argument.', 'Met {foes}. Would not recommend. They would not either.'],
    part: ['Some of {foes} left early. No manners.'], fled: ['{foes} remain unconvinced. We made a brisk tactical exit.'],
  },
  grim: {
    final: ['{foes}. I finished it. It did not feel like anything.', 'The last of {foes} looked at me before the end. I looked back.'],
    crit: ['One blow against {foes} went deep. I still hear it.', 'I have become good at this. {foes} found out.'],
    won: ['Blood again. {foes}, this time.', '{foes} are dead. We are not. That is all there is to say.', 'We left {foes} where they fell.'],
    part: ['Not all of {foes} died. The others will remember us.'], fled: ['{foes} were too much. We ran, and I counted heads twice.'],
  },
};
const LONG: Record<Voice, string[]> = { heroic: ['It lasted longer than any of us had breath for.'], wry: ['It went on so long that I began to feel hungry.'], grim: ['It would not end.'] };
const FRIENDS: Record<Voice, string[]> = { heroic: ['{who} held the line beside me.', 'I would not have wanted anyone but {who} at my side.'], wry: ['{who} helped. A little.', '{who} will tell it differently. {who} is wrong.'], grim: ['{who} still breathes. Good.', 'I watched {who} more than the enemy.'] };
const FIND: Record<Voice, Record<string, string[]>> = {
  heroic: { unique: ['And then I held {item}. I had thought it was only a story.', '{item}. The name alone has weight. It came to me.'], rare: ['Among the spoils lay {item}, as if it had waited.', '{item}: well made, and mine now.', 'I carry {item} from today on. May it serve me well.'], quest: ['We found {item}. I do not think it wanted to be found.'] },
  wry: { unique: ['I now own {item}. I am trying very hard to be normal about it.', '{item}! Songs exist about this thing. None of them mention me. Yet.'], rare: ['{item} was just lying there. Practically begging.', 'Finders keepers: {item}.', 'My collection grows by {item}. My back complains.'], quest: ['{item}: clearly important, clearly trouble.'] },
  grim: { unique: ['{item}. Someone died with this in their hands. Someone always does.', 'I carry {item} now. It is heavier than it looks.'], rare: ['I took {item}. The last owner has no more use for it.', '{item}. Good work, bad memories.', 'I keep {item}. One needs every edge.'], quest: ['{item}. I wish we had left it where it was.'] },
};
const TRIAL: Record<Voice, Record<string, string[]>> = {
  heroic: { victory: ['I stepped into the Obelisk alone and came back from tier {n}.', 'Tier {n} of the Obelisk is mine.'], boss: ['{boss} guarded the way. The way is open.', 'I will not forget {boss}. The Obelisk will not forget me.'], defeat: ['The Obelisk threw me back at tier {n}{killer}. I will climb again.'], withdrawn: ['I found the way out at tier {n}. Knowing when to leave is also courage.'] },
  wry: { victory: ['Tier {n}. The big stone and I are developing a relationship.', 'Went into the glowing murder rock again. Tier {n}. Came out again. Personal best.'], boss: ['{boss} had a title and everything. Did not help.'], defeat: ['Died a bit on tier {n}{killer}. It wears off.', 'Tier {n}{killer}. The Obelisk one, me nil. For now.'], withdrawn: ['Left tier {n} by the back door. Dignity intact, mostly.'] },
  grim: { victory: ['Tier {n}. The stone lets me go each time. I wonder what it keeps.', 'I went in alone. Tier {n}. I came out alone.'], boss: ['{boss} is dead. I think he was relieved.'], defeat: ['I died on tier {n}{killer}. It is quiet there.'], withdrawn: ['I crawled out of tier {n}.'] },
};
const REST: Record<Voice, Record<string, string[]>> = {
  heroic: { camp: ['We made camp, and the fire was enough.'], home: ['Home. The door still knows my hand.'], leave: ['The road called, and we answered.'] },
  wry: { camp: ['Camp. Somebody snores. I name no names.'], home: ['Home. Everything is where I left it, including the mess.'], leave: ['Off again. My bed and I said a tearful goodbye.'] },
  grim: { camp: ['We made a fire and sat with our backs to it.'], home: ['Home. It is too quiet to sleep.'], leave: ['We left before I got used to it.'] },
};
const PLACE: Record<Voice, string[]> = { heroic: ['We came to {place}.', '{place} lay before us.'], wry: ['{place}. Charming, if you like that sort of thing.', 'Arrived at {place}. Nobody had swept.'], grim: ['{place}. I looked for the exits first.', 'We reached {place}. I did not like the silence.'] };
const TITLE: Record<Fact['kind'], string[]> = { fight: ['Blood and {x}', 'The day of {x}', '{x}'], trial: ['The Obelisk', 'Alone', 'What the stone wants'], find: ['{x}'], camp: ['A fire on the road'], home: ['Home'], leave: ['Onward'], place: ['{x}'], note: ['In my own words'] };

/** One fact as prose. */
export function sentence(f: Fact, voice: Voice): string {
  const fill = (t: string) => t.replace(/\{foes\}/g, crowd(f.what ?? [])).replace(/\{item\}/g, LAST(f.what ?? [])).replace(/\{place\}|\{boss\}/g, f.what?.[0] ?? '').replace(/\{n\}/g, String(f.n ?? '')).replace('{killer}', f.text ? `, by the hand of ${f.text}` : '').replace(/^./, (c) => c.toUpperCase());
  switch (f.kind) {
    case 'note': return (f.text ?? '').trim();
    case 'fight': return [fill(pick(FIGHT[voice][f.how ?? 'won'] ?? FIGHT[voice].won, f.id)), (f.n ?? 0) >= 6 ? pick(LONG[voice], f.id) : '', f.with?.length ? pick(FRIENDS[voice], f.id, 'w').replace(/\{who\}/g, LAST(f.with)) : ''].filter(Boolean).join(' ');
    case 'find': return fill(pick(FIND[voice][f.how ?? 'rare'] ?? FIND[voice].rare, f.id));
    case 'trial': return fill(pick(TRIAL[voice][f.how === 'victory' && f.what?.length ? 'boss' : f.how ?? 'victory'] ?? [''], f.id));
    case 'place': return fill(pick(PLACE[voice], f.id));
    default: return pick(REST[voice][f.kind], f.id);
  }
}

export interface Chapter { day: number; title: string; paragraphs: Array<{ id: string; text: string; own: boolean }> }
/** The whole story, a chapter for every day on which something happened. */
export function tellStory(facts: Fact[], voice: Voice = 'heroic'): Chapter[] {
  const days = new Map<number, Fact[]>();
  for (const f of facts) days.set(f.day, [...(days.get(f.day) ?? []), f]);
  const weight: Record<string, number> = { find: 5, trial: 4, fight: 3, place: 2, home: 1, camp: 1, leave: 0, note: 0 };
  return [...days].sort((a, b) => a[0] - b[0]).map(([day, list]) => {
    const lead = [...list].sort((a, b) => weight[b.kind] + (b.how === 'unique' ? 5 : 0) - weight[a.kind] - (a.how === 'unique' ? 5 : 0))[0];
    const x = lead.kind === 'fight' ? crowd((lead.what ?? []).slice(0, 1)) : lead.what?.[0] ?? '';
    const paragraphs: Chapter['paragraphs'] = [];
    // things told by the journal flow together; the player's own words stand alone
    // several finds in a row are one sentence
    const told = list.reduce<Fact[]>((l, f) => { const p = l.at(-1); if (p?.kind === 'find' && f.kind === 'find' && p.how === f.how) l[l.length - 1] = { ...p, what: [...(p.what ?? []), ...(f.what ?? [])] }; else l.push(f); return l; }, []);
    for (const f of told) { const text = sentence(f, voice); if (!text) continue; const prev = paragraphs.at(-1); if (f.kind !== 'note' && prev && !prev.own && prev.text.length < 260) prev.text += ` ${text}`; else paragraphs.push({ id: f.id, text, own: f.kind === 'note' }); }
    return { day, title: pick(TITLE[lead.kind], lead.id, 't').replace('{x}', x), paragraphs };
  });
}
