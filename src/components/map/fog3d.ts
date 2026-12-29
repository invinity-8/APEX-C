/**
 * APEX 3.0 – remembered ground in 3D without rebuilding the world. Whether a hex is seen now or only remembered used to
 * be baked into the terrain, so every step of a character rebuilt land, trees and grass. Now one small picture of the
 * map says where the light of sight falls; every ground and prop material looks it up. A change only repaints that
 * picture and fades over, with soft edges.
 */
import * as THREE from 'three';
import { ORIGIN, hexKey, hexesInRange, parseKey, type HexKey } from '../../game/hex';
import { HEX_SIZE, center, corner } from './geometry';

const PX = 320;
const FADE_MS = 420;
/** Light left on ground that is only remembered. */
const REMEMBERED = 0.42;

export class SightFog {
  private canvases = [0, 1].map(() => { const c = document.createElement('canvas'); c.width = c.height = PX; return c; });
  private textures = this.canvases.map((c) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = false; t.minFilter = t.magFilter = THREE.LinearFilter; t.flipY = false; return t; });
  private uniforms = { uSightA: { value: this.textures[0] }, uSightB: { value: this.textures[1] }, uSightMix: { value: 1 }, uSightHalf: { value: 1 }, uEyeAim: { value: new THREE.Vector4(0, 0, 0, -1) }, /** APEX 3.7 – snow lying on things and rain running off them, 0–1 */ uSnowCap: { value: 0 }, uWetness: { value: 0 } };
  weather(snow: number, wet: number) { this.uniforms.uSnowCap.value = snow; this.uniforms.uWetness.value = wet; }
  /**
   * APEX 3.7 – what the camera looks at and how strongly things in front of it turn to glass (0: not at all). Only
   * things that stand on the ground do (crowns, walls, roofs, props – materials from `own`), never the ground itself.
   */
  lookAt(x: number, y: number, z: number, strength: number) {
    this.uniforms.uEyeAim.value.set(x, y, z, strength); const on = strength > 0.01;
    if (on !== this.glass) { this.glass = on; for (const m of [...this.clones.values(), ...this.roofs.values()]) if (m.userData.glass) m.transparent = on; }
  }
  private glass = false;
  private clones = new Map<THREE.Material, THREE.Material>();
  private roofs = new Map<THREE.Material, THREE.Material>();
  private born = -Infinity;
  private painted = false;

  /** New sight: paints the picture and starts the fade (the first one is there at once). */
  paint(radius: number, fogOf: Map<HexKey, string>, now: number, /** APEX 3.7 – hexes under a roof or beside a fire: no snow, no rain */ covered: Iterable<HexKey> = []) {
    const u = this.uniforms, half = (radius + 1) * 1.76;
    const first = !this.painted || u.uSightHalf.value !== half;
    u.uSightHalf.value = half;
    [u.uSightA.value, u.uSightB.value] = [u.uSightB.value, u.uSightA.value];
    const tex = u.uSightB.value, g = (tex.image as HTMLCanvasElement).getContext('2d')!;
    const k = PX / (half * 2);
    g.globalCompositeOperation = 'source-over'; g.fillStyle = '#f00'; g.fillRect(0, 0, PX, PX);
    const v = Math.round(REMEMBERED * 255); g.fillStyle = `rgb(${v},0,0)`;
    g.beginPath();
    for (const h of hexesInRange(ORIGIN, radius)) {
      if (fogOf.get(hexKey(h)) !== 'e') continue;
      const c = center(h);
      for (let i = 0; i < 6; i++) { const q = corner(c.x / HEX_SIZE, c.y / HEX_SIZE, 1.03, i); const x = (q.x + half) * k, y = (q.y + half) * k; if (i) g.lineTo(x, y); else g.moveTo(x, y); }
      g.closePath();
    }
    g.fill();
    g.globalCompositeOperation = 'lighter'; g.fillStyle = '#0f0'; g.beginPath(); for (const key of covered) { const c = center(parseKey(key)); for (let i = 0; i < 6; i++) { const q = corner(c.x / HEX_SIZE, c.y / HEX_SIZE, 1.0, i), x = (q.x + half) * k, y = (q.y + half) * k; if (i) g.lineTo(x, y); else g.moveTo(x, y); } g.closePath(); } g.fill(); g.globalCompositeOperation = 'source-over';
    tex.needsUpdate = true;
    this.painted = true;
    this.born = first ? -Infinity : now;
    u.uSightMix.value = first ? 1 : 0;
  }
  /** One frame of the fade; true while it runs. */
  step(now: number): boolean {
    if (this.uniforms.uSightMix.value >= 1) return false;
    this.uniforms.uSightMix.value = Math.min(1, (now - this.born) / FADE_MS);
    return true;
  }
  /** Makes a material of this scene react to sight (in place). */
  patch<M extends THREE.Material>(m: M, glass = false): M {
    if (m.userData.sight) return m;
    m.userData.sight = true; if (glass && !m.transparent) {
      // APEX 3.8 – blending is always on (with an alpha of 1), so turning to glass only changes the drawing order. Before,
      // every zoom across the threshold gave all materials another program and the page stood still while they compiled.
      m.userData.glass = true; m.transparent = this.glass; m.blending = THREE.CustomBlending; m.blendSrc = THREE.SrcAlphaFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor; m.blendSrcAlpha = THREE.OneFactor; m.forceSinglePass = true;
    }
    const clear = !!m.userData.glass, caps = glass || !!m.userData.snowy;
    const inner = m.onBeforeCompile, key = m.customProgramCacheKey();
    m.onBeforeCompile = (sh, r) => {
      inner.call(m, sh, r);
      Object.assign(sh.uniforms, this.uniforms);
      sh.vertexShader = 'varying vec3 vSightW;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
        vec4 sightW = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          sightW = instanceMatrix * sightW;
        #endif
        vSightW = (modelMatrix * sightW).xyz;`);
      sh.fragmentShader = 'varying vec3 vSightW;\nuniform sampler2D uSightA, uSightB;\nuniform float uSightMix, uSightHalf;\nuniform vec4 uEyeAim;\nuniform float uSnowCap, uWetness;\n' + sh.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        float glassy = 0.0;
        ${clear ? `if (uEyeAim.w > 0.0) {
          // a soft tube from the camera to the figure it looks at; what stands lower than the figure's hips stays
          vec3 eyeTo = uEyeAim.xyz + vec3(0.0, 1.0, 0.0) - cameraPosition, eyeP = vSightW - cameraPosition;
          float eyeL = length(eyeTo), eyeT = dot(eyeP, eyeTo) / (eyeL * eyeL), eyeR = length(eyeP - eyeTo * eyeT);
          glassy = (1.0 - smoothstep(1.1, 2.7, eyeR)) * (1.0 - smoothstep(0.80, 0.93, eyeT)) * smoothstep(0.7, 1.7, vSightW.y - uEyeAim.y);
          glassy = max(glassy * 0.93, 1.0 - smoothstep(0.8, 2.4, length(eyeP))) * uEyeAim.w;
          if (glassy > 0.985) discard;
        }` : ''}
`).replace('#include <alphatest_fragment>', `#include <alphatest_fragment>
        { vec2 skyUv = vSightW.xz / (uSightHalf * 2.0) + 0.5; float open = ${m.userData.roof ? '1.0' : '1.0 - texture2D(uSightB, clamp(skyUv, 0.0, 1.0)).g'}; vec3 upW = normalize(cross(dFdx(vSightW), dFdy(vSightW)));
          ${caps ? `// APEX 3.8 – nothing that was built is one even colour: slow stains, a little grain, damp and dirt near the ground
          float worn = sin(vSightW.x * 1.7 + sin(vSightW.y * 2.3 + vSightW.z * 1.1) * 1.6) * sin(vSightW.z * 1.9 + sin(vSightW.y * 1.7 - vSightW.x) * 1.4);
          float grain = fract(sin(dot(floor(vSightW * 26.0), vec3(12.99, 78.23, 37.72))) * 43758.5);
          diffuseColor.rgb *= 1.0 + worn * 0.085 + (grain - 0.5) * 0.07; float wall = 1.0 - smoothstep(0.35, 0.8, abs(upW.y));
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.74, 0.76, 0.66), wall * (1.0 - smoothstep(0.35, 1.5, vSightW.y + worn * 0.35)) * 0.6);` : ''}
          diffuseColor.rgb *= 1.0 - 0.3 * uWetness * open;
          ${caps ? `float drift = sin(vSightW.x * 5.1 + sin(vSightW.z * 3.7)) * sin(vSightW.z * 4.3) * 0.11 + sin(vSightW.x * 17.0 + vSightW.z * 13.0) * 0.04;
          float cap = smoothstep(0.72 - uSnowCap * 0.4, 0.9 - uSnowCap * 0.32, upW.y + drift) * open * smoothstep(0.02, 0.3, uSnowCap);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.90, 0.96), cap * 0.96);` : ''}
        }`).replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor *= 1.0 - 0.45 * uWetness;`).replace('#include <opaque_fragment>', `${clear ? 'diffuseColor.a = 1.0;' : ''}
        #include <opaque_fragment>
        vec2 sightUv = vSightW.xz / (uSightHalf * 2.0) + 0.5;
        float sight = all(greaterThan(sightUv, vec2(0.0))) && all(lessThan(sightUv, vec2(1.0))) ? mix(texture2D(uSightA, sightUv).r, texture2D(uSightB, sightUv).r, uSightMix) : 1.0;
        gl_FragColor.rgb = mix(vec3(dot(gl_FragColor.rgb, vec3(0.3, 0.59, 0.11))), gl_FragColor.rgb, 0.35 + 0.65 * sight) * sight;
        gl_FragColor.a *= 1.0 - glassy;`);
    };
    m.customProgramCacheKey = () => `${key}|sight7${clear ? 'g' : ''}${caps ? 's' : ''}${m.userData.roof ? 'r' : ''}`;
    m.needsUpdate = true;
    return m;
  }
  /** A private copy of a shared material (props) that reacts to sight. */
  own(m: THREE.Material, /** APEX 3.7 – a roof: snow lies on it although there is a room below */ roof = false): THREE.Material {
    const store = roof ? this.roofs : this.clones; let c = store.get(m);
    if (!c) { c = m.clone(); c.onBeforeCompile = m.onBeforeCompile; c.customProgramCacheKey = m.customProgramCacheKey; c.userData = roof ? { roof: true } : {}; this.patch(c, true); store.set(m, c); }
    return c;
  }
  dispose() { this.textures.forEach((t) => t.dispose()); this.clones.forEach((m) => m.dispose()); this.clones.clear(); this.roofs.forEach((m) => m.dispose()); this.roofs.clear(); }
}
