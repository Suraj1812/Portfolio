"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import type * as ThreeTypes from "three";

import { createMover, createRobotPoser, loadRobot, type RobotRig } from "@/components/robot-model";
import "./hero-orbit.css";

/**
 * A complete 3D hero scene: a robot standing on a floating sci-fi hover-pad
 * with holographic panels, drones and flying saucers, under a ringed planet
 * by day and a moon and stars by night. Rendered with physically based materials, procedural textures,
 * an environment map and real cast shadows so it reads as a miniature diorama
 * rather than a flat cartoon.
 *
 * Interactions: head, eyes and puppy follow the cursor; click to wave (the
 * puppy hops too); drag to spin the island.
 */
export const C = {
  skin: 0xe4b28c,
  skinShade: 0xcb9772,
  hair: 0x171210,
  blazer: 0x1f2840,
  trousers: 0x2f323b,
  suit: 0x252a45,
  lapel: 0x171b30,
  shirt: 0xf7f3ee,
  shoe: 0x141414,
  iris: 0x3a2214,
  lips: 0xc4857a,
  blush: 0xff8f7a,
  grass: 0x79c653,
  grassDark: 0x4f9a3a,
  grassLight: 0xa6df6c,
  dirt: 0x8d6240,
  dirtDark: 0x5f402a,
  bark: 0x6e4a2f,
  leaf: 0x4f9d3f,
  leafLight: 0x7ec75a,
  rock: 0xa09c94,
  sun: 0xffd84f,
  sunRay: 0xff9a3d,
  cloud: 0xffffff,
  dog: 0xe0a05a,
  dogDark: 0xb0713a,
  dogWhite: 0xfff6ea,
  dogNose: 0x241811,
};

/** Robot moves (see robot-model.ts for the model and its credits). */
const CLICK_MOVES = ["Waving", "Salute", "Standing Clap", "Hip Hop Dancing", "Pointing Forward"];
const IDLE_MOVES = ["Talking", "Arm Stretching", "Talking (2)", "Talking (1)"];

/** Fired by the scroll guide: `{ away: true }` when it leaves the island. */
export const GUIDE_EVENT = "suraj-guide";

export type TextureKind = "grass" | "soil" | "bark" | "leaf" | "rock" | "fur" | "cloth";

/** Physical surface description for `pbr()`. Everything is optional. */
export type Surface = {
  roughness?: number;
  metalness?: number;
  clearcoat?: number;
  clearcoatRoughness?: number;
  sheen?: number;
  sheenRoughness?: number;
  sheenColor?: number;
  emissive?: number;
  emissiveIntensity?: number;
  opacity?: number;
  doubleSide?: boolean;
  flatShading?: boolean;
  vertexColors?: boolean;
  texture?: TextureKind;
  bumpScale?: number;
};

export type Builder = {
  THREE: typeof ThreeTypes;
  part: (
    geometry: ThreeTypes.BufferGeometry,
    material: ThreeTypes.Material,
    options?: PartOptions,
  ) => ThreeTypes.Mesh;
  /** Matte surface in a given color (name kept from the earlier cel-shaded kit). */
  toon: (color: number) => ThreeTypes.Material;
  /** Slightly glossy surface; supports opacity and double-sided rendering. */
  flat: (color: number, opacity?: number, doubleSide?: boolean) => ThreeTypes.Material;
  /** Fully described physical material (fabric, skin, leather, fur, foliage...). */
  pbr: (color: number, surface?: Surface) => ThreeTypes.MeshPhysicalMaterial;
  /** Shared procedural detail texture of a kind (used for color and bump). */
  tex: (kind: TextureKind) => ThreeTypes.Texture;
};
type PartOptions = {
  /** Kept for compatibility with the old cel-shaded kit; outlines are no longer drawn. */
  outline?: boolean;
  /** Whether the mesh casts a shadow (default: yes for opaque parts). */
  shadow?: boolean;
  position?: [number, number, number];
  scale?: [number, number, number];
  rotation?: [number, number, number];
};

/** Seeded random so the island looks the same on every visit. */
function seeded(seed: number) {
  let value = seed;
  return () => {
    value = (value * 16807) % 2147483647;
    return (value - 1) / 2147483646;
  };
}

// ======================= Noise =======================
const fract = (v: number) => v - Math.floor(v);
const smooth = (t: number) => t * t * (3 - 2 * t);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const hash = (x: number, y: number, z: number) =>
  fract(Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453123);

/** Value noise in [0, 1]. With `period` the lattice wraps, so textures tile. */
function noise3(x: number, y: number, z: number, period = 0) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const fx = smooth(x - xi);
  const fy = smooth(y - yi);
  const fz = smooth(z - zi);
  const wrap = (i: number) => (period ? ((i % period) + period) % period : i);
  const c = (dx: number, dy: number, dz: number) => hash(wrap(xi + dx), wrap(yi + dy), wrap(zi + dz));
  return mix(
    mix(mix(c(0, 0, 0), c(1, 0, 0), fx), mix(c(0, 1, 0), c(1, 1, 0), fx), fy),
    mix(mix(c(0, 0, 1), c(1, 0, 1), fx), mix(c(0, 1, 1), c(1, 1, 1), fx), fy),
    fz,
  );
}

/** Layered noise in [0, 1]. */
function fbm(x: number, y: number, z: number, octaves = 3, period = 0) {
  let sum = 0;
  let amplitude = 0.5;
  let total = 0;
  let p = period;
  for (let o = 0; o < octaves; o += 1) {
    sum += amplitude * noise3(x, y, z, p);
    total += amplitude;
    x *= 2;
    y *= 2;
    z *= 2;
    p *= 2;
    amplitude *= 0.5;
  }
  return sum / total;
}

/** Pushes vertices in and out along their own direction for organic lumps. */
export function roughen(geometry: ThreeTypes.BufferGeometry, amount: number, frequency = 3, seed = 0) {
  const attribute = geometry.attributes.position as ThreeTypes.BufferAttribute;
  for (let i = 0; i < attribute.count; i += 1) {
    const x = attribute.getX(i);
    const y = attribute.getY(i);
    const z = attribute.getZ(i);
    const length = Math.hypot(x, y, z) || 1;
    const n = fbm(x * frequency + seed, y * frequency + seed * 0.7, z * frequency + seed * 1.3, 3) - 0.5;
    const k = 1 + (n * 2 * amount) / length;
    attribute.setXYZ(i, x * k, y * k, z * k);
  }
  attribute.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}

// ======================= Procedural textures =======================
type Paint = (n: number, detail: number, u: number, v: number) => number;

