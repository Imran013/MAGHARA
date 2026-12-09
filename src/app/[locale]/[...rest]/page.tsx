import { notFound } from 'next/navigation';

/** No storefront page exists below the locale yet: every unmatched path is a real 404. */
export default function UnmatchedPage() {
  notFound();
}
