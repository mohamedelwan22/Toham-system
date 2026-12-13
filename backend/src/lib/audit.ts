import prisma from "./prisma";

export async function audit(params: {
  userId: string;
  action: string;
  entity: string;
  entityId: string;
  oldValue?: unknown;
  newValue?: unknown;
}): Promise<void> {
  await prisma.auditLog.create({
    data: {
      userId: params.userId,
      action: params.action,
      entity: params.entity,
      entityId: params.entityId,
      oldValue:
        params.oldValue === undefined ? null : JSON.stringify(params.oldValue),
      newValue:
        params.newValue === undefined ? null : JSON.stringify(params.newValue),
    },
  });
}
