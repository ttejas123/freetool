import type { Picture, Portfolio, Tool } from './portfolioTypes';
import { SNEHA_STORIES } from './snehaStories';
import { TEJAS_NOTES, TEJAS_PROJECTS } from './tejasData';
import { TOOL_ICONS } from './toolIcons';

export type * from './portfolioTypes';

/*
 * The team's portfolios at /tejas, /khushboo and /sneha (views/Portfolio.tsx). The words come from each
 * person's own site; pictures live in public/images/portfolio/. Import this only from the pages: each page
 * then sends one person's data to the browser, not all three.
 */

const DIR = '/images/portfolio/';
const pic = (file: string, w: number, h: number): Picture => ({ src: `${DIR}${file}.webp`, w, h });
const cover = (file: string, w: number, h: number): Picture => ({ ...pic(file, w, h), small: `${DIR}${file}-sm.webp` });
/** Khushboo's site pictures: a card-sized one, and a large one for those in the big picture at the top. */
const site = (file: string): Picture => pic(file, 1008, 672);
const siteLarge = (file: string): Picture => ({ ...pic(`${file}-lg`, 1584, 1092), small: `${DIR}${file}.webp` });

const TOOLS = {
  node: { name: 'Node.js', bg: '#3F7D31', icon: TOOL_ICONS.node },
  postgres: { name: 'PostgreSQL', bg: '#4169E1', icon: TOOL_ICONS.postgres },
  redis: { name: 'Redis', bg: '#D82C20', icon: TOOL_ICONS.redis },
  rabbitmq: { name: 'RabbitMQ', bg: '#FF6600', icon: TOOL_ICONS.rabbitmq },
  react: { name: 'React', bg: '#20232A', fg: '#61DAFB', icon: TOOL_ICONS.react },
  aws: { name: 'AWS', bg: '#232F3E', fg: '#FF9900', icon: TOOL_ICONS.aws },
  docker: { name: 'Docker', bg: '#1D7FD1', icon: TOOL_ICONS.docker },
  graphql: { name: 'GraphQL', bg: '#E10098', icon: TOOL_ICONS.graphql },
  next: { name: 'Next.js', bg: '#FFFFFF', fg: '#000000', icon: TOOL_ICONS.next },
  typescript: { name: 'TypeScript', bg: '#3178C6', text: 'TS' },
  mongodb: { name: 'MongoDB', bg: '#023430', fg: '#00ED64', icon: TOOL_ICONS.mongodb },
  supabase: { name: 'Supabase', bg: '#1C1C1C', fg: '#3ECF8E', icon: TOOL_ICONS.supabase },
} satisfies Record<string, Tool>;

const linkedinTile = (href: string): Tool => ({ name: 'LinkedIn', bg: '#0A66C2', text: 'in', href });
const githubTile = (href: string): Tool => ({ name: 'GitHub', bg: '#24292F', icon: TOOL_ICONS.github, href });
const mailTile = (email: string): Tool => ({ name: 'Email', bg: '#1C8CF5', icon: 'mail', href: `mailto:${email}` });

/** Back to freetool.shop, on every portfolio. */
const FREETOOL = { label: 'Website', href: '/' };

const TEJAS = {
  email: 'tthakare73@gmail.com',
  linkedin: 'https://www.linkedin.com/in/tejas-thakare-041281152/',
  github: 'https://github.com/ttejas123',
  x: 'https://twitter.com/tejasthakare73',
};
const KHUSHBOO = {
  email: 'yadavkhushboo7653@gmail.com',
  linkedin: 'https://www.linkedin.com/in/yadav-khush',
  github: 'https://github.com/yadav-khush',
};
const SNEHA = {
  email: 'snehathakare212@gmail.com',
  linkedin: 'https://www.linkedin.com/in/sneha-thakare-90a53330b/',
  instagram: 'https://www.instagram.com/uixplore_sneha/',
};

