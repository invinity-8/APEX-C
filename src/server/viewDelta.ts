/** APEX 4.6 – the views this process handed out last (state/delta.ts). Names are random and belong to one user. */
import { diffOf, type Packed } from '../state/delta.js';
const KEEP = 48, held = new Map<string, { user: string; json: string }>();
export const forgetViews = () => held.clear();
/** The view as it goes out: whole with its name, or the difference to the one the device holds. */
export function packView<T extends object>(userId: string, view: T, holds: string | undefined): (T & { base?: string }) | { delta: Packed } {
  const json = JSON.stringify(view), base = crypto.randomUUID().slice(0, 13), old = holds ? held.get(holds) : undefined;
  held.set(base, { user: userId, json }); while (held.size > KEEP) held.delete(held.keys().next().value!);
  if (!old || old.user !== userId) return { ...view, base };
  const delta: Packed = { base, from: holds!, patch: diffOf(JSON.parse(old.json), JSON.parse(json)) };
  // a scene change differs in nearly everything: then the whole view is shorter and simpler
  return JSON.stringify(delta.patch ?? null).length < json.length * 0.7 ? { delta } : { ...view, base };
}
