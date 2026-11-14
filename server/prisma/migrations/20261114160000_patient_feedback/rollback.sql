-- Export feedback and invitation state before this destructive rollback.
-- Consultation, patient, account, payment, and audit records are preserved.
DROP TABLE "PatientFeedback";
DROP TABLE "PatientFeedbackPrompt";
DROP TABLE "PatientFeedbackPolicy";
DROP TYPE "PatientFeedbackStatus";
DELETE FROM "RolePermission" WHERE "permissionId" IN (SELECT id FROM "Permission" WHERE code = 'MANAGE_PATIENT_FEEDBACK');
DELETE FROM "Permission" WHERE code = 'MANAGE_PATIENT_FEEDBACK';
