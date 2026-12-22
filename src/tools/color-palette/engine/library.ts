/*
 * The palette library: original palettes made for FreeTool (not copied from any collection),
 * grouped by theme. Each has a stable id so favourites and collections keep working.
 */
export const CATEGORIES = ['Nature', 'Architecture', 'Food', 'Technology', 'Finance', 'Healthcare', 'Luxury', 'Travel', 'Fashion', 'Retro', 'Seasonal'] as const;
export type Category = (typeof CATEGORIES)[number];
export interface LibraryPalette {
  id: string;
  name: string;
  category: Category;
  tags: string[];
  colors: string[];
}

const P = (category: Category, name: string, colors: string, tags = ''): LibraryPalette => ({
  id: `lib-${category.toLowerCase()}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
  name,
  category,
  tags: tags ? tags.split(',') : [],
  colors: colors.split(' ').map((c) => `#${c}`),
});

export const LIBRARY: LibraryPalette[] = [
  P('Nature', 'Moss trail', '2f3e2c 5a7247 9bb07a dfe6c8 f6f4ea', 'green,forest,calm'),
  P('Nature', 'Tide pool', '0b3c49 1d6a72 4fa3a5 a7d8cf eef7f3', 'sea,teal,cool'),
  P('Nature', 'Desert bloom', 'c2553a e08e5d f2c79b d9a7b0 f8efe4', 'warm,sand,pink'),
  P('Nature', 'Alpine morning', '27374d 526d82 9db2bf dde6ed fbfaf7', 'blue,mountain,calm'),
  P('Nature', 'Wildflower field', '5c4b8a e36f9d f7b267 9ccf6a fff8e8', 'bright,spring,playful'),
  P('Nature', 'Autumn canopy', '6b2d1a a14a26 d98a3d e8c170 f5ecd7', 'warm,orange,earth'),
  P('Architecture', 'Concrete gallery', '2b2b2b 5c5c5c 9a9a96 d6d4cf f4f3f0', 'grey,minimal,neutral'),
  P('Architecture', 'Terracotta court', '8c3b2a c0623f d9a27b efd9c3 faf6f0', 'warm,clay,earth'),
  P('Architecture', 'Glass tower', '0f2537 285a84 6aa6d6 cde4f3 f5f9fc', 'blue,corporate,clean'),
  P('Architecture', 'Brutalist sun', '3a3a3a 7a7466 c9b99a f2c94c fafaf8', 'grey,yellow,bold'),
  P('Architecture', 'Brick and ivy', '5a2a27 9c4a3c 4f6b45 a9b98f f3efe6', 'red,green,classic'),
  P('Architecture', 'Marble lobby', '1f1d1a 6e665c bfb3a3 e9e4dc fdfcfa', 'neutral,elegant,stone'),
  P('Food', 'Citrus market', 'f28c28 f9c74f 90be6d 43aa8b fff9ec', 'fresh,bright,orange'),
  P('Food', 'Espresso bar', '2b1a12 5b3a29 9c6b4e d9b99b f5ede4', 'coffee,brown,warm'),
  P('Food', 'Berry jam', '4a1942 8e2c5a d64d73 f4a6b8 fdf0f3', 'pink,purple,sweet'),
  P('Food', 'Matcha cafe', '33452e 6b8f4e b5cc8e e9efd9 fbfbf5', 'green,calm,fresh'),
  P('Food', 'Tomato kitchen', 'b3261e e4572e f3a712 fde4cf fffaf5', 'red,warm,bold'),
  P('Food', 'Sorbet', 'ff9aa2 ffb7b2 ffdac1 e2f0cb b5ead7', 'pastel,sweet,soft'),
  P('Technology', 'Midnight console', '0d1117 161b22 30363d 58a6ff 3fb950', 'dark,code,developer'),
  P('Technology', 'Signal violet', '1e1b4b 4338ca 818cf8 c7d2fe f5f3ff', 'purple,saas,modern'),
  P('Technology', 'Circuit mint', '052e2b 0f766e 2dd4bf ccfbf1 f0fdfa', 'teal,fresh,product'),
  P('Technology', 'Electric dusk', '0b1026 3a0ca3 7209b7 f72585 4cc9f0', 'neon,bold,dark'),
  P('Technology', 'Cloud white', '1f2a44 3b82f6 93c5fd e5edfb ffffff', 'blue,clean,saas'),
  P('Technology', 'Data orange', '111827 374151 9ca3af f97316 f9fafb', 'neutral,orange,dashboard'),
  P('Finance', 'Trust navy', '0a1f44 1c3d73 3e6fb0 c9d6ea f7f9fc', 'blue,bank,trust'),
  P('Finance', 'Growth green', '0b3d2e 136f4a 2fa36b b7e4c7 f3faf6', 'green,money,calm'),
  P('Finance', 'Ledger gold', '1c1c1c 3d3a35 b08d57 e7d7b8 faf7f0', 'gold,premium,dark'),
  P('Finance', 'Fintech coral', '14213d fca311 e85d75 e5e5e5 ffffff', 'modern,bold,app'),
  P('Finance', 'Quiet capital', '22313f 4d6072 8fa1b3 d3dbe3 f6f8fa', 'grey,blue,sober'),
  P('Finance', 'Mint wallet', '0f172a 10b981 6ee7b7 ecfdf5 ffffff', 'green,app,fresh'),
  P('Healthcare', 'Clinic blue', '0b4f6c 01baef 9ae1f5 e3f6fc fbfeff', 'blue,clean,care'),
  P('Healthcare', 'Calm sage', '3c4f43 6f8f78 a9c2ae dfe9e1 f7faf7', 'green,calm,wellness'),
  P('Healthcare', 'Warm care', '7a3e48 c46d7b f2b5a7 fbe4dc fffaf8', 'warm,pink,friendly'),
  P('Healthcare', 'Pharmacy', '0e3b43 157a6e 4fb286 c6ecd9 f5fcf8', 'teal,green,trust'),
  P('Healthcare', 'Soft lavender', '3f3d56 6c63ff b8b5ff e7e6ff faf9ff', 'purple,calm,soft'),
  P('Healthcare', 'Daylight', '264653 2a9d8f e9c46a f4a261 fdfaf4', 'friendly,warm,balanced'),
  P('Luxury', 'Black tie', '0a0a0a 262626 8c7851 d4c4a8 f5f1ea', 'black,gold,elegant'),
  P('Luxury', 'Velvet plum', '2a0f2e 5b1f4f 9a4a7a d8b4c8 f7eef4', 'purple,rich,deep'),
  P('Luxury', 'Emerald salon', '0b2b22 145943 2f8f6b c9b37e f4efe2', 'green,gold,rich'),
  P('Luxury', 'Champagne', '3b3226 7d6b54 c8b18e eadcc4 fbf8f2', 'neutral,gold,soft'),
  P('Luxury', 'Sapphire night', '0a1230 1b2a6b 3c4fb5 b9a46a f3f1ea', 'blue,gold,deep'),
  P('Luxury', 'Rose gold', '3d2b2b 8a5a5a c9958f ecd2cb fbf5f3', 'pink,metal,soft'),
  P('Travel', 'Mediterranean', '0f4c81 2a7fba f2b134 f5e6c8 fffdf8', 'blue,yellow,sunny'),
  P('Travel', 'Tokyo neon', '1a1a2e e94560 0f3460 16c79a f6f6f6', 'city,neon,bold'),
  P('Travel', 'Safari dusk', '3e2f1c 8a5a2b c98a3f e8c483 f7ecd9', 'warm,earth,orange'),
  P('Travel', 'Nordic fjord', '1b2d3a 3d5a6c 7f9eb2 c5d5df f2f5f7', 'cool,blue,calm'),
  P('Travel', 'Island hop', '00798c 30c5d2 ffd23f ee4266 fffbf0', 'tropical,bright,fun'),
  P('Travel', 'Old town', '6d4c41 a1887f d7ccc8 c0ca33 faf7f2', 'stone,warm,classic'),
  P('Fashion', 'Runway mono', '111111 3d3d3d 8a8a8a e0e0e0 ffffff', 'mono,minimal,bold'),
  P('Fashion', 'Denim day', '1f2f4a 3b5b88 7d9cc4 d9e3f0 f8f6f1', 'blue,casual,cool'),
  P('Fashion', 'Blush studio', '4a2c35 b5838d e5b3bb f6dfe3 fff8f9', 'pink,soft,elegant'),
  P('Fashion', 'Olive utility', '2f3324 5f6b3d a3a76b dcd6b4 f7f5ec', 'green,earth,muted'),
  P('Fashion', 'Color block', 'ef476f ffd166 06d6a0 118ab2 073b4c', 'bold,bright,playful'),
  P('Fashion', 'Camel coat', '3b2a1e 8b5e3c c49a6c e7d3b8 f9f4ec', 'brown,warm,classic'),
  P('Retro', 'Seventies lounge', '5c3d2e b5651d e8a33d f2d388 7a8b52', 'warm,orange,vintage'),
  P('Retro', 'Diner booth', 'd7263d f46036 2e294e 1b998b fffbf2', 'red,teal,fun'),
  P('Retro', 'Arcade', '0b0033 370031 832232 ce8964 eaf27c', 'dark,neon,game'),
  P('Retro', 'Polaroid', '6d597a b56576 e56b6f eaac8b fbf1e6', 'soft,warm,photo'),
  P('Retro', 'Mid-century', '264653 2a9d8f e9c46a d1495b f4efe6', 'teal,mustard,classic'),
  P('Retro', 'Pastel tape', 'a0c4ff bdb2ff ffc6ff fdffb6 caffbf', 'pastel,soft,playful'),
  P('Seasonal', 'Spring sprout', '588157 a3b18a dad7cd f4a7bb fffaf5', 'spring,green,pink'),
  P('Seasonal', 'Summer pool', '0096c7 48cae4 ade8f4 ffd166 fffcf2', 'summer,blue,bright'),
  P('Seasonal', 'Harvest', '6b2c0f b5541f e09f3e 9e9a3a f6ecd6', 'autumn,orange,warm'),
  P('Seasonal', 'Winter frost', '1d3557 457b9d a8dadc e5f1f4 ffffff', 'winter,blue,cold'),
  P('Seasonal', 'Holiday', '1b4332 2d6a4f c1121f f2cc8f fdf8f0', 'winter,red,green'),
  P('Seasonal', 'Lunar festival', '7b0d1e c1272d f2a541 f6d55c fff6e5', 'red,gold,festive'),
];
