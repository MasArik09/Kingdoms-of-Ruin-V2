import { ProceduralSpriteAtlas, type SpriteAtlasProvider } from './pixelSpriteBaker';

const DUNGEON_PALETTE: Record<string, string> = {
  o: '#0B0E14',
  d: '#141923',
  b: '#1E2634',
  s: '#232A38',
  w: '#3D4659',
  i: '#E8E6DF',
  r: '#DC2626',
  a: '#E6A145',
  f: '#FF9B3D',
  g: '#FFE08A',
  t: '#5E4229',
  k: '#8A623B',
};

interface DungeonSpriteDef {
  key: string;
  palette: Record<string, string>;
  rows: readonly string[];
}

const DUNGEON_SPRITE_DEFINITIONS: readonly DungeonSpriteDef[] = [
  {
    key: 'crypt_stalker',
    palette: DUNGEON_PALETTE,
    rows: [
      '........................',
      '........................',
      '....ooo..........ooo....',
      '...owwwo........owwwo...',
      '...owiiwo..oo..owiiwo...',
      '....owiiwoowwwoowiiwo...',
      '....oowwwiiiiiiwwwoo....',
      '.....owwiiooooiwwwo.....',
      '....owwiooroorooiwwo....',
      '....owwiooroorooiwwo....',
      '.....owwiiiiiiiiwwo.....',
      '.....ooiwoioioowioo.....',
      '......oiiwwwwwiio.......',
      '.....owwwwwwwwwwwwo.....',
      '....owwbbssssssbbwwo....',
      '...owwb.osswwsso.bwwo...',
      '...oiwo.owsssswo.owio...',
      '...ooo..obssssbo..ooo...',
      '........obboobbo........',
      '.......owwo..owwo.......',
      '.......oiio..oiio.......',
      '......oooo....oooo......',
      '........................',
      '........................',
    ],
  },
  {
    key: 'ash_acolyte',
    palette: DUNGEON_PALETTE,
    rows: [
      '..........oooo..........',
      '........oowwwwoo........',
      '.......owwsssswwo.......',
      '......owssddddsswo......',
      '.....owsddddddddswo.....',
      '.....owdddoooooddwo.....',
      '.....owddofoodfodwo.....',
      '.....owddogoodgodwo.....',
      '......owddddddddwo......',
      '......oaaaaaaaaaao......',
      '....ooobbbbbbbbbbooo....',
      '...obbbossssssssobbbo...',
      '..obsswoossaaassowssbo..',
      '..obsswoossggssso..oggo.',
      '..odddo.obssssbo...offo.',
      '...ooo..obssssbo...oaao.',
      '........obssssbo...otto.',
      '.......owsssssswo..otto.',
      '.......osssssssso..otto.',
      '.......obbbbbbbbo..otto.',
      '.......oddddddddbo.otto.',
      '........ooooooooo..oooo.',
      '........................',
      '........................',
    ],
  },
  {
    key: 'treasure_chest',
    palette: DUNGEON_PALETTE,
    rows: [
      '........................',
      '........................',
      '........................',
      '........................',
      '........................',
      '........................',
      '....oooooooooooooooo....',
      '...oaaaaaaaaaaaaaaaaao..',
      '..oakkkkkkkkkkkkkkkkkao.',
      '..oatttttttttttttttttao.',
      '..oattttkkkttkkktttttao.',
      '..oooooooooooooooooooo..',
      '..oaabbbbboaaobbbbbaao..',
      '..oaatttttoagoaattttao..',
      '..oabbbbbboaaobbbbbbao..',
      '..oattttttttttttttttao..',
      '..oattttttttttttttttao..',
      '..oaaaaaaaaaaaaaaaaaao..',
      '..oddddddddddddddddddo..',
      '...oooooooooooooooooo...',
      '........................',
      '........................',
      '........................',
      '........................',
    ],
  },
  {
    key: 'chest_open',
    palette: DUNGEON_PALETTE,
    rows: [
      '........................',
      '........................',
      '....oooooooooooooooo....',
      '...oaattttttttttttaao...',
      '..oakkkkkkkkkkkkkkkkao..',
      '..oooooooooooooooooooo..',
      '..osssssssssssssssssso..',
      '..osddddddddddddddddso..',
      '..ooofffgggffgggfffooo..',
      '..oaaffggggggggggffaao..',
      '..oooooooooooooooooooo..',
      '..oaabbbbboaaobbbbbaao..',
      '..oaatttttoagoaattttao..',
      '..oabbbbbboaaobbbbbbao..',
      '..oattttttttttttttttao..',
      '..oattttttttttttttttao..',
      '..oaaaaaaaaaaaaaaaaaao..',
      '..oddddddddddddddddddo..',
      '...oooooooooooooooooo...',
      '........................',
      '........................',
      '........................',
      '........................',
      '........................',
    ],
  },
  {
    key: 'ash_bolt',
    palette: DUNGEON_PALETTE,
    rows: [
      '................',
      '................',
      '......oooo......',
      '.....ooffoo.....',
      '....ofggggfo....',
      '...ofggiiiggfo..',
      '..oafgiiiiigfao.',
      '..offgiiiiigffo.',
      '..offgiiiiigffo.',
      '..oafgiiiiigfao.',
      '...ofggiiiggfo..',
      '....ofggggfo....',
      '.....ooffoo.....',
      '......oooo......',
      '................',
      '................',
    ],
  },
];

export function createDungeonSpriteAtlas(baseAtlas: SpriteAtlasProvider): SpriteAtlasProvider {
  const dungeonAtlas = new ProceduralSpriteAtlas(DUNGEON_SPRITE_DEFINITIONS);

  return {
    getSprite(key: string) {
      return dungeonAtlas.getSprite(key) ?? baseAtlas.getSprite(key);
    },
    listKeys(): string[] {
      return [...baseAtlas.listKeys(), ...dungeonAtlas.listKeys()];
    },
    dispose(): void {
      dungeonAtlas.dispose();
      baseAtlas.dispose();
    },
  };
}
