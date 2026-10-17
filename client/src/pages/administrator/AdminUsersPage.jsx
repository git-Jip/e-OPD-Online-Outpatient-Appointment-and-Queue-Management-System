import { useCallback, useEffect, useRef, useState } from "react";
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
import { FormDialog } from "../../components/common/FormDialog.jsx";
import { Pager } from "../../components/common/Pager.jsx";

/* The archive endpoint records a reason with the administrator's name;
   the dialog only confirms, so the origin of the action is what is kept. */
const archiveReason = "Archived from user management.";

/* The directory is read a screenful at a time, so the list is paged. */
const usersPerPage = 10;

const initialForm = {
  role: "DOCTOR",
  email: "",
  firstName: "",
  middleName: "",
  lastName: "",
  suffix: "",
  contactNumber: "",
  employeeNumber: "",
  position: "",
  licenseNumber: "",
  specialization: "",
  department: "Outpatient Department",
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
  position: "",
  licenseNumber: "",
  specialization: "",
  department: "Outpatient Department",
  roomNumber: "",
  assignedDoctorId: "",
};

const inputClassName =
  "mt-1 w-full rounded-xl border border-hairline px-3 py-2";

function Field({ label, name, form, onChange, ...inputProps }) {
  return (
    <label className="text-sm font-medium text-ink">
      {label}
      <input
        name={name}
        value={form[name]}
        onChange={onChange}
        className={inputClassName}
        {...inputProps}
      />
    </label>
  );
}

function DoctorSelect({ form, doctors, onChange }) {
  return (
    <label className="text-sm font-medium text-ink">
      Assigned doctor
      <select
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
      </select>
    </label>
  );
}

