# Administrator module process flowcharts

One process flowchart per module in [modules.md](./modules.md), drawn in the
manuscript's format: an oval for start and end, a rectangle for a process step,
and a diamond for a decision, with labelled branches that rejoin the main flow.

Each chart shows the normal path through the module as the current system
behaves. Exception handling, validation messages, and automatic refreshes are
left out so the main decision points stay readable.

### Figure 01: Process Flowchart of Administrator Dashboard Module

![Process flowchart of the Administrator Dashboard module.](./flowcharts/01-administrator-dashboard.png)

The figure shows the administration entry point. The dashboard presents the
account, privilege, pricing, and traceability cards, and the management
shortcuts lead into user management, access privileges, or backup management.

### Figure 02: Process Flowchart of User Management Module

![Process flowchart of the User Management module.](./flowcharts/02-user-management.png)

The figure shows account administration. Creating a personnel account collects
the email and the role-specific profile details, after which Clerk sends a
seven-day invitation so the user sets their own credentials; an existing account
may instead be moved between active, inactive, and suspended, or archived with a
recorded reason, which also clears that user's sessions. Every outcome is
written to the audit trail.

### Figure 03: Process Flowchart of Access Privileges Module

![Process flowchart of the Access Privileges module.](./flowcharts/03-access-privileges.png)

The figure shows privilege configuration. The matrix presents roles against
privileges, and the administrator changes the selection for a role. Privileges
that the Administrator role requires stay locked, so they cannot be removed;
everything else is saved for the role and recorded in the audit trail.

### Figure 04: Process Flowchart of Price Rules Module

![Process flowchart of the Price Rules module.](./flowcharts/04-price-rules.png)

The figure shows centralized price setup. The administrator creates a rate with
its code, service name, and amount, or edits an existing rate's amount or active
state. The system enforces a positive amount and a unique service code, and the
billing screens read the updated rate when a bill is raised.

### Figure 05: Process Flowchart of Audit Trail Module

![Process flowchart of the Audit Trail module.](./flowcharts/05-audit-trail.png)

The figure shows traceability review. A traceable action writes an audit entry
as it happens, and the administrator later filters the list by action and entity
type. An entry that stored changed data can be expanded to show its
before-and-after values; one without them shows the action summary only.

### Figure 06: Process Flowchart of Backups Module

```mermaid
flowchart TD
    A["Open Backups"] --> B["Review complete snapshots and copy status"]
    B --> C{"Choose action"}
    C -->|Create backup| D["Capture encrypted database and supported files"]
    D --> B
    C -->|Test restore| E["Choose available local-drive or B2 copy"]
    E --> F["Run isolated restore test"]
    F --> G{"Test passed for selected copy?"}
    G -->|Yes| H["Confirm hospital recovery"]
    H --> I["Restore and review the hospital system"]
    I --> J["Reopen or roll back"]
    G -->|No| B
```

The figure shows complete hospital backup handling. Database-only creation,
downloads, selection, and deletion are removed from the page. Existing backup
files and records remain preserved.

### Figure 07: Process Flowchart of Archive Management Module

![Process flowchart of the Archive Management module.](./flowcharts/07-archive-management.png)

The figure shows archived account recovery. The page lists archived account
snapshots by archive date, and the administrator may restore a selected account
to its previous eligible status or leave it archived. The outcome is recorded in
the audit trail.

### Figure 08: Process Flowchart of Notifications Module

![Process flowchart of the Notifications module.](./flowcharts/08-notifications.png)

The figure shows in-app notification handling for the administrator.
Notifications addressed to the account are opened from the topbar dropdown or
the notifications page, and the read state is saved when one or all unread items
are marked as read.

### Figure 09: Process Flowchart of Password and Security Module

![Process flowchart of the Password and Security module.](./flowcharts/09-account-security.png)

The figure shows the account security actions for an administrator.
Authenticator enrollment is required before the personnel workspace opens,
sensitive actions such as user changes, MFA recovery, permission and price
changes, archiving, and backup operations prompt for fresh strict
reverification, and a password change is accepted only after a six-digit code
sent to the verified email.
