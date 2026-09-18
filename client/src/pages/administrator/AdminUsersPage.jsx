import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../../contexts/AuthContext.jsx";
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
  bookingMode: "BY_SCHEDULE",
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
  bookingMode: "BY_SCHEDULE",
  assignedDoctorId: "",
};

const inputClassName =
  "mt-1 w-full rounded-xl border border-slate-300 px-3 py-2";

function Field({ label, name, form, onChange, ...inputProps }) {
  return (
    <label className="text-sm font-medium text-slate-700">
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
    <label className="text-sm font-medium text-slate-700">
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

function BookingModeSelect({ form, onChange }) {
  return (
    <label className="text-sm font-medium text-slate-700">
      Booking type
      <select
        name="bookingMode"
        value={form.bookingMode || "BY_SCHEDULE"}
        onChange={onChange}
        className={inputClassName}
      >
        <option value="BY_SCHEDULE">By schedule</option>
        <option value="BY_APPOINTMENT">By appointment</option>
        <option value="BOTH">By schedule and appointment</option>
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

  const loadUsers = useCallback(async (activeFilters) => {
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
      setMessage("User account archived successfully.");
      await loadUsers(filters);
    } catch (requestError) {
      setError(getSensitiveActionError(requestError));
    } finally {
      setUpdatingId("");
    }
  }

  async function recoverMfa(user) {
    const reason = window.prompt(
      `Confirm how ${user.name}'s identity was verified before resetting MFA. This signs the user out of every active device:`,
    );
    if (!reason?.trim()) {
      return;
    }

    setUpdatingId(user.id);
    setMessage("");
    setError("");
    try {
      await recoverMfaWithVerification(user.id, reason.trim());
      setMessage(
        user.role === "PATIENT"
          ? "MFA methods were reset and all active Clerk sessions were revoked. Authenticator MFA is optional for patients, so the patient may sign in and enroll again from Account Security."
          : "MFA methods were reset and all active Clerk sessions were revoked. Personnel access remains blocked until the user enrolls an authenticator again and signs in with it.",
      );
    } catch (requestError) {
      setError(getSensitiveActionError(requestError));
    } finally {
      setUpdatingId("");
    }
  }

  return (
    <section>
      <div className="module-hero-card flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-black uppercase tracking-[0.2em] text-cyan-300">
            Administration
          </p>
          <h1 className="mt-2 text-3xl font-black tracking-tight text-white">User management</h1>
          <p className="mt-2 text-slate-300">
            Create personnel accounts and control access to the e-OPD system.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowForm((visible) => !visible)}
          className="primary-action"
        >
          {showForm ? "Close form" : "Add personnel"}
        </button>
      </div>

      {message ? (
        <div className="status-success">{message}</div>
      ) : null}
      {error ? (
        <div className="status-error">{error}</div>
      ) : null}

      <div className="mt-6 rounded-[1.75rem] border border-white/75 bg-white/80 p-5 shadow-xl shadow-blue-950/5 backdrop-blur-2xl">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-black uppercase tracking-[0.2em] text-cyan-700">
              Grant access
            </p>
              <h2 className="mt-2 text-xl font-black tracking-tight text-slate-950">
              Assign Doctor, Doctor Secretary, or OPD Staff role
            </h2>
            <p className="mt-1 text-sm leading-6 text-slate-500">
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
            <div className="rounded-2xl border border-cyan-100 bg-cyan-50/60 p-4">
              <div className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                    Account
                  </p>
                  <p className="mt-1 font-black text-slate-950">
                    {roleSearchResult.name}
                  </p>
                  <p className="text-slate-600">{roleSearchResult.email}</p>
                </div>
                <div>
                  <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                    Current role
                  </p>
                  <p className="mt-1 font-black text-slate-950">
                    {roleSearchResult.role.replaceAll("_", " ")}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                    Status
                  </p>
                  <p className="mt-1 font-black text-slate-950">
                    {roleSearchResult.status}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                    Existing profiles
                  </p>
                  <p className="mt-1 text-slate-700">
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
              <label className="text-sm font-medium text-slate-700">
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
                  <BookingModeSelect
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

      {showForm ? (
        <form
          onSubmit={submitUser}
          className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
        >
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              New personnel account
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Patients create their own accounts from the registration page.
            </p>
          </div>

          <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <label className="text-sm font-medium text-slate-700">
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
            <div className="rounded-xl border border-cyan-200 bg-cyan-50 p-3 text-sm leading-6 text-cyan-900 sm:col-span-2">
              Clerk sends the personnel member a secure invitation. They create
              their own password and enroll in the required multi-factor
              authentication during account setup.
            </div>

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
                <BookingModeSelect form={form} onChange={updateForm} />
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

          <button
            disabled={saving}
            className="mt-5 rounded-xl bg-cyan-700 px-4 py-2 font-semibold text-white hover:bg-cyan-800 disabled:opacity-50"
          >
            {saving ? "Creating account..." : "Create account"}
          </button>
        </form>
      ) : null}

      <form
        onSubmit={submitFilters}
        className="mt-6 grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-[1fr_180px_180px_auto]"
      >
        <input
          name="search"
          placeholder="Search name or email"
          value={filters.search}
          onChange={updateFilter}
          className="rounded-xl border border-slate-300 px-3 py-2"
        />
        <select
          name="role"
          value={filters.role}
          onChange={updateFilter}
          className="rounded-xl border border-slate-300 px-3 py-2"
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
          className="rounded-xl border border-slate-300 px-3 py-2"
        >
          <option value="">All statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="INACTIVE">Inactive</option>
          <option value="SUSPENDED">Suspended</option>
          <option value="ARCHIVED">Archived</option>
        </select>
        <button className="rounded-xl border border-slate-300 px-4 py-2 font-semibold hover:bg-slate-50">
          Search
        </button>
      </form>

      <div className="mt-5 overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-slate-50 text-slate-600">
            <tr>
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
                <td className="px-4 py-6 text-slate-500" colSpan="6">
                  Loading users...
                </td>
              </tr>
            ) : null}
            {!loading && users.length === 0 ? (
              <tr>
                <td className="px-4 py-6 text-slate-500" colSpan="6">
                  No users match the selected filters.
                </td>
              </tr>
            ) : null}
            {!loading
              ? users.map((user) => (
                  <tr key={user.id} className="border-t border-slate-200">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900">{user.name}</p>
                      <p className="text-slate-500">{user.email}</p>
                    </td>
                    <td className="px-4 py-3">
                      {user.role.replaceAll("_", " ")}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {user.contactNumber ?? "Not provided"}
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-semibold">
                        {user.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {new Date(user.createdAt).toLocaleDateString()}
                    </td>
                    <td className="px-4 py-3">
                      {user.id === currentUser?.id ? (
                        <span className="text-slate-400">Current account</span>
                      ) : user.status === "ARCHIVED" ? (
                        <span className="text-slate-400">
                          Manage in Archives
                        </span>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            aria-label={`Status for ${user.name}`}
                            value={user.status}
                            disabled={updatingId === user.id}
                            onChange={(event) =>
                              changeStatus(user.id, event.target.value)
                            }
                            className="rounded-lg border border-slate-300 px-2 py-1 disabled:opacity-50"
                          >
                            <option value="ACTIVE">Active</option>
                            <option value="INACTIVE">Inactive</option>
                            <option value="SUSPENDED">Suspended</option>
                          </select>
                          <button
                            type="button"
                            disabled={updatingId === user.id}
                            onClick={() => archiveUser(user.id)}
                            className="font-semibold text-red-600 hover:underline disabled:opacity-50"
                          >
                            Archive
                          </button>
                          <button
                            type="button"
                            disabled={
                              updatingId === user.id || !user.clerkLinked
                            }
                            onClick={() => recoverMfa(user)}
                            className="font-semibold text-cyan-700 hover:underline disabled:cursor-not-allowed disabled:text-slate-400 disabled:no-underline"
                            title={
                              user.clerkLinked
                                ? "Reset MFA after verifying the user's identity"
                                : "The user must accept the Clerk invitation first"
                            }
                          >
                            Reset MFA
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              : null}
          </tbody>
        </table>
      </div>
    </section>
  );
}
