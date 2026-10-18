import { useCallback, useEffect, useState } from "react";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import {
  getSensitiveActionError,
  useReverifiedAction,
} from "../../hooks/useReverifiedAction.js";
import {
  createManagedDoctorPriceRule,
  getManagedDoctorPriceRules,
  updateManagedDoctorPriceRule,
} from "../../services/doctorModuleService.js";
import { getApiError } from "../../services/api.js";
import { money } from "../../utils/money.js";

const emptyForm = {
  code: "",
  name: "",
  description: "",
  amount: "",
  isActive: true,
};

const serviceTemplates = [
  {
    group: "Appointments",
    code: "OPD_CONSULTATION",
    name: "OPD consultation",
    description: "Standard outpatient appointment consultation fee.",
  },
  {
    group: "Appointments",
    code: "OPD_SCHEDULE_CONSULTATION",
    name: "By schedule consultation",
    description: "Standard consultation fee for clinic schedule bookings.",
  },
  {
    group: "Medical requests",
    code: "REQUEST_MEDICAL_CERTIFICATE",
    name: "Medical certificate",
    description: "Fee for preparing a medical certificate request.",
  },
  {
    group: "Medical requests",
    code: "REQUEST_MEDICAL_ABSTRACT",
    name: "Medical abstract",
    description: "Fee for preparing a medical abstract request.",
  },
  {
    group: "Medical requests",
    code: "REQUEST_PRESCRIPTION_COPY",
    name: "Prescription copy",
    description: "Fee for releasing a prescription copy request.",
  },
  {
    group: "Medical requests",
    code: "REQUEST_LABORATORY_REQUEST",
    name: "Laboratory request",
    description: "Fee for preparing a laboratory request document.",
  },
  {
    group: "Medical requests",
    code: "REQUEST_OTHER",
    name: "Other medical request",
    description: "Fee for request types that need manual classification.",
  },
];

function groupTemplates(templates) {
  return templates.reduce((groups, template) => {
    groups[template.group] = [...(groups[template.group] ?? []), template];
    return groups;
  }, {});
}

