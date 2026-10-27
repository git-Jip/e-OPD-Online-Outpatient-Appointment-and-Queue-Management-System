import assert from "node:assert/strict";
import test from "node:test";
import {
  changeDoctorSpecialization,
  changeDoctorSubSpecialization,
  getDoctorSpecializationCatalog,
  resolveDoctorSubSpecialization,
} from "../../src/services/doctorSpecializationService.js";

function fixture(initial = {}, { failAudit = false } = {}) {
  let values = structuredClone(initial);
  const audits = [];
  let locks = 0;
  const client = (state, events) => ({
    systemConfig: {
      findUnique: async ({ where }) => Object.hasOwn(state, where.key)
        ? { key: where.key, value: structuredClone(state[where.key]) } : null,
      upsert: async ({ where, create, update }) => {
        state[where.key] = structuredClone(Object.hasOwn(state, where.key) ? update.value : create.value);
      },
    },
    auditTrail: { create: async ({ data }) => {
      if (failAudit) throw new Error("Audit write failed");
      events.push(structuredClone(data));
    } },
    $queryRaw: async () => { locks += 1; return []; },
  });
  const database = {
    ...client(values, audits),
    $transaction: async (callback) => {
      const pending = structuredClone(values);
      const events = [];
      const result = await callback(client(pending, events));
      Object.keys(values).forEach((key) => { delete values[key]; });
      Object.assign(values, pending);
      audits.push(...events);
      return result;
    },
  };
  return { database, audits, values: () => structuredClone(values), locks: () => locks };
}

const actor = { actorUserId: "catalog-admin" };
const internalMedicineDefaults = ["I.M", "GASTRO", "NEURO", "PULMO", "ENDO", "ONCO", "CARDIO"];

test("catalog adds defaults without changing the existing specialization array", async () => {
  const { database, values } = fixture();
  const result = await getDoctorSpecializationCatalog(database);
  assert.ok(result.specializations.includes("INTERNAL MEDICINE"));
  assert.deepEqual(result.subSpecializations["INTERNAL MEDICINE"], internalMedicineDefaults);
  assert.deepEqual(result.subSpecializations.ENT, []);
  result.subSpecializations["INTERNAL MEDICINE"].pop();
  assert.deepEqual((await getDoctorSpecializationCatalog(database)).subSpecializations["INTERNAL MEDICINE"], internalMedicineDefaults);
  assert.deepEqual(values(), {});
});

test("an explicitly empty child list stays empty", async () => {
  const { database } = fixture({ doctor_sub_specializations: { "INTERNAL MEDICINE": [] } });
  assert.deepEqual((await getDoctorSpecializationCatalog(database)).subSpecializations["INTERNAL MEDICINE"], []);
});

test("administrators can maintain children for any active parent with normalization and transactional audits", async () => {
  const state = fixture();
  const added = await changeDoctorSubSpecialization(actor, " ent ", "  Head   and Neck  ", "add", state.database);
  assert.deepEqual(added.subSpecializations.ENT, ["HEAD AND NECK"]);
  assert.deepEqual(added.subSpecializations["INTERNAL MEDICINE"], internalMedicineDefaults);
  assert.equal(state.audits[0].action, "DOCTOR_SUB_SPECIALIZATION_ADDED");
  assert.equal(state.audits[0].newValues.specialization, "ENT");
  await assert.rejects(changeDoctorSubSpecialization(actor, "ENT", "head and neck", "add", state.database), { statusCode: 409 });
  const removed = await changeDoctorSubSpecialization(actor, "ENT", "HEAD AND NECK", "remove", state.database);
  assert.deepEqual(removed.subSpecializations.ENT, []);
  assert.equal(state.audits[1].action, "DOCTOR_SUB_SPECIALIZATION_REMOVED");
  assert.equal(state.locks(), 3);
  await assert.rejects(changeDoctorSubSpecialization(actor, "NOT PRESENT", "NEURO", "add", state.database), { statusCode: 404 });
  await assert.rejects(changeDoctorSubSpecialization(actor, "ENT", "NOT PRESENT", "remove", state.database), { statusCode: 404 });
});

