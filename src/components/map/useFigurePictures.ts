/** APEX 3.0 – small portraits of creatures (rendered once with the 3D kit, one at a time while the browser is idle). */
import { useEffect, useState } from 'react';
import type { SceneToken } from './HexSceneMap';

const idle = (run: () => void): (() => void) => {
  if (typeof requestIdleCallback === 'function') { const h = requestIdleCallback(run, { timeout: 1500 }); return () => cancelIdleCallback(h); }
  const h = window.setTimeout(run, 60);
  return () => window.clearTimeout(h);
};

export function useFigurePictures(tokens: SceneToken[], tone?: string, whole = false): Record<string, string> {
  const [pics, setPics] = useState<Record<string, string>>({});
  const want = tokens.filter((t) => t.enemy);
  const sig = JSON.stringify(want.map((t) => [t.tokenId, t.name, t.color, t.enemy?.look, t.enemy?.breed, t.enemy?.creature, t.enemy?.seed, t.enemy?.sex]));
  useEffect(() => {
    if (!want.length) return;
    let live = true, cancel = () => {};
    void import('./figureSnapshot').then(async ({ figurePortrait, portraitsReady }) => {
      await portraitsReady();
      const next = async (i: number) => {
        if (!live || i >= want.length) return;
        const url = await figurePortrait(want[i], tone, whole ? 150 : undefined, whole);
        if (!live) return;
        if (url) setPics((p) => (p[want[i].tokenId] === url ? p : { ...p, [want[i].tokenId]: url }));
        cancel = idle(() => void next(i + 1));
      };
      if (live) cancel = idle(() => void next(0));
    }).catch(() => undefined);
    return () => { live = false; cancel(); };
  }, [sig, tone]); // eslint-disable-line react-hooks/exhaustive-deps
  return pics;
}