export function AdminUsersPage() {
  const { user: currentUser } = useAuth();
  const archiveUserWithVerification = useReverifiedAction(archiveManagedUser);
  const assignRoleWithVerification = useReverifiedAction(
    assignManagedUserRole,
  );
  const createUserWithVerification = useReverifiedAction(createManagedUser);
  const recoverMfaWithVerification = useReverifiedAction(
    recoverManagedUserMfa,
  );
  const updateStatusWithVerification = useReverifiedAction(
    updateManagedUserStatus,
  );
  const [users, setUsers] = useState([]);
  const [filters, setFilters] = useState(initialFilters);
  const [form, setForm] = useState(initialForm);
  const [showForm, setShowForm] = useState(false);
  /* The repeated Archive and Reset MFA links are gone from the rows: both are
     the same action on any number of accounts, so they are done once from the
     toolbar over the ticked ones. */
  const [selectedUserIds, setSelectedUserIds] = useState([]);
  const [userPage, setUserPage] = useState(1);
  const [bulkAction, setBulkAction] = useState("");
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [mfaDialogOpen, setMfaDialogOpen] = useState(false);
  const [mfaReason, setMfaReason] = useState("");
  const [bulkError, setBulkError] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [updatingId, setUpdatingId] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [roleSearchEmail, setRoleSearchEmail] = useState("");
  const [roleSearchResult, setRoleSearchResult] = useState(null);
  const [roleAssignmentForm, setRoleAssignmentForm] = useState(
    initialRoleAssignmentForm,
  );
  const [doctorOptions, setDoctorOptions] = useState([]);
  const [roleSearchLoading, setRoleSearchLoading] = useState(false);
  const [roleAssigning, setRoleAssigning] = useState(false);
  const appliedFilters = useRef(initialFilters);

  const loadUsers = useCallback(async (activeFilters) => {
    appliedFilters.current = activeFilters;
    setLoading(true);
    setError("");

    try {
      const cleanFilters = Object.fromEntries(
        Object.entries(activeFilters).filter(([, value]) => value),
      );
      setUsers(await getManagedUsers(cleanFilters));
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadDoctorOptions = useCallback(async () => {
    try {
      const doctors = await getManagedUsers({ role: "DOCTOR" });
      setDoctorOptions(
        doctors
          .filter((doctor) => doctor.doctorProfileId)
          .map((doctor) => ({
            id: doctor.doctorProfileId,
            name: doctor.name,
            specialization: doctor.position,
          })),
      );
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }, []);

  useEffect(() => {
    loadUsers(initialFilters);
    loadDoctorOptions();
  }, [loadDoctorOptions, loadUsers]);

  useRealtimeRefresh(() => {
    loadUsers(appliedFilters.current);
    loadDoctorOptions();
  });

  function updateForm(event) {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
  }

  function updateFilter(event) {
    const { name, value } = event.target;
    setFilters((current) => ({ ...current, [name]: value }));
  }

  function updateRoleAssignmentForm(event) {
    const { name, value } = event.target;
    setRoleAssignmentForm((current) => ({ ...current, [name]: value }));
  }

  function buildRoleAssignmentDefaults(user) {
    const nameParts = user.name === user.email ? [] : user.name.split(" ");
    return {
      ...initialRoleAssignmentForm,
      firstName: nameParts[0] ?? "",
      lastName: nameParts.slice(1).join(" ") || "",
      contactNumber: user.contactNumber ?? "",
      assignedDoctorId: user.assignedDoctor?.id ?? "",
    };
  }

  async function searchAssignableUser(event) {
    event.preventDefault();
    const email = roleSearchEmail.trim().toLowerCase();
    setMessage("");
    setError("");
    setRoleSearchResult(null);

    if (!email) {
      setError("Enter the email address of the account you want to update.");
      return;
    }

    setRoleSearchLoading(true);

    try {
      const matches = await getManagedUsers({ search: email });
      const exactMatch =
        matches.find((user) => user.email.toLowerCase() === email) ?? null;

      if (!exactMatch) {
        setError(`No account was found for ${email}.`);
        setRoleAssignmentForm(initialRoleAssignmentForm);
        return;
      }

      if (exactMatch.id === currentUser?.id) {
        setError("You cannot change your own role.");
        setRoleAssignmentForm(initialRoleAssignmentForm);
        return;
      }

      setRoleSearchResult(exactMatch);
      setRoleAssignmentForm(buildRoleAssignmentDefaults(exactMatch));
      setMessage("Account found. Review the profile details, then assign a role.");
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setRoleSearchLoading(false);
    }
  }

  async function submitRoleAssignment(event) {
    event.preventDefault();

    if (!roleSearchResult) {
      setError("Search for an existing user account before assigning a role.");
      return;
    }

    setRoleAssigning(true);
    setMessage("");
    setError("");

    try {
      const updatedUser = await assignRoleWithVerification(
        roleSearchResult.id,
        roleAssignmentForm,
      );
      setRoleSearchResult(updatedUser);
      setUsers((current) =>
        current.map((user) => (user.id === updatedUser.id ? updatedUser : user)),
      );
      setMessage(
        `${updatedUser.email} is now assigned to ${updatedUser.role.replaceAll("_", " ")}.`,
      );
      await loadUsers(filters);
    } catch (requestError) {
      setError(getSensitiveActionError(requestError));
    } finally {
      setRoleAssigning(false);
    }
  }

  async function submitUser(event) {
    event.preventDefault();
    setSaving(true);
    setMessage("");
    setError("");

    try {
      const createdUser = await createUserWithVerification(form);
      setMessage(
        createdUser.invitationSent
          ? "Personnel account created. Clerk sent a secure account invitation to the user."
          : "Personnel account created and linked to the user's existing Clerk account.",
      );
      setForm(initialForm);
      setShowForm(false);
      await loadUsers(filters);
    } catch (requestError) {
      setError(getSensitiveActionError(requestError));
    } finally {
      setSaving(false);
    }
  }

  async function submitFilters(event) {
    event.preventDefault();
    // A new search starts at the top of its own results.
    setUserPage(1);
    setSelectedUserIds([]);
    await loadUsers(filters);
  }

  async function changeStatus(userId, status) {
    setUpdatingId(userId);
    setMessage("");
    setError("");

    try {
      const updatedUser = await updateStatusWithVerification(userId, status);
      setUsers((current) =>
        current.map((user) => (user.id === userId ? updatedUser : user)),
      );
      setMessage("User status updated successfully.");
    } catch (requestError) {
      setError(getSensitiveActionError(requestError));
    } finally {
      setUpdatingId("");
    }
  }

  const selectedUsers = users.filter((user) =>
    selectedUserIds.includes(user.id),
  );
  /* The account signed in now is never a target: an administrator archiving
     themselves would lock the console. */
  const userPageCount = Math.max(1, Math.ceil(users.length / usersPerPage));
  /* A search can shorten the list under the open page, so the shown page is
     clamped rather than landing on nothing. */
  const currentUserPage = Math.min(userPage, userPageCount);
  const pagedUsers = users.slice(
    (currentUserPage - 1) * usersPerPage,
    currentUserPage * usersPerPage,
  );
  /* Select-all covers the page in view, not records the administrator cannot
     see; the account signed in now is never a target. */
  const selectableUsers = pagedUsers.filter(
    (user) => user.id !== currentUser?.id,
  );
  const mfaTargets = selectedUsers.filter((user) => user.clerkLinked);

  function toggleUserSelection(userId) {
    setSelectedUserIds((current) =>
      current.includes(userId)
        ? current.filter((id) => id !== userId)
        : [...current, userId],
    );
  }

  async function archiveSelected() {
    if (selectedUsers.length === 0) return;

    setMessage("");
    setError("");
    setBulkError("");
    setBulkAction("ARCHIVE");

    const archived = [];
    const refusals = [];

    for (const user of selectedUsers) {
      try {
        await archiveUserWithVerification(user.id, archiveReason);
        archived.push(user);
      } catch (requestError) {
        refusals.push(`${user.name}: ${getSensitiveActionError(requestError)}`);
      }
    }

    setBulkAction("");

    if (archived.length > 0) {
      setSelectedUserIds([]);
      setConfirmArchive(false);
      setMessage(
        archived.length === 1
          ? `${archived[0].name} was archived and moved to Archives.`
          : `${archived.length} accounts were archived and moved to Archives.`,
      );
      await loadUsers(filters);
    }

    if (refusals.length > 0) {
      setBulkError(refusals.join(" "));
    }
  }

  async function resetMfaForSelected() {
    if (mfaTargets.length === 0 || mfaReason.trim().length === 0) return;

    setMessage("");
    setError("");
    setBulkError("");
    setBulkAction("MFA");

    const reset = [];
    const refusals = [];

    for (const user of mfaTargets) {
      try {
        await recoverMfaWithVerification(user.id, mfaReason.trim());
        reset.push(user);
      } catch (requestError) {
        refusals.push(`${user.name}: ${getSensitiveActionError(requestError)}`);
      }
    }

    setBulkAction("");

    if (reset.length > 0) {
      setSelectedUserIds([]);
      setMfaDialogOpen(false);
      setMfaReason("");
      setMessage(
        `MFA was reset for ${reset.length} ${
          reset.length === 1 ? "account" : "accounts"
        } and every active session was revoked. Personnel stay locked out until they enroll an authenticator again.`,
      );
      await loadUsers(filters);
    }

    if (refusals.length > 0) {
      setBulkError(refusals.join(" "));
    }
  }

  return (
    <section>
      <div className="admin-hero-card flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-(--hero-eyebrow)">
            Administration
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">User management</h1>
          <p className="mt-2 text-(--hero-body)">
            Create personnel accounts and control access to the e-OPD system.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowForm((visible) => !visible)}
          className="primary-action"
        >
          Add personnel
        </button>
      </div>

      {message ? (
        <div className="status-success">{message}</div>
      ) : null}
      {error && !showForm ? (
        <div className="status-error">{error}</div>
      ) : null}

      <div className="mt-6 rounded-[1.75rem] border border-white/75 bg-white/80 p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-accent-700">
              Grant access
            </p>
              <h2 className="mt-2 text-xl font-semibold tracking-tight text-ink">
              Assign Doctor, Doctor Secretary, or OPD Staff role
            </h2>
            <p className="mt-1 text-sm leading-6 text-ink-soft">
              Search an existing account by email, then grant a staff role and
              create the linked profile if it does not exist yet.
            </p>
          </div>
        </div>

        <form
          onSubmit={searchAssignableUser}
          className="mt-5 grid gap-3 sm:grid-cols-[1fr_auto]"
        >
          <input
            type="email"
            value={roleSearchEmail}
            onChange={(event) => setRoleSearchEmail(event.target.value)}
            placeholder="Search by email, e.g. tproto128@gmail.com"
            className="aesthetic-input"
          />
          <button
            type="submit"
            disabled={roleSearchLoading}
            className="primary-action px-6"
          >
            {roleSearchLoading ? "Searching..." : "Find account"}
          </button>
        </form>

        {roleSearchResult ? (
          <form onSubmit={submitRoleAssignment} className="mt-5 space-y-5">
            <div className="rounded-2xl border border-brand-100 bg-brand-50/60 p-4">
              <div className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                    Account
                  </p>
                  <p className="mt-1 font-semibold text-ink">
                    {roleSearchResult.name}
                  </p>
                  <p className="text-ink-soft">{roleSearchResult.email}</p>
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                    Current role
                  </p>
                  <p className="mt-1 font-semibold text-ink">
                    {roleSearchResult.role.replaceAll("_", " ")}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                    Status
                  </p>
                  <p className="mt-1 font-semibold text-ink">
                    {roleSearchResult.status}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                    Existing profiles
                  </p>
                  <p className="mt-1 text-ink">
                    {[
                      roleSearchResult.hasPatientProfile ? "Patient" : null,
                      roleSearchResult.hasDoctorProfile ? "Doctor" : null,
                      roleSearchResult.hasDoctorSecretaryProfile
                        ? "Doctor Secretary"
                        : null,
                      roleSearchResult.hasOPDStaffProfile ? "OPD Staff" : null,
                      roleSearchResult.hasAdministratorProfile ? "Admin" : null,
                    ]
                      .filter(Boolean)
                      .join(", ") || "None"}
                  </p>
                </div>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <label className="text-sm font-medium text-ink">
                Assign role
                <select
                  name="role"
                  value={roleAssignmentForm.role}
                  onChange={updateRoleAssignmentForm}
                  className={inputClassName}
                >
                  <option value="DOCTOR">Doctor</option>
                  <option value="DOCTOR_SECRETARY">Doctor Secretary</option>
                  <option value="OPD_STAFF">OPD Staff</option>
                </select>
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
                    required={!roleSearchResult.hasDoctorProfile}
                  />
                  <Field
                    label="Specialization"
                    name="specialization"
                    form={roleAssignmentForm}
                    onChange={updateRoleAssignmentForm}
                    required={!roleSearchResult.hasDoctorProfile}
                  />
                  <Field
                    label="Department"
                    name="department"
                    form={roleAssignmentForm}
                    onChange={updateRoleAssignmentForm}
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
                    onChange={updateRoleAssignmentForm}
                    required={!roleSearchResult.hasDoctorSecretaryProfile}
                  />
                  <Field
                    label="Position"
                    name="position"
                    form={roleAssignmentForm}
                    onChange={updateRoleAssignmentForm}
                    placeholder="Doctor Secretary"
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
                    onChange={updateRoleAssignmentForm}
                    required={!roleSearchResult.hasOPDStaffProfile}
                  />
                  <Field
                    label="Position"
                    name="position"
                    form={roleAssignmentForm}
                    onChange={updateRoleAssignmentForm}
                    placeholder="OPD Staff"
                  />
                </>
              )}
            </div>

            <button
              type="submit"
              disabled={roleAssigning}
              className="primary-action px-6"
            >
              {roleAssigning ? "Assigning..." : "Assign Role"}
            </button>
          </form>
        ) : null}
      </div>

      <FormDialog
        open={showForm}
        onClose={() => setShowForm(false)}
        title="New personnel account"
        description="Patients create their own accounts from the registration page."
        maxWidthClassName="max-w-3xl"
      >
        <form onSubmit={submitUser}>
          {error ? (
            <p
              role="alert"
              className="mb-4 rounded-lg border border-danger-200 bg-danger-50 px-3 py-2 text-sm font-semibold text-danger-700"
            >
              {error}
            </p>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-sm font-medium text-ink">
              Role
              <select
                name="role"
                value={form.role}
                onChange={updateForm}
                className={inputClassName}
              >
                <option value="DOCTOR">Doctor</option>
                <option value="DOCTOR_SECRETARY">Doctor Secretary</option>
                <option value="OPD_STAFF">OPD Staff</option>
                <option value="ADMIN">Administrator</option>
              </select>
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
                <Field
                  label="Specialization"
                  name="specialization"
                  form={form}
                  onChange={updateForm}
                  required
                />
                <Field
                  label="Department"
                  name="department"
                  form={form}
                  onChange={updateForm}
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
                  onChange={updateForm}
                  required
                />
                <Field
                  label="Position"
                  name="position"
                  form={form}
                  onChange={updateForm}
                  placeholder="Doctor Secretary"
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
                  onChange={updateForm}
                  required
                />
                <Field
                  label="Position"
                  name="position"
                  form={form}
                  onChange={updateForm}
                  placeholder={
                    form.role === "ADMIN"
                      ? "System Administrator"
                      : "OPD Staff"
                  }
                />
              </>
            )}
          </div>

          <p className="mt-5 rounded-xl border border-brand-200 bg-brand-50 p-3 text-sm leading-6 text-brand-900">
            Clerk sends the personnel member a secure invitation. They create
            their own password and enroll in the required multi-factor
            authentication during account setup.
          </p>

          <div className="mt-4 flex justify-end gap-2 border-t border-hairline pt-4">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              disabled={saving}
              className="quiet-action px-4 py-2 text-sm disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              disabled={saving}
              className="rounded-full bg-accent-cta px-5 py-2 text-sm font-semibold text-white hover:bg-accent-700 disabled:opacity-50"
            >
              {saving ? "Creating account..." : "Create account"}
            </button>
          </div>
        </form>
      </FormDialog>

      <form
        onSubmit={submitFilters}
        className="mt-6 grid gap-3 rounded-2xl border border-hairline bg-white p-4 sm:grid-cols-[1fr_180px_180px_auto]"
      >
        <input
          name="search"
          placeholder="Search name or email"
          value={filters.search}
          onChange={updateFilter}
          className="rounded-xl border border-hairline px-3 py-2"
        />
        <select
          name="role"
          value={filters.role}
          onChange={updateFilter}
          className="rounded-xl border border-hairline px-3 py-2"
        >
          <option value="">All roles</option>
          <option value="PATIENT">Patient</option>
          <option value="DOCTOR">Doctor</option>
          <option value="DOCTOR_SECRETARY">Doctor Secretary</option>
          <option value="OPD_STAFF">OPD Staff</option>
          <option value="ADMIN">Administrator</option>
        </select>
        <select
          name="status"
          value={filters.status}
          onChange={updateFilter}
          className="rounded-xl border border-hairline px-3 py-2"
        >
          <option value="">All statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="INACTIVE">Inactive</option>
          <option value="SUSPENDED">Suspended</option>
        </select>
        <button className="rounded-xl border border-hairline px-4 py-2 font-semibold hover:bg-canvas-soft">
          Search
        </button>
      </form>

      <div className="mt-5 overflow-hidden rounded-2xl border border-hairline bg-white">
        {selectableUsers.length > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline bg-canvas-soft/70 px-4 py-3">
            <label className="flex items-center gap-3 text-sm font-medium text-ink-soft">
              <input
                type="checkbox"
                checked={
                  selectableUsers.length > 0 &&
                  selectableUsers.every((user) =>
                    selectedUserIds.includes(user.id),
                  )
                }
                onChange={(event) =>
                  setSelectedUserIds(
                    event.target.checked
                      ? selectableUsers.map((user) => user.id)
                      : [],
                  )
                }
                className="h-4 w-4 accent-[var(--color-accent-cta)]"
              />
              {selectedUserIds.length > 0
                ? `${selectedUserIds.length} selected`
                : "Select accounts"}
            </label>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={mfaTargets.length === 0 || Boolean(bulkAction)}
                onClick={() => {
                  setBulkError("");
                  setMfaDialogOpen(true);
                }}
                title={
                  selectedUserIds.length > 0 && mfaTargets.length === 0
                    ? "None of the selected accounts has accepted their invitation yet"
                    : "Reset MFA after verifying identity"
                }
                className="quiet-action h-9 px-4 py-0 text-sm disabled:opacity-50"
              >
                Reset MFA
                {mfaTargets.length > 0 ? ` (${mfaTargets.length})` : ""}
              </button>
              <button
                type="button"
                disabled={selectedUserIds.length === 0 || Boolean(bulkAction)}
                onClick={() => {
                  setBulkError("");
                  setConfirmArchive(true);
                }}
                className="inline-flex h-9 items-center rounded-full border border-danger-200 px-4 text-sm font-semibold text-danger-700 transition hover:bg-danger-50 disabled:opacity-50"
              >
                Archive
                {selectedUserIds.length > 0 ? ` (${selectedUserIds.length})` : ""}
              </button>
            </div>
          </div>
        ) : null}

        <div className="overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-canvas-soft text-ink-soft">
            <tr>
              <th className="w-10 px-4 py-3" />
              <th className="px-4 py-3">User</th>
              <th className="px-4 py-3">Role</th>
              <th className="px-4 py-3">Contact</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Created</th>
              <th className="px-4 py-3">Access control</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td className="px-4 py-6 text-ink-soft" colSpan="7">
                  Loading users...
                </td>
              </tr>
            ) : null}
            {!loading && users.length === 0 ? (
              <tr>
                <td className="px-4 py-6 text-ink-soft" colSpan="7">
                  No users match the selected filters.
                </td>
              </tr>
            ) : null}
            {!loading
              ? pagedUsers.map((user) => (
                  <tr key={user.id} className="border-t border-hairline">
                    <td className="px-4 py-3">
                      {user.id === currentUser?.id ? (
                        <span className="block h-4 w-4" />
                      ) : (
                        <input
                          type="checkbox"
                          aria-label={`Select ${user.name}`}
                          checked={selectedUserIds.includes(user.id)}
                          onChange={() => toggleUserSelection(user.id)}
                          className="h-4 w-4 accent-[var(--color-accent-cta)]"
                        />
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-ink-soft">{user.name}</p>
                      <p className="text-ink-soft">{user.email}</p>
                    </td>
                    <td className="px-4 py-3">
                      {user.role.replaceAll("_", " ")}
                    </td>
                    <td className="px-4 py-3 text-ink-soft">
                      {user.contactNumber ?? "Not provided"}
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-full bg-canvas-muted px-2 py-1 text-xs font-semibold">
                        {user.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-ink-soft">
                      {new Date(user.createdAt).toLocaleDateString()}
                    </td>
                    <td className="px-4 py-3">
                      {user.id === currentUser?.id ? (
                        <span className="text-ink-soft">Current account</span>
                      ) : (
                        <select
                          aria-label={`Status for ${user.name}`}
                          value={user.status}
                          disabled={updatingId === user.id}
                          onChange={(event) =>
                            changeStatus(user.id, event.target.value)
                          }
                          className="rounded-lg border border-hairline px-2 py-1 disabled:opacity-50"
                        >
                          <option value="ACTIVE">Active</option>
                          <option value="INACTIVE">Inactive</option>
                          <option value="SUSPENDED">Suspended</option>
                        </select>
                      )}
                    </td>
                  </tr>
                ))
              : null}
          </tbody>
        </table>
        </div>

        {!loading && users.length > usersPerPage ? (
          <Pager
            className="border-t border-hairline px-5 py-3"
            itemName="accounts"
            page={currentUserPage}
            pageCount={userPageCount}
            hasPrevious={currentUserPage > 1}
            hasNext={currentUserPage < userPageCount}
            onPrevious={() => setUserPage(currentUserPage - 1)}
            onNext={() => setUserPage(currentUserPage + 1)}
          />
        ) : null}
      </div>

      <FormDialog
        open={confirmArchive}
        onClose={() => {
          setConfirmArchive(false);
          setBulkError("");
        }}
        title={
          selectedUserIds.length === 1
            ? `Archive ${selectedUsers[0]?.name ?? "this account"}`
            : `Archive ${selectedUserIds.length} accounts`
        }
        description="They leave the user list and move to Archives, where an administrator can restore them. Their records are untouched."
      >
        <div className="space-y-4">
          {bulkError ? (
            <p
              role="alert"
              className="rounded-lg border border-danger-200 bg-danger-50 px-3 py-2 text-sm font-semibold text-danger-700"
            >
              {bulkError}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={Boolean(bulkAction)}
              onClick={() => {
                setConfirmArchive(false);
                setBulkError("");
              }}
              className="quiet-action px-4 py-2 text-sm disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={Boolean(bulkAction)}
              onClick={archiveSelected}
              className="inline-flex items-center rounded-full bg-danger-600 px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
            >
              {bulkAction === "ARCHIVE" ? "Archiving..." : "Archive accounts"}
            </button>
          </div>
        </div>
      </FormDialog>

      <FormDialog
        open={mfaDialogOpen}
        onClose={() => {
          setMfaDialogOpen(false);
          setBulkError("");
        }}
        title={`Reset MFA for ${mfaTargets.length} ${
          mfaTargets.length === 1 ? "account" : "accounts"
        }`}
        description="This signs the user out of every active device. Personnel cannot sign in again until they enroll an authenticator."
      >
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            resetMfaForSelected();
          }}
        >
          {bulkError ? (
            <p
              role="alert"
              className="rounded-lg border border-danger-200 bg-danger-50 px-3 py-2 text-sm font-semibold text-danger-700"
            >
              {bulkError}
            </p>
          ) : null}
          <div>
            <label
              htmlFor="mfa-reason"
              className="text-sm font-semibold text-ink"
            >
              How was their identity verified?
            </label>
            <textarea
              id="mfa-reason"
              required
              rows={3}
              maxLength={500}
              value={mfaReason}
              onChange={(event) => setMfaReason(event.target.value)}
              placeholder="Example: company ID checked in person at the OPD office"
              className="mt-2 w-full rounded-lg border border-hairline px-3 py-2 text-sm"
            />
            <p className="mt-1 text-xs text-ink-soft">
              Recorded against your name for every account you reset.
            </p>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={Boolean(bulkAction)}
              onClick={() => {
                setMfaDialogOpen(false);
                setBulkError("");
              }}
              className="quiet-action px-4 py-2 text-sm disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              disabled={Boolean(bulkAction) || mfaReason.trim().length === 0}
              className="primary-action rounded-full px-5 py-2.5 text-sm disabled:opacity-60"
            >
              {bulkAction === "MFA" ? "Resetting..." : "Reset MFA"}
            </button>
          </div>
        </form>
      </FormDialog>
    </section>
  );
}
