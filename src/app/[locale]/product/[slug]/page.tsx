import type { Metadata } from 'next';
import {
  ProductPage,
  productMetadata,
  type ProductRouteProps,
} from '@/lib/storefront/product-page';

export const generateMetadata = (props: ProductRouteProps): Promise<Metadata> =>
  productMetadata(props, 'en');

export default function Page(props: ProductRouteProps) {
  return <ProductPage {...props} folder="en" />;
}
