'use client';

import { useEffect } from 'react';

/** /tools → the full tool listing on the home page. */
export default function ToolsPage() {
  useEffect(() => {
    window.location.replace('/#browse');
  }, []);

  return (
    <div className="flex-1 flex items-center justify-center py-32">
      <a href="/#browse" className="text-sm text-gray-500 underline underline-offset-4">
        Browse all tools
      </a>
    </div>
  );
}
