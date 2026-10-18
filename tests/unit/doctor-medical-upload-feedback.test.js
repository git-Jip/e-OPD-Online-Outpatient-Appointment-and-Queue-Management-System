import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// Execute the page's actual action handlers with controlled service responses.
// The JSX is outside this slice, so these tests need no browser or staging API.
const source = readFileSync(
  new URL("../../client/src/pages/doctor/DoctorMedicalRequestsPage.jsx", import.meta.url),
  "utf8",
);
const start = source.indexOf("export function DoctorMedicalRequestsPage() {");
const end = source.search(/\r?\n {2}return \(\r?\n {4}<section/);
assert.ok(start >= 0 && end > start, "Doctor page handlers must be present");
const handlers = source.slice(start + "export function DoctorMedicalRequestsPage() {".length, end);
const makeHandlers = new Function(
  "deps",
  `const {
    useReverifiedAction, useState, useRef, useCallback, useEffect, useRealtimeRefresh,
    useMemo, uploadDoctorMedicalRequestDocument, removeDoctorMedicalRequestDocument,
    releaseDoctorMedicalRequest, getDoctorMedicalRequests, getHospitalDateText,
    getApiError, getSensitiveActionError, workStatuses, allowedDocumentTypes,
    maximumDocumentSize, window, document
  } = deps;
  ${handlers}
  return { upload, selectDocument, loadRequests, allowUploadAfterInspection, fileInputRefs };`,
);

const file = { name: "demo-document.pdf", size: 1234, type: "application/pdf" };
const request = {
  id: "fictional-request",
  requestType: "MEDICAL_CERTIFICATE",
  status: "IN_REVIEW",
  document: null,
  payment: null,
};

function fixture({ post, get }) {
  const state = [];
  const refs = [];
  const posts = [];
  let uploadVerifications = 0;
  let reads = 0;
  let hook = 0;
  let refHook = 0;
  const useState = (initial) => {
    const index = hook++;
    if (!(index in state)) {
      state[index] = typeof initial === "function" ? initial() : initial;
    }
    return [
      state[index],
      (value) => {
        state[index] = typeof value === "function" ? value(state[index]) : value;
      },
    ];
  };
  const useRef = (initial) => {
    const index = refHook++;
    if (!(index in refs)) refs[index] = { current: initial };
    return refs[index];
  };
  const action = async (...args) => {
    posts.push(args);
    return post(...args);
  };
  const deps = {
    useReverifiedAction: (value) => async (...args) => {
      if (value === action) uploadVerifications++;
      return value(...args);
    },
    useState,
    useRef,
    useCallback: (value) => value,
    useEffect: () => {},
    useRealtimeRefresh: () => {},
    useMemo: (value) => value(),
    uploadDoctorMedicalRequestDocument: action,
    removeDoctorMedicalRequestDocument: async () => {},
    releaseDoctorMedicalRequest: async () => {},
    getDoctorMedicalRequests: async () => {
      reads++;
      return get();
    },
    getHospitalDateText: () => "2026-10-12",
    getApiError: (error) => error.message,
    getSensitiveActionError: (error) => error.message,
    workStatuses: new Set(["IN_REVIEW", "READY_FOR_RELEASE"]),
    allowedDocumentTypes: new Set(["application/pdf"]),
    maximumDocumentSize: 5 * 1024 * 1024,
    window: { setInterval: () => 1, clearInterval: () => {} },
    document: { visibilityState: "visible" },
  };
  let page = makeHandlers(deps);
  page.selectDocument(request.id, { target: { files: [file] } });
  hook = 0;
  refHook = 0;
  page = makeHandlers(deps);
  return {
    get page() { return page; },
    state,
    posts,
    get uploadVerifications() { return uploadVerifications; },
    get reads() { return reads; },
    rerender() {
      hook = 0;
      refHook = 0;
      page = makeHandlers(deps);
    },
  };
}

function feedback(state) {
  return state.filter((value) => typeof value === "string").join(" | ");
}

test("document upload sends the selected file and dates without extra verification", async () => {
  const scenario = fixture({
    post: async () => ({ ...request, document: { fileName: file.name } }),
    get: async () => ({ requests: [request] }),
  });
  await scenario.page.upload(request);
  assert.equal(scenario.uploadVerifications, 0);
  assert.equal(scenario.posts.length, 1);
  assert.deepEqual(scenario.posts[0].slice(0, 3), [
    request.id, file, { issueDate: "2026-10-12", validUntil: "" },
  ]);
  assert.match(feedback(scenario.state), /Document prepared/);
});

test("acknowledged upload plus failed refresh remains a success with refresh warning", async () => {
  const scenario = fixture({
    post: async () => ({ ...request, document: { fileName: file.name } }),
    get: async () => { throw new Error("List unavailable"); },
  });
  const nativeInput = { value: "demo-document.pdf" };
  scenario.page.fileInputRefs.current.set(request.id, nativeInput);
  await scenario.page.upload(request);
  assert.equal(scenario.posts.length, 1);
  assert.equal(nativeInput.value, "");
  assert.match(feedback(scenario.state), /Document prepared/);
  assert.match(feedback(scenario.state), /list could not refresh/i);
  assert.doesNotMatch(feedback(scenario.state), /List unavailable/);
});

test("timeout with matching readback remains uncertain and preserves selection", async () => {
  const scenario = fixture({
    post: async () => { throw Object.assign(new Error("timeout"), { code: "ECONNABORTED", request: {} }); },
    get: async () => ({
      requests: [{ ...request, document: {
        fileName: file.name, fileSize: file.size,
        uploadedAt: "2026-10-12T10:00:00.000Z",
      } }],
    }),
  });
  const nativeInput = { value: "demo-document.pdf" };
  scenario.page.fileInputRefs.current.set(request.id, nativeInput);
  await scenario.page.upload(request);
  assert.equal(scenario.posts.length, 1);
  assert.equal(scenario.reads, 1);
  assert.ok(scenario.state.some((value) => value?.[request.id] === file));
  assert.equal(nativeInput.value, "demo-document.pdf");
  assert.match(feedback(scenario.state), /outcome (is )?unknown/i);
  assert.match(feedback(scenario.state), /inspect/i);
  assert.doesNotMatch(feedback(scenario.state), /Document prepared/);
});

test("timeout with failed readback remains uncertain and does not retry", async () => {
  const scenario = fixture({
    post: async () => { throw Object.assign(new Error("timeout"), { code: "ECONNABORTED", request: {} }); },
    get: async () => { throw new Error("List unavailable"); },
  });
  await scenario.page.upload(request);
  assert.equal(scenario.posts.length, 1);
  assert.equal(scenario.reads, 1);
  assert.match(feedback(scenario.state), /outcome (is )?unknown/i);
  assert.match(feedback(scenario.state), /could not (refresh|check)/i);
  assert.doesNotMatch(feedback(scenario.state), /try again/i);
});

test("unresolved upload blocks a second POST until the Doctor confirms inspection", async () => {
  const scenario = fixture({
    post: async () => { throw Object.assign(new Error("timeout"), { code: "ECONNABORTED", request: {} }); },
    get: async () => ({ requests: [{ ...request, document: null }] }),
  });
  await scenario.page.upload(request);
  await scenario.page.upload(request);
  assert.equal(scenario.posts.length, 1);
  scenario.rerender();
  scenario.page.allowUploadAfterInspection();
  scenario.rerender();
  await scenario.page.upload(request);
  assert.equal(scenario.posts.length, 2);
});

test("missing exact request in readback never enables retry acknowledgement", async () => {
  const scenario = fixture({
    post: async () => { throw Object.assign(new Error("timeout"), { code: "ECONNABORTED", request: {} }); },
    get: async () => ({ requests: [] }),
  });
  await scenario.page.upload(request);
  assert.match(feedback(scenario.state), /request was not found/i);
  scenario.rerender();
  scenario.page.allowUploadAfterInspection();
  scenario.rerender();
  await scenario.page.upload(request);
  assert.equal(scenario.posts.length, 1);
});

test("readback opens a moved request in the Other requests tab", async () => {
  const scenario = fixture({
    post: async () => { throw Object.assign(new Error("timeout"), { code: "ECONNABORTED", request: {} }); },
    get: async () => ({ requests: [{ ...request, status: "RELEASED", document: null }] }),
  });
  await scenario.page.upload(request);
  assert.equal(scenario.state[1], "HISTORY");
  assert.ok(scenario.state[2].has(request.id));
});

test("a later successful list refresh clears a stale refresh warning", async () => {
  let listUnavailable = true;
  const scenario = fixture({
    post: async () => ({ ...request, document: { fileName: file.name } }),
    get: async () => {
      if (listUnavailable) throw new Error("List unavailable");
      return { requests: [request] };
    },
  });
  await scenario.page.upload(request);
  assert.match(feedback(scenario.state), /list could not refresh/i);
  listUnavailable = false;
  await scenario.page.loadRequests({ silent: true });
  assert.doesNotMatch(feedback(scenario.state), /list could not refresh/i);
  assert.match(feedback(scenario.state), /Document prepared/);
});

test("a later validation error remains alongside the unresolved outcome", async () => {
  const scenario = fixture({
    post: async () => { throw Object.assign(new Error("timeout"), { code: "ECONNABORTED", request: {} }); },
    get: async () => { throw new Error("List unavailable"); },
  });
  await scenario.page.upload(request);
  scenario.page.selectDocument(request.id, {
    target: { files: [{ name: "invalid.txt", size: 5, type: "text/plain" }], value: "invalid.txt" },
  });
  assert.match(feedback(scenario.state), /outcome (is )?unknown/i);
  assert.match(feedback(scenario.state), /Choose a PDF, JPG, or PNG/i);
});

test("unchanged document metadata does not count as upload proof", async () => {
  const previousDocument = {
    fileName: file.name,
    fileSize: file.size,
    uploadedAt: "2026-10-11T10:00:00.000Z",
  };
  const scenario = fixture({
    post: async () => { throw Object.assign(new Error("network lost"), { code: "ERR_NETWORK", request: {} }); },
    get: async () => ({ requests: [{ ...request, document: previousDocument }] }),
  });
  await scenario.page.upload({ ...request, document: previousDocument });
  assert.equal(scenario.posts.length, 1);
  assert.match(feedback(scenario.state), /outcome (is )?unknown/i);
  assert.doesNotMatch(feedback(scenario.state), /newer document/i);
});

test("ordinary rejected POST reports failure without readback or success", async () => {
  const scenario = fixture({
    post: async () => { throw Object.assign(new Error("Document rejected"), { response: { status: 400 } }); },
    get: async () => ({ requests: [] }),
  });
  await scenario.page.upload(request);
  assert.equal(scenario.posts.length, 1);
  assert.equal(scenario.reads, 0);
  assert.match(feedback(scenario.state), /Document rejected/);
  assert.doesNotMatch(feedback(scenario.state), /Document prepared|outcome unknown/i);
});