/** Grayscale tileable detail texture; the material color tints it. */
function detailTexture(THREE: typeof ThreeTypes, size: number, period: number, paint: Paint, stretch = 1) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const context = canvas.getContext("2d")!;
  const image = context.createImageData(size, size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const v = y / size;
      const n = fbm(u * period * stretch, v * period, 0.37, 4, period);
      const detail = fbm(u * period * 3 * stretch + 5, v * period * 3, 1.3, 3, period * 3);
      const value = Math.round(Math.min(1, Math.max(0, paint(n, detail, u, v))) * 255);
      const i = (y * size + x) * 4;
      image.data[i] = image.data[i + 1] = image.data[i + 2] = value;
      image.data[i + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function makeTexture(THREE: typeof ThreeTypes, kind: TextureKind) {
  switch (kind) {
    case "grass":
      return detailTexture(THREE, 256, 8, (n, d) => mix(0.62, 0.98, n) + (d > 0.74 ? 0.1 : 0) - (d < 0.26 ? 0.08 : 0));
    case "soil":
      return detailTexture(THREE, 256, 6, (n, d) => mix(0.55, 0.95, n) + (d > 0.8 ? 0.18 : 0) - (d < 0.2 ? 0.12 : 0));
    case "bark":
      return detailTexture(THREE, 256, 4, (n, d) => mix(0.5, 0.95, n) - (d > 0.72 ? 0.22 : 0), 6);
    case "leaf":
      return detailTexture(THREE, 256, 7, (n, d) => mix(0.6, 1, n) + (d > 0.76 ? 0.12 : 0) - (d < 0.24 ? 0.12 : 0));
    case "rock":
      return detailTexture(THREE, 256, 5, (n, d) => mix(0.66, 1, n) - (Math.abs(d - 0.5) < 0.025 ? 0.25 : 0));
    case "fur":
      return detailTexture(THREE, 128, 6, (n, d) => mix(0.78, 1, n) + (d > 0.7 ? 0.06 : 0), 0.35);
    case "cloth":
      return detailTexture(THREE, 128, 16, (n, d) => mix(0.9, 1, n) + (d - 0.5) * 0.08);
  }
}

const textureRepeat: Record<TextureKind, [number, number]> = {
  grass: [1, 1],
  soil: [1, 1],
  bark: [1, 1],
  leaf: [2, 2],
  rock: [2, 2],
  fur: [3, 3],
  cloth: [4, 4],
};

/**
 * Shared material kit: physically based surfaces, procedural detail textures
 * and a `part` helper that wires up shadows. Used by the hero island and the
 * scroll guide. (Its name survives from the earlier cel-shaded version.)
 */
export function createToonKit(THREE: typeof ThreeTypes) {
  const disposables = new Set<{ dispose: () => void }>();
  const track = <T extends { dispose: () => void }>(item: T) => {
    disposables.add(item);
    return item;
  };
  const textures = new Map<TextureKind, ThreeTypes.Texture>();
  const tex = (kind: TextureKind) => {
    if (!textures.has(kind)) {
      const texture = track(makeTexture(THREE, kind));
      texture.repeat.set(...textureRepeat[kind]);
      textures.set(kind, texture);
    }
    return textures.get(kind)!;
  };
  const cache = new Map<string, ThreeTypes.MeshPhysicalMaterial>();
  const pbr = (color: number, surface: Surface = {}) => {
    const key = `${color}:${JSON.stringify(surface)}`;
    let material = cache.get(key);
    if (!material) {
      const opacity = surface.opacity ?? 1;
      material = track(
        new THREE.MeshPhysicalMaterial({
          color,
          roughness: surface.roughness ?? 0.8,
          metalness: surface.metalness ?? 0,
          clearcoat: surface.clearcoat ?? 0,
          clearcoatRoughness: surface.clearcoatRoughness ?? 0.2,
          sheen: surface.sheen ?? 0,
          sheenRoughness: surface.sheenRoughness ?? 0.8,
          sheenColor: new THREE.Color(surface.sheenColor ?? color),
          emissive: new THREE.Color(surface.emissive ?? 0x000000),
          emissiveIntensity: surface.emissiveIntensity ?? 1,
          transparent: opacity < 1,
          opacity,
          depthWrite: opacity >= 1,
          side: surface.doubleSide ? THREE.DoubleSide : THREE.FrontSide,
          flatShading: surface.flatShading ?? false,
          vertexColors: surface.vertexColors ?? false,
        }),
      );
      if (surface.texture) {
        const texture = tex(surface.texture);
        material.map = texture;
        material.bumpMap = texture;
        material.bumpScale = surface.bumpScale ?? 0.01;
      }
      cache.set(key, material);
    }
    return material;
  };
  const toon = (color: number) => pbr(color, { roughness: 0.82 });
  const flat = (color: number, opacity = 1, doubleSide = false) =>
    pbr(color, { roughness: 0.45, opacity, doubleSide });
  function part(geometry: ThreeTypes.BufferGeometry, material: ThreeTypes.Material, options: PartOptions = {}) {
    track(geometry);
    const mesh = new THREE.Mesh(geometry, material);
    if (options.position) mesh.position.set(...options.position);
    if (options.scale) mesh.scale.set(...options.scale);
    if (options.rotation) mesh.rotation.set(...options.rotation);
    mesh.castShadow = options.shadow ?? !material.transparent;
    mesh.receiveShadow = true;
    return mesh;
  }
  const builder: Builder = { THREE, part, toon, flat, pbr, tex };
  return { builder, track, disposables };
}

/**
 * Renderer + scene lighting shared by every 3D canvas on the site: filmic tone
 * mapping, an environment map for soft reflections, a warm key light (which
 * casts shadows when asked), a rim light from the sun's side and sky/ground
 * bounce light.
 */
export async function lightScene(
  THREE: typeof ThreeTypes,
  renderer: ThreeTypes.WebGLRenderer,
  scene: ThreeTypes.Scene,
  options: { shadows?: boolean; environmentIntensity?: number } = {},
) {
  const { RoomEnvironment } = await import("three/examples/jsm/environments/RoomEnvironment.js");
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  if (options.shadows) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
  }
  const pmrem = new THREE.PMREMGenerator(renderer);
  const environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  scene.environment = environment;
  scene.environmentIntensity = options.environmentIntensity ?? 0.55;

  const key = new THREE.DirectionalLight(0xfff1dc, 2.6);
  key.position.set(-2.4, 3.8, 3.4);
  if (options.shadows) {
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.near = 0.5;
    key.shadow.camera.far = 14;
    key.shadow.camera.left = key.shadow.camera.bottom = -2.4;
    key.shadow.camera.right = key.shadow.camera.top = 2.4;
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.025;
    key.shadow.radius = 4;
  }
  const rim = new THREE.DirectionalLight(0xffc98a, 1.5);
  rim.position.set(1.8, 2.8, -2.4);
  const sky = new THREE.HemisphereLight(0xdcefff, 0x5b8f3e, 0.75);
  scene.add(key, rim, sky);

  return {
    key,
    rim,
    sky,
    dispose() {
      environment.dispose();
      key.dispose();
      rim.dispose();
      sky.dispose();
    },
  };
}

// ======================= Character =======================
/**
 * Suraj, modelled after his photo: a round, soft-jawed face with full cheeks,
 * warm skin, thick straight brows, dark almond eyes, a closed-lip smile and
 * short hair under a navy baseball cap. Dressed for work: navy
 * blazer over a white shirt and tie, charcoal trousers and brown oxfords.
 */
export function buildCharacter({ THREE, part, pbr }: Builder) {
  const skinSurface: Surface = { roughness: 0.62, sheen: 0.35, sheenRoughness: 0.6, sheenColor: 0xffc9ad };
  const hairSurface: Surface = { roughness: 0.42, sheen: 0.6, sheenRoughness: 0.35, sheenColor: 0x4a3a33 };
  const mat = {
    skin: pbr(C.skin, skinSurface),
    skinShade: pbr(C.skinShade, skinSurface),
    hair: pbr(C.hair, hairSurface),
    hairLight: pbr(0x2b211c, hairSurface),
    blazer: pbr(C.blazer, { roughness: 0.9, sheen: 0.45, sheenRoughness: 0.65, sheenColor: 0x56658f, texture: "cloth", bumpScale: 0.004 }),
    lapel: pbr(0x18203a, { roughness: 0.55, sheen: 0.35, sheenColor: 0x56658f }),
    button: pbr(0x111111, { roughness: 0.3, clearcoat: 0.6 }),
    shirt: pbr(0xf6f7f9, { roughness: 0.82, sheen: 0.2, sheenColor: 0xffffff, texture: "cloth", bumpScale: 0.003 }),
    tie: pbr(0x23365e, { roughness: 0.42, sheen: 0.6, sheenRoughness: 0.4, sheenColor: 0x7d95c8 }),
    trousers: pbr(C.trousers, { roughness: 0.88, sheen: 0.3, sheenColor: 0x6a6f7c, texture: "cloth", bumpScale: 0.004 }),
    belt: pbr(0x1b1512, { roughness: 0.4, clearcoat: 0.5 }),
    buckle: pbr(0xc9ced6, { roughness: 0.25, metalness: 1 }),
    shoe: pbr(0x4a2c18, { roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.15 }),
    sole: pbr(0x24170f, { roughness: 0.7 }),
    pocketSquare: pbr(0xffffff, { roughness: 0.6, sheen: 0.4 }),
    white: pbr(0xfaf8f5, { roughness: 0.18 }),
    iris: pbr(0x3a2214, { roughness: 0.2 }),
    irisRing: pbr(0x1f120a, { roughness: 0.2 }),
    pupil: pbr(0x070403, { roughness: 0.1 }),
    lash: pbr(0x1a120e, { roughness: 0.7 }),
    lipLine: pbr(0x8a4a42, { roughness: 0.5 }),
    lips: pbr(C.lips, { roughness: 0.62 }),
    mouthInside: pbr(0x7a2a26, { roughness: 0.6 }),
    teeth: pbr(0xfffdf8, { roughness: 0.25 }),
    tongue: pbr(0xe0645e, { roughness: 0.4 }),
    brow: pbr(0x15100d, { roughness: 0.8 }),
    nostril: pbr(0x8a5a44, { roughness: 0.8 }),
    blush: pbr(C.blush, { roughness: 0.9, opacity: 0.12 }),
    shine: pbr(0xffffff, { roughness: 0.2, opacity: 0.35 }),
    cap: pbr(0x1d2a4a, { roughness: 0.9, sheen: 0.4, sheenColor: 0x5a6c9a, texture: "cloth", bumpScale: 0.004 }),
    capSeam: pbr(0x141d35, { roughness: 0.9 }),
    capBadge: pbr(0x63e6ff, { roughness: 0.5, emissive: 0x63e6ff, emissiveIntensity: 0.1 }),
  };
  const sphere = (radius: number, w = 32, h = 24) => new THREE.SphereGeometry(radius, w, h);
  const taper = (top: number, bottom: number, height: number, segments = 24) =>
    new THREE.CylinderGeometry(top, bottom, height, segments, 1);
  const curve = (points: Array<[number, number, number]>, radius: number) =>
    new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))),
      20,
      radius,
      8,
      false,
    );

  /** Places a feature on the head surface, facing outward along `dir`. */
  function onFace<T extends ThreeTypes.Object3D>(object: T, dir: [number, number, number], radius: number) {
    const d = new THREE.Vector3(...dir).normalize();
    object.position.copy(d).multiplyScalar(radius);
    object.rotation.order = "YXZ";
    object.rotation.y = Math.atan2(d.x, d.z);
    object.rotation.x = -Math.asin(d.y);
    return object;
  }

  const figure = new THREE.Group();

  // ---------- Legs: charcoal trousers and brown oxfords ----------
  const legs: ThreeTypes.Group[] = [];
  for (const side of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(side * 0.1, 0.9, 0);
    hip.add(part(sphere(0.088), mat.trousers, { position: [0, -0.02, 0] }));
    hip.add(part(taper(0.088, 0.07, 0.82), mat.trousers, { position: [0, -0.44, 0] }));
    // Front crease down the trouser leg.
    hip.add(part(new THREE.BoxGeometry(0.004, 0.74, 0.004), mat.lapel, { shadow: false, position: [0, -0.44, 0.077], rotation: [0.022, 0, 0] }));
    const shoe = new THREE.Group();
    shoe.position.set(side * 0.008, -0.87, 0.045);
    shoe.add(part(new THREE.CapsuleGeometry(0.068, 0.16, 8, 18), mat.shoe, { rotation: [Math.PI / 2, 0, 0], scale: [1, 0.92, 0.66] }));
    shoe.add(part(taper(0.064, 0.067, 0.05, 18), mat.shoe, { position: [0, 0.032, -0.06] }));
    shoe.add(part(new THREE.CapsuleGeometry(0.07, 0.17, 6, 18), mat.sole, { position: [0, -0.04, 0], rotation: [Math.PI / 2, 0, 0], scale: [1.06, 1.02, 0.18] }));
    // Toe cap seam.
    shoe.add(part(new THREE.TorusGeometry(0.05, 0.003, 6, 24, Math.PI), mat.sole, { shadow: false, position: [0, 0.012, 0.1], rotation: [-1.1, 0, 0], scale: [1.15, 1, 1] }));
    hip.add(shoe);
    figure.add(hip);
    legs.push(hip);
  }

  // ---------- Torso: navy blazer, white shirt, tie ----------
  const torso = new THREE.Group();
  torso.position.y = 0.86;
  figure.add(torso);
  const jacketProfile = [
    [0, -0.07], [0.2, -0.07], [0.212, 0.03], [0.21, 0.2], [0.235, 0.38],
    [0.252, 0.47], [0.238, 0.545], [0.17, 0.592], [0.075, 0.612], [0, 0.612],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  torso.add(part(new THREE.LatheGeometry(jacketProfile, 48), mat.blazer, { scale: [1, 1, 0.7] }));
  for (const side of [-1, 1]) {
    torso.add(part(sphere(0.078), mat.blazer, { position: [side * 0.235, 0.515, 0], scale: [1.12, 0.76, 0.95] }));
  }
  // Belt peeking under the jacket hem.
  torso.add(part(taper(0.198, 0.198, 0.03, 40), mat.belt, { position: [0, -0.055, 0], scale: [1, 1, 0.7] }));
  torso.add(part(new THREE.BoxGeometry(0.032, 0.024, 0.008), mat.buckle, { position: [0, -0.055, 0.14] }));

  const shape = (points: Array<[number, number]>) =>
    new THREE.ShapeGeometry(new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y))));
  const front = new THREE.Group();
  front.position.set(0, 0.32, 0.163);
  front.rotation.x = -0.17;
  torso.add(front);
  // Shirt V between the lapels.
  front.add(part(shape([[-0.076, 0.28], [0.076, 0.28], [0, -0.02]]), mat.shirt, { shadow: false, position: [0, 0, 0.004] }));
  // Tie: knot and blade.
  front.add(part(shape([[-0.017, 0.262], [0.017, 0.262], [0.012, 0.232], [-0.012, 0.232]]), mat.tie, { shadow: false, position: [0, 0, 0.012] }));
  front.add(part(shape([[-0.011, 0.234], [0.011, 0.234], [0.022, 0.04], [0, 0.012], [-0.022, 0.04]]), mat.tie, { shadow: false, position: [0, 0, 0.01] }));
  for (const side of [-1, 1]) {
    // Shirt collar points over the tie knot.
    front.add(part(shape([[side * 0.006, 0.282], [side * 0.072, 0.29], [side * 0.042, 0.215]]), mat.shirt, { shadow: false, position: [0, 0, 0.015] }));
    // Notch lapel.
    front.add(part(shape([
      [side * 0.07, 0.272], [side * 0.15, 0.215], [side * 0.126, 0.186],
      [side * 0.156, 0.162], [side * 0.012, -0.03],
    ]), mat.lapel, { shadow: false, position: [0, 0, 0.007] }));
  }
  // Single button closing the jacket.
  torso.add(part(sphere(0.012, 14, 10), mat.button, { position: [0, 0.14, 0.15] }));
  torso.add(part(new THREE.BoxGeometry(0.004, 0.16, 0.003), mat.lapel, { shadow: false, position: [0, 0.06, 0.15], rotation: [-0.06, 0, 0] }));
  // White pocket square in the chest pocket.
  const pocket = new THREE.Group();
  pocket.position.set(0.118, 0.41, 0.15);
  pocket.rotation.y = 0.37;
  torso.add(pocket);
  pocket.add(part(new THREE.BoxGeometry(0.052, 0.012, 0.004), mat.pocketSquare, { shadow: false, position: [0, 0.006, 0.004] }));
  pocket.add(part(new THREE.BoxGeometry(0.066, 0.005, 0.004), mat.lapel, { shadow: false, position: [0, -0.002, 0.006] }));
  // Side pocket flaps.
  for (const side of [-1, 1]) {
    const flap = new THREE.Group();
    flap.position.set(side * 0.12, 0.07, 0.115);
    flap.rotation.y = side * 0.62;
    flap.add(part(new THREE.BoxGeometry(0.09, 0.022, 0.006), mat.blazer, { shadow: false }));
    torso.add(flap);
  }
  // Shirt collar band and neck.
  torso.add(part(taper(0.064, 0.072, 0.05, 24), mat.shirt, { position: [0, 0.612, 0.004] }));
  torso.add(part(taper(0.054, 0.06, 0.14, 24), mat.skin, { position: [0, 0.65, 0] }));

  // ---------- Arms: blazer sleeves, shirt cuffs, hands with fingers ----------
  type Arm = { shoulder: ThreeTypes.Group; elbow: ThreeTypes.Group; hand: ThreeTypes.Group; side: number };
  const arms: Arm[] = [];
  for (const side of [-1, 1]) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.255, 0.5, 0);
    shoulder.add(part(taper(0.07, 0.062, 0.32), mat.blazer, { position: [0, -0.16, 0] }));
    const elbow = new THREE.Group();
    elbow.position.y = -0.32;
    elbow.add(part(sphere(0.062), mat.blazer));
    elbow.add(part(taper(0.062, 0.057, 0.24), mat.blazer, { position: [0, -0.12, 0] }));
    elbow.add(part(taper(0.05, 0.05, 0.03, 20), mat.shirt, { position: [0, -0.252, 0] })); // cuff
    const hand = new THREE.Group();
    hand.position.y = -0.275;
    hand.add(part(sphere(0.046, 20, 16), mat.skin, { position: [0, -0.035, 0], scale: [1, 1.15, 0.62] }));
    for (let f = 0; f < 4; f += 1) {
      const x = (f - 1.5) * 0.021;
      const length = f === 0 || f === 3 ? 0.038 : 0.048;
      hand.add(part(new THREE.CapsuleGeometry(0.0105, length, 6, 10), mat.skin, { shadow: false, position: [x, -0.085 - (length - 0.038) * 0.5, 0.004], rotation: [0.1, 0, x * -1.5] }));
    }
    hand.add(part(new THREE.CapsuleGeometry(0.013, 0.036, 6, 10), mat.skin, { shadow: false, position: [-side * 0.04, -0.045, 0.02], rotation: [0.3, 0, -side * 0.6] }));
    elbow.add(hand);
    shoulder.add(elbow);
    torso.add(shoulder);
    arms.push({ shoulder, elbow, hand, side });
  }

  // ---------- Head ----------
  const head = new THREE.Group();
  head.position.y = 0.68;
  head.rotation.order = "YXZ";
  torso.add(head);
  const HEAD_Y = 0.2;
  const FACE_R = 0.205;

  // Sculpt a sphere into his face: full cheeks, soft rounded jaw, gentle chin.
  const headGeometry = sphere(0.21, 64, 48);
  const vertices = headGeometry.attributes.position as ThreeTypes.BufferAttribute;
  for (let i = 0; i < vertices.count; i += 1) {
    let x = vertices.getX(i);
    let y = vertices.getY(i);
    let z = vertices.getZ(i);
    const ny = y / 0.21;
    const jaw = Math.pow(THREE.MathUtils.clamp((0.1 - ny) / 1.1, 0, 1), 1.6);
    const cheek = Math.exp(-Math.pow((ny + 0.2) / 0.32, 2)) * (z > 0 ? 1 : 0.5);
    x *= 1 - 0.17 * jaw + 0.07 * cheek;
    z *= 1 - 0.07 * jaw + 0.03 * cheek;
    if (z > 0) z += 0.016 * Math.exp(-Math.pow((ny + 0.8) / 0.22, 2)); // chin
    if (ny < -0.6) y += 0.012 * (1 - Math.pow((ny + 1) / 0.4, 2)); // softer under-chin
    vertices.setXYZ(i, x, y, z);
  }
  headGeometry.computeVertexNormals();
  head.add(part(headGeometry, mat.skin, { position: [0, HEAD_Y, 0], scale: [1.02, 1.07, 0.98] }));

  for (const side of [-1, 1]) {
    head.add(part(sphere(0.052), mat.skin, { position: [side * 0.218, HEAD_Y - 0.035, -0.02], scale: [0.45, 1, 0.78] }));
    head.add(part(sphere(0.028, 16, 12), mat.skinShade, { shadow: false, position: [side * 0.232, HEAD_Y - 0.037, -0.01], scale: [0.3, 1, 0.68] }));
  }

  // ---------- Short hair at the sides and back, under a baseball cap ----------
  const hair = new THREE.Group();
  hair.position.set(0, HEAD_Y, 0);
  head.add(hair);
  // Close-cropped shell over the crown, back and sides.
  hair.add(part(new THREE.SphereGeometry(0.216, 48, 32, 0, Math.PI * 2, 0, 1.5), mat.hair, { position: [0, 0.025, -0.015], rotation: [-0.34, 0, 0], scale: [1.02, 1.08, 1.03] }));
  hair.add(part(new THREE.SphereGeometry(0.218, 48, 32, Math.PI, Math.PI, 0.3, 1.5), mat.hair, { position: [0, 0, -0.003], scale: [1.015, 1.08, 1.02] }));
  for (const side of [-1, 1]) {
    hair.add(part(new THREE.CapsuleGeometry(0.015, 0.045, 6, 10), mat.hair, { shadow: false, position: [side * 0.199, -0.005, 0.035], rotation: [0, 0, side * 0.1] }));
  }
  // Baseball cap: six-panel crown, sweatband edge, curved brim, top button and a small badge.
  const cap = new THREE.Group();
  hair.add(cap);
  cap.add(part(new THREE.SphereGeometry(0.228, 48, 32, 0, Math.PI * 2, 0, 1.28), mat.cap, { position: [0, 0.035, -0.006], rotation: [-0.12, 0, 0], scale: [1.04, 1.02, 1.0] }));
  for (let i = 0; i < 6; i += 1) {
    // Panel seams running from the button down the crown.
    const seam = new THREE.Group();
    seam.position.set(0, 0.035, -0.006);
    seam.rotation.set(-0.12, (i / 6) * Math.PI * 2, 0);
    seam.add(part(new THREE.TorusGeometry(0.2295, 0.0018, 4, 40, 1.22), mat.capSeam, { shadow: false, rotation: [0, Math.PI / 2, Math.PI / 2 - 1.22], scale: [1.04, 1.02, 1] }));
    cap.add(seam);
  }
  cap.add(part(sphere(0.014, 16, 10), mat.cap, { position: [0, 0.266, -0.034], scale: [1, 0.55, 1] }));
  // Curved brim: a half disc that dips at its sides.
  const brimGeometry = new THREE.CylinderGeometry(0.175, 0.175, 0.012, 40, 1, false, -Math.PI / 2, Math.PI);
  {
    const position = brimGeometry.attributes.position as ThreeTypes.BufferAttribute;
    for (let i = 0; i < position.count; i += 1) {
      const x = position.getX(i);
      position.setY(i, position.getY(i) - (x * x) * 1.6);
    }
    brimGeometry.computeVertexNormals();
  }
  cap.add(part(brimGeometry, mat.cap, { position: [0, 0.112, 0.1], rotation: [0.16, 0, 0], scale: [1.02, 1, 1.12] }));
  // Badge on the front panel in the site's cyan.
  const badge = new THREE.Group();
  badge.position.set(0, 0.17, 0.192);
  badge.rotation.x = -0.62;
  badge.add(part(new THREE.CircleGeometry(0.03, 28), mat.capBadge, { shadow: false }));
  badge.add(part(new THREE.TorusGeometry(0.03, 0.003, 6, 28), mat.capSeam, { shadow: false, position: [0, 0, 0.001] }));
  cap.add(badge);

  // ---------- Face ----------
  const face = new THREE.Group();
  face.position.y = HEAD_Y;
  face.scale.set(1.02, 1.07, 0.98);
  head.add(face);

  type Eye = { group: ThreeTypes.Group; iris: ThreeTypes.Group };
  const eyes: Eye[] = [];
  const brows: ThreeTypes.Group[] = [];
  for (const side of [-1, 1]) {
    // Almond eye: white, dark brown iris, lashes, a hooded lid and a lower lid line.
    const group = onFace(new THREE.Group(), [side * 0.36, 0.05, 0.93], FACE_R - 0.008);
    group.add(part(sphere(0.038, 24, 16), mat.white, { shadow: false, scale: [1.25, 0.8, 0.4] }));
    const iris = new THREE.Group();
    iris.position.z = 0.011;
    iris.add(part(sphere(0.026, 20, 14), mat.irisRing, { shadow: false, scale: [1, 1, 0.3] }));
    iris.add(part(sphere(0.021, 20, 14), mat.iris, { shadow: false, position: [0, 0, 0.002], scale: [1, 1, 0.3] }));
    iris.add(part(sphere(0.011, 14, 10), mat.pupil, { shadow: false, position: [0, 0, 0.006], scale: [1, 1, 0.3] }));
    iris.add(part(sphere(0.006, 10, 8), mat.white, { shadow: false, position: [0.008, 0.009, 0.01] }));
    iris.add(part(sphere(0.003, 8, 6), mat.white, { shadow: false, position: [-0.007, -0.008, 0.01] }));
    group.add(iris);
    group.add(part(new THREE.TorusGeometry(0.041, 0.0062, 6, 24, Math.PI), mat.lash, { shadow: false, position: [0, 0.001, 0.007], scale: [1.22, 0.86, 1] }));
    group.add(part(sphere(0.04, 20, 12), mat.skin, { shadow: false, position: [0, 0.026, -0.002], scale: [1.35, 0.5, 0.5] })); // hooded upper lid
    group.add(part(new THREE.TorusGeometry(0.04, 0.0028, 6, 20, Math.PI * 0.8), mat.skinShade, { shadow: false, position: [0, -0.002, 0.006], rotation: [0, 0, Math.PI * 1.1], scale: [1.2, 0.8, 1] }));
    face.add(group);
    eyes.push({ group, iris });

    // Thick, nearly straight brow, a touch higher at the outer end.
    const brow = onFace(new THREE.Group(), [side * 0.35, 0.215, 0.9], FACE_R + 0.002);
    brow.add(part(curve([[-0.054, -0.001, 0], [-0.018, 0.005, 0.003], [0.026, 0.007, 0.002], [0.054, 0.003, 0]], 0.0115), mat.brow, { shadow: false, scale: [side, 0.72, 1] }));
    brow.userData.baseY = brow.position.y;
    face.add(brow);
    brows.push(brow);

    const blush = onFace(new THREE.Group(), [side * 0.55, -0.22, 0.8], FACE_R + 0.003);
    blush.add(part(new THREE.CircleGeometry(0.032, 20), mat.blush, { scale: [1.35, 0.75, 1] }));
    face.add(blush);
  }

  // Nose: straight bridge, rounded tip, soft nostrils.
  face.add(onFace(part(new THREE.CapsuleGeometry(0.012, 0.055, 6, 10), mat.skin, { shadow: false }), [0, -0.03, 1], FACE_R - 0.003));
  face.add(onFace(part(sphere(0.027, 18, 14), mat.skinShade, { shadow: false, scale: [1.2, 0.85, 1] }), [0, -0.15, 1], FACE_R + 0.004));
  for (const side of [-1, 1]) {
    face.add(onFace(part(sphere(0.016, 14, 10), mat.skinShade, { shadow: false, scale: [1, 0.8, 0.9] }), [side * 0.11, -0.165, 0.98], FACE_R - 0.002));
    face.add(onFace(part(sphere(0.006, 10, 8), mat.nostril, { shadow: false }), [side * 0.06, -0.2, 0.99], FACE_R - 0.004));
  }

  // Mouth: closed, slightly smiling lips; plus an open grin shown while waving.
  const mouth = onFace(new THREE.Group(), [0, -0.37, 0.93], FACE_R - 0.002);
  mouth.add(part(sphere(0.04, 24, 12), mat.lips, { shadow: false, position: [0, -0.01, -0.004], scale: [1.05, 0.32, 0.26] })); // lower lip
  mouth.add(part(sphere(0.04, 24, 12), mat.lips, { shadow: false, position: [0, 0.008, -0.005], scale: [1.18, 0.2, 0.22] })); // upper lip
  const smile = part(new THREE.TorusGeometry(0.044, 0.0038, 8, 24, Math.PI * 0.8), mat.lipLine, { shadow: false, position: [0, 0.004, 0.003], rotation: [0, 0, Math.PI * 1.1], scale: [1.08, 0.5, 1] });
  mouth.add(smile);
  const open = new THREE.Group();
  open.add(part(new THREE.CircleGeometry(0.04, 24, Math.PI, Math.PI), mat.mouthInside, { shadow: false, position: [0, 0.006, 0.004] }));
  open.add(part(new THREE.BoxGeometry(0.06, 0.012, 0.002), mat.teeth, { shadow: false, position: [0, 0, 0.006] }));
  open.add(part(new THREE.CircleGeometry(0.016, 16, Math.PI, Math.PI), mat.tongue, { shadow: false, position: [0, -0.022, 0.005] }));
  open.scale.set(1, 0.001, 1);
  mouth.add(open);
  face.add(mouth);

  // Normalize to 1.8 tall with feet at y = 0.
  const bounds = new THREE.Box3().setFromObject(figure);
  const fit = 1.8 / (bounds.max.y - bounds.min.y);
  figure.scale.setScalar(fit);
  figure.position.y = -bounds.min.y * fit;
  const character = new THREE.Group();
  character.add(figure);

  return { character, torso, head, eyes, brows, arms, legs, mouth: { smile, open } };
}

