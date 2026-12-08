# Administrator Modules

The Administrator role provides system governance for e-OPD accounts, role privileges, centralized service pricing, audit review, backup handling, archived account recovery, and role-scoped notifications. Administrator routes are protected for administrator accounts and each management area is further controlled by the role privileges configured in the application.

## 1.1 Administrator Dashboard Module

The Administrator Dashboard Module provides the entry point for system administration. It summarizes the administrator's responsibility for account access, role privilege control, service pricing, traceability, backups, and archived accounts.

### Figure 1: Hierarchical Diagram of Administrator Dashboard Module

```mermaid
flowchart TB
    M["Administrator Dashboard<br/>1.1"]
    M --> A["Administration Summary<br/>1.1.1"]
    M --> B["Management Shortcuts<br/>1.1.2"]
```

This figure illustrates the Administrator Dashboard Module, which consists of Administration Summary and Management Shortcuts submodules.

### 1.1.1 Administration Summary

The Administration Summary submodule presents high-level dashboard cards for accounts, permissions, pricing, and traceability. These cards identify the core system areas managed by the administrator and provide a concise overview of the administrative workspace.

### 1.1.2 Management Shortcuts

The Management Shortcuts submodule provides direct navigation to user management, access privileges, price rules, audit trail, backups, and archive management. Each shortcut describes the destination area and supports faster movement from the dashboard to the related administrative function.

## 1.2 User Management Module

The User Management Module allows administrators to create personnel accounts through Clerk invitations, assign staff roles to existing accounts, search user records, filter by role or status, update account status, assist with verified MFA recovery, and send accounts to archive when appropriate.

### Figure 2: Hierarchical Diagram of User Management Module

```mermaid
flowchart TB
    M["User Management<br/>1.2"]
    M --> A["User Directory<br/>1.2.1"]
    M --> B["Personnel Account Creation<br/>1.2.2"]
    M --> C["Existing Account Role Assignment<br/>1.2.3"]
    M --> D["Account Status Control<br/>1.2.4"]
    M --> E["Account Archiving<br/>1.2.5"]
    M --> F["MFA Recovery<br/>1.2.6"]
```

This figure illustrates the User Management Module, which consists of User Directory, Personnel Account Creation, Existing Account Role Assignment, Account Status Control, Account Archiving, and MFA Recovery submodules.

### 1.2.1 User Directory

The User Directory submodule displays managed user accounts with the user's name, email address, role, contact number, status, and creation date. Selecting an account row opens its management dialog. The administrator's own account and archived accounts cannot be opened from the list; archived accounts are restored from Archive Management, which the directory links to whenever the current page lists one. The directory supports searching by name or email and filtering by role and account status, including Patient, Doctor, Doctor Secretary, OPD Staff, Administrator, Active, Inactive, Suspended, and Archived records. Search text and filters apply as they are entered or changed, so the directory has no separate Search button.

Manage specializations appears beside Add personnel in the page header and opens the existing specialization management dialog directly. Administrators can add or remove specialization and sub-specialization choices through the same catalog used by personnel forms. Saved doctor profiles retain historical values when an option is removed.

### 1.2.2 Personnel Account Creation

Empty personnel fields do not show required-field errors when focused, left, or cleared before submission. Numbers and invalid symbols in names and malformed email addresses receive immediate inline feedback. Contact input is capped at 11 characters, rejects non-digits, and requires exactly 11 digits to submit. Incomplete names and digit-only contact input wait for submission before showing length errors, matching signup. Names retain accents and normal name punctuation; license and employee identifiers may be alphanumeric, and room labels may include letters and numbers. Create account validates required fields and field length limits before any account is saved; the role-assignment form uses the same rules and timing.

The Personnel Account Creation submodule allows administrators to create Doctor, Doctor Secretary, OPD Staff, and Administrator accounts. The form collects the user's email address and role-specific profile information, including doctor license and specialization details, employee information for staff roles, and assigned doctor selection for doctor secretaries. Clerk sends a seven-day invitation so the user chooses their username and password and completes required authenticator enrollment; administrators do not choose or view a temporary password. Personnel workspace and protected API access remain blocked until the invited user verifies the second factor in the current session.

### 1.2.3 Existing Account Role Assignment

The Existing Account Role Assignment submodule allows administrators to search an existing account by email and assign a Doctor, Doctor Secretary, or OPD Staff role. The workflow shows the current account, current role, status, and existing linked profiles before requiring the profile details needed for the selected staff role. Once a personnel role is assigned, the account must enroll an authenticator and verify the second factor before personnel workspace or protected API access.

