import 'server-only';
import { eq } from 'drizzle-orm';
import { orders, shipments } from '@/db/schema';
import type {
  DeliveryProgressStatus,
  OrderStatus,
  ShipmentTransitionBody,
  ShipmentTransitionResult,
} from '@/contracts/orders';
import { writeAudit, type AuditRequestMeta } from '../audit';
import type { Db } from '../context';
import { AppError } from '../shared';
import { recordStatusEvent, transitionOrder } from './events';
import { assertDeliveryTransition } from './state-machine';

const STAMPS: Partial<Record<DeliveryProgressStatus, string>> = {
  preparing: 'preparingAt',
  out_for_delivery: 'outForDeliveryAt',
  ready_for_pickup: 'readyAt',
  delivered: 'deliveredAt',
};

/**
 * Staff delivery step (`delivery.write`): moves the shipment, keeps the order status in step
 * (first step → `processing`, delivered → `completed`) and audits, all in one transaction. An
 * age-restricted order is delivered only with the ID check confirmed (ADR-022 §4).
 */
export async function transitionShipment(
  db: Db,
  input: {
    orderId: string;
    body: ShipmentTransitionBody;
    staffId: string;
    now: Date;
    request: AuditRequestMeta;
  },
): Promise<ShipmentTransitionResult> {
  const { orderId, body, staffId, now } = input;
  const actor = { type: 'staff', id: staffId } as const;
  return db.transaction(async (tx) => {
    const [order] = await tx.select().from(orders).where(eq(orders.id, orderId)).for('update');
    const [shipment] = await tx.select().from(shipments).where(eq(shipments.orderId, orderId));
    if (!order || !shipment) throw new AppError('not-found', 'Not found.');
    const from = shipment.status as DeliveryProgressStatus;
    let status = order.status as OrderStatus;
    assertDeliveryTransition(from, body.to, {
      type: shipment.type as 'courier' | 'pickup',
      status,
    });
    const ageCheck = body.to === 'delivered' && order.requiresAgeCheck;
    if (ageCheck && body.ageCheckConfirmed !== true) {
      throw new AppError('validation', 'The ID check must be confirmed.', [
        {
          pointer: '/body/ageCheckConfirmed',
          code: 'required',
          message: '18+ yoxlaması vacibdir.',
        },
      ]);
    }

    const stamp = STAMPS[body.to];
    await tx
      .update(shipments)
      .set({
        status: body.to,
        updatedAt: now,
        ...(stamp ? { [stamp]: now } : {}),
        ...(ageCheck ? { ageCheckedAt: now, ageCheckedByStaffId: staffId } : {}),
      })
      .where(eq(shipments.id, shipment.id));
    await tx
      .update(orders)
      .set({ deliveryStatus: body.to, updatedAt: now })
      .where(eq(orders.id, orderId));
    await recordStatusEvent(tx, { orderId, kind: 'delivery', from, to: body.to, actor, at: now });
    if (status === 'confirmed') {
      await transitionOrder(tx, { id: orderId, status }, 'processing', actor, now);
      status = 'processing';
    }
    if (body.to === 'delivered') {
      await transitionOrder(tx, { id: orderId, status }, 'completed', actor, now);
      status = 'completed';
    }
    await writeAudit(tx, {
      actor,
      permission: 'delivery.write',
      action: 'order.shipment.transition',
      entityType: 'order',
      entityId: orderId,
      before: { deliveryStatus: from, status: order.status },
      after: { deliveryStatus: body.to, status, ageCheckConfirmed: ageCheck },
      request: input.request,
    });
    return { orderId, status, deliveryStatus: body.to };
  });
}