// ======================= Puppy =======================
export function buildPuppy({ THREE, part, pbr }: Builder) {
  const fur = (color: number, sheenColor: number): Surface => ({
    roughness: 1,
    sheen: 0.7,
    sheenRoughness: 0.85,
    sheenColor,
    texture: "fur",
    bumpScale: 0.006,
  });
  const tan = pbr(C.dog, fur(C.dog, 0xffd9a0));
  const dark = pbr(C.dogDark, fur(C.dogDark, 0xe0a060));
  const white = pbr(C.dogWhite, fur(C.dogWhite, 0xffffff));
  const nose = pbr(C.dogNose, { roughness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.3 });
  const eye = pbr(0x14100c, { roughness: 0.1 });
  const pink = pbr(0xf2a8b0, { roughness: 0.7 });
  const collar = pbr(0xd9403a, { roughness: 0.45, clearcoat: 0.4 });
  const tag = pbr(0xe8c35a, { roughness: 0.3, metalness: 0.9 });
  const sphere = (r: number) => new THREE.SphereGeometry(r, 32, 24);

  const puppy = new THREE.Group();
  const body = new THREE.Group();
  puppy.add(body);
  body.add(part(roughen(sphere(0.16), 0.004, 14, 7), tan, { position: [0, 0.19, -0.02], scale: [1, 1.05, 1.2], rotation: [-0.45, 0, 0] }));
  body.add(part(sphere(0.1), white, { position: [0, 0.22, 0.1], scale: [1, 1.2, 0.8] }));
  for (const side of [-1, 1]) {
    body.add(part(sphere(0.085), tan, { position: [side * 0.11, 0.09, -0.08], scale: [0.9, 0.8, 1.3] }));
    body.add(part(new THREE.CapsuleGeometry(0.035, 0.12, 6, 16), tan, { position: [side * 0.06, 0.08, 0.1] }));
    body.add(part(sphere(0.042), white, { position: [side * 0.06, 0.015, 0.12], scale: [1, 0.6, 1.3] }));
  }

  const head = new THREE.Group();
  head.position.set(0, 0.4, 0.08);
  head.rotation.order = "YXZ";
  body.add(head);
  head.add(part(roughen(sphere(0.125), 0.003, 16, 11), tan, { scale: [1.05, 0.95, 1] }));
  head.add(part(sphere(0.065), white, { position: [0, -0.035, 0.1], scale: [1.1, 0.8, 1] }));
  head.add(part(sphere(0.022), nose, { shadow: false, position: [0, -0.005, 0.163] }));
  const ears: ThreeTypes.Group[] = [];
  for (const side of [-1, 1]) {
    head.add(part(sphere(0.018), eye, { shadow: false, position: [side * 0.048, 0.03, 0.11] }));
    head.add(part(sphere(0.006), pbr(0xffffff, { roughness: 0.2 }), { shadow: false, position: [side * 0.048 + 0.006, 0.037, 0.126] }));
    // Pricked ears with a pink inner.
    const ear = new THREE.Group();
    ear.position.set(side * 0.08, 0.11, -0.01);
    ear.rotation.set(-0.1, 0, side * -0.35);
    ear.add(part(new THREE.ConeGeometry(0.05, 0.12, 12), dark));
    ear.add(part(new THREE.ConeGeometry(0.03, 0.085, 10), pink, { shadow: false, position: [0, -0.012, 0.014], scale: [1, 1, 0.5] }));
    ear.userData.baseZ = ear.rotation.z;
    head.add(ear);
    ears.push(ear);
  }
  const tongue = part(sphere(0.022), pbr(0xff7b8a, { roughness: 0.35 }), { shadow: false, position: [0, -0.07, 0.13], scale: [1, 0.5, 0.7] });
  head.add(tongue);

  // Red collar with a brass tag.
  const neck = new THREE.Group();
  neck.position.set(0, 0.31, 0.06);
  neck.rotation.x = 0.35;
  neck.add(part(new THREE.TorusGeometry(0.105, 0.014, 12, 40), collar, { rotation: [Math.PI / 2, 0, 0] }));
  neck.add(part(new THREE.CylinderGeometry(0.018, 0.018, 0.006, 20), tag, { position: [0, -0.03, 0.105], rotation: [Math.PI / 2, 0, 0] }));
  body.add(neck);

  const tail = new THREE.Group();
  tail.position.set(0, 0.12, -0.2);
  tail.rotation.x = -0.9;
  body.add(tail);
  tail.add(part(new THREE.CapsuleGeometry(0.025, 0.1, 6, 12), tan, { position: [0, 0.07, 0] }));
  tail.add(part(sphere(0.022), white, { position: [0, 0.13, 0] }));

  return { puppy, body, head, tail, tongue, ears };
}

