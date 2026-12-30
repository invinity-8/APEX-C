/** APEX 3.0 – 3D: grey figures where a creature was last seen, and thrown weapons lying on the ground. */
import * as THREE from 'three';
import type { MapGhost } from './HexSceneMap';
import { buildFigure, std } from './world3d';
import { buildQuill, type QuillThing } from './quill3d';

export interface GroundThing { id: string; name: string; x: number; y: number; mine?: boolean }

export class GroundLayer {
  readonly group = new THREE.Group();
  private grey = new THREE.MeshStandardMaterial({ color: 0x9aa3ad, transparent: true, opacity: 0.42, roughness: 1, depthWrite: false });
  private own: Array<{ dispose(): void }> = [];
  private quills: QuillThing[] = [];
  /** Moves what hovers; true when something has to be drawn again. */
  step(ms: number): boolean { for (const q of this.quills) q.step(ms); return this.quills.length > 0; }

  show(ghosts: Array<{ ghost: MapGhost; at: THREE.Vector3 }>, items: Array<{ item: GroundThing; at: THREE.Vector3 }>, tone?: string) {
    this.clear();
    for (const { ghost, at } of ghosts) {
      const { group } = buildFigure({ ...ghost.token, icons: undefined, torch: false, target: false }, 0x7d868f, { tone });
      const labels: THREE.Object3D[] = [];
      group.traverse((o) => { const m = o as THREE.Mesh; if ((o as THREE.Sprite).isSprite) labels.push(o); else if (m.isMesh) { m.material = this.grey; m.castShadow = false; } });
      for (const o of labels) o.parent?.remove(o);
      group.position.copy(at);
      const mark = this.label('?', '#d5dce4'); mark.position.set(at.x, at.y + 2.6, at.z);
      this.group.add(group, mark);
    }
    const stacked = new Map<string, number>();
    for (const { item, at } of items) {
      if (/^(black|white) quill$/i.test(item.name)) { const q = buildQuill(/^white/i.test(item.name) ? 'white' : 'black'); q.group.position.copy(at); this.group.add(q.group); this.quills.push(q); this.own.push(q); continue; }
      const key = `${at.x.toFixed(1)},${at.z.toFixed(1)}`, n = stacked.get(key) ?? 0; stacked.set(key, n + 1);
      const g = new THREE.Group(); g.position.copy(at); g.position.y += 0.08; g.rotation.y = 0.6 + n * 0.8;
      const long = /spear|javelin|trident|pike|staff/i.test(item.name) ? 1.7 : 0.8;
      const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number) => { this.own.push(geo); const o = new THREE.Mesh(geo, m); o.position.x = x; o.rotation.z = Math.PI / 2; g.add(o); };
      add(new THREE.CylinderGeometry(0.035, 0.035, long, 6), std(0x8a5f36), 0);
      add(new THREE.ConeGeometry(0.09, 0.32, 5), std(0xd7dde2, { metalness: 0.6, roughness: 0.4 }), -long / 2 - 0.14);
      const ringG = new THREE.RingGeometry(0.62, 0.72, 28), ringM = new THREE.MeshBasicMaterial({ color: item.mine ? 0xf3dc9a : 0xcfd6dc, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false });
      this.own.push(ringG, ringM);
      const ring = new THREE.Mesh(ringG, ringM); ring.rotation.x = -Math.PI / 2; g.add(ring);
      this.group.add(g);
    }
  }
  private label(text: string, color: string) {
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    const c = cv.getContext('2d')!; c.font = '700 48px Georgia, serif'; c.textAlign = 'center'; c.lineWidth = 8; c.strokeStyle = 'rgba(0,0,0,.75)'; c.strokeText(text, 32, 48); c.fillStyle = color; c.fillText(text, 32, 48);
    const map = new THREE.CanvasTexture(cv), mat = new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false });
    this.own.push(map, mat);
    const s = new THREE.Sprite(mat); s.scale.set(0.8, 0.8, 1); return s;
  }
  private clear() { this.group.clear(); this.quills = []; for (const o of this.own) o.dispose(); this.own = []; }
  dispose() { this.clear(); this.grey.dispose(); this.group.removeFromParent(); }
}
