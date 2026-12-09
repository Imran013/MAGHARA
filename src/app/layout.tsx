import type { ReactNode } from 'react';

/** Pass-through root: `<html>` is rendered by the [locale] layout and the admin layout (RootDocument). */
export default function RootLayout({ children }: { children: ReactNode }) {
  return children;
}
