import { SearchableSelect } from "../../components/common/SearchableSelect.jsx";
import { useCallback, useEffect, useRef, useState } from "react";
import { ConfirmDialog } from "../../components/common/ConfirmDialog.jsx";
import { FormDialog } from "../../components/common/FormDialog.jsx";
import { PageHeader } from "../../components/common/PageHeader.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import {
  createManagedDoctorPriceRule,
  getManagedDoctorPriceRules,
  removeManagedDoctorPriceRule,
  removeManagedDoctorPriceTemplate,
  updateManagedDoctorPriceRule,
} from "../../services/doctorModuleService.js";
import { getApiError } from "../../services/api.js";
import { money } from "../../utils/money.js";
import { SecretaryDiscountRules } from "./SecretaryDiscountRules.jsx";

const emptyForm = {
  code: "",
  category: "",
  name: "",
  description: "",
  amount: "",
  isActive: true,
};

const serviceTemplates = [
  {
    group: "Appointments",
    code: "OPD_CONSULTATION",
    name: "By appointment consultation",
    description: "Standard outpatient appointment consultation fee.",
  },
  {
    group: "Appointments",
    code: "OPD_SCHEDULE_CONSULTATION",
    name: "By schedule consultation",
    description: "Standard consultation fee for by-schedule consultations.",
  },
  {
    group: "Certificates & Requests",
    code: "REQUEST_MEDICAL_CERTIFICATE",
    name: "Medical certificate",
    description: "Fee for preparing a medical certificate request.",
  },
  {
    group: "Certificates & Requests",
    code: "REQUEST_MEDICAL_ABSTRACT",
    name: "Medical abstract",
    description: "Fee for preparing a medical abstract request.",
  },
  {
    group: "Certificates & Requests",
    code: "REQUEST_PRESCRIPTION_COPY",
    name: "Prescription copy",
    description: "Fee for releasing a prescription copy request.",
  },
  {
    group: "Certificates & Requests",
    code: "REQUEST_LABORATORY_REQUEST",
    name: "Laboratory request",
    description: "Fee for preparing a laboratory request document.",
  },
  {
    group: "Certificates & Requests",
    code: "REQUEST_OTHER",
    name: "Other medical request",
    description: "Fee for request types that need manual classification.",
  },
];

const consultationTemplates = serviceTemplates.filter((template) => template.group === "Appointments");
const billingTabs = ["Prices", "Discounts"];

function groupTemplates(templates) {
  return templates.reduce((groups, template) => {
    groups[template.group] = [...(groups[template.group] ?? []), template];
    return groups;
  }, {});
}

function categoryForCode(code) {
  if (code.startsWith("REQUEST_") || code.startsWith("MEDICAL_REQUEST")) return "MEDICAL_REQUEST";
  if (code.startsWith("OPD_")) return "APPOINTMENT";
  return "";
}

function codeForNewRate(category, name) {
  const prefix = category === "MEDICAL_REQUEST" ? "REQUEST_" : "OPD_";
  const normalizedName = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  if (!normalizedName) return "";
  return `${prefix}${normalizedName}`.slice(0, 50).replace(/_+$/g, "");
}