export function SecretaryPriceRulesPage() {
  const createRuleWithVerification = useReverifiedAction(
    createManagedDoctorPriceRule,
  );
  const updateRuleWithVerification = useReverifiedAction(
    updateManagedDoctorPriceRule,
  );
  const [priceRules, setPriceRules] = useState([]);
  const [doctorName, setDoctorName] = useState("");
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const loadPriceRules = useCallback(async () => {
    setError("");
    try {
      const result = await getManagedDoctorPriceRules();
      setPriceRules(result.priceRules);
      setDoctorName(result.doctorName);
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPriceRules();
  }, [loadPriceRules]);

  useRealtimeRefresh(loadPriceRules);

  function updateForm(event) {
    const { checked, name, type, value } = event.target;
    setForm((current) => ({
      ...current,
      [name]: type === "checkbox" ? checked : value,
    }));
  }

  function editRule(rule) {
    setEditingId(rule.id);
    setMessage("");
    setError("");
    setForm({
      code: rule.code,
      name: rule.name,
      description: rule.description,
      amount: String(rule.amount),
      isActive: rule.isActive,
    });
  }

  function applyTemplate(template) {
    const existingRule = priceRules.find((rule) => rule.code === template.code);
    setMessage("");
    setError("");

    if (existingRule) {
      editRule(existingRule);
      return;
    }

    setEditingId("");
    setForm({
      ...emptyForm,
      code: template.code,
      name: template.name,
      description: template.description,
    });
  }

  function resetForm() {
    setEditingId("");
    setForm(emptyForm);
  }

  async function submitRule(event) {
    event.preventDefault();
    setSaving(true);
    setMessage("");
    setError("");

    const payload = {
      ...form,
      amount: Number(form.amount),
    };

    try {
      if (editingId) {
        await updateRuleWithVerification(editingId, payload);
        setMessage("Price rule updated.");
      } else {
        await createRuleWithVerification(payload);
        setMessage("Price rule created.");
      }
      resetForm();
      await loadPriceRules();
    } catch (requestError) {
      setError(getSensitiveActionError(requestError));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="space-y-5">
      <div className="admin-hero-card">
        <p className="text-sm font-semibold text-(--hero-eyebrow)">
          Billing setup
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">
          Price rules
        </h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-(--hero-body) sm:text-base">
          Manage consultation and medical request prices for {doctorName || "your assigned doctor"}.
          These prices apply only to that doctor's future charges.
        </p>
      </div>

      {message ? <div className="status-success">{message}</div> : null}
      {error ? <div className="status-error">{error}</div> : null}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_24rem] xl:items-start">
        <div className="space-y-5">
          <section className="surface-card overflow-hidden">
            <div className="border-b border-hairline px-5 py-4">
              <h2 className="text-xl font-semibold tracking-tight text-ink">
                Price setup list
              </h2>
              <p className="mt-1 text-sm leading-6 text-ink-soft">
                Start from the common appointment and request items, then enter
                the amount in the form.
              </p>
            </div>

            <div className="grid gap-px bg-canvas-muted md:grid-cols-2">
              {Object.entries(groupTemplates(serviceTemplates)).map(
                ([group, templates]) => (
                  <div key={group} className="bg-white p-5">
                    <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">
                      {group}
                    </p>
                    <div className="mt-3 grid gap-3">
                      {templates.map((template) => {
                        const rule = priceRules.find(
                          (priceRule) => priceRule.code === template.code,
                        );

                        return (
                          <article
                            key={template.code}
                            className="rounded-xl border border-hairline bg-canvas-soft p-3"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <p className="font-semibold text-ink">
                                  {template.name}
                                </p>
                                <p className="mt-1 text-xs leading-5 text-ink-soft">
                                  {rule
                                    ? `${money(rule.amount)} | ${rule.isActive ? "Active" : "Inactive"}`
                                    : "No price set"}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => applyTemplate(template)}
                                className="quiet-action shrink-0 px-3 py-2 text-xs"
                              >
                                {rule ? "Edit" : "Set price"}
                              </button>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  </div>
                ),
              )}
            </div>
          </section>

          <section className="surface-card overflow-hidden">
            <div className="border-b border-hairline px-5 py-4">
              <h2 className="text-xl font-semibold tracking-tight text-ink">
                Active and inactive rates
              </h2>
            </div>

            {loading ? (
              <div className="p-6 text-sm font-semibold text-ink-soft">
                Loading price rules...
              </div>
            ) : priceRules.length === 0 ? (
              <div className="m-5 rounded-xl border border-dashed border-hairline bg-canvas-soft p-8 text-center text-sm font-semibold text-ink-soft">
                No price rules yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-[760px] text-left text-sm">
                  <thead className="bg-brand-50/70 text-xs uppercase tracking-wide text-ink-soft">
                    <tr>
                      <th className="px-4 py-3">Service</th>
                      <th className="px-4 py-3 text-right">Amount</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {priceRules.map((rule) => (
                      <tr
                        key={rule.id}
                        className="border-t border-hairline transition hover:bg-canvas-soft"
                      >
                        <td className="px-4 py-3">
                          <p className="font-semibold text-ink">{rule.name}</p>
                          <p className="mt-1 text-xs text-ink-soft">
                            {rule.code}
                            {rule.description ? ` | ${rule.description}` : ""}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-right font-semibold tabular-nums text-ink">
                          {money(rule.amount)}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex rounded-full border px-3 py-1 text-xs font-semibold uppercase ${
                              rule.isActive
                                ? "border-success-200 bg-success-50 text-success-800"
                                : "border-hairline bg-canvas-soft text-ink-soft"
                            }`}
                          >
                            {rule.isActive ? "Active" : "Inactive"}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => editRule(rule)}
                            className="quiet-action px-3 py-2 text-xs"
                          >
                            Edit
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>

        <form onSubmit={submitRule} className="surface-card p-5 xl:sticky xl:top-24">
          <h2 className="text-xl font-semibold tracking-tight text-ink">
            {editingId ? "Edit price rule" : "New price rule"}
          </h2>

          <div className="mt-5 grid gap-4">
            <label className="text-sm font-semibold text-ink">
              Code
              <input
                required
                name="code"
                value={form.code}
                onChange={updateForm}
                className="aesthetic-input mt-1 uppercase"
                placeholder="CONSULTATION"
              />
            </label>

            <label className="text-sm font-semibold text-ink">
              Service name
              <input
                required
                name="name"
                value={form.name}
                onChange={updateForm}
                className="aesthetic-input mt-1"
                placeholder="OPD consultation"
              />
            </label>

            <label className="text-sm font-semibold text-ink">
              Amount
              <input
                required
                min="0.01"
                step="0.01"
                type="number"
                name="amount"
                value={form.amount}
                onChange={updateForm}
                className="aesthetic-input mt-1"
              />
            </label>

            <label className="text-sm font-semibold text-ink">
              Description
              <textarea
                name="description"
                value={form.description}
                onChange={updateForm}
                className="aesthetic-input mt-1 min-h-24"
              />
            </label>

            <label className="flex items-center gap-3 rounded-xl border border-hairline bg-canvas-soft px-3 py-2 text-sm font-semibold text-ink">
              <input
                type="checkbox"
                name="isActive"
                checked={form.isActive}
                onChange={updateForm}
                className="h-4 w-4 accent-brand-700"
              />
              Active for billing
            </label>

            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-1">
              <button disabled={saving} className="primary-action py-3 text-sm">
                {saving ? "Saving..." : editingId ? "Save changes" : "Create rule"}
              </button>
              {editingId ? (
                <button
                  type="button"
                  onClick={resetForm}
                  className="quiet-action py-3 text-sm"
                >
                  Cancel edit
                </button>
              ) : null}
            </div>
          </div>
        </form>
      </div>
    </section>
  );
}
