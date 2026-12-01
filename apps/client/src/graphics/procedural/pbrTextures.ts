import * as THREE from 'three';

export interface PbrTextureSet {
  albedo: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
  normal: THREE.CanvasTexture;
  dispose: () => void;
}

export interface PbrTextureLibrary {
  obsidianStone: PbrTextureSet;
  mossyRuins: PbrTextureSet;
  dispose: () => void;
}

const TEXTURE_SIZE = 256;

function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2D(ix: number, iy: number, period: number, seed: number): number {
  const wx = ((ix % period) + period) % period;
  const wy = ((iy % period) + period) % period;
  let h = (wx * 374761393 + wy * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function smoothNoise2D(u: number, v: number, period: number, seed: number): number {
  const gx = u * period;
  const gy = v * period;
  const ix = Math.floor(gx);
  const iy = Math.floor(gy);
  const fx = gx - ix;
  const fy = gy - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);

  const n00 = hash2D(ix, iy, period, seed);
  const n10 = hash2D(ix + 1, iy, period, seed);
  const n01 = hash2D(ix, iy + 1, period, seed);
  const n11 = hash2D(ix + 1, iy + 1, period, seed);

  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

function fbmTileable(u: number, v: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let period = 4;
  for (let oct = 0; oct < 4; oct++) {
    sum += smoothNoise2D(u, v, period, seed + oct * 97) * amp;
    period *= 2;
    amp *= 0.5;
  }
  return sum;
}

function clampByte(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function createCanvas(size: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx === null) {
    throw new Error('Failed to create 2D canvas context for procedural PBR texture.');
  }
  return { canvas, ctx };
}

function configureTileTexture(canvas: HTMLCanvasElement, isAlbedo: boolean): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.colorSpace = isAlbedo ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function buildNormalFromHeight(heightMap: Float32Array, size: number, strength: number): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(size);
  const img = ctx.createImageData(size, size);
  const data = img.data;

  const sample = (x: number, y: number): number => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return heightMap[wy * size + wx] ?? 0;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const gx = tr + 2 * r + br - (tl + 2 * l + bl);
      const gy = tl + 2 * t + tr - (bl + 2 * b + br);

      let nx = -gx * strength;
      let ny = gy * strength;
      let nz = 1.0;
      const len = Math.hypot(nx, ny, nz);
      nx /= len;
      ny /= len;
      nz /= len;

      const idx = (y * size + x) * 4;
      data[idx] = clampByte((nx * 0.5 + 0.5) * 255);
      data[idx + 1] = clampByte((ny * 0.5 + 0.5) * 255);
      data[idx + 2] = clampByte((nz * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas;
}

function bakeStoneSet(seed: number, includeMoss: boolean): PbrTextureSet {
  const rng = createMulberry32(seed);
  const jitterOffset = rng() * 0.02;
  const albedoLayer = createCanvas(TEXTURE_SIZE);
  const roughLayer = createCanvas(TEXTURE_SIZE);
  const albedoImg = albedoLayer.ctx.createImageData(TEXTURE_SIZE, TEXTURE_SIZE);
  const roughImg = roughLayer.ctx.createImageData(TEXTURE_SIZE, TEXTURE_SIZE);
  const heightMap = new Float32Array(TEXTURE_SIZE * TEXTURE_SIZE);

  for (let y = 0; y < TEXTURE_SIZE; y++) {
    const v = y / TEXTURE_SIZE;
    for (let x = 0; x < TEXTURE_SIZE; x++) {
      const u = x / TEXTURE_SIZE;
      const nBase = fbmTileable(u + jitterOffset, v, seed);
      const nDetail = fbmTileable(u * 2, v * 2, seed + 511);

      const tileRow = Math.floor(v * 4);
      const shiftedU = (u + (tileRow % 2 === 1 ? 0.125 : 0)) % 1;
      const gx = (shiftedU * 4) % 1;
      const gy = (v * 4) % 1;
      const edgeDist = Math.min(gx, 1 - gx, gy, 1 - gy);
      const bevelMask = Math.min(1, edgeDist / 0.075);
      const groutMask = edgeDist < 0.022 ? 0.15 : 1.0;

      const height = Math.max(0, Math.min(1, (0.35 + nBase * 0.45 + nDetail * 0.2) * bevelMask * groutMask));
      heightMap[y * TEXTURE_SIZE + x] = height;

      let r = 24 + height * 34;
      let g = 30 + height * 40;
      let b = 42 + height * 48;
      let rough = 215 - height * 55;

      if (includeMoss) {
        const mossMask = Math.max(0, (fbmTileable(u * 1.5, v * 1.5, seed + 919) - 0.53) * 3.1);
        const mossBlend = Math.min(0.85, mossMask + (edgeDist < 0.045 ? 0.22 : 0));
        r = r * (1 - mossBlend) + 36 * mossBlend;
        g = g * (1 - mossBlend) + 59 * mossBlend;
        b = b * (1 - mossBlend) + 50 * mossBlend;
        rough = rough * (1 - mossBlend) + 235 * mossBlend;
      }

      const idx = (y * TEXTURE_SIZE + x) * 4;
      albedoImg.data[idx] = clampByte(r);
      albedoImg.data[idx + 1] = clampByte(g);
      albedoImg.data[idx + 2] = clampByte(b);
      albedoImg.data[idx + 3] = 255;

      const roughByte = clampByte(rough);
      roughImg.data[idx] = roughByte;
      roughImg.data[idx + 1] = roughByte;
      roughImg.data[idx + 2] = roughByte;
      roughImg.data[idx + 3] = 255;
    }
  }

  albedoLayer.ctx.putImageData(albedoImg, 0, 0);
  roughLayer.ctx.putImageData(roughImg, 0, 0);
  const normalCanvas = buildNormalFromHeight(heightMap, TEXTURE_SIZE, 2.4);

  const albedo = configureTileTexture(albedoLayer.canvas, true);
  const roughness = configureTileTexture(roughLayer.canvas, false);
  const normal = configureTileTexture(normalCanvas, false);

  return {
    albedo,
    roughness,
    normal,
    dispose: () => {
      albedo.dispose();
      roughness.dispose();
      normal.dispose();
    },
  };
}

export function bakePbrTextureLibrary(seed = 2026): PbrTextureLibrary {
  const obsidianStone = bakeStoneSet(seed, false);
  const mossyRuins = bakeStoneSet(seed + 4096, true);

  return {
    obsidianStone,
    mossyRuins,
    dispose: () => {
      obsidianStone.dispose();
      mossyRuins.dispose();
    },
  };
}
