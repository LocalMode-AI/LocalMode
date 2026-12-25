/**
 * @file layout.tsx
 * @description Layout for the public /hw coursework section, wrapped in the
 * shared site nav like /blocks and /bench.
 */
import { HomeLayout } from 'fumadocs-ui/layouts/home';
import type { ReactNode } from 'react';
import { baseOptions } from '@/lib/layout.shared';

export default async function CourseworkLayout({ children }: { children: ReactNode }) {
  return <HomeLayout {...(await baseOptions())}>{children}</HomeLayout>;
}
