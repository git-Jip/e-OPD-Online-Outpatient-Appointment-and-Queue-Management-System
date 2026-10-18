import { useEffect, useRef, useState } from "react";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import {
  getSensitiveActionError,
  useReverifiedAction,
} from "../../hooks/useReverifiedAction.js";
import {
  getAccessMatrix,
  updateRolePermissions,
} from "../../services/adminService.js";
import { getApiError } from "../../services/api.js";

function sameSelection(left = [], right = []) {
  return (
    left.length === right.length && left.every((code) => right.includes(code))
  );
}

/* A locked cell is not a checkbox a person failed to click: the administrator
   role must keep these or the console locks itself out. A padlock says that,
   where a greyed tick looks like a bug. */
function LockedCell({ permissionName }) {
  return (
    <span
      title={`${permissionName} cannot be removed from the administrator role`}
      className="inline-grid h-7 w-7 place-items-center rounded-lg bg-canvas-muted text-ink-soft"
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="h-4 w-4">
        <path
          d="M7 10V8a5 5 0 0 1 10 0v2M6 10h12v10H6V10Z"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="1.8"
        />
      </svg>
      <span className="sr-only">Always granted</span>
    </span>
  );
}

export function AdminPrivilegesPage() {
  const savePermissionsWithVerification = useReverifiedAction(
    updateRolePermissions,
  );
  const [matrix, setMatrix] = useState({
    permissions: [],
    roles: [],
    requiredAdminPermissions: [],
  });
  const [draft, setDraft] = useState({});
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const editedRoles = useRef(new Set());

  async function loadMatrix(preserveEdits = false) {
    setError("");
    try {
      const result = await getAccessMatrix();
      setMatrix(result);
      setDraft((current) =>
        Object.fromEntries(
          result.roles.map((role) => [
            role.code,
            preserveEdits && editedRoles.current.has(role.code)
              ? current[role.code] ?? role.permissionCodes
              : role.permissionCodes,
          ]),
        ),
      );
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }

  useEffect(() => {
    loadMatrix();
  }, []);

  useRealtimeRefresh(() => loadMatrix(true));

  function toggle(roleCode, permissionCode) {
    editedRoles.current.add(roleCode);
    setDraft((current) => {
      const selected = new Set(current[roleCode] ?? []);
      if (selected.has(permissionCode)) {
        selected.delete(permissionCode);
      } else {
        selected.add(permissionCode);
      }
      return {
        ...current,
        [roleCode]: [...selected],
      };
    });
  }

  /* Dirt is measured against what the server last sent, not against whether a
     box was ever clicked: ticking a privilege and unticking it again leaves
     nothing to save. */
  const changedRoles = matrix.roles.filter(
    (role) => !sameSelection(draft[role.code] ?? [], role.permissionCodes),
  );

  async function saveChanges() {
    if (changedRoles.length === 0) return;

    setSaving(true);
    setMessage("");
    setError("");

    const saved = [];
    const refusals = [];
    let cancelled = false;

    for (const role of changedRoles) {
      try {
        const permissionCodes = await savePermissionsWithVerification(
          role.code,
          draft[role.code] ?? [],
        );
        setDraft((current) => ({ ...current, [role.code]: permissionCodes }));
        editedRoles.current.delete(role.code);
        saved.push(role);
      } catch (requestError) {
        const reason = getSensitiveActionError(requestError);
        refusals.push(`${role.name}: ${reason}`);
        if (reason.startsWith("Verification was cancelled")) {
          cancelled = true;
          break;
        }
      }
    }

    if (saved.length > 0) {
      setMessage(
        saved.length === 1
          ? `${saved[0].name} privileges updated.`
          : `Privileges updated for ${saved.map((role) => role.name).join(", ")}.`,
      );
      await loadMatrix(true);
    }

    if (refusals.length > 0) {
      setError(`${refusals.join(" ")}${cancelled ? " Remaining roles were not changed." : ""}`);
    }
    setSaving(false);
  }

  function discardChanges() {
    editedRoles.current.clear();
    setMessage("");
    setError("");
    setDraft(
      Object.fromEntries(
        matrix.roles.map((role) => [role.code, role.permissionCodes]),
      ),
    );
  }

  return (
    <section>
      <div className="admin-hero-card">
        <div className="relative max-w-3xl">
          <p className="text-sm font-semibold text-(--hero-eyebrow)">
            Role access
          </p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">
            Access privileges
          </h1>
          <p className="mt-2 text-(--hero-body)">
            Configure module access by role. Required administrator privileges are
            locked to prevent system lockout.
          </p>
        </div>
      </div>

      {message ? <div className="status-success">{message}</div> : null}
      {error ? <div className="status-error">{error}</div> : null}

      <div className="mt-6 overflow-hidden rounded-2xl border border-hairline bg-white">
        {/* One bar, one Save. Five per-role buttons asked the administrator to
            remember which columns they had touched; the page knows. */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline bg-canvas-soft/70 px-5 py-3">
          <p className="text-sm font-medium text-ink-soft">
            {changedRoles.length === 0
              ? "Every role matches what is saved."
              : `Unsaved changes: ${changedRoles
                  .map((role) => role.name)
                  .join(", ")}`}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={discardChanges}
              disabled={changedRoles.length === 0 || saving}
              className="quiet-action h-9 px-4 py-0 text-sm disabled:opacity-50"
            >
              Discard
            </button>
            <button
              type="button"
              onClick={saveChanges}
              disabled={changedRoles.length === 0 || saving}
              className="inline-flex h-9 items-center rounded-full bg-accent-cta px-5 text-sm font-semibold text-white disabled:opacity-50"
            >
              {saving ? "Saving..." : "Save changes"}
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] table-fixed text-left text-sm">
            <thead className="bg-canvas-soft/80">
              <tr className="border-b border-hairline">
                <th className="sticky left-0 z-10 w-[28rem] bg-canvas-soft/80 px-5 py-3 text-xs font-semibold uppercase tracking-wide text-ink-soft">
                  Privilege
                </th>
                {matrix.roles.map((role) => {
                  const granted = (draft[role.code] ?? []).length;
                  const isChanged = changedRoles.some(
                    (changed) => changed.code === role.code,
                  );

                  return (
                    <th
                      key={role.code}
                      className="px-4 py-3 text-center align-bottom"
                    >
                      <span className="block font-semibold text-ink">
                        {role.name}
                      </span>
                      <span className="mt-0.5 block text-xs font-medium text-ink-soft">
                        {granted} of {matrix.permissions.length}
                      </span>
                      <span
                        className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[0.65rem] font-semibold uppercase tracking-wide ${
                          isChanged
                            ? "bg-pending-50 text-pending-800"
                            : "invisible"
                        }`}
                      >
                        Unsaved
                      </span>
                    </th>
                  );
                })}
              </tr>
            </thead>

            <tbody className="divide-y divide-hairline">
              {matrix.permissions.map((permission) => (
                <tr key={permission.code} className="group transition hover:bg-canvas-soft/60">
                  <td className="sticky left-0 z-10 bg-white px-5 py-3 transition group-hover:bg-canvas-soft/60">
                    <p className="font-semibold text-ink">{permission.name}</p>
                    <p className="mt-0.5 max-w-md text-xs leading-5 text-ink-soft">
                      {permission.description}
                    </p>
                  </td>
                  {matrix.roles.map((role) => {
                    const required =
                      role.code === "ADMIN" &&
                      matrix.requiredAdminPermissions.includes(permission.code);
                    const secretaryOnly = permission.code === "MANAGE_PRICE_RULES";

                    return (
                      <td key={role.code} className="px-4 py-3 text-center">
                        {required ? (
                          <LockedCell permissionName={permission.name} />
                        ) : secretaryOnly ? (
                          <input
                            type="checkbox"
                            aria-label={`${permission.name} for ${role.name}; fixed to Secretary`}
                            title="Price management is fixed to the Secretary's assigned doctor"
                            checked={role.code === "DOCTOR_SECRETARY"}
                            disabled
                            readOnly
                            className="h-[1.15rem] w-[1.15rem] accent-[var(--color-accent-cta)] opacity-60"
                          />
                        ) : (
                          <input
                            type="checkbox"
                            aria-label={`${permission.name} for ${role.name}`}
                            checked={(draft[role.code] ?? []).includes(
                              permission.code,
                            )}
                            disabled={saving}
                            onChange={() => toggle(role.code, permission.code)}
                            className="h-[1.15rem] w-[1.15rem] accent-[var(--color-accent-cta)] disabled:opacity-50"
                          />
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
