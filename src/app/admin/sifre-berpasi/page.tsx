import type { Metadata } from 'next';
import { PasswordReset } from '@/components/admin/PasswordReset';

// The reset token sits in the URL fragment: no Referer may carry it onward.
export const metadata: Metadata = {
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default function AdminPasswordResetPage() {
  return (
    <main id="main">
      <PasswordReset />
    </main>
  );
}
