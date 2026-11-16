// Current security decisions are preserved separately from the selected clinical snapshot.
// This is only called while hospital activity is paused, after the encrypted safety dump.
export async function captureHospitalSecurityState(client) {
  const tables = ["User", "Role", "Permission", "RolePermission", "UserMfaFactor",
    "UserMfaAttempt", "PasswordLoginAttempt", "PatientRecordAccess", "DoctorSecretaryProfile"];
  const data = {};
  for (const table of tables) data[table] = (await client.query('SELECT * FROM public."' + table + '"')).rows;
  return data;
}

async function insertRow(client, table, row) {
  const columns = Object.keys(row);
  await client.query('INSERT INTO public."' + table + '" (' + columns.map(column => '"' + column + '"').join(",") +
    ') VALUES (' + columns.map((_, index) => "$" + (index + 1)).join(",") + ')', columns.map(column => row[column]));
}

export async function preserveHospitalSecurityState(client, current) {
  const users = (await client.query('SELECT id, email FROM public."User"')).rows;
  const userIds = new Set(users.map(row => row.id));
  const sourceUsers = new Map(current.User.map(row => [row.id, row]));
  const roles = new Map((await client.query('SELECT id, code FROM public."Role"')).rows.map(row => [row.code, row.id]));
  const sourceRoles = new Map(current.Role.map(row => [row.id, row.code]));
  const permissions = new Map((await client.query('SELECT id, code FROM public."Permission"')).rows.map(row => [row.code, row.id]));
  const summary = { accountsPreserved: 0, accountsDisabled: 0, authenticatorFactorsPreserved: 0,
    recordLinksRequiringVerification: 0, secretariesDisabled: 0 };
  for (const role of current.Role) {
    if (!roles.has(role.code)) throw new Error("A current security role is missing from the recovered schema.");
    await client.query('UPDATE public."Role" SET "isActive" = $1 WHERE code = $2::"RoleCode"', [role.isActive, role.code]);
  }
  for (const permission of current.Permission) {
    if (!permissions.has(permission.code)) {
      await insertRow(client, "Permission", permission);
      permissions.set(permission.code, permission.id);
    }
  }
  // Detach old identities before applying current links. Temporary addresses never leave staging.
  for (const user of users) {
    if (sourceUsers.has(user.id)) {
      await client.query('UPDATE public."User" SET email = $1, "firebaseUid" = NULL WHERE id = $2',
        ["restore-" + user.id + "@eopd.invalid", user.id]);
    } else {
      await client.query('UPDATE public."User" SET status = \'INACTIVE\', "firebaseUid" = NULL WHERE id = $1', [user.id]);
      summary.accountsDisabled++;
    }
  }
  const fields = ["email", "firebaseUid", "passwordHash", "status", "deletedAt", "roleId",
    "personnelPasswordSetupRequired", "personnelPasswordSetupClaimedAt"];
  for (const row of current.User.filter(user => userIds.has(user.id))) {
    const roleId = roles.get(sourceRoles.get(row.roleId));
    if (!roleId) throw new Error("A current account role could not be recovered safely.");
    await client.query('UPDATE public."User" SET ' + fields.map((field, index) =>
      '"' + field + '" = $' + (index + 2)).join(",") + ' WHERE id = $1',
    [row.id, ...fields.map(field => field === "roleId" ? roleId : row[field])]);
    summary.accountsPreserved++;
  }
  await client.query('DELETE FROM public."RolePermission"');
  for (const grant of current.RolePermission) {
    const sourcePermission = current.Permission.find(row => row.id === grant.permissionId);
    await insertRow(client, "RolePermission", {
      roleId: roles.get(sourceRoles.get(grant.roleId)), permissionId: permissions.get(sourcePermission.code),
      grantedById: userIds.has(grant.grantedById) ? grant.grantedById : null, grantedAt: grant.grantedAt,
    });
  }
  for (const table of ["UserMfaFactor", "UserMfaAttempt", "PasswordLoginAttempt"]) {
    await client.query('DELETE FROM public."' + table + '"');
    for (const row of current[table]) {
      if (table !== "PasswordLoginAttempt" && !userIds.has(row.userId)) continue;
      await insertRow(client, table, row);
      if (table === "UserMfaFactor") summary.authenticatorFactorsPreserved++;
    }
  }
  const patients = new Set((await client.query('SELECT id FROM public."PatientProfile"')).rows.map(row => row.id));
  await client.query('DELETE FROM public."PatientRecordAccess"');
  for (const link of current.PatientRecordAccess) {
    if (!patients.has(link.patientId) || !userIds.has(link.userId) || !userIds.has(link.verifiedById)) {
      summary.recordLinksRequiringVerification++; continue;
    }
    await insertRow(client, "PatientRecordAccess", link);
  }
  const doctors = new Set((await client.query('SELECT id FROM public."DoctorProfile"')).rows.map(row => row.id));
  const secretaries = (await client.query('SELECT id, "userId" FROM public."DoctorSecretaryProfile"')).rows;
  for (const row of secretaries) {
    const source = current.DoctorSecretaryProfile.find(item => item.userId === row.userId);
    if (!source || !doctors.has(source.assignedDoctorId)) {
      await client.query('UPDATE public."DoctorSecretaryProfile" SET "isActive" = false WHERE id = $1', [row.id]);
      summary.secretariesDisabled++;
    } else {
      await client.query('UPDATE public."DoctorSecretaryProfile" SET "assignedDoctorId" = $1, "isActive" = $2 WHERE id = $3',
        [source.assignedDoctorId, source.isActive, row.id]);
    }
  }
  // Restoring old one-time credentials must not make them redeemable again.
  await client.query('UPDATE public."PasswordResetToken" SET "usedAt" = now() WHERE "usedAt" IS NULL');
  await client.query('UPDATE public."PatientInvitation" SET "revokedAt" = now() WHERE "revokedAt" IS NULL AND "consumedAt" IS NULL');
  await client.query('UPDATE public."PatientAccountPairing" SET "cancelledAt" = now() WHERE "cancelledAt" IS NULL AND "consumedAt" IS NULL');
  return summary;
}
