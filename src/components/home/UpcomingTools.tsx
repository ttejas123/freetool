'use client';

import { useState } from 'react';
import { Sparkles, Bell, Vote, Loader2, CheckCircle2, Plus } from 'lucide-react';
import { useInView } from '@/hooks/useInView';

const upcomingTools = [
  {
    id: 'crypto-portfolio',
    name: 'Wealth Tracker',
    description: 'Track your assets across multiple chains with zero data collection.',
    progress: 40,
    category: 'Finance'
  },
  {
    id: 'student-planner',
    name: 'Academic OS',
    description: 'The ultimate space for students to manage courses, notes, and deadlines.',
    progress: 10,
    category: 'Student'
  }
];

export const UpcomingTools = () => {
  const [loading, setLoading] = useState<string | null>(null);
  const [notified, setNotified] = useState<string[]>([]);
  const [email, setEmail] = useState('');
  const [activeInput, setActiveInput] = useState<string | null>(null);
  const sectionRef = useInView();

  const handleNotify = async (toolId: string) => {
    if (!email) {
      setActiveInput(toolId);
      return;
    }

    setLoading(toolId);
    try {
      const { supabase } = await import('@/lib/supabase');
      const { error } = await supabase
        .from('tool_notifications')
        .insert([{ tool_id: toolId, email }]);

      if (error && error.code !== '23505') throw error;

      setNotified(prev => [...prev, toolId]);
      setEmail('');
      setActiveInput(null);
    } catch (err) {
      console.error('Notification error:', err);
      alert('Failed to register. Please try again.');
    } finally {
      setLoading(null);
    }
  };

  return (
    <section id="upcoming" className="container mx-auto px-6 mb-32">
      <div className="flex items-end justify-between mb-8 gap-4">
        <div className="max-w-xl">
          <h2 className="text-4xl md:text-5xl font-medium tracking-[-0.04em] leading-[0.95] text-gray-900 dark:text-white mb-3">Upcoming tools.</h2>
          <p className="text-sm text-gray-500 dark:text-gray-400">What we&rsquo;re building next. Get notified when it ships.</p>
        </div>
        <a
          href="/contact"
          className="group shrink-0 inline-flex items-center gap-2 text-xs text-gray-900 dark:text-white pb-1 border-b border-gray-900/40 dark:border-white/40 hover:border-gray-900 dark:hover:border-white transition-colors"
        >
          Request a tool <Plus className="w-3.5 h-3.5 transition-transform group-hover:rotate-90" />
        </a>
      </div>

      <div
        ref={sectionRef as React.RefObject<HTMLDivElement>}
        className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 on-scroll"
      >
        {upcomingTools.map((tool, i) => (
          <div
            key={tool.id}
            className={`group relative p-6 md:p-7 rounded-[18px] text-ft-ink overflow-hidden anim-fade-up h-full flex flex-col ${i % 2 ? 'bg-ft-sky' : 'bg-ft-lavender'}`}
            style={{ animationDelay: `${i * 0.1}s` }}
          >

            <div className="relative z-10 flex-1 flex flex-col">
              <div className="flex items-center justify-between mb-6">
                <div className="text-[11px] font-medium uppercase tracking-[0.08em] text-ft-ink/80">
                  {tool.category}
                </div>
                <div className="text-xs font-medium text-ft-ink/70">
                  {tool.progress}% Ready
                </div>
              </div>

              <h3 className="text-2xl font-medium tracking-[-0.03em] mb-2">
                {tool.name}
              </h3>
              <p className="text-[15px] text-ft-ink/70 mb-8 leading-relaxed">
                {tool.description}
              </p>

              <div className="mt-auto">
                <div className="w-full h-1 bg-white/70 rounded-full mb-6 overflow-hidden">
                  <div
                    className="h-full bg-ft-ink rounded-full transition-all duration-1000 ease-out"
                    style={{ width: `${tool.progress}%` }}
                  />
                </div>

                <div className="flex flex-col gap-3">
                  {activeInput === tool.id ? (
                    <div className="flex items-center gap-2 p-1 bg-white border border-ft-ink/10 rounded-full anim-fade-up">
                      <label htmlFor={`email-${tool.id}`} className="sr-only">Email address for notification</label>
                      <input
                        id={`email-${tool.id}`}
                        type="email"
                        placeholder="your@email.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        autoFocus
                        className="flex-1 bg-transparent border-none outline-none px-3 text-sm text-ft-ink"
                      />
                      <button
                        onClick={() => handleNotify(tool.id)}
                        disabled={loading === tool.id}
                        className="px-4 py-2 bg-ft-ink text-white rounded-full text-xs font-medium hover:opacity-90 transition-colors disabled:opacity-50"
                      >
                        {loading === tool.id ? <Loader2 className="w-3 h-3 animate-spin" /> : 'Join'}
                      </button>
                    </div>
                  ) : notified.includes(tool.id) ? (
                    <div className="flex items-center justify-center gap-2 py-3 bg-white/70 text-ft-ink rounded-full text-sm font-medium anim-fade-scale">
                      <CheckCircle2 className="w-4 h-4" />
                      We'll notify you!
                    </div>
                  ) : (
                    <div className="flex items-center gap-3">
                      <button
                        onClick={() => handleNotify(tool.id)}
                        className="flex-1 py-3 px-4 bg-ft-ink text-white rounded-full text-sm font-medium flex items-center justify-center gap-2 hover:opacity-90 transition-opacity"
                      >
                        <Bell className="w-4 h-4" />
                        Notify Me
                      </button>
                      <button
                        className="w-11 h-11 flex items-center justify-center rounded-full bg-white/70 text-ft-ink/70 hover:text-ft-ink hover:bg-white transition-all"
                        aria-label="Vote for this tool idea"
                      >
                        <Vote className="w-5 h-5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        ))}

        <div className="p-6 md:p-7 rounded-[18px] border border-gray-200 dark:border-white/10 bg-white dark:bg-[#0A0A0A] flex flex-col items-center justify-center text-center group transition-colors anim-fade-up anim-delay-3 h-full">
          <div className="w-12 h-12 rounded-xl bg-ft-yellow text-ft-ink flex items-center justify-center mb-6 group-hover:scale-110 transition-transform">
            <Sparkles className="w-6 h-6" />
          </div>
          <h3 className="text-2xl font-medium tracking-[-0.03em] text-gray-900 dark:text-white mb-2">Have an idea?</h3>
          <p className="text-sm text-gray-500 dark:text-gray-400 mb-8 max-w-[200px]">We build what our community requests. Suggest a tool now.</p>
          <a href="/contact" className="px-5 py-3 bg-ft-ink dark:bg-white text-white dark:text-ft-ink rounded-full text-sm font-medium hover:opacity-90 transition-opacity">
            Submit a request
          </a>
        </div>
      </div>
    </section>
  );
};
