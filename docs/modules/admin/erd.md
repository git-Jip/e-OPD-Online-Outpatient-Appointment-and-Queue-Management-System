# Administrator module entity relationship diagram

The connected ERD below shows the main stored data used by the current
administrator module. It includes the links between accounts, roles and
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

Each figure below shows one relationship and has its own explanation. The
figures use the current schema's cardinalities.

[View all sixteen figures on one sheet](./admin-module-relationships.png) or
[open the editable vector sheet](./admin-module-relationships.svg).

### Figure 01. Account and profile

![User has zero or one Administrator profile.](./figures/01-account-profile.png)

This figure shows that one user account can have at most one administrator
profile, while every administrator profile belongs to exactly one account. The
patient, doctor, doctor secretary, and OPD staff profiles follow the same
one-to-at-most-one pattern on the same account.

### Figure 02. Role assignment

![Role applies to zero or many Users.](./figures/02-role-assignment.png)

This figure shows that every account carries exactly one role, while a role may
apply to many accounts. The role cannot be deleted while accounts still hold it,
which is what keeps the directory's role filter meaningful.

### Figure 03. Role privileges

![Role holds zero or many Role Permissions.](./figures/03-role-privileges.png)

This figure shows that a role may hold many privilege rows, while every row
belongs to exactly one role. Saving the privilege matrix for a role writes these
rows, and required administrator privileges remain locked for the Administrator
role.

### Figure 04. Privilege catalogue

![Permission appears in zero or many Role Permissions.](./figures/04-privilege-catalogue.png)

This figure shows that one privilege may be granted to many roles, while every
privilege row names exactly one privilege. The role and privilege pair is the
row's primary key, so a role holds each privilege at most once.

### Figure 05. Privilege grant record

![User grants zero or many Role Permissions.](./figures/05-privilege-grant-record.png)

This figure shows that a privilege row may record the account that granted it,
and that one account may grant many rows. The column is optional, so rows
created by the project's own seeding have no granting account.

### Figure 06. Legacy session rows

![User has zero or many legacy User Session rows.](./figures/06-active-sessions.png)

This figure shows the retained relationship for the isolated legacy test path:
one account may have many session rows, while every row belongs to exactly one
account. Clerk manages live sessions; this table is not their source.

### Figure 07. Service price rules

![User creates zero or many Service Price Rules.](./figures/07-service-price-rules.png)

This figure shows that every price rule names the account that created it, and
that one account may create many rules. The rule also carries a separate column
for the account that last updated it, and both are required by the database.

### Figure 08. Priced bills

![Service Price Rule prices zero or many Payments.](./figures/08-priced-bills.png)

This figure shows that a payment may refer to the price rule it was built from,
and that one rule may price many payments. The link is optional, so a bill keeps
its stored amounts even after the rule behind it is changed or deactivated.

### Figure 09. Discount rules

![User creates zero or many Discount Rules.](./figures/09-discount-rules.png)

This figure shows that every discount rule names the account that created it,
and that one account may create many rules. A rule stores its value type, value,
whether it requires verification, and its effective dates.

### Figure 10. Applied discounts

![Discount Rule supports zero or many Payment Discounts.](./figures/10-applied-discounts.png)

This figure shows that one discount rule may be applied to many payments, while
every applied discount names exactly one rule. The discount row also records the
approving account and may point to the priority claim that justified it.

### Figure 11. Audit record

![User acts in zero or many Audit Trail Entries.](./figures/11-audit-record.png)

This figure shows that an audit entry may name the account that performed the
action, and that one account may appear in many entries. The actor column is
optional so that system-generated entries can be recorded without a linked
account, and each entry stores the action, entity type, entity identifier, and
the recorded before-and-after values.

### Figure 12. Account archiving

![User archives zero or many Archive Records.](./figures/12-account-archiving.png)

This figure shows that every archive record names the administrator account that
archived the entity, and that one account may archive many records. The record
stores the entity type, the entity identifier, a snapshot, and the reason given.

### Figure 13. Archive restoration

![User restores zero or many Archive Records.](./figures/13-archive-restoration.png)

This figure shows that an archive record may name the account that restored it,
and that one account may restore many records. The column stays empty while the
entity remains archived, which is how the page separates archived from restored
accounts.

### Figure 14. Backup creation

![User creates zero or many Backup Records.](./figures/14-backup-creation.png)

This figure shows that every backup record names the account that created it,
and that one account may create many backups. The record stores the file name,
storage path, size, checksum, status, and any error message.

### Figure 15. Backup restoration

![User restores zero or many Backup Records.](./figures/15-backup-restoration.png)

This figure shows that a backup record may name the account that restored the
database from it, and that one account may restore many backups. The column is
empty until a restore happens, and the restore marks the backup as restored.

### Figure 16. Notifications

![User receives zero or many Notifications.](./figures/16-notifications.png)

This figure shows that a user account may receive many notifications, while
every notification has exactly one recipient account. Administrators therefore
manage only the notifications addressed to their own account.

## Notes on scope

- Account creation, MFA enrollment, and MFA recovery are carried out through
  Clerk. This schema holds no table for invitations, authenticators, or backup
  codes; the administrator screens act on the `User` row and its profile.
- Clerk also owns live sessions and password resets. The schema's `UserSession`
  and `PasswordResetToken` tables are retained for the isolated legacy test path.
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
