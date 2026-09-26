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
  const [savingRole, setSavingRole] = useState("");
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

  async function saveRole(roleCode) {
    setSavingRole(roleCode);
    setMessage("");
    setError("");
    try {
      const permissionCodes = await savePermissionsWithVerification(
        roleCode,
        draft[roleCode] ?? [],
      );
      setDraft((current) => ({
        ...current,
        [roleCode]: permissionCodes,
      }));
      editedRoles.current.delete(roleCode);
      setMessage(`${roleCode.replaceAll("_", " ")} privileges updated.`);
    } catch (requestError) {
      setError(getSensitiveActionError(requestError));
    } finally {
      setSavingRole("");
    }
  }

  return (
    <section>
      <div className="module-hero-card">
        <div className="relative max-w-3xl">
          <p className="text-xs font-black uppercase tracking-[0.22em] text-brand-300">
            Role access
          </p>
          <h1 className="mt-3 text-3xl font-black tracking-tight text-white">
            Access privileges
          </h1>
          <p className="mt-2 text-slate-300">
            Configure module access by role. Required administrator privileges are
            locked to prevent system lockout.
          </p>
        </div>
      </div>

      {message ? (
        <div className="status-success">
          {message}
        </div>
      ) : null}
      {error ? (
        <div className="status-error">
          {error}
        </div>
      ) : null}

      <div className="mt-6 overflow-x-auto rounded-[1.75rem] border border-white/75 bg-white/80 shadow-2xl shadow-brand-deep-950/8 backdrop-blur-2xl">
        <table className="min-w-[900px] text-left text-sm">
          <thead className="bg-brand-50/70 text-slate-700">
            <tr>
              <th className="px-4 py-3">Privilege</th>
              {matrix.roles.map((role) => (
                <th key={role.code} className="px-4 py-3 text-center">
                  {role.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {matrix.permissions.map((permission) => (
              <tr key={permission.code} className="border-t border-slate-100 transition hover:bg-brand-50/35">
                <td className="px-4 py-3">
                  <p className="font-semibold text-ink-soft">
                    {permission.name}
                  </p>
                  <p className="max-w-md text-xs text-slate-500">
                    {permission.description}
                  </p>
                </td>
                {matrix.roles.map((role) => {
                  const required =
                    role.code === "ADMIN" &&
                    matrix.requiredAdminPermissions.includes(permission.code);
                  return (
                    <td key={role.code} className="px-4 py-3 text-center">
                      <input
                        type="checkbox"
                        aria-label={`${permission.name} for ${role.name}`}
                        checked={(draft[role.code] ?? []).includes(
                          permission.code,
                        )}
                        disabled={required}
                        onChange={() => toggle(role.code, permission.code)}
                        className="h-4 w-4 accent-brand-700"
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t border-slate-100 bg-white/70">
            <tr>
              <td className="px-4 py-3 font-semibold">Save changes</td>
              {matrix.roles.map((role) => (
                <td key={role.code} className="px-4 py-3 text-center">
                  <button
                    type="button"
                    disabled={savingRole === role.code}
                    onClick={() => saveRole(role.code)}
                    className="rounded-xl bg-gradient-to-r from-brand-600 to-brand-deep-700 px-3 py-2 text-xs font-black text-white shadow-lg shadow-brand-deep-600/15 transition hover:-translate-y-0.5 disabled:translate-y-0 disabled:opacity-50"
                  >
                    {savingRole === role.code ? "Saving..." : `Save ${role.name}`}
                  </button>
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}
