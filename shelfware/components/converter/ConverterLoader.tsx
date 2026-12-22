'use client';

import dynamic from 'next/dynamic';

/**
 * The converter reads saved work from the browser before it first draws, so it runs in the browser only.
 */
const ConverterApp = dynamic(() => import('./ConverterApp'), { ssr: false });

export function ConverterLoader() {
  return <ConverterApp />;
}