export function SecretaryPriceRulesPage() {
  const [view, setView] = useState("Prices");
  const [priceRules, setPriceRules] = useState([]);
  const [removedRules, setRemovedRules] = useState([]);
  const [doctorName, setDoctorName] = useState("");
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [removingId, setRemovingId] = useState("");
  const [pendingRemoval, setPendingRemoval] = useState(null);
  const [selectedCode, setSelectedCode] = useState("");
  const [removalError, setRemovalError] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const formRef = useRef(null);

  const loadPriceRules = useCallback(async () => {
    setError("");
    try {
      const result = await getManagedDoctorPriceRules();
      setPriceRules(result.priceRules);
      setRemovedRules(result.removedRules ?? []);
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
    if (name === "category" && !editingId) {
      setForm({ ...emptyForm, category: value });
      return;
    }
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
      category: rule.category ?? categoryForCode(rule.code),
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
      category: template.category ?? categoryForCode(template.code),
      name: template.name,
      description: template.description,
    });
  }

  function resetForm() {
    setEditingId("");
    setForm(emptyForm);
  }

  function selectConsultation(event) {
    const template = consultationTemplates.find((item) => item.code === event.target.value);
    if (template) applyTemplate(template);
    else setForm({ ...emptyForm, category: "APPOINTMENT" });
  }

  async function submitRule(event) {
    event.preventDefault();
    const { category, ...formFields } = form;
    const matchingExistingCode = [...serviceTemplates, ...removedRules].find(
      (rule) => rule.name.toLowerCase() === form.name.trim().toLowerCase()
        && (rule.category ?? categoryForCode(rule.code)) === category,
    )?.code;
    const code = editingId || form.code
      ? form.code
      : matchingExistingCode ?? codeForNewRate(category, form.name.trim());

    if (category === "APPOINTMENT" && !consultationTemplates.some((template) => template.code === code)) {
      setError("Choose by appointment or by schedule for this consultation price.");
      return;
    }

    if (!category || code.length < 2) {
      setError("Choose a rate type and enter a service name with letters or numbers.");
      return;
    }

    setSaving(true);
    setMessage("");
    setError("");

    const payload = {
      ...formFields,
      code,
      category,
      amount: Number(form.amount),
    };

    try {
      if (editingId) {
        await updateManagedDoctorPriceRule(editingId, payload);
        setMessage("Price rule updated.");
      } else {
        await createManagedDoctorPriceRule(payload);
        setMessage("Price rule created.");
      }
      resetForm();
      await loadPriceRules();
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setSaving(false);
    }
  }

  function askToRemove(rule, template = null) {
    setPendingRemoval({ rule, item: rule ?? template });
    setRemovalError("");
    setMessage("");
  }

  async function confirmRemoval() {
    if (!pendingRemoval || removingId) return;
    const { rule, item } = pendingRemoval;

    setRemovingId(rule?.id ?? item.code);
    setRemovalError("");
    try {
      if (rule) await removeManagedDoctorPriceRule(rule.id);
      else await removeManagedDoctorPriceTemplate(item.code);
      if (editingId === rule?.id || form.code === item.code) resetForm();
      await loadPriceRules();
      setPendingRemoval(null);
    } catch (requestError) {
      setRemovalError(getApiError(requestError));
    } finally {
      setRemovingId("");
    }
  }

  const visibleTemplates = [
    ...serviceTemplates.filter(
      (template) => template.group === "Appointments"
        || !removedRules.some((rule) => rule.code === template.code),
    ),
    ...priceRules
      .filter((rule) => !serviceTemplates.some((template) => template.code === rule.code))
      .map((rule) => ({
        ...rule,
        group: (rule.category ?? categoryForCode(rule.code)) === "MEDICAL_REQUEST"
          ? "Certificates & Requests"
          : (rule.category ?? categoryForCode(rule.code)) === "APPOINTMENT"
            ? "Appointments"
            : "Other rates",
      })),
  ];
  const selectedItem = visibleTemplates.find((template) => template.code === selectedCode);
  const selectedRule = priceRules.find((rule) => rule.code === selectedCode);
  const editingRule = priceRules.find((rule) => rule.id === editingId);
  const editingCategoryLocked = Boolean(editingRule?.category ?? categoryForCode(editingRule?.code ?? ""));

  function navigateTabs(event) {
    const otherTab = 1 - billingTabs.indexOf(view);
    const nextIndex = { ArrowLeft: otherTab, ArrowRight: otherTab, Home: 0, End: 1 }[event.key];
    if (nextIndex === undefined) return;
    event.preventDefault();
    setView(billingTabs[nextIndex]);
    event.currentTarget.querySelectorAll('[role="tab"]')[nextIndex]?.focus();
  }

  const pricesPanel = (
    <>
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
              {loading ? (
                <div className="bg-white p-5 text-sm font-semibold text-ink-soft">
                  Loading price rules...
                </div>
              ) : Object.entries(groupTemplates(visibleTemplates)).map(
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
                          <button
                            key={template.code}
                            type="button"
                            onClick={() => setSelectedCode(template.code)}
                            aria-haspopup="dialog"
                            aria-label={`View ${template.name} price details`}
                            className="w-full rounded-xl border border-hairline bg-canvas-soft p-3 text-left transition hover:border-brand-300 hover:bg-brand-50/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <p className="font-semibold text-ink">{template.name}</p>
                                <p className="mt-1 text-xs leading-5 text-ink-soft">
                                  {rule
                                    ? `${money(rule.amount)} | ${rule.isActive ? "Active" : "Inactive"}`
                                    : "No price set"}
                                </p>
                              </div>
                              <span aria-hidden="true" className="text-lg text-ink-soft">›</span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ),
              )}
            </div>
          </section>
        </div>

        <form ref={formRef} onSubmit={submitRule} className="surface-card p-5 xl:sticky xl:top-24">
          <h2 className="text-xl font-semibold tracking-tight text-ink">
            {editingId ? "Edit price rule" : "Add rate"}
          </h2>

          <div className="mt-5 grid gap-4">
            <label className="text-sm font-semibold text-ink">
              Rate type
              <SearchableSelect
                required
                name="category"
                value={form.category}
                onChange={updateForm}
                disabled={editingCategoryLocked}
                className="aesthetic-input mt-1 disabled:opacity-60"
              >
                <option value="">Select a type</option>
                <option value="APPOINTMENT">Consultation</option>
                <option value="MEDICAL_REQUEST">Medical request</option>
              </SearchableSelect>
              <span className="mt-1 block text-xs font-normal text-ink-soft">
                {editingCategoryLocked
                  ? "The type of an existing rate cannot be changed."
                  : "Choose a consultation fee or a medical request fee."}
              </span>
            </label>

            {form.category === "APPOINTMENT" ? (
              <label className="text-sm font-semibold text-ink">
                Consultation type
                <SearchableSelect
                  required
                  name="code"
                  value={form.code}
                  onChange={selectConsultation}
                  disabled={Boolean(editingId)}
                  className="aesthetic-input mt-1 disabled:opacity-60"
                >
                  <option value="">Select consultation type</option>
                  <option value="OPD_CONSULTATION">By appointment</option>
                  <option value="OPD_SCHEDULE_CONSULTATION">By schedule</option>
                </SearchableSelect>
              </label>
            ) : null}

            <label className="text-sm font-semibold text-ink">
              Service name
              <input
                required
                name="name"
                value={form.name}
                onChange={updateForm}
                className="aesthetic-input mt-1"
                placeholder="Service name"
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
              <button disabled={saving || Boolean(removingId)} className="primary-action py-3 text-sm">
                {saving ? "Saving..." : editingId ? "Save changes" : "Add rate"}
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
      <FormDialog
        open={Boolean(selectedItem)}
        onClose={() => setSelectedCode("")}
        title={selectedItem?.name ?? "Price details"}
        description={selectedItem?.description || "Price for this service and assigned doctor."}
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                applyTemplate(selectedItem);
                setSelectedCode("");
                window.requestAnimationFrame(() => {
                  formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                  formRef.current?.querySelector('input[name="amount"]')?.focus({ preventScroll: true });
                });
              }}
              disabled={Boolean(removingId)}
              className="primary-action px-4 py-2.5 text-sm disabled:opacity-50"
            >
              {selectedRule ? "Edit rate" : "Set price"}
            </button>
            <button
              type="button"
              onClick={() => {
                askToRemove(selectedRule, selectedItem);
                setSelectedCode("");
              }}
              disabled={Boolean(removingId) || saving}
              className="quiet-action px-4 py-2.5 text-sm text-danger-700 disabled:opacity-50"
            >
              Remove service
            </button>
          </div>
        }
      >
        <dl className="grid gap-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="font-semibold text-ink-soft">Code</dt>
            <dd className="mt-1 break-all font-medium text-ink">{selectedItem?.code}</dd>
          </div>
          <div>
            <dt className="font-semibold text-ink-soft">Price</dt>
            <dd className="mt-1 font-medium text-ink">
              {selectedRule ? money(selectedRule.amount) : "No price set"}
            </dd>
          </div>
          <div>
            <dt className="font-semibold text-ink-soft">Billing status</dt>
            <dd className="mt-1 font-medium text-ink">
              {selectedRule ? (selectedRule.isActive ? "Active" : "Inactive") : "Not priced"}
            </dd>
          </div>
        </dl>
      </FormDialog>
      <ConfirmDialog
        open={Boolean(pendingRemoval)}
        title={`Remove ${pendingRemoval?.item.name ?? "service"}?`}
        description={pendingRemoval?.item.code.startsWith("REQUEST_")
          ? "Patients will no longer see this medical request choice for this doctor. Existing bills keep their saved amounts."
          : "This service will no longer be used for new bills. Existing bills keep their saved amounts."}
        confirmLabel="Remove service"
        tone="danger"
        busy={Boolean(removingId)}
        error={removalError}
        onConfirm={confirmRemoval}
        onCancel={() => {
          if (removingId) return;
          setPendingRemoval(null);
          setRemovalError("");
        }}
      />
    </>
  );

  return (
    <section className="space-y-5">
      <PageHeader
        icon="payment"
        eyebrow="Billing setup"
        title="Price rules"
        description={`Manage consultation prices, medical request prices, and discount categories for ${doctorName || "your assigned doctor"}.`}
      />
      <div
        role="tablist"
        aria-label="Billing setup views"
        onKeyDown={navigateTabs}
        className="inline-flex max-w-full gap-1 rounded-xl border border-hairline bg-canvas-soft p-1"
      >
        {billingTabs.map((tab) => {
          const id = tab.toLowerCase();
          return (
            <button
              key={tab}
              id={`billing-tab-${id}`}
              type="button"
              role="tab"
              data-view-tab
              aria-selected={view === tab}
              aria-controls={`billing-panel-${id}`}
              tabIndex={view === tab ? 0 : -1}
              onClick={() => setView(tab)}
              className="min-h-10 rounded-lg px-4 text-sm font-semibold text-ink-soft transition hover:text-ink"
            >
              {tab}
            </button>
          );
        })}
      </div>
      <div id="billing-panel-prices" role="tabpanel" aria-labelledby="billing-tab-prices" hidden={view !== "Prices"} className="space-y-5">
        {pricesPanel}
      </div>
      <div id="billing-panel-discounts" role="tabpanel" aria-labelledby="billing-tab-discounts" hidden={view !== "Discounts"}>
        {view === "Discounts" ? <SecretaryDiscountRules /> : null}
      </div>
    </section>
  );
}
