import { useEffect, useState } from "react";
import {
  getAccessMatrix,
  updateRolePermissions,
} from "../../services/adminService.js";
import { getApiError } from "../../services/api.js";

export function AdminPrivilegesPage() {
  const [matrix, setMatrix] = useState({
    permissions: [],
    roles: [],
    requiredAdminPermissions: [],
  });
  const [draft, setDraft] = useState({});
  const [savingRole, setSavingRole] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function loadMatrix() {
    setError("");
    try {
      const result = await getAccessMatrix();
      setMatrix(result);
      setDraft(
        Object.fromEntries(
          result.roles.map((role) => [role.code, role.permissionCodes]),
        ),
      );
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }

  useEffect(() => {
    loadMatrix();
  }, []);

  function toggle(roleCode, permissionCode) {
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
      const permissionCodes = await updateRolePermissions(
        roleCode,
        draft[roleCode] ?? [],
      );
      setDraft((current) => ({
        ...current,
        [roleCode]: permissionCodes,
      }));
      setMessage(`${roleCode.replaceAll("_", " ")} privileges updated.`);
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setSavingRole("");
    }
  }

  return (
    <section>
      <div className="relative overflow-hidden rounded-[2rem] border border-white/75 bg-white/80 p-6 shadow-2xl shadow-blue-950/8 backdrop-blur-2xl">
        <div className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-cyan-300/25 blur-3xl" />
        <div className="pointer-events-none orbital-grid absolute inset-0 opacity-60" />
        <div className="relative max-w-3xl">
          <p className="text-xs font-black uppercase tracking-[0.22em] text-cyan-700">
            Role access
          </p>
          <h1 className="mt-3 text-3xl font-black tracking-tight text-slate-950">
            Access privileges
          </h1>
          <p className="mt-2 text-slate-600">
            Configure module access by role. Required administrator privileges are
            locked to prevent system lockout.
          </p>
        </div>
      </div>

      {message ? (
        <div className="status-success mt-5">
          {message}
        </div>
      ) : null}
      {error ? (
        <div className="status-error mt-5">
          {error}
        </div>
      ) : null}

      <div className="mt-6 overflow-x-auto rounded-[1.75rem] border border-white/75 bg-white/80 shadow-2xl shadow-blue-950/8 backdrop-blur-2xl">
        <table className="min-w-[900px] text-left text-sm">
          <thead className="bg-cyan-50/70 text-slate-700">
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
              <tr key={permission.code} className="border-t border-slate-100 transition hover:bg-cyan-50/35">
                <td className="px-4 py-3">
                  <p className="font-semibold text-slate-900">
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
                        className="h-4 w-4 accent-cyan-700"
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
                    className="rounded-xl bg-gradient-to-r from-cyan-600 to-blue-700 px-3 py-2 text-xs font-black text-white shadow-lg shadow-blue-600/15 transition hover:-translate-y-0.5 disabled:translate-y-0 disabled:opacity-50"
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