Administrators with user-management permission can change an existing doctor's specialization and sub-specialization through this workflow. These assignments remain read-only in the doctor's own profile, and ordinary doctor profile saves preserve the administrator's current selections.

### 1.2.4 Account Status Control

The Account Status Control submodule allows administrators to change eligible accounts between Active, Inactive, and Suspended states. The current administrator cannot change the status of their own account, archived accounts are directed to Archive Management, and the system prevents changes that would leave no active administrator account.

### 1.2.5 Account Archiving

The Account Archiving submodule allows administrators to archive user accounts after recording a reason. Archiving changes the account status to Archived, records a snapshot for later review, clears active sessions for that user, and prevents self-archiving or archiving the last active administrator.

### 1.2.6 MFA Recovery

The MFA Recovery submodule allows a different administrator to reset a linked personnel account's e-OPD authenticator after the hospital verifies the user's identity. The administrator records the identity-verification evidence and reason and uses the current authenticated personnel session. Recovery resets the target's authenticator and revokes active application sessions. Personnel access remains blocked until the user enrolls an authenticator again and verifies the second factor. Patient accounts are excluded. The action is written to the audit trail; self-reset, unlinked accounts, and unavailable accounts are blocked.

## 1.3 Access Privileges Module

The Access Privileges Module allows administrators to configure role-based access to major system capabilities through a permission matrix.

### Figure 3: Hierarchical Diagram of Access Privileges Module

```mermaid
flowchart TB
    M["Access Privileges<br/>1.3"]
    M --> A["Privilege Matrix<br/>1.3.1"]
    M --> B["Role Permission Saving<br/>1.3.2"]
    M --> C["Administrator Lockout Protection<br/>1.3.3"]
```

This figure illustrates the Access Privileges Module, which consists of Privilege Matrix, Role Permission Saving, and Administrator Lockout Protection submodules.

### 1.3.1 Privilege Matrix

The Privilege Matrix submodule displays active system roles across the table columns and available privileges across the table rows. Each privilege includes its name and description, and each role can be granted or removed from privileges through checkbox controls.

### 1.3.2 Role Permission Saving

The Role Permission Saving submodule saves permission selections per role. The module records privilege changes through the audit trail and returns the permission codes currently assigned to the selected role after saving.

### 1.3.3 Administrator Lockout Protection

The Administrator Lockout Protection submodule keeps required administrator privileges locked for the Administrator role. These required privileges include user management, access privilege management, audit trail viewing, backup management, archive management, and price rule management.

## 1.4 Price Rules Module

The Price Rules Module provides centralized setup for OPD service prices used by billing workspaces and doctor secretary payment workflows.

### Figure 4: Hierarchical Diagram of Price Rules Module

```mermaid
flowchart TB
    M["Price Rules<br/>1.4"]
    M --> A["Price Setup List<br/>1.4.1"]
    M --> B["Rate Directory<br/>1.4.2"]
    M --> C["Price Rule Form<br/>1.4.3"]
```

This figure illustrates the Price Rules Module, which consists of Price Setup List, Rate Directory, and Price Rule Form submodules.

### 1.4.1 Price Setup List

The Price Setup List submodule presents common appointment and medical request items that administrators can price. The implemented templates include OPD consultation, medical certificate, medical abstract, prescription copy, laboratory request, and other medical request fees, with each item showing whether a price is already set.

### 1.4.2 Rate Directory

The Rate Directory submodule displays active and inactive service rates with the service name, code, description, amount, and active state. Rates are ordered with active rules first and can be opened for editing from the directory.

### 1.4.3 Price Rule Form

The Price Rule Form submodule creates or updates centralized service price rules. It records the rule code, service name, amount, description, and whether the rate is active for billing, while enforcing positive price values and unique service price codes.

## 1.5 Audit Trail Module

The Audit Trail Module allows administrators with audit-viewing permission to review traceable system actions, responsible users, affected records, and action results. Audit entries retain the actor's recorded name and role at the time of the action, request information, and privacy-filtered change details. The module provides read-only access, and opening it is itself audited.

### Figure 5: Hierarchical Diagram of Audit Trail Module

```mermaid
flowchart TB
    M["Audit Trail<br/>1.5"]
    M --> A["Audit Record Search<br/>1.5.1"]
    M --> B["Audit Record List<br/>1.5.2"]
    M --> C["Recorded Change Details<br/>1.5.3"]
```

