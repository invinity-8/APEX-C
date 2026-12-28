/** APEX 3.4 – “My story”: the journal writes itself; the player reads, picks a voice and adds a line whenever they like. */
import { useMemo, useState } from 'react';
import type { Command } from '../game/commands';
import type { TokenView } from '../game/visibility';
import type { DispatchResult } from '../state/gameApi';
import { VOICES, tellStory, type Chapter, type Voice } from '../game/chronicle';
import { api } from '../online/api';
import { play } from '../audio/sound';

export function Chronicle({ token, run, day }: { token: TokenView; run: (c: Command) => Promise<DispatchResult>; day: number }) {
  const voice: Voice = token.details?.chronicleVoice ?? 'heroic', facts = useMemo(() => token.details?.chronicle ?? [], [token.details?.chronicle]);
  const chapters = useMemo(() => tellStory(facts, voice), [facts, voice]);
  const [at, setAt] = useState<number | null>(null), [text, setText] = useState(''), [note, setNote] = useState('');
  const index = Math.min(at ?? chapters.length - 1, chapters.length - 1), ch: Chapter | undefined = chapters[index];
  const turn = (n: number) => { play('page'); setAt(Math.max(0, Math.min(chapters.length - 1, n))); };
  const add = async () => { const t = text.trim(); if (!t) return; const r = await run({ type: 'chronicleNote', tokenId: token.id, text: t, day: ch?.day ?? day }); if (r.ok) setText(''); };
  const keep = async () => {
    if (!ch) return;
    try { await api.journalSave(crypto.randomUUID(), 0, { title: ch.title, body: ch.paragraphs.map((p) => p.text).join('\n\n'), category: 'Session Recap', tags: ['story'], pinned: false, sharing: 'party', scene_id: null, game_date: `Day ${ch.day}` }); setNote('Shared: the party finds this chapter in the notes.'); } catch (e) { setNote(String(e)); }
  };
  return (
    <section className="chronicle" aria-label={`The story of ${token.name}`} data-testid="chronicle">
      <header>
        <button type="button" className="journal-link" disabled={index <= 0} onClick={() => turn(index - 1)} aria-label="Previous chapter">‹ earlier</button>
        <span className="chronicle-dots">{chapters.map((c, i) => <button key={c.day} type="button" aria-label={`Day ${c.day}: ${c.title}`} title={`Day ${c.day}: ${c.title}`} aria-current={i === index} onClick={() => turn(i)} />)}</span>
        <button type="button" className="journal-link" disabled={index >= chapters.length - 1} onClick={() => turn(index + 1)} aria-label="Next chapter">later ›</button>
      </header>
      {ch ? <article key={ch.day}>
        <p className="chronicle-day">Day {ch.day}</p><h2>{ch.title}</h2>
        {ch.paragraphs.map((p) => <p key={p.id} className={p.own ? 'chronicle-own' : undefined}>{p.text}{p.own && <button type="button" className="journal-link" aria-label="Remove this line" title="Remove this line" onClick={() => void run({ type: 'chronicleRemove', tokenId: token.id, id: p.id })}>×</button>}</p>)}
      </article> : <article><h2>The first page</h2><p>Nothing has happened yet – or nobody has written it down. From the next fight, find or camp on, {token.name}’s story writes itself here.</p></article>}
      <form onSubmit={(e) => { e.preventDefault(); void add(); }}>
        <textarea aria-label="Add your own words" rows={2} maxLength={1200} placeholder="Add your own words – they become part of this chapter …" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void add(); }} />
        <button className="journal-save" disabled={!text.trim()}>Write it down</button>
      </form>
      <footer>
        <span role="radiogroup" aria-label="Voice of the journal">{(Object.keys(VOICES) as Voice[]).map((v) => <button key={v} type="button" role="radio" aria-checked={v === voice} onClick={() => void run({ type: 'chronicleVoice', tokenId: token.id, voice: v })}>{VOICES[v]}</button>)}</span>
        {ch && <button type="button" className="journal-link" onClick={() => void keep()}>Share this chapter with the party</button>}
      </footer>
      {note && <p role="status" className="text-sm">{note}</p>}
    </section>
  );
}
