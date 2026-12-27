'use client';

import { Suspense } from 'react';
import { Redirect } from '@/views/Redirect';

export default function RedirectPage() {
  return (
    <Suspense>
      <Redirect />
    </Suspense>
  );
}