This figure illustrates the Audit Trail Module, which consists of Audit Record Search, Audit Record List, and Recorded Change Details submodules.

### 1.5.1 Audit Record Search

The Audit Record Search submodule presents Period, Area, and Result filters with an Apply control. Period defaults to All dates and offers Today, Last 7 days, Last 30 days, and Custom range. The day-based periods include the current Philippine calendar day, and Custom range reveals the required start and end dates. Applying the filters fixes the inclusive date range for subsequent pages, refreshes, and retries. A collapsed More filters section provides exact action, record type, and role at the time of the action, with a count of selected detailed filters visible when collapsed. Results appear in pages of twenty entries. The available areas cover accounts and security, patient records, appointments and queue, medical documents, payments, configuration, and reports and backups.

### 1.5.2 Audit Record List

The Audit Record List submodule displays entries from newest to oldest with a stable order for entries recorded at the same time. Each entry shows its action, recorded actor and role, Philippine date and time, affected record, and a result badge with both text and a glyph. Results distinguish successful actions, failures, denied access, and historical results that were not recorded. Previous and Next controls provide access to older records. If a request fails, the page offers Retry without displaying entries from a different page or filter selection. System-generated and unidentified entries do not require a linked account.

### 1.5.3 Recorded Change Details

The Recorded Change Details submodule provides an expandable view of the actor identifier, request identifier, IP address, browser or client, and recorded before-and-after values when available. Entries may also identify the reason and changed fields. Credential material, clinical document content, and named demographic fields are omitted from the change values, including when older entries are read. Missing historical metadata is shown as not recorded. Repeated session synchronization and repeated authorized reads are deduplicated, while download entries identify that access started rather than claiming that the entire file was received.

## 1.6 Backups Module

The Backups Module allows administrators with backup-management permission to create complete hospital snapshots, review local-drive and Backblaze B2 copies, run isolated restore tests, and recover the hospital system. The Database-only backups section and its creation, download, selection, and deletion controls are removed from the page. Existing database-only files and records, protected server APIs, and scheduled backup services are preserved.

### Figure 6: Hierarchical Diagram of Backups Module

```mermaid
flowchart TB
    M["Backups<br/>1.6"]
    M --> A["Backup Creation<br/>1.6.1"]
    M --> B["Backup Register<br/>1.6.2"]
    M --> C["Restore Tests<br/>1.6.3"]
    M --> D["Hospital Recovery<br/>1.6.4"]
```

This figure illustrates the Backups Module, which consists of Backup Creation, Backup Register, Restore Tests, and Hospital Recovery submodules.

### 1.6.1 Backup Creation

The Backup Creation submodule requests a complete encrypted snapshot containing database records, medical documents, retained certificates, priority files, and doctor photos. The page reports asynchronous operation progress and refreshes the results. Manual creation requires the protected hospital backup configuration; the hosted page identifies when the hospital PC manages the external drive and backup schedule.

### 1.6.2 Backup Register

The Backup Register submodule displays five complete snapshots per page, with capture time, size, local-drive and Backblaze B2 copy status, and the latest restore-test result. Details expose recorded failures, retry actions, available copy selection, and Object Lock checks. A hosted page that cannot check the hospital drive reports that uncertainty instead of declaring the drive unavailable. The removed database-only register is no longer loaded by this page.

### 1.6.3 Restore Tests

The Restore Tests submodule uses the Restore button to test a selected available local-drive or Backblaze B2 copy in an isolated temporary database and files. It reports document references, files, doctor photos, duration, and errors. Recent restore tests are paginated separately. Testing does not replace the production database. Execution requires the protected backup configuration and a local PostgreSQL connection on the hospital server; the hosted page cannot start these tests. The button is disabled when backup configuration is unavailable, the selected copy is unavailable or retired, or another backup or recovery operation is active.

### 1.6.4 Hospital Recovery

The Hospital Recovery submodule requires a successful restore test for the selected snapshot and copy, followed by explicit confirmation. Recovery pauses hospital activity, creates a safety database copy, and restores database records and supported files. An administrator reviews the recovered system before reopening it or rolling back. Existing permissions, session assurance, recovery checks, and audit requirements remain enforced.

## 1.7 Archive Management Module

The Archive Management Module allows administrators to review archived user accounts and restore them when appropriate.

### Figure 7: Hierarchical Diagram of Archive Management Module

