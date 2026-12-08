import { SearchableSelect } from "../../components/common/SearchableSelect.jsx";
import { PageHeader } from "../../components/common/PageHeader.jsx";
import { StatusBadge } from "../../components/common/StatusBadge.jsx";
import { LineIcon } from "../../components/navigation/LineIcon.jsx";
import { Link } from "react-router-dom";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import {
  getSensitiveActionError,
  useReverifiedAction,
} from "../../hooks/useReverifiedAction.js";
import {
  archiveManagedUser,
  assignManagedUserRole,
  createManagedUser,
  getManagedUsers,
  recoverManagedUserMfa,
  updateManagedUserStatus,
} from "../../services/adminService.js";
import { getApiError } from "../../services/api.js";
import { Pager } from "../../components/common/Pager.jsx";
import { FormDialog } from "../../components/common/FormDialog.jsx";
import { DoctorSpecializationSelect } from "../../components/common/DoctorSpecializationSelect.jsx";
import { DoctorSpecializationsDialog } from "../../components/common/DoctorSpecializationsDialog.jsx";
import { getPersonnelFieldError, personnelFieldRules } from "../../../../shared/personnelValidation.js";

const initialForm = {
  role: "DOCTOR",
  email: "",
  firstName: "",
  middleName: "",
  lastName: "",
  suffix: "",
  contactNumber: "",
  employeeNumber: "",
  licenseNumber: "",
  specialization: "",
  subSpecialization: "",
  roomNumber: "",
  assignedDoctorId: "",
};

const initialFilters = {
  search: "",
  role: "",
  status: "",
};

const initialRoleAssignmentForm = {
  role: "DOCTOR",
  firstName: "",
  middleName: "",
  lastName: "",
  suffix: "",
  contactNumber: "",
  employeeNumber: "",
  licenseNumber: "",
  specialization: "",
  subSpecialization: "",
  roomNumber: "",
  assignedDoctorId: "",
};

const inputClassName =
  "mt-1 w-full rounded-xl border border-hairline px-3 py-2";

const roleLabels = {
  PATIENT: "Patient",
  DOCTOR: "Doctor",
  DOCTOR_SECRETARY: "Secretary",
  OPD_STAFF: "OPD Staff",
  ADMIN: "Administrator",
};

function roleLabel(role) {
  return roleLabels[role] ?? role.replaceAll("_", " ");
}

function reconcileSpecialty(form, catalog, saved) {
  const historicalParent = saved && form.specialization === saved.specialization;
  if (!catalog.specializations.includes(form.specialization) && !historicalParent) {
    return { ...form, specialization: "", subSpecialization: "" };
  }
  const availableChildren = catalog.subSpecializations[form.specialization] ?? [];
  const historicalChild = historicalParent && form.subSpecialization === saved.subSpecialization;
  return availableChildren.includes(form.subSpecialization) || historicalChild
    ? form : { ...form, subSpecialization: "" };
}

