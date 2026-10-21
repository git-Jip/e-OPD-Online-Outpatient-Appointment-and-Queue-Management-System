const profileTables = [
  "PatientProfile", "DoctorProfile", "DoctorSecretaryProfile", "StaffProfile", "Administrator",
];

const clinicalAuditTypes = new Set([
  "USER", "PATIENT", "DOCTOR", "APPOINTMENT", "QUEUE", "QUEUE_SESSION",
  "PRIORITY_REQUEST", "PAYMENT", "MEDICAL_REQUEST", "SERVICE_PRICE_RULE",
  "DOCTOR_PRICE_RULE", "PATIENT_RECORD_CLAIM", "OFFLINE_GRANT",
  "OFFLINE_ACCESS_GRANT", "OFFLINE_VAULT", "OFFLINE_DEVICE", "OFFLINE_ACTION",
]);

const idColumns = {
  OfflineApplicationWork: ["rootReceiptId", "receiptId"],
  OfflineConsultationHistory: ["receiptId"],
  OfflinePatientRegistrationDraft: ["receiptId"],
  OfflineDiagnosisDraft: ["receiptId"],
  OfflineBillDraft: ["receiptId"],
  OfflineCashCapture: ["receiptId"],
  OfflineGrantActivation: ["grantId"],
  PaymentDiscount: ["paymentId", "discountRuleId"],
};

export function recordKey(table, row) {
  return (idColumns[table] ?? ["id"]).map((column) => String(row[column])).join("|");
}

function matches(row, key, selected) {
  return row[key] != null && selected.has(String(row[key]));
}

export function selectNonDemoRecords(rowsByTable, foreignKeys) {
  const selected = new Map();
  const rows = (table) => rowsByTable.get(table) ?? [];
  const keys = (table) => selected.get(table) ?? new Set();
  const has = (table, row) => keys(table).has(recordKey(table, row));
  let changed = false;

  function add(table, row) {
    if (!row) return;
    if (!selected.has(table)) selected.set(table, new Set());
    const set = selected.get(table);
    const key = recordKey(table, row);
    if (set.has(key)) return;
    set.add(key);
    changed = true;
  }

  for (const user of rows("User")) if (!user.isDemo) add("User", user);
  for (const table of profileTables) {
    for (const row of rows(table)) if (matches(row, "userId", keys("User"))) add(table, row);
  }

  const patientIds = keys("PatientProfile");
  const doctorIds = keys("DoctorProfile");
  for (const table of ["Appointment", "QueueEntry", "PriorityRequest", "MedicalRequest"]) {
    for (const row of rows(table)) if (matches(row, "patientId", patientIds)) add(table, row);
  }
  for (const table of ["DoctorSchedule", "ScheduleException", "QueueSession", "DoctorServicePriceRule"]) {
    for (const row of rows(table)) if (matches(row, "doctorId", doctorIds)) add(table, row);
  }
  for (const row of rows("ServicePriceRule")) add("ServicePriceRule", row);
  for (const row of rows("PatientRecordClaim")) {
    if (matches(row, "targetPatientId", patientIds)) add("PatientRecordClaim", row);
  }
  for (const row of rows("ArchiveRecord")) {
    if (row.entityType === "PATIENT" && patientIds.has(row.entityId)) add("ArchiveRecord", row);
  }
  for (const row of rows("OfflineActionReceipt")) {
    if (matches(row, "ownerUserId", keys("User"))) add("OfflineActionReceipt", row);
  }

  do {
    changed = false;
    for (const row of rows("Payment")) {
      if (matches(row, "appointmentId", keys("Appointment")) ||
          matches(row, "medicalRequestId", keys("MedicalRequest"))) add("Payment", row);
    }
    for (const [table, parent, column] of [
      ["PaymentLineItem", "Payment", "paymentId"],
      ["PaymentCheckoutSession", "Payment", "paymentId"],
      ["PaymentDiscount", "Payment", "paymentId"],
      ["OfflineQueueClaim", "OfflineAccessGrant", "grantId"],
      ["OfflineGrantActivation", "OfflineAccessGrant", "grantId"],
      ["OfflineConsultationHistory", "OfflineActionReceipt", "receiptId"],
      ["OfflinePatientRegistrationDraft", "OfflineActionReceipt", "receiptId"],
      ["OfflineDiagnosisDraft", "OfflineActionReceipt", "receiptId"],
      ["OfflineBillDraft", "OfflineActionReceipt", "receiptId"],
      ["OfflineCashCapture", "OfflineActionReceipt", "receiptId"],
      ["OfflineHistoryDiagnosisNote", "OfflineConsultationHistory", "historyReceiptId"],
    ]) {
      for (const row of rows(table)) if (matches(row, column, keys(parent))) add(table, row);
    }
    for (const row of rows("OfflineApplicationWork")) {
      if (matches(row, "receiptId", keys("OfflineActionReceipt")) &&
          matches(row, "rootReceiptId", keys("OfflineActionReceipt"))) add("OfflineApplicationWork", row);
    }

    const allSelectedIds = new Set();
    for (const [table, tableKeys] of selected) {
      for (const row of rows(table)) if (tableKeys.has(recordKey(table, row)) && row.id) {
        allSelectedIds.add(String(row.id));
      }
    }
    for (const row of rows("AuditLog")) {
      if (clinicalAuditTypes.has(row.entityType) && row.entityId &&
          allSelectedIds.has(String(row.entityId))) add("AuditLog", row);
    }

    for (const [table, tableKeys] of selected) {
      for (const row of rows(table)) {
        if (!tableKeys.has(recordKey(table, row))) continue;
        for (const fk of foreignKeys.filter((value) => value.childTable === table)) {
          if (["Role", "Permission", "RolePermission"].includes(fk.parentTable)) continue;
          if (fk.childColumns.some((column) => row[column] == null)) continue;
          const parent = rows(fk.parentTable).find((candidate) =>
            fk.childColumns.every((column, index) =>
              String(row[column]) === String(candidate[fk.parentColumns[index]])));
          if (!parent) throw new Error(`Missing source parent: ${table} -> ${fk.parentTable}`);
          add(fk.parentTable, parent);
        }
      }
    }
  } while (changed);

  const result = new Map();
  for (const [table, tableKeys] of selected) {
    result.set(table, rows(table).filter((row) => tableKeys.has(recordKey(table, row))));
  }
  return result;
}

export function insertionOrder(selected, foreignKeys) {
  const tables = new Set(selected.keys());
  const remaining = new Map([...tables].map((table) => [table, new Set()]));
  for (const fk of foreignKeys) {
    if (fk.childTable !== fk.parentTable && tables.has(fk.childTable) && tables.has(fk.parentTable)) {
      remaining.get(fk.childTable).add(fk.parentTable);
    }
  }
  const order = [];
  while (remaining.size) {
    const ready = [...remaining].filter(([, parents]) => parents.size === 0)
      .map(([table]) => table).sort();
    if (!ready.length) throw new Error(`Foreign-key cycle: ${[...remaining.keys()].join(", ")}`);
    for (const table of ready) {
      order.push(table);
      remaining.delete(table);
      for (const parents of remaining.values()) parents.delete(table);
    }
  }
  return order;
}
