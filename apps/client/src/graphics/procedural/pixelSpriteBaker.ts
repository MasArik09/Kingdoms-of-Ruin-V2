import * as THREE from 'three';

export interface BakedSprite {
  key: string;
  width: number;
  height: number;
  albedo: THREE.CanvasTexture;
  normal: THREE.CanvasTexture;
}

export interface SpriteAtlasProvider {
  getSprite(key: string): BakedSprite | undefined;
  listKeys(): string[];
  dispose(): void;
}

interface SpriteDefinition {
  key: string;
  palette: Record<string, string>;
  rows: readonly string[];
}

const SHARED_PALETTE: Record<string, string> = {
  o: '#0B0E14', d: '#141923', b: '#1E2634', s: '#232A38',
  w: '#3D4659', m: '#243B32', a: '#E6A145', f: '#FF9B3D',
  g: '#FFE08A', i: '#E8E6DF', c: '#4CE0D2',
};

const SPRITE_DEFINITIONS: readonly SpriteDefinition[] = [
  {
    key: 'player_survivor',
    palette: SHARED_PALETTE,
    rows: [
      '........oooooooo........',
      '.......obbbbbbbbo.......',
      '......obbwwwwwwbbo......',
      '......obwsssssswbo......',
      '.....obwsddddddswbo.....',
      '.....obwddiooddiwbo.....',
      '.....obwddddddddwbo.....',
      '......obwddddddwbo......',
      '......oaaaaaaaaaao......',
      '.....oaaaffffffaaao.....',
      '....obboaaaaaaaaobbo....',
      '...obbbobwwwwwwbobbb....',
      '...obbwobssssssbowbbo...',
      '..obbw.obssaaasbo.wbbo..',
      '..obwo.obssggssbo.owbo..',
      '..ooo..obssssssbo..ooo..',
      '.......obbbbbbbbo.......',
      '.......obbbssbbbo.......',
      '.......obbo..obbo.......',
      '.......obbo..obbo.......',
      '.......oddo..oddo.......',
      '......oiiio..oiiio......',
      '......ooooo..ooooo......',
      '........................',
    ],
  },
  {
    key: 'torch_brazier',
    palette: SHARED_PALETTE,
    rows: [
      '.......gg.......',
      '......gfgf......',
      '.....gffafg.....',
      '.....ffggff.....',
      '....offaaffo....',
      '....owwwwwwo....',
      '...osssssssso...',
      '...osddddddso...',
      '....osssssso....',
      '.....ooosoo.....',
      '......osso......',
      '......osso......',
      '.....osssso.....',
      '....owwwwwwo....',
      '....oooooooo....',
      '................',
    ],
  },
  {
    key: 'ruin_pillar',
    palette: SHARED_PALETTE,
    rows: [
      '....oooooooooooooooo....',
      '...owwwwwwwwwwwwwwwwo...',
      '...osssssssssssssssso...',
      '...ossswwsssssswwssso...',
      '....oooooooooooooooo....',
      '.....ossswsssswsssso....',
      '.....ossswsssswsssso....',
      '.....ossssoosssossso....',
      '.....ossswossswsssso....',
      '.....ossswsssswsssso....',
      '.....ossswsssswsssso....',
      '.....ossmwsssswsssso....',
      '.....osmmwsssswsmmso....',
      '.....ossswsssswsmmso....',
      '.....ossswoosswsssso....',
      '.....ossswsssswsssso....',
      '.....ossswsssswsssso....',
      '....oossswsssswssssoo...',
      '...owmmssssssssssmmwo...',
      '...owmssssssssssssmwo...',
      '...osssmmssssssmmssso...',
      '...oddddddddddddddddo...',
      '...oooooooooooooooooo...',
      '........................',
    ],
  },
];

function createCanvas2D(width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx === null) {
    throw new Error('Failed to create 2D canvas context for pixel sprite baker.');
  }
  ctx.imageSmoothingEnabled = false;
  return { canvas, ctx };
}