// ======================= World =======================
/**
 * Futuristic stage: a floating hover-pad with glowing panel seams, a pulsing
 * rim and thrusters, holographic UI panels, orbiting drones,
 * a flying saucer, and a ringed planet by day / moon and stars by night.
 */
function buildWorld(builder: Builder) {
  const { THREE, part, pbr } = builder;
  const world = new THREE.Group();
  // An octagonal workshop base: a flush deck, beveled edges and load-bearing feet.
  const graphite = pbr(0x222a32, { roughness: 0.6, metalness: 0.5 });
  const deck = pbr(0x56616c, { roughness: 0.66, metalness: 0.38 });
  const bevel = pbr(0x929ca4, { roughness: 0.34, metalness: 0.72 });
  const rubber = pbr(0x14191e, { roughness: 0.96, metalness: 0 });
  const brass = pbr(0xc89743, { roughness: 0.45, metalness: 0.55 });
  const plinth = new THREE.Group();
  plinth.rotation.y = Math.PI / 8;
  const layer = (top: number, bottom: number, height: number, y: number, material: ThreeTypes.Material) => {
    plinth.add(part(new THREE.CylinderGeometry(top, bottom, height, 8), material, { position: [0, y, 0] }));
  };
  layer(0.91, 0.96, 0.04, -0.014, bevel); // top face exactly y = 0.006
  layer(0.96, 0.96, 0.115, -0.0915, graphite);
  layer(0.96, 0.99, 0.025, -0.1615, bevel);
  layer(0.99, 0.95, 0.035, -0.1915, graphite);
  // An inset, non-reflective traction surface rather than a polished skating rink.
  const grip = part(new THREE.CylinderGeometry(0.855, 0.855, 0.003, 8), deck, { position: [0, 0.0055, 0] });
  plinth.add(grip);
  for (let i = 0; i < 8; i += 1) {
    const angle = i * Math.PI / 4;
    const x = Math.sin(angle) * 0.82;
    const z = Math.cos(angle) * 0.82;
    // Recessed fastener with an actual cut slot, on the face of the deck.
    plinth.add(part(new THREE.CylinderGeometry(0.021, 0.021, 0.004, 12), rubber, { position: [x, 0.008, z], shadow: false }));
    plinth.add(part(new THREE.BoxGeometry(0.021, 0.001, 0.003), bevel, { position: [x, 0.0105, z], rotation: [0, angle, 0], shadow: false }));
    // Small warm metal inserts follow the front edge, never float above it.
    if (i % 2 === 0) {
      const insert = part(new THREE.BoxGeometry(0.21, 0.025, 0.008), brass, { position: [Math.sin(angle + Math.PI / 8) * 0.89, -0.095, Math.cos(angle + Math.PI / 8) * 0.89], rotation: [0, angle + Math.PI / 8, 0], shadow: false });
      plinth.add(insert);
    }
  }
  for (const x of [-0.52, 0.52]) for (const z of [-0.52, 0.52]) {
    plinth.add(part(new THREE.CylinderGeometry(0.075, 0.09, 0.065, 20), rubber, { position: [x, -0.2395, z] }));
    plinth.add(part(new THREE.CylinderGeometry(0.083, 0.083, 0.012, 20), bevel, { position: [x, -0.213, z] }));
  }
  world.add(plinth);
  // The floor catches the same directional light as the character and base.
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(4.8, 4.8), new THREE.ShadowMaterial({ opacity: 0.18, depthWrite: false }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.272;
  floor.receiveShadow = true;
  world.add(floor);
  // Empty theme groups keep the shared light transition API consistent.
  const sun = new THREE.Group();
  const moon = new THREE.Group();
  const stars = new THREE.Group();
  const starMaterial = new THREE.PointsMaterial();
  const sparkles: Array<{ mesh: ThreeTypes.Mesh; material: ThreeTypes.MeshBasicMaterial; phase: number; size: number }> = [];
  const update = (_elapsed: number, _delta: number) => { void _elapsed; void _delta; };
  const groundAt = (_x: number, _z: number) => { void _x; void _z; return 0.007; };
  return { world, sun, moon, stars, starMaterial, sparkles, update, groundAt };
}

// ======================= Component =======================
export function ToyAvatar() {
  const stageRef = useRef<HTMLElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "fallback">("loading");

  useEffect(() => {
    const stage = stageRef.current;
    const host = hostRef.current;
    if (!stage || !host) return;
    let disposed = false;
    let destroy = () => {};

    async function build() {
      const THREE = await import("three");
      if (disposed) return;

      let renderer: ThreeTypes.WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: "high-performance" });
      } catch {
        setStatus("fallback");
        return;
      }
      renderer.setClearColor(0, 0);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.domElement.className = "hero-orbit__canvas hero-avatar3d__canvas";
      renderer.domElement.setAttribute("aria-hidden", "true");
      host!.appendChild(renderer.domElement);

      const { builder, track, disposables } = createToonKit(THREE);
      disposables.add(renderer);

      // ---------- Scene ----------
      const scene = new THREE.Scene();
      const rig = new THREE.Group();
      scene.add(rig);

      const { world, sun, moon, stars, starMaterial, sparkles, update: updateWorld, groundAt } = buildWorld(builder);
      rig.add(world);
      world.traverse((node) => {
        const mesh = node as ThreeTypes.Mesh;
        if (!mesh.isMesh) return;
        track(mesh.geometry);
        (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach(track);
      });

      // The robot loads in after the island is up; this group holds it.
      const character = new THREE.Group();
      character.position.set(-0.05, groundAt(-0.05, 0.05), 0.05);
      character.rotation.y = 0.12;
      rig.add(character);


      // Soft contact shadows on the grass (the key light adds the real cast shadows).
      const shadowCanvas = document.createElement("canvas");
      shadowCanvas.width = shadowCanvas.height = 128;
      const shadowContext = shadowCanvas.getContext("2d")!;
      const gradient = shadowContext.createRadialGradient(64, 64, 4, 64, 64, 64);
      gradient.addColorStop(0, "rgba(12,18,25,0.42)");
      gradient.addColorStop(1, "rgba(12,18,25,0)");
      shadowContext.fillStyle = gradient;
      shadowContext.fillRect(0, 0, 128, 128);
      const shadowTexture = track(new THREE.CanvasTexture(shadowCanvas));
      const shadowMaterial = track(new THREE.MeshBasicMaterial({ map: shadowTexture, transparent: true, depthWrite: false }));
      const addShadow = (x: number, z: number, w: number, d: number) => {
        const mesh = new THREE.Mesh(track(new THREE.PlaneGeometry(w, d)), shadowMaterial);
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(x, groundAt(x, z) + 0.006, z);
        rig.add(mesh);
        return mesh;
      };
      const characterShadow = addShadow(-0.05, 0.08, 0.8, 0.36);

      const reducedQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
      const lighting = await lightScene(THREE, renderer, scene, { shadows: true });
      if (disposed) {
        lighting.dispose();
        return;
      }
      disposables.add(lighting);

      // ---------- Day / night: follows the site's theme toggle ----------
      const isNight = () => document.documentElement.dataset.theme === "dark";
      let nightTarget = isNight() ? 1 : 0;
      let night = nightTarget;
      const dayKey = new THREE.Color(0xfff1dc);
      const nightKey = new THREE.Color(0xaebfff);
      const dayRim = new THREE.Color(0xffc98a);
      const nightRim = new THREE.Color(0x8ea6ff);
      const daySky = new THREE.Color(0xdcefff);
      const nightSky = new THREE.Color(0x6f80c8);
      const dayGround = new THREE.Color(0x4a5468);
      const nightGround = new THREE.Color(0x1c2233);
      function applyNight() {
        const t = night * night * (3 - 2 * night);
        lighting.key.color.copy(dayKey).lerp(nightKey, t);
        lighting.key.intensity = 2.6 - t * 1.25;
        lighting.rim.color.copy(dayRim).lerp(nightRim, t);
        lighting.rim.intensity = 1.5 - t * 0.4;
        lighting.sky.color.copy(daySky).lerp(nightSky, t);
        lighting.sky.groundColor.copy(dayGround).lerp(nightGround, t);
        lighting.sky.intensity = 0.75 - t * 0.25;
        scene.environmentIntensity = 0.55 - t * 0.25;
        renderer.toneMappingExposure = 1.12 - t * 0.1;
        sun.visible = t < 0.999;
        sun.scale.setScalar(Math.max(0.001, 1 - t));
        moon.visible = t > 0.001;
        moon.scale.setScalar(Math.max(0.001, t));
        stars.visible = t > 0.001;
        starMaterial.opacity = t * (0.85 + Math.sin(elapsed * 2.3) * 0.15);
        sparkles.forEach(({ mesh, material, phase, size }) => {
          const twinkle = 0.55 + 0.45 * Math.sin(elapsed * 1.8 + phase);
          mesh.visible = t > 0.001;
          material.opacity = t * twinkle;
          mesh.scale.setScalar(size * (0.8 + 0.3 * twinkle));
          mesh.rotation.z = Math.sin(elapsed * 0.4 + phase) * 0.2;
        });
      }
      const themeObserver = new MutationObserver(() => {
        nightTarget = isNight() ? 1 : 0;
        if (reducedQuery.matches) {
          night = nightTarget;
          applyNight();
          render();
        }
        sync();
      });
      themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

      // ---------- Robot ----------
      type Robot = {
        rig: RobotRig;
        mover: ReturnType<typeof createMover>;
        poser: ReturnType<typeof createRobotPoser>;
        age: number;
        feet: ThreeTypes.Object3D[];
        soleReference: number;
      };
      let robot: Robot | null = null;
      let clickIndex = 0;
      let idleFor = 0;
      let nextIdleMove = 9;
      let lookWeight = 1;

      loadRobot(THREE, (item) => disposables.add(item))
        .then((rig) => {
          if (disposed) return;
          character.add(rig.root);
          const mover = createMover(THREE, rig);
          const feet: ThreeTypes.Object3D[] = [];
          rig.root.traverse((node) => {
            if (/(Left|Right)(Foot|ToeBase)$/.test(node.name)) feet.push(node);
          });
          rig.mixer.update(0);
          rig.root.updateMatrixWorld(true);
          const point = new THREE.Vector3();
          let soleReference = Infinity;
          feet.forEach((foot) => {
            foot.getWorldPosition(point);
            character.worldToLocal(point);
            soleReference = Math.min(soleReference, point.y);
          });
          robot = { rig, mover, poser: createRobotPoser(THREE, rig, character), age: 0, feet, soleReference };
          sync();
        })
        .catch(() => {
          // The stage still works without the robot.
        });

      function playMove(name: string) {
        if (robot?.mover.play(name)) idleFor = 0;
      }

      const footPoint = new THREE.Vector3();
      function updateRobot(delta: number) {
        if (!robot) return;
        robot.age += delta;
        robot.rig.mixer.update(delta);
        // Head follows the cursor, mostly while idling.
        lookWeight += ((robot.mover.busy ? 0.25 : 1) - lookWeight) * (1 - Math.exp(-delta * 4));
        robot.poser.apply(gaze.x * 0.85 * lookWeight, -gaze.y * 0.45 * lookWeight);
        // Cancel vertical clip drift using the animated support foot, preserving
        // the model's measured ankle-to-sole offset without scanning every vertex.
        if (robot.feet.length) {
          character.updateMatrixWorld(true);
          let support = Infinity;
          robot.feet.forEach((foot) => {
            foot.getWorldPosition(footPoint);
            character.worldToLocal(footPoint);
            support = Math.min(support, footPoint.y);
          });
          robot.rig.root.position.y += robot.soleReference - support;
          robot.rig.root.updateMatrixWorld(true);
        }
        // Every so often while idle, do a small gesture on his own.
        if (!robot.mover.busy) {
          idleFor += delta;
          if (idleFor > nextIdleMove) {
            playMove(IDLE_MOVES[Math.floor(Math.random() * IDLE_MOVES.length)]);
            nextIdleMove = 12 + Math.random() * 8;
          }
        }
      }

      // ---------- Camera ----------
      const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 60);
      const lookTarget = new THREE.Vector3(0, 1.05, 0);
      function frame() {
        const width = Math.max(1, stage!.clientWidth);
        const height = Math.max(1, stage!.clientHeight);
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
        renderer.setSize(width, height, false);
        camera.aspect = width / height;
        const halfFov = THREE.MathUtils.degToRad(camera.fov / 2);
        // Fit the island, character and sun: about 4.1 tall and 3.0 wide.
        const distance = Math.max(1.65 / Math.tan(halfFov), 1.3 / (Math.tan(halfFov) * camera.aspect));
        camera.position.set(0, 1.5, distance);
        camera.lookAt(lookTarget);
        camera.updateProjectionMatrix();
      }

      // ---------- Interaction ----------
      const gaze = new THREE.Vector2();
      const gazeTarget = new THREE.Vector2();
      let dragging = false;
      let dragMoved = 0;
      let lastX = 0;
      let dragYaw = 0;
      let dragVelocity = 0;

      // The scroll guide borrows Suraj from the island while it follows the reader.
      let presenceTarget = 1;
      let presence = 1;
      function onGuide(event: Event) {
        presenceTarget = (event as CustomEvent<{ away: boolean }>).detail?.away ? 0 : 1;
        sync();
      }

      let lastPointer = -10;
      function onPointerMove(event: PointerEvent) {
        lastPointer = elapsed;
        const rect = stage!.getBoundingClientRect();
        const faceX = rect.left + rect.width / 2;
        const faceY = rect.top + rect.height * 0.3;
        gazeTarget.set(
          THREE.MathUtils.clamp((event.clientX - faceX) / (window.innerWidth * 0.45), -1, 1),
          THREE.MathUtils.clamp((faceY - event.clientY) / (window.innerHeight * 0.55), -1, 1),
        );
        if (dragging) {
          const dx = event.clientX - lastX;
          lastX = event.clientX;
          dragMoved += Math.abs(dx);
          dragVelocity = dx * 0.01;
          dragYaw += dragVelocity;
        }
      }
      function onPointerDown(event: PointerEvent) {
        dragging = true;
        dragMoved = 0;
        lastX = event.clientX;
        renderer.domElement.setPointerCapture(event.pointerId);
      }
      function onPointerUp(event: PointerEvent) {
        if (!dragging) return;
        dragging = false;
        if (renderer.domElement.hasPointerCapture(event.pointerId)) {
          renderer.domElement.releasePointerCapture(event.pointerId);
        }
        if (dragMoved < 6) {
          playMove(CLICK_MOVES[clickIndex % CLICK_MOVES.length]);
          clickIndex += 1;
        }
      }
      function resetGaze() {
        gazeTarget.set(0, 0);
      }

      // ---------- Animation ----------
      const clock = new THREE.Clock();
      let rafId = 0;
      let visible = true;
      let elapsed = 0;
      let intro = 0;
      let introWaveDone = false;

      function pose(delta: number) {
        elapsed += delta;
        intro = Math.min(1, intro + delta / 1.1);
        if (!introWaveDone && robot && robot.age > 0.8) {
          introWaveDone = true;
          playMove("Waving");
          clickIndex = 1;
        }
        // With no recent cursor movement, glance around on his own.
        if (elapsed - lastPointer > 3) {
          gazeTarget.set(
            Math.sin(elapsed * 0.45) * 0.45 + Math.sin(elapsed * 1.3) * 0.08,
            Math.sin(elapsed * 0.31 + 1) * 0.18,
          );
        }
        gaze.lerp(gazeTarget, 1 - Math.exp(-delta * 7));

        // --- Robot ---
        updateRobot(delta);

        // --- World ---
        updateWorld(elapsed, delta);
        night += (nightTarget - night) * (1 - Math.exp(-delta * 3));
        if (Math.abs(nightTarget - night) < 0.001) night = nightTarget;
        applyNight();
        if (night < 0.999) sun.scale.multiplyScalar(1 + Math.sin(elapsed * 1.5) * 0.015);
        moon.rotation.z = Math.sin(elapsed * 0.2) * 0.05;

        // --- Whole island: float, cursor parallax, drag spin with spring back ---
        if (!dragging) {
          dragYaw += dragVelocity;
          dragVelocity *= 0.93;
          dragYaw *= 0.95;
        }
        const ease = 1 - Math.pow(1 - intro, 3);
        rig.rotation.y = dragYaw + gaze.x * 0.08;
        rig.rotation.x = 0;
        rig.position.y = (1 - ease) * -0.16;
        rig.scale.setScalar(0.85 + ease * 0.15);
        // Pop off / back onto the island when the scroll guide takes over.
        presence += (presenceTarget - presence) * (1 - Math.exp(-delta * 9));
        const arrive = robot ? 1 - Math.pow(1 - Math.min(1, robot.age / 0.7), 3) : 0;
        const shown = presence * arrive;
        character.visible = shown > 0.02;
        character.scale.setScalar(Math.max(0.001, shown));
        character.position.y = groundAt(-0.05, 0.05) + (1 - presence) * 0.6;
        characterShadow.scale.setScalar(Math.max(0.001, shown));
      }

      function render() {
        renderer.render(scene, camera);
      }
      function tick() {
        rafId = 0;
        if (disposed || !visible || document.hidden) return;
        pose(Math.min(clock.getDelta(), 0.05));
        render();
        rafId = requestAnimationFrame(tick);
      }
      function sync() {
        if (disposed) return;
        const run = visible && !document.hidden && !reducedQuery.matches;
        if (run && !rafId) {
          clock.getDelta();
          rafId = requestAnimationFrame(tick);
        } else if (!run) {
          cancelAnimationFrame(rafId);
          rafId = 0;
          if (reducedQuery.matches) {
            intro = 1;
            pose(0);
            render();
          }
        }
      }

      const resizeObserver = new ResizeObserver(() => {
        frame();
        render();
      });
      resizeObserver.observe(stage!);
      const visibility = new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        sync();
      });
      visibility.observe(stage!);
      window.addEventListener("pointermove", onPointerMove, { passive: true });
      window.addEventListener(GUIDE_EVENT, onGuide);
      window.addEventListener("blur", resetGaze);
      document.documentElement.addEventListener("pointerleave", resetGaze);
      renderer.domElement.addEventListener("pointerdown", onPointerDown);
      renderer.domElement.addEventListener("pointerup", onPointerUp);
      renderer.domElement.addEventListener("pointercancel", onPointerUp);
      document.addEventListener("visibilitychange", sync);
      reducedQuery.addEventListener("change", sync);

      destroy = () => {
        cancelAnimationFrame(rafId);
        themeObserver.disconnect();
        resizeObserver.disconnect();
        visibility.disconnect();
        window.removeEventListener("pointermove", onPointerMove);
        window.removeEventListener(GUIDE_EVENT, onGuide);
        window.removeEventListener("blur", resetGaze);
        document.documentElement.removeEventListener("pointerleave", resetGaze);
        document.removeEventListener("visibilitychange", sync);
        reducedQuery.removeEventListener("change", sync);
        disposables.forEach((item) => item.dispose());
        renderer.forceContextLoss();
        renderer.domElement.remove();
      };

      // Development-only hook for stepping the animation from devtools.
      if (process.env.NODE_ENV !== "production") {
        Object.assign(window, {
          __toyAvatar: {
            step(seconds: number) {
              for (let t = 0; t < seconds; t += 1 / 30) pose(1 / 30);
              render();
            },
            wave() {
              playMove("Waving");
            },
            move(name: string) {
              playMove(name);
            },
            look(x: number, y: number) {
              lastPointer = elapsed + 1000;
              gazeTarget.set(x, y);
              gaze.set(x, y);
            },
            closeUp(target: "face" | "body" | "off") {
              if (target === "off") {
                frame();
              } else {
                const y = target === "face" ? 1.5 : 1.0;
                camera.position.set(0, y, target === "face" ? 1.1 : 3.4);
                camera.lookAt(0, y, 0);
              }
              render();
            },
          },
        });
      }

      frame();
      pose(0);
      render();
      sync();
      setStatus("ready");
    }

    build().catch(() => {
      if (!disposed) setStatus("fallback");
    });
    return () => {
      disposed = true;
      destroy();
    };
  }, []);

  return (
    <figure ref={stageRef} className={`hero-orbit hero-avatar3d hero-world hero-orbit--${status}`}>
      <div className="hero-orbit__fallback" aria-hidden="true">
        <Image
          src="/artwork/suraj-avatar-neutral.png"
          alt=""
          width={400}
          height={600}
          priority
          unoptimized
          className="hero-orbit__fallback-avatar"
        />
      </div>
      <div ref={hostRef} className="hero-orbit__canvas-host" />
      <figcaption className="hero-orbit__description">
        An interactive robot on a softly lit graphite display pedestal. The robot follows
        the cursor, waves, salutes, claps or dances when clicked. Drag to turn the stage. Robot model
        rig by Beneth Borromeo (CC BY 4.0), animations from Adobe Mixamo, fan-made Chappie
        character © Sony Pictures / MRC.
      </figcaption>
    </figure>
  );
}
