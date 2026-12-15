import { Prisma } from '@prisma/client';
import prisma from './prisma';

/**
 * `tx` اختياري: السجل يتكتب جوّه نفس المعاملة اللي عدّلت البيانات، فما يبقاش
 * فيه تغيير بلا أثر لو الكتابة وقعت بعد المعاملة.
 */
export async function audit(params: {
  tx?: Prisma.TransactionClient;
  userId: string;
  action: string;
  entity: string;
  entityId: string;
  oldValue?: unknown;
  newValue?: unknown;
}): Promise<void> {
  const client = params.tx ?? prisma;
  await client.auditLog.create({
    data: {
      userId: params.userId,
      action: params.action,
      entity: params.entity,
      entityId: params.entityId,
      oldValue: params.oldValue === undefined ? null : JSON.stringify(params.oldValue),
      newValue: params.newValue === undefined ? null : JSON.stringify(params.newValue),
    },
  });
}