function buildSobelNormalCanvas(albedoCanvas: HTMLCanvasElement, albedoCtx: CanvasRenderingContext2D): HTMLCanvasElement {
  const { width, height } = albedoCanvas;
  const src = albedoCtx.getImageData(0, 0, width, height).data;
  const normalLayer = createCanvas2D(width, height);
  const out = normalLayer.ctx.createImageData(width, height);

  const sample = (x: number, y: number): number => {
    if (x < 0 || x >= width || y < 0 || y >= height) {
      return 0;
    }
    const idx = (y * width + x) * 4;
    const alpha = (src[idx + 3] ?? 0) / 255;
    if (alpha === 0) {
      return 0;
    }
    const lum = (0.299 * (src[idx] ?? 0) + 0.587 * (src[idx + 1] ?? 0) + 0.114 * (src[idx + 2] ?? 0)) / 255;
    return alpha * 0.65 + lum * 0.35;
  };

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      if ((src[idx + 3] ?? 0) === 0) {
        out.data[idx] = 128;
        out.data[idx + 1] = 128;
        out.data[idx + 2] = 255;
        out.data[idx + 3] = 0;
        continue;
      }
      const gx = sample(x + 1, y - 1) + 2 * sample(x + 1, y) + sample(x + 1, y + 1) -
        (sample(x - 1, y - 1) + 2 * sample(x - 1, y) + sample(x - 1, y + 1));
      const gy = sample(x - 1, y - 1) + 2 * sample(x, y - 1) + sample(x + 1, y - 1) -
        (sample(x - 1, y + 1) + 2 * sample(x, y + 1) + sample(x + 1, y + 1));

      let nx = -gx * 2.2;
      let ny = gy * 2.2;
      let nz = 1.0;
      const len = Math.hypot(nx, ny, nz);
      nx /= len;
      ny /= len;
      nz /= len;

      out.data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      out.data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      out.data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      out.data[idx + 3] = 255;
    }
  }

  normalLayer.ctx.putImageData(out, 0, 0);
  return normalLayer.canvas;
}

function configurePixelTexture(canvas: HTMLCanvasElement, isAlbedo: boolean): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.colorSpace = isAlbedo ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function bakeSpriteDefinition(def: SpriteDefinition): BakedSprite {
  const height = def.rows.length;
  const width = def.rows[0]?.length ?? 0;
  if (width === 0 || height === 0) {
    throw new Error(`Sprite matrix ${def.key} must not be empty.`);
  }

  const albedoLayer = createCanvas2D(width, height);
  for (let y = 0; y < height; y++) {
    const row = def.rows[y] ?? '';
    for (let x = 0; x < width; x++) {
      const symbol = row[x] ?? '.';
      if (symbol === '.') {
        continue;
      }
      const hex = def.palette[symbol];
      if (hex !== undefined) {
        albedoLayer.ctx.fillStyle = hex;
        albedoLayer.ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  const normalCanvas = buildSobelNormalCanvas(albedoLayer.canvas, albedoLayer.ctx);
  return {
    key: def.key,
    width,
    height,
    albedo: configurePixelTexture(albedoLayer.canvas, true),
    normal: configurePixelTexture(normalCanvas, false),
  };
}

export class ProceduralSpriteAtlas implements SpriteAtlasProvider {
  private readonly sprites = new Map<string, BakedSprite>();

  constructor(definitions: readonly SpriteDefinition[] = SPRITE_DEFINITIONS) {
    for (let i = 0; i < definitions.length; i++) {
      const def = definitions[i];
      if (def !== undefined) {
        this.sprites.set(def.key, bakeSpriteDefinition(def));
      }
    }
  }

  getSprite(key: string): BakedSprite | undefined {
    return this.sprites.get(key);
  }

  listKeys(): string[] {
    return Array.from(this.sprites.keys());
  }

  dispose(): void {
    for (const sprite of this.sprites.values()) {
      sprite.albedo.dispose();
      sprite.normal.dispose();
    }
    this.sprites.clear();
  }
}