test("retiring a parent hides its children and re-adding restores the retained list", async () => {
  const { database, values } = fixture();
  await changeDoctorSubSpecialization(actor, "INTERNAL MEDICINE", "OTHER", "add", database);
  await changeDoctorSpecialization(actor, "INTERNAL MEDICINE", "remove", database);
  const retired = await getDoctorSpecializationCatalog(database);
  assert.equal(Object.hasOwn(retired.subSpecializations, "INTERNAL MEDICINE"), false);
  assert.ok(values().doctor_sub_specializations["INTERNAL MEDICINE"].includes("OTHER"));
  await changeDoctorSpecialization(actor, "INTERNAL MEDICINE", "add", database);
  assert.ok((await getDoctorSpecializationCatalog(database)).subSpecializations["INTERNAL MEDICINE"].includes("OTHER"));
});

test("a subspecialization belongs to its selected active parent", async () => {
  const state = fixture({ doctor_sub_specializations: { "INTERNAL MEDICINE": ["NEURO"], ENT: ["OTOLOGY"] } });
  assert.equal(await resolveDoctorSubSpecialization("INTERNAL MEDICINE", " neuro ", null, state.database), "NEURO");
  await assert.rejects(resolveDoctorSubSpecialization("ENT", "NEURO", null, state.database), { statusCode: 400 });
  await assert.rejects(resolveDoctorSubSpecialization("REMOVED", "NEURO", null, state.database), { statusCode: 400 });
  assert.equal(state.locks(), 3);
});

test("omitted values preserve an unchanged parent and clear on parent changes; blanks clear explicitly", async () => {
  const state = fixture();
  const current = { specialization: "INTERNAL MEDICINE", subSpecialization: "RETIRED OPTION" };
  assert.equal(await resolveDoctorSubSpecialization("INTERNAL MEDICINE", undefined, current, state.database), "RETIRED OPTION");
  assert.equal(await resolveDoctorSubSpecialization("ENT", undefined, current, state.database), null);
  assert.equal(await resolveDoctorSubSpecialization("ENT", undefined, null, state.database), null);
  for (const value of ["", "  ", null]) {
    assert.equal(await resolveDoctorSubSpecialization("INTERNAL MEDICINE", value, current, state.database), null);
  }
  assert.equal(state.locks(), 0);
});

test("historical exact selections remain valid while new retired assignments are rejected", async () => {
  const { database } = fixture({ doctor_specializations: [], doctor_sub_specializations: {} });
  const current = { specialization: "RETIRED PARENT", subSpecialization: "OLD CHILD" };
  assert.equal(await resolveDoctorSubSpecialization("RETIRED PARENT", "OLD CHILD", current, database), "OLD CHILD");
  await assert.rejects(resolveDoctorSubSpecialization("RETIRED PARENT", "old child", current, database), { statusCode: 400 });
  await assert.rejects(resolveDoctorSubSpecialization("RETIRED PARENT", "OLD CHILD", null, database), { statusCode: 400 });
});

test("failed auditing rolls back the child configuration", async () => {
  const state = fixture({}, { failAudit: true });
  await assert.rejects(changeDoctorSubSpecialization(actor, "ENT", "OTOLOGY", "add", state.database), /Audit write failed/);
  assert.deepEqual(state.values(), {});
  assert.deepEqual(state.audits, []);
});

test("malformed persisted child maps fail visibly instead of restoring defaults", async () => {
  for (const value of [null, [], "wrong", { ENT: "wrong" }, { ENT: [1] }]) {
    const { database } = fixture({ doctor_sub_specializations: value });
    await assert.rejects(getDoctorSpecializationCatalog(database), { statusCode: 503 });
  }
});
