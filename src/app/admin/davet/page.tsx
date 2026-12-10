import type { Metadata } from 'next';
import { StaffInvite } from '@/components/admin/StaffInvite';

// The invite token sits in the URL fragment: no Referer may carry it onward.
export const metadata: Metadata = {
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default function AdminInvitePage() {
  return (
    <main id="main">
      <StaffInvite />
    </main>
  );
}
