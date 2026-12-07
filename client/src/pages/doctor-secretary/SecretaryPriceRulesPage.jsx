import { useCallback, useEffect, useState } from "react";
import { FormDialog } from "../../components/common/FormDialog.jsx";
import { PageHeader } from "../../components/common/PageHeader.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import {
  createManagedDoctorPriceRule,
  getManagedDoctorPriceRules,
  updateManagedDoctorPriceRule,
} from "../../services/doctorModuleService.js";
import { getApiError } from "../../services/api.js";
import { money } from "../../utils/money.js";
import { SecretaryDiscountRules } from "./SecretaryDiscountRules.jsx";

const serviceTemplates = [
  { group: "Certificates & Requests", code: "REQUEST_PROOF_OF_VISIT", name: "Proof of visit",
    description: "Fee for automatically generating proof of a completed consultation after payment." },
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

const billingTabs = ["Prices", "Discounts"];

function categoryForCode(code) {
  if (code.startsWith("REQUEST_") || code.startsWith("MEDICAL_REQUEST")) return "MEDICAL_REQUEST";
  if (code.startsWith("OPD_")) return "APPOINTMENT";
  return "";
}

function groupTemplates(templates) {
  return templates.reduce((groups, template) => {
    groups[template.group] = [...(groups[template.group] ?? []), template];
    return groups;
  }, {});
}

export function SecretaryPriceRulesPage() {
  const [view, setView] = useState("Prices");
  const [priceRules, setPriceRules] = useState([]);
  const [removedRules, setRemovedRules] = useState([]);
  const [doctorName, setDoctorName] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [selectedCode, setSelectedCode] = useState("");
  const [editingId, setEditingId] = useState("");
  const [form, setForm] = useState({ amount: "", isActive: true });
  const [formError, setFormError] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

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

  useEffect(() => { loadPriceRules(); }, [loadPriceRules]);
  useRealtimeRefresh(loadPriceRules);

  function editPrice(template) {
    const rule = priceRules.find((item) => item.code === template.code);
    setEditingId(rule?.id ?? "");
    setSelectedCode(template.code);
    setForm({ amount: rule ? String(rule.amount) : "", isActive: rule?.isActive ?? true });
    setFormError("");
    setMessage("");
  }

  async function submitPrice(event) {
    event.preventDefault();
    if (saving || !selectedCode) return;
    setSaving(true);
    setFormError("");
    try {
      const payload = { amount: Number(form.amount), isActive: form.isActive };
      if (editingId) await updateManagedDoctorPriceRule(editingId, payload);
      else await createManagedDoctorPriceRule({ code: selectedCode, ...payload });
      setSelectedCode("");
      setMessage("Price saved.");
      await loadPriceRules();
    } catch (requestError) {
      setFormError(getApiError(requestError));
    } finally {
      setSaving(false);
    }
  }

  const visibleTemplates = [
    ...serviceTemplates.filter((template) => template.group === "Appointments"
      || !removedRules.some((rule) => rule.code === template.code)),
    ...priceRules.filter((rule) => !serviceTemplates.some((template) => template.code === rule.code))
      .map((rule) => ({
        ...rule,
        group: (rule.category ?? categoryForCode(rule.code)) === "MEDICAL_REQUEST"
          ? "Certificates & Requests"
          : (rule.category ?? categoryForCode(rule.code)) === "APPOINTMENT" ? "Appointments" : "Other rates",
      })),
  ];
  const selectedItem = visibleTemplates.find((template) => template.code === selectedCode);
  const selectedRule = priceRules.find((rule) => rule.id === editingId);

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
      <section className="surface-card overflow-hidden">
        <div className="border-b border-hairline px-5 py-4">
          <h2 className="text-xl font-semibold tracking-tight text-ink">Price setup list</h2>
          <p className="mt-1 text-sm leading-6 text-ink-soft">
            Choose a service to set its price for your assigned doctor.
          </p>
        </div>
        <div className="grid gap-px bg-canvas-muted md:grid-cols-2">
          {loading ? (
            <div className="bg-white p-5 text-sm font-semibold text-ink-soft">Loading price rules...</div>
          ) : Object.entries(groupTemplates(visibleTemplates)).map(([group, templates]) => (
            <div key={group} className="bg-white p-5">
              <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">{group}</p>
              <div className="mt-3 grid gap-3">
                {templates.map((template) => {
                  const rule = priceRules.find((item) => item.code === template.code);
                  return (
                    <button key={template.code} type="button" onClick={() => editPrice(template)}
                      aria-haspopup="dialog" aria-label={`Edit ${template.name} price`}
                      className="w-full rounded-xl border border-hairline bg-canvas-soft p-3 text-left transition hover:border-brand-300 hover:bg-brand-50/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-semibold text-ink">{template.name}</p>
                          <p className="mt-1 text-xs leading-5 text-ink-soft">
                            {rule ? `${money(rule.amount)} | ${rule.isActive ? "Active" : "Inactive"}` : "No price set"}
                          </p>
                        </div>
                        <span aria-hidden="true" className="text-lg text-ink-soft">›</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </section>
      <FormDialog open={Boolean(selectedItem)} onClose={() => setSelectedCode("")}
        closeDisabled={saving} title={editingId ? "Edit price" : "Set price"} description={selectedItem?.name}
        footer={
          <div className="flex justify-end gap-2">
            <button type="button" disabled={saving} onClick={() => setSelectedCode("")} className="quiet-action px-4 py-2.5 text-sm">Cancel</button>
            <button type="submit" form="secretary-service-price" disabled={saving} className="primary-action px-4 py-2.5 text-sm">
              {saving ? "Saving..." : "Save price"}
            </button>
          </div>
        }>
        <form id="secretary-service-price" onSubmit={submitPrice} className="space-y-5">
          {formError ? <p role="alert" className="rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-sm text-danger-700">{formError}</p> : null}
          <div className="rounded-xl border border-hairline bg-canvas-soft p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">Current price</p>
            <p className="mt-1 text-2xl font-semibold text-ink">{selectedRule ? money(selectedRule.amount) : "No price set"}</p>
            <p className="mt-2 text-sm leading-6 text-ink-soft">{selectedItem?.description}</p>
          </div>
          <label className="block text-sm font-semibold text-ink">
            Amount (PHP)
            <input required min="0.01" max="1000000" step="0.01" type="number" inputMode="decimal" name="amount"
              value={form.amount} disabled={saving} onChange={(event) => setForm((current) => ({ ...current, amount: event.target.value }))}
              className="aesthetic-input mt-1" />
          </label>
          <label className="flex items-center gap-3 rounded-xl border border-hairline px-3 py-3 text-sm font-semibold text-ink">
            <input type="checkbox" name="isActive" checked={form.isActive} disabled={saving}
              onChange={(event) => setForm((current) => ({ ...current, isActive: event.target.checked }))}
              className="h-4 w-4 accent-brand-700" />
            Available for billing
          </label>
          <p className="text-sm leading-6 text-ink-soft">Changes apply to future bills. Existing bills keep their saved charges.</p>
        </form>
      </FormDialog>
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
