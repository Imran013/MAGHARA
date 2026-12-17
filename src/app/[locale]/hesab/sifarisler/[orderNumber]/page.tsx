import { notFound } from 'next/navigation';
import { OrderDetailLoader } from '@/components/orders/OrderDetailLoader';
import { OrdersLayout, ordersMetadata } from '@/components/orders/OrdersLayout';
import { orderNumberParams } from '@/contracts/orders';

type Props = { params: Promise<{ locale: string; orderNumber: string }> };

async function numberOf(params: Props['params']): Promise<string> {
  const parsed = orderNumberParams.safeParse({ orderNumber: (await params).orderNumber });
  if (!parsed.success) notFound();
  return parsed.data.orderNumber;
}

export async function generateMetadata({ params }: Props) {
  return ordersMetadata(params, 'detail', await numberOf(params));
}

export default async function Page({ params }: Props) {
  const orderNumber = await numberOf(params);
  return (
    <OrdersLayout
      params={params}
      path={`/hesab/sifarisler/${orderNumber}`}
      heading="detail"
      orderNumber={orderNumber}
    >
      {() => <OrderDetailLoader orderNumber={orderNumber} />}
    </OrdersLayout>
  );
}