export const PORTFOLIOS: Record<'tejas' | 'khushboo' | 'sneha', Portfolio> = {
  tejas: {
    slug: 'tejas',
    name: 'Tejas Thakare',
    role: 'Systems Engineer',
    headline: 'Backend systems engineer',
    intro: 'Backend-heavy full stack engineer focused on realtime architectures and distributed systems.',
    status: 'Available for opportunities.',
    email: TEJAS.email,
    cv: '/resumes/Tejas_Thakare_Resume.docx',
    portrait: pic('portrait-tejas', 720, 800),
    nameWidth: 2.25,
    reel: ['Anomaly Detection Engine', 'Realtime Analytics Dashboard', 'Client Onboarding Automation', 'Distributed Caching Layer', 'NFT Minting Platform'],
    brands: {
      title: 'What I spend my days on:',
      items: ['Event-driven systems', 'Realtime data', 'Caching', 'Microservices', 'Automation', 'Feature flags'].map((name) => ({ name })),
    },
    services: [
      { glyph: 'fan', title: 'Backend Systems', items: ['Event-driven architecture', 'Microservices', 'REST and GraphQL APIs', 'Workflow automation', 'Feature flags'] },
      { glyph: 'columns', title: 'Realtime Data', items: ['Anomaly detection', 'Live dashboards', 'Multi-layer caching', 'Message queues', 'Session replay'] },
      { glyph: 'wave', title: 'Full Stack', items: ['React and Redux apps', 'WebSocket features', 'Browser extensions', 'Web3 on Solana', 'Docker and AWS delivery'] },
    ],
    tools: [
      TOOLS.node, TOOLS.postgres, TOOLS.redis, TOOLS.rabbitmq, TOOLS.react, TOOLS.graphql, TOOLS.docker, TOOLS.aws,
      linkedinTile(TEJAS.linkedin),
      githubTile(TEJAS.github),
      { name: 'X', bg: '#000000', icon: TOOL_ICONS.x, href: TEJAS.x },
      mailTile(TEJAS.email),
    ],
    aboutTitle: ['A backend-heavy engineer building', 'realtime and distributed', 'systems'],
    about:
      'I build scalable systems. Currently engineering analytics infrastructure at Brandlock, processing 1M+ records a day across 200+ merchant clients.',
    openTo: 'Open to senior engineering roles involving distributed systems, backend architecture, and platform engineering.',
    place: 'Mumbai, India',
    facts: [
      ['98%', 'Less client onboarding time'],
      ['1M+', 'Records processed a day'],
      ['200+', 'Clients monitored in real time'],
      ['99.9%', 'System uptime'],
      ['6x', 'Services working together'],
      ['3x', 'Faster API responses'],
    ],
    jobs: [
      {
        years: '2023 – Present',
        role: 'Software Engineer',
        company: 'Brandlock',
        points: [
          'Automated onboarding workflows using Node.js and cron jobs.',
          'Built a data anomaly alarm system with auto-alert assignment.',
          'Developed microservices with Express.js, PostgreSQL, Redis and RabbitMQ.',
          'Built an event-driven analytics dashboard with React.js and Redux.',
          'Integrated GTM and GA4 for conversion funnel analysis.',
          'Implemented coupon validation with fraud detection logic.',
          'Managed AWS infrastructure (S3, EC2, Lambda) for high availability.',
        ],
        mission: 'Engineering the backend infrastructure for a conversion optimization platform serving 200+ e-commerce merchants.',
        stack: 'Node.js, React, PostgreSQL, Redis, RabbitMQ, AWS, GTM/GA4',
      },
      {
        years: '2022 – 2023',
        role: 'Full Stack Developer',
        company: 'Soulofox Studio',
        points: [
          'Built a real-time Web3 gaming platform with Node.js microservices (Loopback 4).',
          'Integrated Solana smart contracts for NFT-based rewards using Metaplex.',
          'Created RESTful and GraphQL APIs with optimized query performance.',
          'Improved CI/CD pipelines using Docker and AWS.',
        ],
        mission: 'Building a real-time Web3 gaming platform with NFT/SFT mechanics on the Solana blockchain, for 100+ concurrent users with no downtime at peak.',
        stack: 'Node.js, Loopback 4, Solana, Metaplex, GraphQL, Docker, AWS',
      },
    ],
    links: [
      { label: 'LinkedIn', href: TEJAS.linkedin },
      { label: 'GitHub', href: TEJAS.github },
      { label: 'X', href: TEJAS.x },
      FREETOOL,
    ],
    projects: TEJAS_PROJECTS,
    notes: TEJAS_NOTES,
  },

  khushboo: {
    slug: 'khushboo',
    name: 'Khushboo Yadav',
    role: 'Full Stack Software Developer',
    headline: 'Full stack developer',
    intro: 'Full-stack developer who turns ideas into polished, high-performance digital products.',
    status: 'Taking on new projects.',
    email: KHUSHBOO.email,
    cv: 'https://khushboo.freetool.shop/Khushboo_Yadav_Resume.pdf',
    portrait: pic('portrait-khushboo', 720, 800),
    nameWidth: 4.31,
    reel: ['Totality Solutions', 'Rolta', 'Prinova', 'Ledlum', 'Rational Equity'],
    brands: {
      title: 'Brands I’ve built for:',
      items: [
        { name: 'Prinova', logo: `${DIR}logo-k-prinova.webp`, w: 184, h: 35 },
        { name: 'Totality', logo: `${DIR}logo-k-totality.webp`, w: 160, h: 41 },
        { name: 'Rolta', logo: `${DIR}logo-k-rolta.webp`, w: 184, h: 31 },
        { name: 'Rational Equity', logo: `${DIR}logo-k-rational.webp`, w: 166, h: 40 },
        { name: 'Jentra', logo: `${DIR}logo-k-jentra.webp`, w: 170, h: 39 },
        { name: 'Ledlum', logo: `${DIR}logo-k-ledlum.webp`, w: 171, h: 39 },
        { name: 'Parqon', logo: `${DIR}logo-k-parqon.webp`, w: 173, h: 38 },
        { name: 'Deceuninck', logo: `${DIR}logo-k-deceuninck.webp`, w: 88, h: 54 },
        { name: 'Design POV', logo: `${DIR}logo-k-pov.webp`, w: 184, h: 23 },
      ],
    },
    services: [
      { glyph: 'fan', title: 'Web Development', items: ['React and Next.js websites', 'Web apps and dashboards', 'Responsive layouts', 'Smooth animations', 'Micro-interactions'] },
      { glyph: 'columns', title: 'Full Stack', items: ['APIs and databases', 'Authentication', 'Forms', 'CMS integrations', 'Custom CMS builds'] },
      { glyph: 'wave', title: 'Cloud & Production', items: ['Vercel deployments', 'AWS, S3 and CloudFront', 'CDNs', 'Performance tuning'] },
    ],
    tools: [
      TOOLS.react, TOOLS.next, TOOLS.typescript, TOOLS.node, TOOLS.postgres, TOOLS.mongodb, TOOLS.supabase, TOOLS.aws,
      linkedinTile(KHUSHBOO.linkedin),
      githubTile(KHUSHBOO.github),
      mailTile(KHUSHBOO.email),
    ],
    aboutTitle: ['A full stack developer turning ideas', 'into polished digital', 'products'],
    about:
      'I’m a developer with 3+ years of experience building websites and digital products across different industries and teams. I work mainly with React and Next.js, and also across APIs, databases, CMS platforms and cloud infrastructure.',
    facts: [
      ['3+', 'Years building'],
      ['10+', 'Sites and apps shipped'],
      ['4', 'Developers mentored'],
      ['99.9%', 'Uptime on logistics apps'],
    ],
    jobs: [
      {
        years: '2025 – Present',
        role: 'Full Stack Developer',
        company: 'Totality Solutions',
        points: [
          'Delivered 5+ client-facing websites and web apps within 8 months, on deadline.',
          'Lead and mentor a team of 4 developers: code reviews, sprint planning and best practices.',
          'Built a custom CMS so non-technical teams can manage content themselves.',
          'Manage AWS infrastructure: EC2, Lambda and S3 / Supabase storage.',
        ],
      },
      {
        years: '2024 – 2025',
        role: 'Full Stack Software Developer',
        company: 'Networth Tracker Solutions',
        points: [
          'Architected a personal-finance PWA with transaction tracking, goal planning, a financial calendar and KPI dashboards.',
          'Integrated Account Aggregator, banking and Demat APIs for real-time portfolio insights.',
          'Added WebSocket live updates, improving responsiveness by 40%.',
        ],
      },
      {
        years: '2024',
        role: 'Frontend Developer',
        company: 'GOFINTECH',
        points: [
          'Built Loan Management (LMS) and Loan Origination (LOS) interfaces.',
          'Created collection dashboards with advanced filtering, sorting and data visualisation.',
        ],
      },
      {
        years: '2023 – 2024',
        role: 'Software Developer',
        company: 'Agarwal Packers and Movers',
        points: [
          'Built logistics dashboards with geospatial visualisation and real-time shipment tracking.',
          'Deployed MERN apps on AWS EC2 with 99.9% uptime, serving thousands of daily shipments.',
        ],
      },
    ],
    links: [
      { label: 'LinkedIn', href: KHUSHBOO.linkedin },
      { label: 'GitHub', href: KHUSHBOO.github },
      FREETOOL,
    ],
    projects: [
      { name: 'Prinova', short: 'Printing and packaging website', kind: 'Website', site: 'https://www.getprinova.com/', cover: siteLarge('k-prinova') },
      { name: 'Totality Solutions', short: 'Design studio website', kind: 'Website', site: 'https://www.totality.solutions/', noEmbed: true, cover: siteLarge('k-totality') },
      { name: 'Rolta', short: 'Electrical products website', kind: 'Website', site: 'https://www.roltaelectricals.com/', cover: siteLarge('k-rolta') },
      { name: 'Rational Equity', short: 'Asset manager website', kind: 'Website', site: 'https://www.rationalamc.com/', cover: siteLarge('k-rational') },
      { name: 'Jentra', short: 'Gate automation website', kind: 'Website', site: 'https://www.jentra.in/', cover: site('k-jentra') },
      { name: 'Ledlum', short: 'Lighting brand website', kind: 'Website', site: 'https://www.ledlumlighting.com/', cover: siteLarge('k-ledlum') },
      { name: 'Parqon', short: 'Brand website', kind: 'Website', site: 'https://www.parqon.co.in/', cover: site('k-parqon') },
      { name: 'Deceuninck', short: 'Windows and doors website', kind: 'Website', site: 'https://www.deceuninck.co.in/', cover: site('k-deceuninck') },
      { name: 'Design POV', short: 'Event and editorial platform', kind: 'Website', site: 'https://www.designpovindia.com/', cover: site('k-pov') },
      { name: 'Ledlum Dashboard', short: 'Product catalog app', kind: 'Web app', site: 'https://dashboard.ledlumlighting.com/', cover: site('k-dashboard') },
    ],
  },

  sneha: {
    slug: 'sneha',
    name: 'Sneha Thakare',
    role: 'UI/UX Designer',
    headline: 'UI/UX and brand designer',
    intro: 'UI/UX and brand designer passionate about creating clean, accessible, and high-impact digital experiences.',
    status: 'Available for work.',
    email: SNEHA.email,
    cv: 'https://drive.google.com/file/d/1SfmhONwoJen_4SZ8p40RFpwBesOPdlVS/view?usp=sharing',
    portrait: pic('portrait-sneha', 986, 1099),
    nameWidth: 2.72,
    reel: ['Ledlum', 'Totality', 'Prinova', 'Design POV', 'Brikby AI', 'Beauty & Personal Care'],
    brands: {
      title: 'Brands I’ve designed for:',
      items: [
        { name: 'Laser Technologies', logo: `${DIR}logo-laser.webp`, w: 164, h: 38 },
        { name: 'Brikby', logo: `${DIR}logo-brikby.webp`, w: 57, h: 64 },
        { name: 'Totality', logo: `${DIR}logo-totality.webp`, w: 164, h: 43 },
        { name: 'Design POV', logo: `${DIR}logo-pov.webp`, w: 174, h: 34 },
      ],
    },
    services: [
      { glyph: 'fan', title: 'Web Design', items: ['Custom websites', 'Landing pages', 'UI/UX design', 'Website redesigns'] },
      { glyph: 'columns', title: 'Branding', items: ['Logo design', 'Visual identity systems', 'Brand guidelines', 'Typography and color', 'Brand assets'] },
      { glyph: 'wave', title: 'Graphic Design', items: ['Marketing materials', 'Social media graphics', 'Presentation design', 'Print design', 'Digital assets'] },
    ],
    tools: [
      { name: 'Framer', bg: '#0055FF', icon: TOOL_ICONS.framer },
      { name: 'Figma', bg: '#F24E1E', icon: TOOL_ICONS.figma },
      { name: 'Photoshop', bg: '#31A8FF', fg: '#001E36', text: 'Ps' },
      { name: 'Illustrator', bg: '#FF9A00', fg: '#330000', text: 'Ai' },
      { name: 'Uizard', bg: '#FFD84D', fg: '#0C0C0C', text: 'U' },
      { name: 'Notion', bg: '#FFFFFF', fg: '#000000', icon: TOOL_ICONS.notion },
      { name: 'Slack', bg: '#4A154B', icon: TOOL_ICONS.slack },
      linkedinTile(SNEHA.linkedin),
      { name: 'Instagram', bg: '#D62976', icon: TOOL_ICONS.instagram, href: SNEHA.instagram },
      mailTile(SNEHA.email),
    ],
    aboutTitle: ['A multidisciplinary designer crafting', 'intuitive UI/UX and digital', 'products'],
    about: 'I’m Sneha Thakare, a multidisciplinary designer crafting intuitive UI/UX, functional digital products, and high-impact graphic design systems.',
    facts: [
      ['3', 'Years of experience'],
      ['9+', 'Clients worldwide'],
      ['11+', 'Projects delivered'],
      ['97%', 'Client satisfaction rate'],
    ],
    jobs: [
      {
        years: '2025 – Present',
        role: 'UI/UX Designer',
        company: 'Totality Solutions Pvt. Ltd.',
        points: [
          'Delivered 9+ responsive web and product experiences for client brands across finance, industrial automation, home decor, lighting, and events.',
          'Created user flows, wireframes, high-fidelity UI, responsive layouts, design systems, and interactive prototypes in Figma for every engagement.',
          'Collaborated closely with developers and stakeholders across concurrent projects to deliver production-ready interfaces on schedule.',
        ],
      },
      {
        years: '2026',
        role: 'UI Designer',
        company: 'Freelance',
        points: ['Delivered independent freelance UI design for Brikby, managing client scope and delivery solo.'],
      },
      {
        years: '2024 – 2025',
        role: 'Graphic Designer / Web-UI Designer',
        company: 'Laser Technologies Pvt. Ltd.',
        points: [
          'Designed the company website in-house and produced banners, icons, and graphics across web and social platforms.',
          'Managed brand consistency across social media, web, and print collateral.',
          'Coordinated with developers to ensure accurate implementation, and supported reporting and presentation needs for management.',
        ],
      },
    ],
    links: [
      { label: 'Instagram', href: SNEHA.instagram },
      { label: 'LinkedIn', href: SNEHA.linkedin },
      FREETOOL,
    ],
    projects: [
      {
        name: 'Brikby AI',
        short: 'Property due-diligence platform',
        kind: 'UI/UX Design',
        site: 'https://brikby.com/',
        noEmbed: true,
        cover: cover('s-brikby', 1600, 941),
        screens: [pic('s-brikby-1', 1080, 635), pic('s-brikby-2', 1080, 810), pic('s-brikby-3', 1080, 810)],
        summary: 'An AI-powered property due-diligence platform built for banks and NBFCs.',
        details: [['Year', '2026'], ['Client', 'Freelance'], ['Duration', '1 Day'], ['Scope', 'UI/UX Design']],
        story: SNEHA_STORIES.brikby,
      },
      {
        name: 'Totality',
        short: 'Design studio website',
        kind: 'UI/UX Design • Web Design',
        site: 'https://www.totality.solutions/',
        noEmbed: true,
        cover: cover('s-totality', 1600, 1138),
        summary: 'A digital experience for Totality, a multidisciplinary design studio working across brand strategy, identity, events, and advertising.',
        details: [['Year', '2025'], ['Client', 'Totality Solutions'], ['Duration', '1 Month'], ['Scope', 'UI/UX Design, Web Design, Responsive Design']],
        story: SNEHA_STORIES.totality,
      },
      {
        name: 'Design POV',
        short: 'Event and editorial platform',
        kind: 'UI/UX Design • Event Experience',
        site: 'https://www.designpovindia.com/',
        cover: cover('s-pov', 1600, 848),
        screens: [pic('s-pov-1', 1080, 570), pic('s-pov-2', 1080, 575), pic('s-pov-3', 1080, 659)],
        summary: 'A design-led digital platform bringing architects, brands, artists, and thinkers together through immersive experiences, conversations, exhibitions, and editorial content.',
        details: [['Year', '2026'], ['Client', 'Design POV / Totality Solutions'], ['Duration', '4 Months'], ['Scope', 'UI/UX Design, Web Design, Event Experience, Content Architecture, Responsive Design']],
        story: SNEHA_STORIES.pov,
      },
      {
        name: 'Ledlum',
        short: 'Lighting brand website',
        kind: 'UI/UX Design • Visual Design',
        site: 'https://www.ledlumlighting.com/',
        cover: cover('s-ledlum', 1600, 1138),
        screens: [pic('s-ledlum-1', 1080, 506), pic('s-ledlum-2', 492, 615), pic('s-ledlum-3', 1080, 506), pic('s-ledlum-4', 1080, 1341)],
        summary: 'A visually focused digital experience for a lighting brand, designed to showcase lighting products through a modern, image-led interface.',
        details: [['Year', '2026'], ['Client', 'Ledlum'], ['Duration', '2 Months'], ['Scope', 'UI/UX Design, Web Design, Visual Design, Responsive Design']],
        story: SNEHA_STORIES.ledlum,
      },
      {
        name: 'Prinova',
        short: 'Printing and packaging website',
        kind: 'UI/UX Design • Interactive Design',
        cover: cover('s-prinova', 1600, 1138),
        screens: [pic('s-prinova-1', 960, 1200), pic('s-prinova-2', 1080, 750), pic('s-prinova-3', 896, 1200)],
        summary: 'A digital experience for a printing and packaging brand, designed to make packaging products easier to explore while introducing a more interactive and visual product experience.',
        details: [['Year', '2026'], ['Client', 'Prinova'], ['Duration', '1 Month'], ['Scope', 'UI/UX Design, Web Design, Product Experience, Interactive Design, Responsive Design']],
        story: SNEHA_STORIES.prinova,
      },
      {
        name: 'Rolta Electricals',
        short: 'Product website',
        kind: 'UI/UX Design • Product Discovery',
        site: 'https://www.roltaelectricals.com/',
        cover: cover('s-rolta', 1600, 846),
        screens: [pic('s-rolta-1', 1080, 1350), pic('s-rolta-2', 1080, 720), pic('s-rolta-3', 1080, 570), pic('s-rolta-4', 1080, 608)],
        summary: 'A corporate product website for an electrical brand, designed to make a large range of electrical products easier to discover, understand, and explore.',
        details: [['Year', '2026'], ['Client', 'Rolta Electricals'], ['Duration', '2 Months'], ['Scope', 'UI/UX Design, Web Design, Product Discovery, Responsive Design']],
        story: SNEHA_STORIES.rolta,
      },
      {
        name: 'Geo Link',
        short: 'Men’s fashion store concept',
        kind: 'UI Design • E-commerce Concept',
        cover: cover('s-geolink', 1600, 844),
        screens: [pic('s-geolink-1', 1080, 564), pic('s-geolink-2', 1080, 328)],
        summary: 'A contemporary fashion e-commerce UI concept designed around a summer-inspired visual identity, combining editorial imagery, product discovery, curated collections, and lifestyle storytelling.',
        details: [['Year', '2026'], ['Client', 'Personal / UI Concept'], ['Scope', 'UI Design, Visual Design, E-commerce Design, Responsive Web Design']],
        story: SNEHA_STORIES.geolink,
      },
      {
        name: 'Fashion E-commerce UI',
        short: 'Homepage concept',
        kind: 'UI Design • E-commerce Concept',
        cover: cover('s-fashion', 1600, 1138),
        screens: [pic('s-fashion-1', 1080, 837), pic('s-fashion-2', 1080, 810), pic('s-fashion-3', 394, 2048)],
        summary: 'A refined e-commerce homepage concept for a contemporary fashion brand, focused on creating a soft, editorial, and premium shopping experience.',
        details: [['Year', '2026'], ['Client', 'Personal / UI Concept'], ['Scope', 'UI Design, Visual Design, E-commerce Design, Responsive Web Design']],
        story: SNEHA_STORIES.fashion,
      },
      {
        name: 'Beauty & Personal Care',
        short: 'Mobile UI concept',
        kind: 'Mobile UI • E-commerce',
        cover: cover('s-beauty', 1600, 1600),
        screens: [pic('s-beauty-1', 1080, 1080), pic('s-beauty-2', 942, 2048), pic('s-beauty-3', 1080, 1080), pic('s-beauty-4', 1080, 701), pic('s-beauty-5', 942, 2048)],
        summary: 'A softer way to shop beauty. A mobile commerce concept designed around warm tones, immersive product imagery, and simplified product interactions.',
        details: [['Year', '2026'], ['Client', 'Personal / UI Concept'], ['Scope', 'Mobile UI, E-commerce, Product UI, Interaction Design']],
        story: SNEHA_STORIES.beauty,
      },
    ],
  },
};
