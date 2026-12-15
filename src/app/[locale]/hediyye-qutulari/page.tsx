import type { Metadata } from 'next';
import { BoxesPage, boxesMetadata, type BoxesRouteProps } from '@/lib/storefront/boxes-page';

export const generateMetadata = (props: BoxesRouteProps): Promise<Metadata> => boxesMetadata(props);

export default function Page(props: BoxesRouteProps) {
  return <BoxesPage {...props} />;
}
