import { Globe, ShoppingCart, Smartphone, PenTool, Wrench, Bot, Server, Rocket, LifeBuoy, type LucideIcon } from 'lucide-react';
import type { ServiceGlyphId } from '@/components/home/ServiceGlyph';

/** FreeTool studio services: shown in the hero slider and the "Services." section. */
export type Service = {
  id: string;
  title: string;
  /** One short line for compact cards (hero slider). */
  blurb: string;
  icon: LucideIcon;
  /** Pixel icon id from service-icons.json (the studio's own 16×16 set). */
  glyph: ServiceGlyphId;
  items: string[];
};

export const SERVICES: Service[] = [
  {
    id: 'web',
    blurb: 'Websites, web apps & dashboards.',
    title: 'Web development',
    icon: Globe,
    glyph: 'websites',
    items: [
      'Business websites',
      'Portfolio websites',
      'Landing pages',
      'Admin panels & dashboards',
      'Web apps (SaaS)',
      'CMS websites (WordPress, headless CMS)',
      'Progressive Web Apps (PWA)',
      'Website redesign',
      'Website migration',
    ],
  },
  {
    id: 'ecommerce',
    blurb: 'Shopify, WooCommerce & custom stores.',
    title: 'E-commerce',
    icon: ShoppingCart,
    glyph: 'e-commerce',
    items: [
      'Shopify store development',
      'Shopify theme customization',
      'Shopify app development',
      'Shopify store setup & migration',
      'WooCommerce stores',
      'Custom e-commerce websites',
      'Payment gateway integration (Razorpay, Stripe)',
    ],
  },
  {
    id: 'mobile',
    blurb: 'Android, iOS & cross-platform apps.',
    title: 'Mobile development',
    icon: Smartphone,
    glyph: 'mobile-apps',
    items: [
      'Android apps',
      'iOS apps',
      'Cross-platform apps (React Native, Flutter)',
      'App MVPs for startups',
      'App redesign & upgrades',
      'Play Store & App Store publishing',
    ],
  },
  {
    id: 'design',
    blurb: 'UI/UX, brand identity & prototypes.',
    title: 'Design',
    icon: PenTool,
    glyph: 'ui-ux-design',
    items: [
      'UI/UX design',
      'Website & app design',
      'Wireframes & prototypes',
      'Design systems',
      'Logo & brand identity',
      'Social media creatives',
      'Pitch deck design',
    ],
  },
  {
    id: 'custom-software',
    blurb: 'Internal tools, CRMs & bots.',
    title: 'Custom software',
    icon: Wrench,
    glyph: 'custom-tools',
    items: [
      'Custom online tools & calculators',
      'Admin panels for apps & websites',
      'Internal company tools',
      'CRM / ERP systems',
      'Booking & appointment systems',
      'Inventory / billing software',
      'Chrome extensions',
      'WhatsApp / Telegram bots',
    ],
  },
  {
    id: 'ai',
    blurb: 'Chatbots, AI tools & automation.',
    title: 'AI & automation',
    icon: Bot,
    glyph: 'ai-chatbots',
    items: [
      'AI chatbots for websites',
      'AI integrations (ChatGPT, Claude APIs)',
      'AI-powered tools & SaaS',
      'Workflow automation (n8n, Zapier)',
    ],
  },
  {
    id: 'backend',
    blurb: 'APIs, databases & cloud hosting.',
    title: 'Backend & cloud',
    icon: Server,
    glyph: 'admin-panels',
    items: ['API development & integration', 'Database design', 'Cloud hosting & deployment', 'Domain, email & SSL setup'],
  },
  {
    id: 'growth',
    blurb: 'SEO, speed & analytics.',
    title: 'Growth',
    icon: Rocket,
    glyph: 'seo-speed',
    items: ['SEO & technical SEO', 'Website speed optimisation', 'Google Business Profile setup', 'Analytics & tracking'],
  },
  {
    id: 'support',
    blurb: 'Maintenance, fixes & audits.',
    title: 'Support',
    icon: LifeBuoy,
    glyph: 'maintenance',
    items: [
      'Website maintenance plans',
      'Bug fixing',
      'Security audits',
      'Code review & consulting',
      'Dedicated developer for hire',
    ],
  },
];