function Field({ label, name, form, onChange, serverError = "", ...inputProps }) {
  const errorId = useId();
  const [validationAttempted, setValidationAttempted] = useState(false);
  const rule = personnelFieldRules[name];
  const validationMessage = getPersonnelFieldError(name, form[name], Boolean(inputProps.required));
  const text = form[name]?.trim() ?? "";
  let fieldError = validationMessage;
  if (!validationAttempted) {
    const incompleteName = rule?.minimum && text.length < rule.minimum && !/\p{N}/u.test(text);
    if (!text || incompleteName) fieldError = "";
    else if (name === "contactNumber") {
      fieldError = /[^0-9]/.test(text) ? "Use digits only in the contact number." : "";
    }
  }
  const error = serverError || fieldError;
  return (
    <label className="text-sm font-medium text-ink">
      {label}
      <input
        name={name}
        value={form[name]}
        ref={(input) => { input?.setCustomValidity(serverError || validationMessage); }}
        onChange={(event) => {
          event.target.setCustomValidity(getPersonnelFieldError(name, event.target.value, Boolean(inputProps.required)));
          onChange(event);
        }}
        onInvalid={() => setValidationAttempted(true)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        maxLength={name === "licenseNumber" ? 100 : rule?.maximum}
        {...(name === "contactNumber" ? { type: "tel", inputMode: "numeric", maxLength: 11, pattern: "[0-9]{11}" } : {})}
        className={inputClassName}
        {...inputProps}
      />
      {error ? <span id={errorId} role="alert" className="mt-1 block text-sm text-danger-700">{error}</span> : null}
    </label>
  );
}

function DoctorSelect({ form, doctors, onChange }) {
  return (
    <label className="text-sm font-medium text-ink">
      Assigned doctor
      <SearchableSelect
        name="assignedDoctorId"
        value={form.assignedDoctorId}
        onChange={onChange}
        className={inputClassName}
        required
      >
        <option value="">Select doctor</option>
        {doctors.map((doctor) => (
          <option key={doctor.id} value={doctor.id}>
            {doctor.name}
            {doctor.specialization ? ` - ${doctor.specialization}` : ""}
          </option>
        ))}
      </SearchableSelect>
    </label>
  );
}

export function AdminUsersPage() {
  const { user: currentUser } = useAuth();
  const archiveUserWithVerification = useReverifiedAction(archiveManagedUser);
  const assignRoleWithVerification = useReverifiedAction(
    assignManagedUserRole,
  );
  const recoverMfaWithVerification = useReverifiedAction(
    recoverManagedUserMfa,
  );
  const updateStatusWithVerification = useReverifiedAction(
    updateManagedUserStatus,
  );
  const [users, setUsers] = useState([]);
  const [userPage, setUserPage] = useState(1);
  const [pageCount, setPageCount] = useState(1);
  const pageRef = useRef(1);
  const usersRequestRef = useRef(0);
  const filterTimerRef = useRef(null);
  const userActionTriggerRef = useRef(null);
  const userSearchRef = useRef(null);
  const [filters, setFilters] = useState(initialFilters);
  const [form, setForm] = useState(initialForm);
  const [showForm, setShowForm] = useState(false);
  const [createError, setCreateError] = useState("");
  const [createEmployeeError, setCreateEmployeeError] = useState("");
  const [managingSpecializations, setManagingSpecializations] = useState(null);
  const [specializationRevision, setSpecializationRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [updatingId, setUpdatingId] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [selectedActionUser, setSelectedActionUser] = useState(null);
  const [showMfaReset, setShowMfaReset] = useState(false);
  const [mfaRecoveryForm, setMfaRecoveryForm] = useState({ reason: "", verifierEmail: "" });
  const [selectedRoleUser, setSelectedRoleUser] = useState(null);
  const [roleAssignmentError, setRoleAssignmentError] = useState("");
  const [roleEmployeeError, setRoleEmployeeError] = useState("");
  const [roleAssignmentForm, setRoleAssignmentForm] = useState(
    initialRoleAssignmentForm,
  );
  const [doctorOptions, setDoctorOptions] = useState([]);
  const [roleAssigning, setRoleAssigning] = useState(false);
  const appliedFilters = useRef(initialFilters);

  useEffect(() => {
    if (userActionTriggerRef.current && !loading && !updatingId && !roleAssigning &&
      !selectedActionUser && !selectedRoleUser && !managingSpecializations) {
      const trigger = document.getElementById(`manage-user-${userActionTriggerRef.current}`);
      (trigger ?? userSearchRef.current)?.focus();
      userActionTriggerRef.current = null;
    }
  }, [selectedActionUser, selectedRoleUser, managingSpecializations, loading, updatingId, roleAssigning]);

  const loadUsers = useCallback(async (activeFilters, requestedPage = pageRef.current) => {
    const request = ++usersRequestRef.current;
    appliedFilters.current = activeFilters;
    setLoading(true);
    setError("");

    try {
      const cleanFilters = Object.fromEntries(
        Object.entries(activeFilters).filter(([, value]) => value),
      );
      const result = await getManagedUsers({ ...cleanFilters, page: requestedPage, pageSize: 10 });
      if (request !== usersRequestRef.current) return;
      setUsers(result.users);
      setPageCount(result.pageInfo.pageCount);
      setUserPage(requestedPage);
      pageRef.current = requestedPage;
    } catch (requestError) {
      if (request === usersRequestRef.current) setError(getApiError(requestError));
    } finally {
      if (request === usersRequestRef.current) setLoading(false);
    }
  }, []);

  const loadDoctorOptions = useCallback(async () => {
    try {
      const doctors = [];
      let page = 1;
      while (true) {
        const result = await getManagedUsers({ role: "DOCTOR", page, pageSize: 50 });
        doctors.push(...result.users);
        if (page >= result.pageInfo.pageCount) break;
        page += 1;
      }
      setDoctorOptions(
        doctors
          .filter((doctor) => doctor.doctorProfileId)
          .map((doctor) => ({
            id: doctor.doctorProfileId,
            name: doctor.name,
            specialization: doctor.specialization,
          })),
      );
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }, []);

  useEffect(() => {
    loadUsers(initialFilters);
    loadDoctorOptions();
    return () => {
      window.clearTimeout(filterTimerRef.current);
      usersRequestRef.current += 1;
    };
  }, [loadDoctorOptions, loadUsers]);

  useRealtimeRefresh(() => {
    loadUsers(appliedFilters.current);
    loadDoctorOptions();
  });

  function updateForm(event) {
    const { name, value } = event.target;
    if (name === "employeeNumber" || name === "role") setCreateEmployeeError("");
    setForm((current) => ({ ...current, [name]: value }));
  }

  function openCreateForm() {
    setMessage("");
    setError("");
    setCreateError("");
    setCreateEmployeeError("");
    setShowForm(true);
  }

  function closeCreateForm() {
    if (saving) return;
    setShowForm(false);
    setCreateError("");
  }

  function updateFilter(event) {
    const { name, value } = event.target;
    const nextFilters = { ...filters, [name]: value };
    setFilters(nextFilters);
    window.clearTimeout(filterTimerRef.current);
    usersRequestRef.current += 1;
    appliedFilters.current = nextFilters;
    pageRef.current = 1;
    if (name === "search") {
      setLoading(true);
      filterTimerRef.current = window.setTimeout(() => loadUsers(nextFilters, 1), 300);
    } else {
      loadUsers(nextFilters, 1);
    }
  }

  function updateRoleAssignmentForm(event) {
    const { name, value } = event.target;
    if (name === "employeeNumber" || name === "role") setRoleEmployeeError("");
    setRoleAssignmentForm((current) => ({ ...current, [name]: value }));
  }

  function buildRoleAssignmentDefaults(user) {
    const nameParts = user.name === user.email ? [] : user.name.split(" ");
    return {
      ...initialRoleAssignmentForm,
      role: ["DOCTOR", "DOCTOR_SECRETARY", "OPD_STAFF"].includes(user.role) ? user.role : "DOCTOR",
      firstName: user.firstName ?? nameParts[0] ?? "",
      middleName: user.middleName ?? "",
      lastName: user.lastName ?? nameParts.slice(1).join(" "),
      suffix: user.suffix ?? "",
      contactNumber: user.contactNumber ?? "",
      employeeNumber: user.employeeNumber ?? "",
      licenseNumber: user.licenseNumber ?? "",
      specialization: user.specialization ?? "",
      subSpecialization: user.subSpecialization ?? "",
      roomNumber: user.roomNumber ?? "",
      assignedDoctorId: user.assignedDoctor?.id ?? "",
    };
  }

  function openRoleAssignment(user) {
    if (user.id === currentUser?.id || user.status === "ARCHIVED") return;
    setMessage("");
    setError("");
    setRoleAssignmentError("");
    setRoleEmployeeError("");
    setSelectedActionUser(null);
    setSelectedRoleUser(user);
    setRoleAssignmentForm(buildRoleAssignmentDefaults(user));
  }

  function closeRoleAssignment() {
    if (roleAssigning) return;
    setSelectedRoleUser(null);
    setRoleAssignmentError("");
  }

  function openUserActions(user) {
    if (user.id === currentUser?.id || user.status === "ARCHIVED" || updatingId) return;
    userActionTriggerRef.current = user.id;
    setMessage("");
    setError("");
    setShowMfaReset(false);
    setSelectedActionUser(user);
  }

  function openUserFromRow(event, user) {
    // Dragging across a row to select an email also ends in a click on that row.
    // Keep the selection in that case; keyboard activation (detail 0) always opens the dialog.
    if (event.detail > 0 && !window.getSelection()?.isCollapsed) return;
    openUserActions(user);
  }

  function closeUserActions() {
    if (updatingId) return;
    setSelectedActionUser(null);
  }

  function openMfaReset() {
    if (!selectedActionUser || selectedActionUser.role === "PATIENT" || updatingId) return;
    setMessage("");
    setError("");
    setMfaRecoveryForm({ reason: "", verifierEmail: "" });
    setShowMfaReset(true);
  }

  function closeMfaReset() {
    if (updatingId) return;
    setShowMfaReset(false);
    setMfaRecoveryForm({ reason: "", verifierEmail: "" });
    setError("");
  }

  async function submitRoleAssignment(event) {
    event.preventDefault();

    if (!selectedRoleUser) {
      setRoleAssignmentError("Select an account from the users list first.");
      return;
    }

    setRoleAssigning(true);
    setRoleAssignmentError("");
    setMessage("");
    setError("");

    try {
      const updatedUser = await assignRoleWithVerification(
        selectedRoleUser.id,
        roleAssignmentForm,
      );
      setSelectedRoleUser(null);
      setUsers((current) =>
        current.map((user) => (user.id === updatedUser.id ? updatedUser : user)),
      );
      setMessage(
        `${updatedUser.email} is now assigned to ${roleLabel(updatedUser.role)}.`,
      );
      await loadUsers(appliedFilters.current);
      await loadDoctorOptions();
    } catch (requestError) {
      if (requestError.response?.data?.details?.field === "employeeNumber") {
        setRoleEmployeeError(getSensitiveActionError(requestError));
      } else setRoleAssignmentError(getSensitiveActionError(requestError));
    } finally {
      setRoleAssigning(false);
    }
  }

  async function submitUser(event) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setMessage("");
    setError("");
    setCreateError("");

    try {
      const createdUser = await createManagedUser(form);
      setMessage(
        createdUser.invitationSent
          ? "Account created. We’ve sent them an email to finish setting up their account."
          : "Personnel account created and linked to the user's existing Supabase account.",
      );
      setForm(initialForm);
      setShowForm(false);
      await loadUsers(filters);
    } catch (requestError) {
      if (requestError.response?.data?.details?.field === "employeeNumber") {
        setCreateEmployeeError(getSensitiveActionError(requestError));
      } else setCreateError(getSensitiveActionError(requestError));
    } finally {
      setSaving(false);
    }
  }

  async function submitFilters(event) {
    event.preventDefault();
    window.clearTimeout(filterTimerRef.current);
    await loadUsers(filters, 1);
  }

  async function changeStatus(userId, status) {
    setUpdatingId(userId);
    setMessage("");
    setError("");

    try {
      const updatedUser = await updateStatusWithVerification(userId, status);
      setSelectedActionUser(updatedUser);
      setUsers((current) =>
        current.map((user) => (user.id === userId ? updatedUser : user)),
      );
      setMessage("User status updated successfully.");
      await loadUsers(appliedFilters.current);
    } catch (requestError) {
      setError(getSensitiveActionError(requestError));
    } finally {
      setUpdatingId("");
    }
  }

  async function archiveUser(userId) {
    const reason = window.prompt(
      "Enter the reason for archiving this user account:",
    );
    if (!reason) {
      return;
    }

    setUpdatingId(userId);
    setMessage("");
    setError("");
    try {
      await archiveUserWithVerification(userId, reason);
      setSelectedActionUser(null);
      setMessage("User account archived successfully.");
      await loadUsers(filters);
    } catch (requestError) {
      setError(getSensitiveActionError(requestError));
    } finally {
      setUpdatingId("");
    }
  }

  async function recoverMfa(event) {
    event.preventDefault();
    if (!selectedActionUser || selectedActionUser.role === "PATIENT" || updatingId) return;
    const user = selectedActionUser;
    setUpdatingId(user.id);
    setMessage("");
    setError("");
    try {
      await recoverMfaWithVerification(
        user.id,
        mfaRecoveryForm.reason.trim(),
        mfaRecoveryForm.verifierEmail.trim(),
      );
      setShowMfaReset(false);
      setMfaRecoveryForm({ reason: "", verifierEmail: "" });
      setMessage("MFA methods were reset and active app sessions were revoked. Personnel access remains blocked until the user enrolls an authenticator again and signs in with it.");
    } catch (requestError) {
      setError(getSensitiveActionError(requestError));
    } finally {
      setUpdatingId("");
    }
  }

  return (
    <section>
      {managingSpecializations ? <DoctorSpecializationsDialog
        initialSpecialization={managingSpecializations.specialization}
        onClose={() => setManagingSpecializations(null)}
        onChanged={(catalog) => {
          setSpecializationRevision((value) => value + 1);
          setForm((current) => reconcileSpecialty(current, catalog));
          setRoleAssignmentForm((current) => reconcileSpecialty(current, catalog, selectedRoleUser));
        }}
      /> : null}
      <PageHeader
        icon="users"
        eyebrow="Administration"
        title="User management"
        description="Create personnel accounts and control access to the e-OPD system."
        actions={
          <>
            <button
              type="button"
              onClick={() => setManagingSpecializations({ specialization: "" })}
              className="quiet-action"
            >
              Manage specializations
            </button>
            <button
              type="button"
              onClick={openCreateForm}
              className="primary-action"
            >
              Add personnel
            </button>
          </>
        }
      />

      {message ? (
        <div className="status-success">{message}</div>
      ) : null}
      {error ? (
        <div className="status-error">{error}</div>
      ) : null}

      {selectedActionUser && !showMfaReset ? (
        <FormDialog open title="Manage user" onClose={closeUserActions} scrollBody>
          <div className="space-y-5">
            <div className="rounded-xl bg-canvas-soft p-4 text-sm">
              <p className="font-semibold text-ink">{selectedActionUser.name}</p>
              <p className="break-all text-ink-soft">{selectedActionUser.email}</p>
              <p className="mt-2 text-ink-soft">{roleLabel(selectedActionUser.role)}</p>
            </div>
            {error ? <p role="alert" className="text-sm text-danger-700">{error}</p> : null}
            {message ? <p role="status" className="text-sm text-ink-soft">{message}</p> : null}
            <fieldset disabled={Boolean(updatingId)} className="space-y-5">
              <label className="block text-sm font-medium text-ink">
                Status
                <SearchableSelect
                  aria-label={`Status for ${selectedActionUser.name}`}
                  value={selectedActionUser.status}
                  onChange={(event) => changeStatus(selectedActionUser.id, event.target.value)}
                  className={inputClassName}
                >
                  <option value="ACTIVE">Active</option>
                  <option value="INACTIVE">Inactive</option>
                  <option value="SUSPENDED">Suspended</option>
                </SearchableSelect>
              </label>
              <div className="overflow-hidden rounded-xl border border-hairline">
                <button
                  type="button"
                  onClick={() => openRoleAssignment(selectedActionUser)}
                  className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-semibold text-ink hover:bg-canvas-soft disabled:opacity-50"
                >
                  Change role <span aria-hidden="true">&#8250;</span>
                </button>
                {selectedActionUser.role !== "PATIENT" ? <button
                  type="button"
                  disabled={!selectedActionUser.clerkLinked}
                  onClick={openMfaReset}
                  className="flex w-full items-center justify-between border-t border-hairline px-4 py-3 text-left text-sm font-semibold text-ink hover:bg-canvas-soft disabled:cursor-not-allowed disabled:text-ink-soft"
                  title={selectedActionUser.clerkLinked
                    ? "Reset MFA after verifying the user's identity"
                    : "The user must accept the Supabase invitation first"}
                >
                  Reset MFA <span aria-hidden="true">&#8250;</span>
                </button> : null}
              </div>
              <button
                type="button"
                onClick={() => archiveUser(selectedActionUser.id)}
                className="w-full rounded-xl border border-danger-200 px-4 py-3 text-left text-sm font-semibold text-danger-600 hover:bg-danger-50 disabled:opacity-50"
              >
                Archive account
              </button>
            </fieldset>
            <div className="flex items-center justify-end gap-3">
              {updatingId ? <p role="status" className="text-sm text-ink-soft">Updating account...</p> : null}
              <button
                type="button"
                disabled={Boolean(updatingId)}
                onClick={closeUserActions}
                className="rounded-xl border border-hairline px-4 py-2 text-sm font-semibold hover:bg-canvas-soft disabled:opacity-50"
              >
                Done
              </button>
            </div>
          </div>
        </FormDialog>
      ) : null}

      {selectedActionUser && showMfaReset ? (
        <FormDialog open title="Reset MFA" onClose={closeMfaReset}>
          <form onSubmit={recoverMfa} className="space-y-5">
            <div className="rounded-xl bg-canvas-soft p-4 text-sm">
              <p className="font-semibold text-ink">{selectedActionUser.name}</p>
              <p className="break-all text-ink-soft">{selectedActionUser.email}</p>
            </div>
            <p className="text-sm leading-6 text-ink-soft">
              Record the offline identity check and the different staff member who verified it.
              Resetting MFA signs this user out of every active device.
            </p>
            {error ? <p role="alert" className="text-sm text-danger-700">{error}</p> : null}
            <fieldset disabled={Boolean(updatingId)} className="space-y-4">
              <label className="block text-sm font-medium text-ink">
                Identity verification
                <textarea
                  value={mfaRecoveryForm.reason}
                  onChange={(event) => setMfaRecoveryForm((current) => ({ ...current, reason: event.target.value }))}
                  className={inputClassName}
                  placeholder="For example, checked a hospital ID in person"
                  maxLength={500}
                  rows={3}
                  required
                />
              </label>
              <label className="block text-sm font-medium text-ink">
                Verifier work email
                <input
                  type="email"
                  value={mfaRecoveryForm.verifierEmail}
                  onChange={(event) => setMfaRecoveryForm((current) => ({ ...current, verifierEmail: event.target.value }))}
                  className={inputClassName}
                  placeholder="another.staff@hospital.example"
                  maxLength={255}
                  required
                />
              </label>
            </fieldset>
            <div className="flex flex-wrap justify-end gap-3">
              <button type="button" onClick={closeMfaReset} disabled={Boolean(updatingId)} className="quiet-action">
                Cancel
              </button>
              <button type="submit" disabled={Boolean(updatingId)} className="primary-action">
                {updatingId ? "Resetting..." : "Reset MFA"}
              </button>
            </div>
          </form>
        </FormDialog>
      ) : null}

      {selectedRoleUser && !managingSpecializations ? (
        <FormDialog
          open
          title="Change role"
          onClose={closeRoleAssignment}
          maxWidthClassName="max-w-3xl"
          scrollBody
        >
          <form onSubmit={submitRoleAssignment} className="space-y-5">
            <div className="rounded-xl bg-canvas-soft p-4 text-sm">
              <p className="font-semibold text-ink">{selectedRoleUser.name}</p>
              <p className="break-all text-ink-soft">{selectedRoleUser.email}</p>
              <p className="mt-2 text-ink-soft">Current role: {roleLabel(selectedRoleUser.role)}</p>
            </div>
            {roleAssignmentError ? <p role="alert" className="text-sm text-danger-700">{roleAssignmentError}</p> : null}
            <fieldset disabled={roleAssigning}>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <label className="text-sm font-medium text-ink">
                  Role
                  <SearchableSelect
                    name="role"
                    value={roleAssignmentForm.role}
                    onChange={updateRoleAssignmentForm}
                    className={inputClassName}
                  >
                    <option value="DOCTOR">Doctor</option>
                    <option value="DOCTOR_SECRETARY">Secretary</option>
                    <option value="OPD_STAFF">OPD Staff</option>
                  </SearchableSelect>
                </label>
                <Field
                  label="First name"
                  name="firstName"
                  form={roleAssignmentForm}
                  onChange={updateRoleAssignmentForm}
                  required
                />
                <Field
                  label="Middle name"
                  name="middleName"
                  form={roleAssignmentForm}
                  onChange={updateRoleAssignmentForm}
                />
                <Field
                  label="Last name"
                  name="lastName"
                  form={roleAssignmentForm}
                  onChange={updateRoleAssignmentForm}
                  required
                />
                <Field
                  label="Suffix"
                  name="suffix"
                  form={roleAssignmentForm}
                  onChange={updateRoleAssignmentForm}
                />
                <Field
                  label="Contact number"
                  name="contactNumber"
                  form={roleAssignmentForm}
                  onChange={updateRoleAssignmentForm}
                  placeholder="09171234567"
                  required
                />

                {roleAssignmentForm.role === "DOCTOR" ? (
                  <>
                    <Field
                      label="License number"
                      name="licenseNumber"
                      form={roleAssignmentForm}
                      onChange={updateRoleAssignmentForm}
                      required={!selectedRoleUser.hasDoctorProfile}
                    />
                    <DoctorSpecializationSelect
                      value={roleAssignmentForm.specialization}
                      subSpecialization={roleAssignmentForm.subSpecialization}
                      onSubSpecializationChange={updateRoleAssignmentForm}
                      refreshKey={specializationRevision}
                      onManage={() => setManagingSpecializations({ specialization: roleAssignmentForm.specialization })}
                      onChange={updateRoleAssignmentForm}
                      className={inputClassName}
                      required={!selectedRoleUser.hasDoctorProfile}
                    />
                    <Field
                      label="Room number"
                      name="roomNumber"
                      form={roleAssignmentForm}
                      onChange={updateRoleAssignmentForm}
                    />
                  </>
                ) : roleAssignmentForm.role === "DOCTOR_SECRETARY" ? (
                  <>
                    <Field
                      label="Employee number"
                      name="employeeNumber"
                      form={roleAssignmentForm}
                      serverError={roleEmployeeError}
                      maxLength={50}
                      onChange={updateRoleAssignmentForm}
                      required={!selectedRoleUser.hasDoctorSecretaryProfile}
                    />
                    <DoctorSelect
                      form={roleAssignmentForm}
                      doctors={doctorOptions}
                      onChange={updateRoleAssignmentForm}
                    />
                  </>
                ) : (
                  <>
                    <Field
                      label="Employee number"
                      name="employeeNumber"
                      form={roleAssignmentForm}
                      serverError={roleEmployeeError}
                      maxLength={50}
                      onChange={updateRoleAssignmentForm}
                      required={!selectedRoleUser.hasOPDStaffProfile}
                    />
                  </>
                )}
              </div>
            </fieldset>
            <div className="flex justify-end gap-3">
              <button type="button" onClick={closeRoleAssignment} disabled={roleAssigning} className="quiet-action">
                Cancel
              </button>
              <button type="submit" disabled={roleAssigning} className="primary-action">
                {roleAssigning ? "Saving..." : "Save role"}
              </button>
            </div>
          </form>
        </FormDialog>
      ) : null}

      {showForm && !managingSpecializations ? (
        <FormDialog
          open
          title="New personnel account"
          description="Patients create their own accounts from the registration page."
          onClose={closeCreateForm}
          maxWidthClassName="max-w-4xl"
          scrollBody
          footer={<div className="space-y-3">
            {createError ? <p role="alert" className="text-sm text-danger-700">{createError}</p> : null}
            <div className="flex flex-wrap justify-end gap-3">
              <button type="button" disabled={saving} onClick={closeCreateForm} className="quiet-action">Cancel</button>
              <button type="submit" form="new-personnel-form" disabled={saving} className="primary-action">
                {saving ? "Creating account..." : "Create account"}
              </button>
            </div>
          </div>}
        >
        <form
          id="new-personnel-form"
          onSubmit={submitUser}
          className="space-y-5"
        >
          <fieldset disabled={saving} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <label className="text-sm font-medium text-ink">
              Role
              <SearchableSelect
                name="role"
                value={form.role}
                onChange={updateForm}
                className={inputClassName}
              >
                <option value="DOCTOR">Doctor</option>
                <option value="DOCTOR_SECRETARY">Secretary</option>
                <option value="OPD_STAFF">OPD Staff</option>
                <option value="ADMIN">Administrator</option>
              </SearchableSelect>
            </label>
            <Field
              label="First name"
              name="firstName"
              form={form}
              onChange={updateForm}
              required
            />
            <Field
              label="Middle name"
              name="middleName"
              form={form}
              onChange={updateForm}
            />
            <Field
              label="Last name"
              name="lastName"
              form={form}
              onChange={updateForm}
              required
            />
            <Field
              label="Suffix"
              name="suffix"
              form={form}
              onChange={updateForm}
            />
            <Field
              label="Contact number"
              name="contactNumber"
              form={form}
              onChange={updateForm}
              placeholder="09171234567"
              required
            />
            <Field
              label="Email address"
              name="email"
              form={form}
              onChange={updateForm}
              type="email"
              required
            />
            {form.role === "DOCTOR" ? (
              <>
                <Field
                  label="License number"
                  name="licenseNumber"
                  form={form}
                  onChange={updateForm}
                  required
                />
                <DoctorSpecializationSelect
                  value={form.specialization}
                  subSpecialization={form.subSpecialization}
                  onSubSpecializationChange={updateForm}
                  refreshKey={specializationRevision}
                  onManage={() => setManagingSpecializations({ specialization: form.specialization })}
                  onChange={updateForm}
                  className={inputClassName}
                  required
                />
                <Field
                  label="Room number"
                  name="roomNumber"
                  form={form}
                  onChange={updateForm}
                />
              </>
            ) : form.role === "DOCTOR_SECRETARY" ? (
              <>
                <Field
                  label="Employee number"
                  name="employeeNumber"
                  form={form}
                  serverError={createEmployeeError}
                  maxLength={50}
                  onChange={updateForm}
                  required
                />
                <DoctorSelect
                  form={form}
                  doctors={doctorOptions}
                  onChange={updateForm}
                />
              </>
            ) : (
              <>
                <Field
                  label="Employee number"
                  name="employeeNumber"
                  form={form}
                  serverError={createEmployeeError}
                  maxLength={50}
                  onChange={updateForm}
                  required
                />
              </>
            )}
          </fieldset>
        </form>
        </FormDialog>
      ) : null}

      <form
        onSubmit={submitFilters}
        className="mt-6 grid gap-3 rounded-2xl border border-hairline bg-white p-4 sm:grid-cols-[1fr_180px_180px]"
      >
        <input
          ref={userSearchRef}
          name="search"
          aria-label="Filter users by name or email"
          placeholder="Search name or email"
          value={filters.search}
          onChange={updateFilter}
          className="rounded-xl border border-hairline px-3 py-2"
        />
        <SearchableSelect
          name="role"
          aria-label="Filter users by role"
          value={filters.role}
          onChange={updateFilter}
          className="rounded-xl border border-hairline px-3 py-2"
        >
          <option value="">All roles</option>
          <option value="PATIENT">Patient</option>
          <option value="DOCTOR">Doctor</option>
          <option value="DOCTOR_SECRETARY">Secretary</option>
          <option value="OPD_STAFF">OPD Staff</option>
          <option value="ADMIN">Administrator</option>
        </SearchableSelect>
        <SearchableSelect
          name="status"
          aria-label="Filter users by status"
          value={filters.status}
          onChange={updateFilter}
          className="rounded-xl border border-hairline px-3 py-2"
        >
          <option value="">All status</option>
          <option value="ACTIVE">Active</option>
          <option value="INACTIVE">Inactive</option>
          <option value="SUSPENDED">Suspended</option>
          <option value="ARCHIVED">Archived</option>
        </SearchableSelect>
      </form>

      <div className="mt-5 overflow-x-auto rounded-2xl border border-hairline bg-white">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-canvas-soft text-xs font-semibold uppercase tracking-wide text-ink-soft">
            <tr>
              <th className="px-4 py-3">User</th>
              <th className="px-4 py-3">Role</th>
              <th className="px-4 py-3">Contact</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Created</th>
              <th className="w-12 px-4 py-3"><span className="sr-only">Open account</span></th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td className="px-4 py-6 text-ink-soft" colSpan="6">
                  Loading users...
                </td>
              </tr>
            ) : null}
            {!loading && users.length === 0 ? (
              <tr>
                <td className="px-4 py-6 text-ink-soft" colSpan="6">
                  No users match the selected filters.
                </td>
              </tr>
            ) : null}
            {!loading
              ? users.map((user) => {
                  const isCurrentUser = user.id === currentUser?.id;
                  const isArchived = user.status === "ARCHIVED";
                  const isManageable = !isCurrentUser && !isArchived;
                  return (
                    <tr
                      key={user.id}
                      onClick={isManageable ? (event) => openUserFromRow(event, user) : undefined}
                      className={`border-t border-hairline ${isManageable ? "cursor-pointer transition hover:bg-canvas-soft" : ""}`}
                    >
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          {isManageable ? (
                            <button
                              id={`manage-user-${user.id}`}
                              type="button"
                              aria-haspopup="dialog"
                              disabled={Boolean(updatingId)}
                              className="rounded-md text-left font-semibold text-ink hover:underline focus-visible:outline-2 focus-visible:outline-brand-600 disabled:cursor-wait"
                            >
                              {user.name}
                            </button>
                          ) : (
                            <span className={`font-semibold ${isArchived ? "text-ink-soft" : "text-ink"}`}>
                              {user.name}
                            </span>
                          )}
                          {isCurrentUser ? (
                            <span className="rounded-full bg-canvas-muted px-2 py-0.5 text-xs font-semibold text-ink-soft">
                              You
                            </span>
                          ) : null}
                        </div>
                        <p className="break-all text-sm text-ink-soft">{user.email}</p>
                      </td>
                      <td className="px-4 py-3">{roleLabel(user.role)}</td>
                      <td className="px-4 py-3 text-ink-soft">{user.contactNumber ?? "Not provided"}</td>
                      <td className="px-4 py-3">
                        <StatusBadge kind="account" status={user.status} />
                      </td>
                      <td className="px-4 py-3 text-ink-soft">{new Date(user.createdAt).toLocaleDateString()}</td>
                      <td className="px-4 py-3">
                        {isManageable ? (
                          <LineIcon name="chevronRight" className="block h-4 w-4 text-ink-soft" />
                        ) : null}
                      </td>
                    </tr>
                  );
                })
              : null}
          </tbody>
        </table>
      </div>
      {users.some((user) => user.status === "ARCHIVED") ? (
        <p className="mt-3 text-sm text-ink-soft">
          Archived accounts are restored from the{" "}
          <Link to="/admin/archives" className="font-semibold text-brand-800 underline-offset-2 hover:underline">
            Archives page
          </Link>
          .
        </p>
      ) : null}
      <Pager
        className="mt-3"
        itemName="users"
        page={userPage}
        pageCount={pageCount}
        hasPrevious={!loading && userPage > 1}
        hasNext={!loading && userPage < pageCount}
        onPrevious={() => loadUsers(appliedFilters.current, userPage - 1)}
        onNext={() => loadUsers(appliedFilters.current, userPage + 1)}
      />
    </section>
  );
}
