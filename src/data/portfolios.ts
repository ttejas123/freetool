/*
 * The team's portfolios at /tejas, /khushboo and /sneha (views/Portfolio.tsx). The words come from each
 * person's own site. Work pictures live in public/images/portfolio/; a project without one shows `flow`,
 * the steps its data goes through.
 */

export interface Project {
  name: string;
  kind: string;
  href: string;
  image?: { src: string; w: number; h: number };
  flow?: string[];
}

export interface Portfolio {
  slug: string;
  name: string;
  role: string;
  photo: string;
  intro: string;
  status: string;
  email: string;
  cv?: string;
  /** The words that slide by under the buttons. */
  strip: string[];
  about: string;
  facts: [value: string, label: string][];
  offers: { title: string; items: { title: string; text: string }[] };
  stack: { name: string; note: string }[];
  jobs: { role: string; company: string; years: string; points: string[] }[];
  links: { label: string; href: string }[];
  projects: Project[];
}

const shot = (file: string, h = 672, w = 1008) => ({ src: `/images/portfolio/${file}.webp`, w, h });

const TEJAS_SYSTEMS = 'https://www.tejasthakare.site/systems';
const SNEHA_WORK = 'https://sneha-ui-ux-designer.framer.website/projects';

export const PORTFOLIOS: Record<'tejas' | 'khushboo' | 'sneha', Portfolio> = {
  tejas: {
    slug: 'tejas',
    name: 'Tejas Thakare',
    role: 'Systems Engineer',
    photo: '/images/portfolio/avatar-tejas.webp',
    intro: 'Backend-heavy full stack engineer focused on realtime architectures and distributed systems.',
    status: 'Available for opportunities.',
    email: 'tthakare73@gmail.com',
    strip: ['Node.js', 'PostgreSQL', 'Redis', 'RabbitMQ', 'React', 'AWS'],
    about:
      'I build scalable systems. Currently engineering analytics infrastructure at Brandlock, processing 1M+ records a day across 200+ merchant clients.',
    facts: [
      ['98%', 'Less onboarding time, from 15 days to 20 minutes'],
      ['1M+', 'Records a day through anomaly detection'],
      ['200+', 'Clients monitored in real time'],
    ],
    offers: {
      title: 'How I think.',
      items: [
        { title: 'Event-Driven Architecture', text: 'Building systems where services communicate through events, not direct calls.' },
        { title: 'Caching Philosophy', text: 'Multi-layer caching with intelligent invalidation.' },
        { title: 'Feature Flags', text: 'Runtime feature control without deployments.' },
        { title: 'Why Architecture Matters', text: 'Good architecture makes the next 100 features cheaper to build.' },
      ],
    },
    stack: [
      { name: 'Backend', note: 'Node.js, Express.js, Loopback 4, GraphQL' },
      { name: 'Data', note: 'PostgreSQL, Redis, RabbitMQ' },
      { name: 'Frontend', note: 'React, Redux, WebSocket' },
      { name: 'Cloud', note: 'AWS, Docker' },
      { name: 'Web3', note: 'Solana, Metaplex' },
    ],
    jobs: [
      {
        role: 'Software Engineer',
        company: 'Brandlock',
        years: 'Apr 2023 — Present',
        points: [
          'Automated onboarding workflows using Node.js and cron jobs.',
          'Built a data anomaly alarm system with auto-alert assignment.',
          'Developed microservices with Express.js, PostgreSQL, Redis and RabbitMQ.',
          'Built an event-driven analytics dashboard with React.js and Redux.',
        ],
      },
      {
        role: 'Full Stack Developer',
        company: 'Soulofox Studio',
        years: 'Mar 2022 — Apr 2023',
        points: [
          'Built a real-time Web3 gaming platform with Node.js microservices (Loopback 4).',
          'Integrated Solana smart contracts for NFT-based rewards using Metaplex.',
          'Created RESTful and GraphQL APIs with optimized query performance.',
          'Improved CI/CD pipelines using Docker and AWS.',
        ],
      },
    ],
    links: [
      { label: 'LinkedIn', href: 'https://www.linkedin.com/in/tejas-thakare-041281152/' },
      { label: 'GitHub', href: 'https://github.com/ttejas123' },
      { label: 'X', href: 'https://twitter.com/tejasthakare73' },
      { label: 'Website', href: 'https://www.tejasthakare.site/' },
    ],
    projects: [
      { name: 'Anomaly Detection Engine', kind: 'Production', href: TEJAS_SYSTEMS, flow: ['PostgreSQL', 'RabbitMQ', 'Worker Pool', 'Alert Router', 'Notification Service'] },
      { name: 'Realtime Analytics Dashboard', kind: 'Production', href: TEJAS_SYSTEMS, flow: ['React + Redux', 'WebSocket Gateway', 'Express API', 'PostgreSQL + Redis'] },
      { name: 'Client Onboarding Automation', kind: 'Production', href: TEJAS_SYSTEMS, flow: ['Cron Scheduler', 'Validation Pipeline', 'Config Generator', 'S3 Asset Upload', 'GTM Auto-Integration'] },
      { name: 'Distributed Caching Layer', kind: 'Production', href: TEJAS_SYSTEMS, flow: ['Application Layer', 'Local Cache (LRU)', 'Redis Cluster', 'PostgreSQL'] },
      { name: 'NFT Minting Platform', kind: 'Shipped', href: TEJAS_SYSTEMS, flow: ['React Frontend', 'GraphQL API', 'Loopback 4', 'Solana RPC', 'Metaplex Contracts'] },
      { name: 'Feature Flag Infrastructure', kind: 'Experiment', href: TEJAS_SYSTEMS, flow: ['SDK Client', 'Flag Evaluation', 'Rule Matcher', 'Segment Resolver', 'Redis Cache'] },
      { name: 'HLS Stream Collector', kind: 'Experiment', href: TEJAS_SYSTEMS, flow: ['Chrome Extension', 'Request Interceptor', 'Stream Parser', 'HLS.js Player'] },
      { name: 'Session Replay Engine', kind: 'Experiment', href: TEJAS_SYSTEMS, flow: ['rrweb SDK', 'Event Compressor', 'S3 Storage', 'Replay Player', 'Timeline UI'] },
    ],
  },

  khushboo: {
    slug: 'khushboo',
    name: 'Khushboo Yadav',
    role: 'Full Stack Software Developer',
    photo: '/images/portfolio/avatar-khushboo.webp',
    intro: 'Full-stack developer who turns ideas into polished, high-performance digital products.',
    status: 'Taking on new projects.',
    email: 'yadavkhushboo7653@gmail.com',
    cv: 'https://khushboo.freetool.shop/Khushboo_Yadav_Resume.pdf',
    strip: ['React.js', 'Next.js', 'TypeScript', 'Node.js', 'PostgreSQL', 'MongoDB', 'Supabase', 'AWS'],
    about:
      'I’m a developer with 3+ years of experience building websites and digital products across different industries and teams. I work mainly with React and Next.js, and also across APIs, databases, CMS platforms and cloud infrastructure.',
    facts: [
      ['3+', 'Years building'],
      ['10+', 'Sites and apps shipped'],
      ['4', 'Developers mentored'],
    ],
    offers: {
      title: 'What I do.',
      items: [
        { title: 'Modern Web Development', text: 'React and Next.js websites and web apps focused on performance, responsiveness and scalability.' },
        { title: 'UI & Interactive Experiences', text: 'Turning designs into refined interfaces with smooth animations and strong attention to visual detail.' },
        { title: 'Full-Stack Development', text: 'Frontend, APIs, databases, authentication, forms and CMS integrations for complete web solutions.' },
        { title: 'Cloud & Production', text: 'Deploying and optimizing production websites with Vercel, AWS, S3 and CloudFront.' },
      ],
    },
    stack: [
      { name: 'Frontend', note: 'React.js, Next.js, TypeScript, Redux, TailwindCSS, PrimeReact, Material UI' },
      { name: 'Backend', note: 'Node.js, Express.js, REST APIs, JWT, WebSocket, Socket.io' },
      { name: 'Databases', note: 'PostgreSQL, MongoDB, Firebase, Supabase' },
      { name: 'Cloud & tools', note: 'AWS EC2, Lambda and S3, Git, JIRA' },
      { name: 'Domain', note: 'Fintech (LMS / LOS), Banking APIs, Logistics, Custom CMS' },
    ],
    jobs: [
      {
        role: 'Full Stack Developer',
        company: 'Totality Solutions',
        years: '2025 — Now',
        points: [
          'Delivered 5+ client-facing websites and web apps within 8 months, on deadline.',
          'Lead and mentor a team of 4 developers: code reviews, sprint planning and best practices.',
          'Built a custom CMS so non-technical teams can manage content themselves.',
          'Manage AWS infrastructure: EC2, Lambda and S3 / Supabase storage.',
        ],
      },
      {
        role: 'Full Stack Software Developer',
        company: 'Networth Tracker Solutions',
        years: '2024 — 2025',
        points: [
          'Architected a personal-finance PWA with transaction tracking, goal planning and KPI dashboards.',
          'Integrated Account Aggregator, banking and Demat APIs for real-time portfolio insights.',
          'Added WebSocket live updates, improving responsiveness by 40%.',
        ],
      },
      {
        role: 'Frontend Developer',
        company: 'GOFINTECH',
        years: '2024',
        points: [
          'Built Loan Management (LMS) and Loan Origination (LOS) interfaces.',
          'Created collection dashboards with advanced filtering, sorting and data visualisation.',
        ],
      },
      {
        role: 'Software Developer',
        company: 'Agarwal Packers and Movers',
        years: '2023 — 2024',
        points: [
          'Built logistics dashboards with geospatial visualisation and real-time shipment tracking.',
          'Deployed MERN apps on AWS EC2 with 99.9% uptime, serving thousands of daily shipments.',
        ],
      },
    ],
    links: [
      { label: 'LinkedIn', href: 'https://www.linkedin.com/in/yadav-khush' },
      { label: 'GitHub', href: 'https://github.com/yadav-khush' },
      { label: 'Website', href: 'https://khushboo.freetool.shop/' },
    ],
    projects: [
      { name: 'Prinova', kind: 'getprinova.com', href: 'https://www.getprinova.com/', image: shot('k-prinova') },
      { name: 'Totality Solutions', kind: 'totality.solutions', href: 'https://www.totality.solutions/', image: shot('k-totality') },
      { name: 'Rolta', kind: 'roltaelectricals.com', href: 'https://www.roltaelectricals.com/', image: shot('k-rolta') },
      { name: 'Rational Equity', kind: 'rationalamc.com', href: 'https://www.rationalamc.com/', image: shot('k-rational') },
      { name: 'Jentra', kind: 'jentra.in', href: 'https://www.jentra.in/', image: shot('k-jentra') },
      { name: 'Ledlum', kind: 'ledlumlighting.com', href: 'https://www.ledlumlighting.com/', image: shot('k-ledlum') },
      { name: 'Parqon', kind: 'parqon.co.in', href: 'https://www.parqon.co.in/', image: shot('k-parqon') },
      { name: 'Deceuninck', kind: 'deceuninck.co.in', href: 'https://www.deceuninck.co.in/', image: shot('k-deceuninck') },
      { name: 'Design POV', kind: 'designpovindia.com', href: 'https://www.designpovindia.com/', image: shot('k-pov') },
      { name: 'Ledlum Dashboard', kind: 'dashboard.ledlumlighting.com', href: 'https://dashboard.ledlumlighting.com/', image: shot('k-dashboard') },
    ],
  },

  sneha: {
    slug: 'sneha',
    name: 'Sneha Thakare',
    role: 'UI/UX Designer',
    photo: '/images/portfolio/avatar-sneha.webp',
    intro: 'UI/UX and brand designer passionate about creating clean, accessible, and high-impact digital experiences.',
    status: 'Available for work.',
    email: 'snehathakare212@gmail.com',
    cv: 'https://drive.google.com/file/d/1SfmhONwoJen_4SZ8p40RFpwBesOPdlVS/view?usp=sharing',
    strip: ['Web Design', 'Branding', 'Graphic Design', 'Design Systems', 'Prototypes'],
    about: 'I’m Sneha Thakare, a multidisciplinary designer crafting intuitive UI/UX, functional digital products, and high-impact graphic design systems.',
    facts: [
      ['3', 'Years of experience'],
      ['9+', 'Clients worldwide'],
      ['11+', 'Projects delivered'],
      ['97%', 'Client satisfaction rate'],
    ],
    offers: {
      title: 'Services.',
      items: [
        { title: 'Web Design', text: 'Custom websites, landing pages, UI/UX design and website redesigns.' },
        { title: 'Branding', text: 'Logo design, visual identity systems, brand guidelines, typography and color palettes.' },
        { title: 'Graphic Design', text: 'Marketing materials, social media graphics, presentation and print design.' },
      ],
    },
    stack: [
      { name: 'Framer', note: 'Web design' },
      { name: 'Figma', note: 'General design tool' },
      { name: 'Photoshop', note: 'Image editing' },
      { name: 'Illustrator', note: 'Graphic design' },
      { name: 'Uizard', note: 'AI design platform' },
      { name: 'Notion', note: 'Document creation' },
      { name: 'Slack', note: 'Channel communication' },
    ],
    jobs: [
      {
        role: 'UI/UX Designer',
        company: 'Totality Solutions',
        years: '2025 — Present',
        points: [
          'Delivered 9+ responsive web and product experiences for client brands across finance, industrial automation, home decor, lighting, and events.',
          'Created user flows, wireframes, high-fidelity UI, design systems, and interactive prototypes in Figma for every engagement.',
          'Collaborated closely with developers and stakeholders to deliver production-ready interfaces on schedule.',
        ],
      },
      {
        role: 'Graphic Designer / Web-UI Designer',
        company: 'Laser Technologies',
        years: '2024 — 2025',
        points: [
          'Designed the company website in-house and produced banners, icons, and graphics across web and social platforms.',
          'Managed brand consistency across social media, web, and print collateral.',
        ],
      },
      {
        role: 'UI Designer',
        company: 'Freelance',
        years: '2026',
        points: ['Delivered independent freelance UI design for Brikby (brikby.com), managing client scope and delivery solo.'],
      },
    ],
    links: [
      { label: 'LinkedIn', href: 'https://www.linkedin.com/in/sneha-thakare-90a53330b/' },
      { label: 'Instagram', href: 'https://www.instagram.com/uixplore_sneha/' },
      { label: 'Website', href: 'https://sneha-ui-ux-designer.framer.website/' },
    ],
    projects: [
      { name: 'Brikby AI', kind: 'UI/UX Design', href: `${SNEHA_WORK}/brikby-ai`, image: shot('brikby', 588, 1000) },
      { name: 'Fashion E-commerce UI', kind: 'UI Design, Visual Design', href: `${SNEHA_WORK}/fashion-e-commerce-ui`, image: shot('fashion', 711, 1000) },
      { name: 'Totality', kind: 'UI/UX Design, Web Design', href: `${SNEHA_WORK}/totality-solutions`, image: shot('totality', 711, 1000) },
      { name: 'Geo Link', kind: 'UI Design, E-commerce Design', href: `${SNEHA_WORK}/geo-link`, image: shot('geolink', 527, 1000) },
      { name: 'Rolta Electricals', kind: 'UI/UX Design, Product Discovery', href: `${SNEHA_WORK}/rolta-electricals`, image: shot('rolta', 529, 1000) },
      { name: 'Ledlum', kind: 'UI/UX Design, Web Design', href: `${SNEHA_WORK}/ledlum`, image: shot('ledlum', 711, 1000) },
    ],
  },
};
