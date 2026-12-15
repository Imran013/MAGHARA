import type { Metadata } from 'next';
import { BoxPage, boxMetadata, type BoxRouteProps } from '@/lib/storefront/boxes-page';

export const generateMetadata = (props: BoxRouteProps): Promise<Metadata> =>
  boxMetadata(props, 'az');

export default function Page(props: BoxRouteProps) {
  return <BoxPage {...props} folder="az" />;
}
