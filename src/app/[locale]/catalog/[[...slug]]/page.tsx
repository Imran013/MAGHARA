import type { Metadata } from 'next';
import { ListingPage, listingMetadata, type ListingRouteProps } from '@/lib/storefront/page';

export const generateMetadata = (props: ListingRouteProps): Promise<Metadata> =>
  listingMetadata(props, 'en');

export default function Page(props: ListingRouteProps) {
  return <ListingPage {...props} folder="en" />;
}