```mermaid
flowchart TB
    M["Archive Management<br/>1.7"]
    M --> A["Archived Account List<br/>1.7.1"]
    M --> B["Archived Account Details<br/>1.7.2"]
    M --> C["Account Restoration<br/>1.7.3"]
```

This figure illustrates the Archive Management Module, which consists of Archived Account List, Archived Account Details, and Account Restoration submodules.

### 1.7.1 Archived Account List

The Archived Account List submodule displays user archive records ordered by archive date. Private patient mailbox removal markers are excluded because they record an account visibility preference rather than an archived hospital entity. It shows archived account snapshots and separates accounts that remain archived from accounts that have already been restored.

### 1.7.2 Archived Account Details

The Archived Account Details submodule presents the archived user's name, email address, role, archive reason, archive date, and the administrator who archived the account. When a record has been restored, the page also shows who restored it and when the restoration occurred.

### 1.7.3 Account Restoration

The Account Restoration submodule restores archived user accounts to their previous eligible status. The restoration clears the deleted marker, records who restored the account, records the restoration time, and writes the restoration event to the audit trail.

## 1.8 Notifications Module

The Notifications Module provides administrators with role-scoped in-app notifications through the dashboard topbar and the shared notifications page.

### Figure 8: Hierarchical Diagram of Notifications Module

```mermaid
flowchart TB
    M["Notifications<br/>1.8"]
    M --> A["Notification Dropdown<br/>1.8.1"]
    M --> B["Notification List<br/>1.8.2"]
    M --> C["Read Status Management<br/>1.8.3"]
```

This figure illustrates the Notifications Module, which consists of Notification Dropdown, Notification List, and Read Status Management submodules.

### 1.8.1 Notification Dropdown

The Notification Dropdown submodule is available from the dashboard topbar and shows the administrator's recent notifications with an unread count. Opening a notification expands the message and marks the item as read when it was previously unread.

### 1.8.2 Notification List

The Notification List submodule displays the administrator's notifications on the shared Notifications page. It shows the notification title, message, creation date and time, and read state, and it can limit the list to unread notifications only.

### 1.8.3 Read Status Management

The Read Status Management submodule allows administrators to mark one notification as read or mark all unread notifications as read. Notification records are scoped to the authenticated user, so administrators manage only notifications addressed to their own account.

## 1.9 Password and Security Module

New passwords entered during account setup or password reset require at least eight characters, an uppercase letter, a lowercase letter, a number, and a special character. The forms display a live requirements checklist and password-confirmation status. The matching Supabase Auth policy must also be configured; existing passwords remain accepted for ordinary sign-in.

When an existing administrator authenticator session expires or is revoked, e-OPD signs the browser out fully and returns it to sign-in, including after session restoration. A fresh sign-in still requires authenticator verification. No additional inactivity timer is used.

The Password and Security Module provides Clerk-managed username, sign-in, and security settings for the administrator's own account. Authenticator-app MFA is required, and the administrator cannot access the personnel workspace or protected APIs until an authenticator is enrolled and the current session has verified the second factor.

### Figure 9: Hierarchical Diagram of Password and Security Module

```mermaid
flowchart TB
    M["Password and Security<br/>1.9"]
    M --> A["MFA and Backup Codes<br/>1.9.1"]
    M --> B["Sign-in Methods and Active Sessions<br/>1.9.2"]
    M --> C["Sensitive-Action Reverification<br/>1.9.3"]
    M --> D["Email-Verified Password Change<br/>1.9.4"]
```

This figure illustrates the Password and Security Module, which consists of MFA and Backup Codes, Sign-in Methods and Active Sessions, Sensitive-Action Reverification, and Email-Verified Password Change submodules.

### 1.9.1 MFA and Backup Codes

The MFA and Backup Codes submodule provides required authenticator-app enrollment, replacement backup-code generation, and supported sign-in credential updates through Clerk. Administrator access remains blocked until authenticator enrollment and second-factor sign-in are complete.

### 1.9.2 Sign-in Methods and Active Sessions

The Sign-in Methods and Active Sessions submodule lets the administrator manage passwords and connected accounts and review or revoke active devices and sessions.

### 1.9.3 Sensitive-Action Reverification

The Sensitive-Action Reverification submodule requires recent strict multi-factor proof before user changes, MFA recovery, permission changes, price-rule changes, account archiving or restoration, and backup creation, download, or restoration are performed.

### 1.9.4 Email-Verified Password Change

The Email-Verified Password Change submodule sends a six-digit Clerk code to the administrator's verified primary email before accepting the current and replacement passwords. A successful change revokes the administrator's other sessions.
