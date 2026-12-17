import { LookupForm } from '@/components/orders/LookupForm';
import { OrdersLayout, ordersMetadata } from '@/components/orders/OrdersLayout';

type Props = { params: Promise<{ locale: string }> };

export const generateMetadata = ({ params }: Props) => ordersMetadata(params, 'lookup');

export default function Page({ params }: Props) {
  return (
    <OrdersLayout params={params} path="/sifaris-axtar" heading="lookup">
      {() => <LookupForm />}
    </OrdersLayout>
  );
}
