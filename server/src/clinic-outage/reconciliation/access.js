import { applicationConflict } from "../application/context.js";
export async function reviewAccess(tx, actor, scope, now, recent = false) {
  const user = await tx.user.findUnique({ where: { id: actor.userId }, include: { role: { include: { permissions: { include: { permission: true } } } },
    doctor: true, doctorSecretary: true, opdStaff: true, mfaFactor: true } });
  const session = await tx.userMfaSession.findUnique({ where: { userId_clerkSessionId: { userId: actor.userId, clerkSessionId: actor.clerkSessionId } } });
  const role = user?.role.code, permission = role === "OPD_STAFF" ? "OPD_OPERATIONS_ACCESS" : "DOCTOR_MODULE_ACCESS";
  const assigned = role === "DOCTOR" ? user.doctor?.id === scope.doctorId : role === "DOCTOR_SECRETARY"
    ? user.doctorSecretary?.isActive && user.doctorSecretary.assignedDoctorId === scope.doctorId : role === "OPD_STAFF" && user.opdStaff?.isActive;
  if (!user || user.status !== "ACTIVE" || user.deletedAt || !user.role.isActive || !assigned || !user.role.permissions.some(p => p.permission.code === permission) ||
    !user.mfaFactor?.confirmedAt || !session || session.revokedAt || session.factorVersion !== user.mfaFactor.version || +session.expiresAt <= now() ||
    recent && (!session.stepUpAt || +session.stepUpAt > now() || now() - +session.stepUpAt >= 600000)) throw applicationConflict("Current assigned personnel access and verification are required.", 403);
  return role;
}
export const canReview = (role, item) => role === "DOCTOR_SECRETARY" ? item.operation.kind !== "LOCAL_REGISTRATION_DRAFT_SAVED"
  : role === "DOCTOR" ? item.operation.kind === "LOCAL_DIAGNOSIS_SAVED"
    : item.operation.kind === "LOCAL_REGISTRATION_DRAFT_SAVED" || ["ARRIVE", "WALK_IN"].includes(item.operation.payload.command.action);
