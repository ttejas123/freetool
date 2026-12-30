/** What one person's portfolio page needs. The people are in portfolios.ts. */

export interface Picture {
  src: string;
  w: number;
  h: number;
  /** A smaller copy, for the project cards. */
  small?: string;
}

export interface Project {
  name: string;
  /** What it is, after the dash in the card title. */
  short: string;
  kind: string;
  /** The live site. */
  site?: string;
  /** The site refuses to open inside another page, so the project window shows the picture instead. */
  noEmbed?: boolean;
  cover?: Picture;
  screens?: Picture[];
  /** For a project without a picture: which drawing to show (components/portfolio/Scenes.tsx). */
  scene?: SceneKind;
  summary?: string;
  details?: [label: string, value: string][];
  /** A line starting with '# ' is a heading, '- ' a list item. */
  story?: string[];
}

export type SceneKind = 'anomaly' | 'dashboard' | 'onboarding' | 'cache' | 'mint' | 'flags' | 'stream' | 'replay';

/** An extra section after Experience: a grid of cells, or rows with a label on the left. */
export interface Notes {
  id: string;
  title: [italic: string, rest: string];
  layout: 'cells' | 'rows';
  items: { label?: string; title: string; text: string; more?: string }[];
}

export type Glyph = 'fan' | 'columns' | 'wave' | 'rows';

export interface Tool {
  name: string;
  bg: string;
  fg?: string;
  /** An SVG path on a 24 x 24 grid, or 'mail'. Without it the tile shows `text`. */
  icon?: string;
  text?: string;
  /** Makes the tile a link; links sit after the divider. */
  href?: string;
}

export interface Portfolio {
  slug: string;
  name: string;
  role: string;
  /** The second big line of the page. */
  headline: string;
  intro: string;
  status: string;
  email: string;
  cv?: string;
  portrait: Picture;
  /** Width of the first name divided by its type size, so the name in the footer fills its column. */
  nameWidth: number;
  /** Names of the projects shown in the big picture at the top. */
  reel: string[];
  brands: { title: string; items: { name: string; logo?: string; w?: number; h?: number }[] };
  services: { glyph: Glyph; title: string; items: string[] }[];
  tools: Tool[];
  aboutTitle: [first: string, second: string, italic: string];
  about: string;
  facts: [value: string, label: string][];
  jobs: { years: string; role: string; company: string; points: string[]; mission?: string; stack?: string }[];
  notes?: Notes[];
  /** The kind of work they want next, and where they are. */
  openTo?: string;
  place?: string;
  links: { label: string; href: string }[];
  projects: Project[];
}
