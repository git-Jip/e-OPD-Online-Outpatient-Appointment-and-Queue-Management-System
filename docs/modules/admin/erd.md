# Utility module entity relationship diagram

The connected ERD below shows the main stored data used by the current
Utility module. It includes the links between accounts, roles and
privileges, role-specific profiles, centralized pricing, the audit trail,
archived accounts, and database backups. It is a **core-data view**, not a list
of every clinical or billing-detail foreign key.

## Connected ERD

```mermaid
erDiagram
    Role {
        uuid id PK
        enum code
    }
    Permission {
        uuid id PK
        string code
    }
    RolePermission {
        uuid roleId FK
        uuid permissionId FK
        uuid grantedById FK
    }
    User {
        uuid id PK
        uuid roleId FK
    }
    Administrator {
        uuid id PK
        uuid userId FK
    }
    Doctor {
        uuid id PK
        uuid userId FK
    }
    DoctorSecretary {
        uuid id PK
        uuid userId FK
    }
    OPDStaff {
        uuid id PK
        uuid userId FK
    }
    Patient {
        uuid id PK
        uuid userId FK
    }
    UserSession {
        uuid id PK
        uuid userId FK
    }
    ServicePriceRule {
        uuid id PK
        uuid createdById FK
        uuid updatedById FK
    }
    PaymentRecord {
        uuid id PK
        uuid servicePriceRuleId FK
    }
    DiscountRule {
        uuid id PK
        uuid createdById FK
    }
    PaymentDiscount {
        uuid paymentId FK
        uuid discountRuleId FK
        uuid approvedById FK
    }
    AuditTrail {
        uuid id PK
        uuid actorUserId FK
    }
    Archive {
        uuid id PK
        uuid archivedById FK
        uuid restoredById FK
    }
    BackupRecord {
        uuid id PK
        uuid createdById FK
        uuid restoredById FK
    }
    Notification {
        uuid id PK
        uuid userId FK
    }

    Role ||--o{ User : applies_to
    Role ||--o{ RolePermission : holds
    Permission ||--o{ RolePermission : appears_in
    User |o--o{ RolePermission : grants
    User ||--o| Administrator : has_profile
    User ||--o| Doctor : has_profile
    User ||--o| DoctorSecretary : has_profile
    User ||--o| OPDStaff : has_profile
    User ||--o| Patient : has_profile
    User ||--o{ UserSession : opens
    User ||--o{ ServicePriceRule : creates
    ServicePriceRule |o--o{ PaymentRecord : prices
    User ||--o{ DiscountRule : creates
    DiscountRule ||--o{ PaymentDiscount : supports
    PaymentRecord ||--o{ PaymentDiscount : carries
    User |o--o{ AuditTrail : acts_in
    User ||--o{ Archive : archives
    User |o--o{ Archive : restores
    User ||--o{ BackupRecord : creates
    User |o--o{ BackupRecord : restores
    User ||--o{ Notification : receives
```

The administrator module governs the account itself rather than any clinic
record. `User` sits between the role that decides what an account may do and the
one role-specific profile that gives it a name, and every governance table
records which account acted: who granted a privilege, who created or updated a
price rule, who archived or restored an account, and who created or restored a
backup. `Doctor`, `Patient`, `DoctorSecretary`, `OPDStaff`, `PaymentRecord`,
`AuditTrail`, and `Archive` are Prisma model names; their database table names
are listed below.

### Explanation of the connected ERD

The connected ERD follows an account through its whole life. A role is assigned
when the account is created and is required by the database, so every account
has exactly one; privileges reach the account through the role-permission rows
the administrator saves in the privilege matrix. Creating a personnel account
also creates the one profile for its role, and each account holds at most one
profile of each kind. Service price rules and discount rules are written once by
an administrator and then referenced by the bills the secretaries post.
Archiving stores a snapshot of the account and clears its sessions, backups
record their own creation and restoration, and the audit trail records the
actions behind all of it.

## Reference-style relationship figures

These eight figures show action based relationships for the Utility Module. Each diagram uses Utility in the acting box and one action verb in the diamond. The connected ERD above retains `User` because that is the actual database entity; Utility names the module in these presentation figures.

[View all eight figures on one sheet](./admin-module-relationships.png) or [open the SVG sheet](./admin-module-relationships.svg).

### Figure 01. Privilege grant record

![Utility grants Role Permission.](./figures/01-privilege-grant-record.png)

This figure shows that a privilege row may record the account that granted it, and that one account may grant many rows. The column is optional, so rows created by the project's own seeding have no granting account.

### Figure 02. Service price rules

![Utility creates Service Price Rule.](./figures/02-service-price-rules.png)

This figure shows that every price rule names the account that created it, and that one account may create many rules. The rule also carries a separate column for the account that last updated it, and both are required by the database.

### Figure 03. Discount rules

![Utility creates Discount Rule.](./figures/03-discount-rules.png)

This figure shows that every discount rule names the account that created it, and that one account may create many rules. A rule stores its value type, value, whether it requires verification, and its effective dates.

### Figure 04. Account archiving

![Utility archives Archive Record.](./figures/04-account-archiving.png)

This figure shows that every archive record names the administrator account that archived the entity, and that one account may archive many records. The record stores the entity type, the entity identifier, a snapshot, and the reason given.

### Figure 05. Archive restoration

![Utility restores Archive Record.](./figures/05-archive-restoration.png)

This figure shows that an archive record may name the account that restored it, and that one account may restore many records. The column stays empty while the entity remains archived, which is how the page separates archived from restored accounts.

### Figure 06. Backup creation

![Utility creates Backup Record.](./figures/06-backup-creation.png)

This figure shows that every backup record names the account that created it, and that one account may create many backups. The record stores the file name, storage path, size, checksum, status, and any error message.

### Figure 07. Backup restoration

![Utility restores Backup Record.](./figures/07-backup-restoration.png)

This figure shows that a backup record may name the account that restored the database from it, and that one account may restore many backups. The column is empty until a restore happens, and the restore marks the backup as restored.

### Figure 08. Notifications

![Utility receives Notification.](./figures/08-notifications.png)

This figure shows that a user account may receive many notifications, while every notification has exactly one recipient account. Administrators therefore manage only the notifications addressed to their own account.

## Notes on scope

- Account creation, MFA enrollment, and MFA recovery are carried out through
  Clerk. This schema holds no table for invitations, authenticators, or backup
  codes; the administrator screens act on the `User` row and its profile.
- `Archive` stores a snapshot of any entity type. The archive screens currently
  work with archived user accounts, written with the entity type `USER`.
- The schema also contains `SystemConfig`, `Faq`, and `SyncOperation`, which the
  administrator screens described in [modules.md](./modules.md) do not cover.

**Schema names:** Prisma `Doctor`, `Patient`, `DoctorSecretary`, `OPDStaff`,
`PaymentRecord`, `AuditTrail`, and `Archive` map to the database tables
`DoctorProfile`, `PatientProfile`, `DoctorSecretaryProfile`, `StaffProfile`,
`Payment`, `AuditLog`, and `ArchiveRecord`.

Sources: [Prisma schema](../../../server/prisma/schema.prisma) and the
[administrator module description](./modules.md).
