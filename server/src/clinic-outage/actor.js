export async function preparationActor(tx, userId, doctorId, clerkSessionId, clock) {
  const user = await tx.user.findUnique({ where: { id: userId }, select: {
    id: true, status: true, deletedAt: true, firebaseUid: true,
    role: { select: { code: true, isActive: true, permissions: { select: { permission: { select: { code: true } } } } } },
    doctor: { select: { id: true } }, doctorSecretary: { select: { isActive: true, assignedDoctorId: true } },
    opdStaff: { select: { isActive: true } }, mfaFactor: { select: { confirmedAt: true, version: true } },
  } });
  const role = user?.role.code, permission = role === "OPD_STAFF" ? "OPD_OPERATIONS_ACCESS" : "DOCTOR_MODULE_ACCESS";
  const assigned = role === "DOCTOR" ? user.doctor?.id === doctorId : role === "DOCTOR_SECRETARY"
    ? user.doctorSecretary?.isActive && user.doctorSecretary.assignedDoctorId === doctorId : role === "OPD_STAFF" && user.opdStaff?.isActive;
  if (!user || user.status !== "ACTIVE" || user.deletedAt || !user.role.isActive || !assigned ||
      !user.role.permissions.some(row => row.permission.code === permission) || !user.mfaFactor?.confirmedAt) {
    throw new Error("Active personnel, existing permission and assigned doctor are required.");
  }
  const doctor = await tx.doctor.findUnique({ where: { id: doctorId }, select: {
    user: { select: { status: true, deletedAt: true, role: { select: { code: true, isActive: true } } } },
  } });
  const assurance = await tx.userMfaSession.findUnique({ where: { userId_clerkSessionId: { userId, clerkSessionId } } });
  const now = clock();
  if (!doctor || doctor.user.status !== "ACTIVE" || doctor.user.deletedAt || doctor.user.role.code !== "DOCTOR" || !doctor.user.role.isActive ||
      !assurance || assurance.revokedAt || assurance.factorVersion !== user.mfaFactor.version || assurance.expiresAt <= new Date(now) ||
      !assurance.stepUpAt || +assurance.stepUpAt > now || now - +assurance.stepUpAt >= 600000) {
    throw new Error("Active doctor and current application MFA are required.");
  }
  return { userId, roleCode: role, permission, clerkUserId: user.firebaseUid?.replace(/^supabase:/, "") };
}
