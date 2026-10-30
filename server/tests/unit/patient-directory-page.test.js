import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import {
  decodePatientDirectoryCursor,
  encodePatientDirectoryCursor,
  findPatientDirectoryPage,
} from "../../src/services/patientDirectoryPage.js";
import { doctorPatientQuerySchema } from "../../src/common/validators/doctorModuleSchemas.js";
import { patientSearchSchema } from "../../src/common/validators/staffSchemas.js";

test("patient paging validates the optional API parameters", () => {
  assert.equal(doctorPatientQuerySchema.parse({ pageSize: "10" }).pageSize, 10);
  assert.equal(patientSearchSchema.parse({ pageSize: "10" }).pageSize, 10);
  assert.throws(() => doctorPatientQuerySchema.parse({ pageSize: "51" }));
  assert.throws(() => patientSearchSchema.parse({ cursor: "token" }));
});

test("patient page cursor rejects malformed and unsupported tokens", () => {
  const id = randomUUID();
  assert.equal(decodePatientDirectoryCursor(encodePatientDirectoryCursor({ id })), id);
  for (const token of ["not-base64", Buffer.from('{"version":2,"id":"x"}').toString("base64url"), Buffer.from(JSON.stringify({ version: 1, id })).toString("base64url")]) {
    assert.throws(() => decodePatientDirectoryCursor(token), (error) => error.statusCode === 400);
  }
});

test("patient paging returns only ten rows and a cursor for the tenth", async () => {
  const found = Array.from({ length: 11 }, (_, index) => ({
    id: randomUUID(),
    firstName: `First${index}`,
    lastName: "Same",
  }));
  let capturedQuery;
  const database = {
    patient: {
      findMany: async (query) => {
        capturedQuery = query;
        return found;
      },
    },
  };
  const result = await findPatientDirectoryPage(database, {
    where: { appointments: { some: { doctorId: "doctor-1" } } },
    include: { user: true },
    pageSize: 10,
  });

  assert.equal(result.patients.length, 10);
  assert.equal(decodePatientDirectoryCursor(result.nextCursor), found[9].id);
  assert.equal(capturedQuery.take, 11);
  assert.deepEqual(capturedQuery.orderBy, [
    { createdAt: "desc" },
    { id: "desc" },
  ]);
  assert.deepEqual(capturedQuery.where, { appointments: { some: { doctorId: "doctor-1" } } });
});

test("patient paging rejects a cursor outside the current directory scope", async () => {
  const cursor = encodePatientDirectoryCursor({ id: randomUUID() });
  const database = {
    patient: {
      findFirst: async () => null,
      findMany: async () => { throw new Error("must not query after invalid cursor"); },
    },
  };
  await assert.rejects(
    findPatientDirectoryPage(database, { where: { id: "allowed" }, pageSize: 10, cursor }),
    (error) => error.statusCode === 400,
  );
});
