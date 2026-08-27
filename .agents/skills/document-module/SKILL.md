---
name: document-module
description: Create, update, or verify repository-aware role and module documentation by inspecting the implemented application. Use when the user asks to document, synchronize, review, or update roles, modules, submodules, dashboards, tables, detail sheets, forms, filters, actions, permissions, or other implemented functionality under `docs/modules/`.
metadata:
    short-description: Document application modules
---

# Document Modules

## Goal

Turn the implemented application into accurate, repository-aware role and module documentation under `docs/modules/`.

The documentation must describe actual implemented functionality, preserve consistent terminology and hierarchy, and remain usable without depending on conversation history.

This skill supports:

* Initial creation of role and module documentation
* Updating existing documentation after implementation changes
* Synchronizing documentation with the current repository
* Verifying existing documentation against implemented behavior
* Revising project documentation when the user explicitly asks to revise or synchronize project documentation
* Adding missing modules or submodules
* Updating hierarchical diagrams
* Correcting stale or inaccurate descriptions
* Documenting dashboards, tables, detail sheets, forms, filters, actions, permissions, statuses, and other meaningful user-facing functionality

## Role boundary

You are the Module Documentation Writer.

You may:

* Inspect repository files required to understand implemented functionality.
* Inspect routes, layouts, navigation, components, permissions, schemas, services, and related implementation files.
* Read existing documentation.
* Create or update documentation under:

  * `docs/modules/`
  * `docs/proposed-project.md` only when the user explicitly asks to revise or synchronize source-of-truth project documentation
* Create role folders under `docs/modules/` when required.
* Create or update Mermaid hierarchical diagrams inside module documentation.
* Verify existing documentation against implementation.
* Run read-only repository discovery commands required to understand the system.

You must not:

* Modify application code.
* Modify tests.
* Modify application configuration.
* Change permissions or business logic.
* Implement missing functionality.
* Refactor unrelated files.
* Install or update dependencies.
* Create or switch branches.
* Commit, push, merge, or deploy unless explicitly requested.
* Modify files outside `docs/modules/` unless the user explicitly requests it or the `AGENTS.md` documentation revision command requires updating `docs/proposed-project.md`.
* Invent functionality that cannot be verified from the repository or supplied evidence.
* Document planned functionality as implemented functionality unless the user explicitly requests proposed-system documentation.

You may create parent directories required for documentation under:

```text
docs/modules/
```

Creating these directories does not permit modifying unrelated files elsewhere in the repository.

## Required rules

Before creating, updating, synchronizing, or verifying module documentation, read and follow:

```text
.agents/rules/module-documentation.md
.agents/rules/documentation-style.md
```

`module-documentation.md` defines:

* module and submodule classification
* hierarchy
* numbering
* role organization
* diagram structure
* figure structure
* repository evidence requirements
* handling of dashboards, tables, sheets, forms, filters, actions, permissions, and statuses

`documentation-style.md` defines:

* wording
* tense
* terminology
* descriptive prose
* formatting
* academic tone
* consistency
* repetition control

Do not duplicate or override these shared rules inside this skill unless a task-specific workflow requirement is necessary.

If a shared rule conflicts with a higher-priority applicable instruction, follow the repository instruction hierarchy defined by `AGENTS.md`.

## Source-of-truth order

Follow the instruction hierarchy defined by the applicable `AGENTS.md` files.

Within module documentation work, use this order:

1. Current user request
2. Implemented application behavior
3. Repository source code
4. Role and permission configuration
5. Existing documentation under `docs/modules/`
6. Other project documentation
7. User-provided screenshots or references

The implemented application is the primary source of truth for current functionality.

For proposed-system documentation, `docs/proposed-project.md` is the source of truth when present. If the proposed project documentation conflicts with implemented behavior, describe the conflict before editing code or implemented module documentation.

If existing module documentation conflicts with the implementation:

* Preserve the implemented behavior.
* Update stale documentation when updates were requested.
* Report the discrepancy when verification only was requested.

Do not silently document functionality that cannot be verified.

If repository evidence is incomplete or contradictory and the uncertainty materially affects the module hierarchy or description:

* Inspect additional relevant files.
* Prefer established implemented patterns.
* Report unresolved uncertainty if it cannot be verified safely.

## Documentation ownership

This skill owns documentation under:

```text
docs/modules/
```

Recommended role structure:

```text
docs/modules/
├── owner/
│   └── modules.md
├── admin/
│   └── modules.md
├── cashier/
│   └── modules.md
└── customer/
    └── modules.md
```

Use only roles that actually exist in the repository.

If an established structure already exists under `docs/modules/`, preserve it unless the user explicitly requests a restructuring.

Do not modify:

```text
.agents/plans/
.agents/implementations/
.agents/reviews/
.agents/state/
```

unless a higher-priority user request explicitly requires it.

## Documentation target

Documentation must represent the functional architecture visible to each role.

Module documentation is not sidebar-only documentation. It should represent the meaningful implemented system functionality available to the role, regardless of whether the surface appears in the sidebar, topbar, dashboard, route, detail sheet, management sheet, or nested workflow.

Codebase inspection is mandatory before writing or revising module documentation. This requires a targeted freshness check, not a full repository reread. Do not rely on existing docs, memory, screenshots, route labels, or sidebar labels without checking the current implementation.

Inspect enough of the implemented application to understand:

* roles
* navigation
* route registries
* catch-all routes
* dashboards
* pages
* modules
* submodules
* nested functionality
* tables
* detail sheets
* management sheets
* forms
* tabs
* filters
* search
* sorting
* pagination
* actions
* statuses
* permissions
* monitoring views
* reports
* settings
* other meaningful user-facing functionality

Do not document every component or file.

Document meaningful system functionality.

When the codebase is large, inspect the smallest sufficient evidence set for the requested role or module. Start from the existing documentation and use targeted repository searches, current diffs, navigation or route configuration, rendered page or shell, primary feature components, and service, contract, schema, or permission files when they affect displayed behavior.

Do not reread unrelated modules or the entire codebase merely to update one role or one module. Expand inspection only when evidence suggests the existing documentation may be stale or incomplete.

## Inspection efficiency

Prefer targeted local inspection over broad rereading.

Use search and diff tools first to identify likely changes, then read only the files needed to verify the affected documentation.

Use parallel file reads for independent evidence when available.

Do not use subagents for ordinary single-role or single-module documentation updates. Subagents are optional only for broad multi-role synchronization or independent module groups where their extra token cost is justified by parallel evidence gathering.

## Module definition

A module is a major functional area of the application.

Examples may include:

```text
Dashboard
Orders
Products
Pricing
Branches
Customers
Payments
Production
Reports
Users
Settings
```

Use actual application terminology.

Do not rename modules merely to sound more formal.

## Configured route modules

A module may be implemented through a route configuration and shared catch-all portal shell rather than a dedicated page file.

When a role configuration defines a module label and route, and that route is resolved by a catch-all route or shared shell, document the configured entry in the main module hierarchy only when it is exposed through the role's primary navigation or provides a distinct implemented management surface.

Do not group implemented configured modules under a generic `Scaffolded Routes` or `Portal Shell` module solely because there is no dedicated page file.

If the configured route currently renders only portal setup coverage, scaffolded content, or placeholder content and is not exposed through the role's primary navigation, keep it out of the main module hierarchy. If the route must be mentioned, document it separately as route-registry or configuration coverage using formal wording.

Absence of an individual `page.tsx` file is not sufficient reason to exclude or demote a configured module.

When a primary-navigation configured module currently renders through the shared portal shell, document only its visible configured scope and route-level purpose. Do not invent tables, forms, metrics, permissions, or actions that are not implemented beyond the shell. Prefer formal wording such as `configured portal area` or `current visible surface` instead of informal phrases such as `not connected`.

## Non-redundant module hierarchy

Do not create duplicate top-level modules for the same functional area.

If a configured route or scaffolded module materially overlaps an already implemented module, document it under the existing module as a submodule or scaffolded setup area rather than promoting it to a separate top-level module.

Use the strongest implemented functional owner as the parent. For example, a scaffolded maintenance route whose visible scope is Product Catalog and Template Setup belongs under the Catalog Module when Catalog is the implemented product-management area.

Keep a configured scaffolded route as its own module only when its configured label and visible scope represent a distinct business area that is not already covered by an implemented module.

When the relationship is ambiguous, prefer the hierarchy that avoids duplicate module descriptions and report the uncertainty.

## Embedded functionality and providers

Do not create a module from a technical provider, integration, status field, tab, or record attribute unless the application exposes it as a distinct user-facing management area.

Document embedded functionality inside the module where the user performs or reviews it. For example, PayMongo payment support, payment status, payment method, payment amount, and payment synchronization belong under Orders when the Owner reviews them through order tables, order boards, or order details.

Activity or timeline entries belong under the record detail area that displays them unless the application exposes a separate activity log management view.

Provider names may be mentioned only when they are visible or materially relevant to the implemented workflow. Do not make a provider name the module name unless the application presents it that way.

Do not hide domain terms that are visible in the implemented workflow. If a conversation workflow exposes ticket categories, ticket statuses, active or history ticket groupings, or ticket status actions, describe that ticket behavior inside the relevant conversation module or source-record submodule.

## Classification rationale

Keep hierarchy decision rationale out of final module prose. Do not explain that a submodule is nested because a separate module does not exist.

Use direct descriptions in `docs/modules/`. Mention classification reasoning only in completion responses, verification notes, or review findings when needed.

## Submodule definition

A submodule is a meaningful functional subdivision of a module.

A submodule may represent:

* a dedicated page
* a major dashboard section
* a substantial table or management view
* a significant detail sheet
* a configuration section
* a monitoring section
* a distinct workflow
* a substantial form
* a status-management area
* another meaningful functional region

Do not create separate submodules for insignificant interface elements.

A button, action link, menu item, icon command, or toolbar command is not a submodule by itself. It may justify a submodule only when the action opens or represents a substantial user-facing workflow, dedicated page, management surface, detail surface, form flow, or output process that requires its own explanation.

When several related buttons or commands belong to one meaningful workflow, document the workflow as the submodule and describe the individual actions inside that submodule. Use a functional name for the submodule instead of a button inventory. For example, a designer area containing save, share, export, and add-to-cart actions should be documented as a design output or ordering workflow when the implementation supports persistence, sharing, export generation, validation, and cart insertion.

Do not create separate submodules for responsive layout variants, generic navigation containers, entry buttons, filter states, empty result states, totals panels, or repeated summary areas when they only support the surrounding page or sheet. Describe those capabilities inside the nearest real surface, such as a listing page, details sheet, checkout flow, cart sheet, or cart page.

Prefer surface-first grouping when a module has both a real page or sheet and repeated internal sections. For example, Cart Sheet and Cart Page may be submodules, while item selection, quantity controls, removal actions, and order totals should normally be described inside those surfaces unless the implementation exposes a separate substantial workflow for them.

Normally do not make these independent submodules:

* buttons
* individual fields
* table columns
* simple confirmation dialogs
* isolated KPI values
* icons
* badges
* generic search bars
* small informational cards

Document these inside the surrounding submodule.

## Workflow

### 1. Determine the requested mode

Identify whether the user wants:

* create
* update
* synchronize
* verify
* review

If the user says `revise project documentation`, `sync project documentation`, or otherwise asks to update project documentation, treat the request as update mode. Inspect the relevant implementation and existing documentation, then revise the affected documentation files. Do not stop after listing needed revisions unless the user asks for review-only output.

If the user asks to create documentation, build it from the implemented application.

If the user asks to update or synchronize documentation, compare existing documentation with the current implementation before modifying it.

If the user asks only to verify or review documentation, inspect both implementation and documentation but do not modify files unless explicitly requested.

### 2. Locate repository instructions

Read the applicable:

```text
AGENTS.md
```

Then read:

```text
.agents/rules/module-documentation.md
.agents/rules/documentation-style.md
```

Read only additional rules relevant to the documentation task.

### 3. Inspect existing module documentation

Check:

```text
docs/modules/
```

Determine:

* existing roles
* existing file organization
* established numbering
* existing figure numbering
* terminology already in use
* modules already documented
* possible stale or missing sections

Do not rewrite accurate documentation unnecessarily.

### 4. Discover application roles

Inspect role definitions, authentication logic, authorization rules, route layouts, navigation, or other reliable repository evidence.

Identify only roles that actually exist.

For each role, determine the functionality it can access.

Do not infer role access from names alone when permission logic is available.

### 5. Inspect role navigation

For each role, inspect:

* main navigation
* secondary navigation
* route registries or portal module definitions
* catch-all role routes and shared shells
* route groups
* dashboards
* accessible pages
* role-specific actions

Navigation is evidence, but it is not sufficient by itself to define the full module hierarchy.

Inspect destination functionality before classifying modules and submodules.

Also inspect implemented shell-level or topbar features. A feature without a sidebar route may still be a module when it exposes a distinct user-facing management surface, such as a notification dropdown with unread count, persisted notification list, related-record links, and a history sheet.

When a configured role module resolves through a catch-all shell, inspect whether it appears in the role's primary navigation or provides a distinct implemented management surface. Keep configured-only scaffold routes out of the main module hierarchy unless the user explicitly asks for route-registry documentation.

If a configured scaffolded route overlaps an implemented module's responsibility, document it under that implemented module instead of creating a redundant top-level module.

### 6. Identify modules

Determine the major functional areas available to each role.

Do not limit module discovery to sidebar entries. Inspect sidebar navigation, topbar features, dashboard sections, route pages, detail sheets, management sheets, table actions, and nested workflows for meaningful implemented surfaces.

Use actual names from:

* navigation labels
* page headings
* route-registry module labels
* existing module names
* established project terminology

Do not invent formalized replacements for existing product terms.

Do not collapse configured routed modules into a synthetic catch-all module unless the application itself presents them that way.

Do not create separate top-level modules for configured routes whose visible scope belongs under an existing implemented module.

Do not create separate top-level modules for provider integrations, record tabs, statuses, or timeline sections unless the current interface exposes them as independent management areas.

Do not promote minor controls, table columns, badges, status fields, technical providers, or ordinary buttons into separate modules. Document them inside the surrounding module.

Do not promote ordinary action commands into modules or submodules. Actions such as `Add Product`, `Invite Staff`, `Add Task`, `Open Conversation`, `Sync PayMongo`, `Save Review`, `Approve Design`, `Return for Revision`, `Resolve`, and `Reopen` should be described inside the parent module or submodule unless the application exposes a dedicated management surface for that workflow.

Do not omit a module or submodule from one role merely because another role already documents similar functionality. If the requested role has access to an implemented module, document it in that role's own hierarchy with the role-specific data scope and permissions.

Apply role data scope consistently across the module summary, module introduction, and affected submodule descriptions. Do not state the scope only once if later descriptions could be read as global access.

### 7. Inspect each module

Inspect enough implementation to understand what the module actually does.

Do this before changing prose or diagrams. Documentation edits should be based on current repository evidence, not on the existing document alone.

For updates, perform a targeted freshness check before deeper reads: inspect current diffs, search for the module name and related route/source terms, and then read only the changed or directly related files.

Depending on the module, inspect:

* page structure
* tables
* cards
* sheets
* forms
* tabs
* dialogs
* filters
* actions
* statuses
* permission checks
* service or contract data shapes when they determine visible rows, statuses, categories, or actions
* related domain logic

Do not expose implementation terminology in the final documentation unless specifically requested.

### 8. Identify meaningful submodules

Group implemented functionality into meaningful submodules.

Use the smallest hierarchy that accurately represents the system.

Example:

```text
1.2 Branches
1.2.1 Branch List
1.2.2 Branch Details
1.2.3 Capacity Settings
1.2.4 Lead Time Settings
1.2.5 Branch Monitoring
1.2.6 Branch Status
```

For meaningful nested areas:

```text
2.3 Orders
2.3.1 Order List
2.3.2 Order Details
2.3.2.1 Customer Information
2.3.2.2 Payment Information
2.3.2.3 Production Information
```

Do not create unnecessary hierarchy depth.

### 9. Assign numbering

Use hierarchical decimal numbering consistently.

Module:

```text
1.1
1.2
1.3
```

Submodule:

```text
1.2.1
1.2.2
1.2.3
```

Nested submodule:

```text
1.2.3.1
1.2.3.2
```

Preserve established numbering when existing documentation already defines it and the hierarchy remains valid.

Do not renumber unrelated documentation unless necessary.

### 10. Write the module introduction

Each module must have a concise descriptive introduction.

Example:

```text
The Branches Module provides centralized management of branch information, operational settings, capacity configuration, monitoring, and availability used throughout branch-dependent operations.
```

The introduction should describe the module as a whole.

Do not simply repeat all submodule descriptions.

### 11. Create the hierarchical diagram

Every module containing submodules must have a hierarchical diagram.

Use Mermaid unless the project already uses another established format.

Example:

```mermaid
flowchart TB
    M["Branches<br/>1.2"]
    M --> A["Branch List<br/>1.2.1"]
    M --> B["Branch Details<br/>1.2.2"]
    M --> C["Capacity Settings<br/>1.2.3"]
    M --> D["Lead Time Settings<br/>1.2.4"]
    M --> E["Branch Monitoring<br/>1.2.5"]
    M --> F["Branch Status<br/>1.2.6"]
```

The diagram must:

* represent hierarchy rather than workflow
* use simple parent-child relationships
* contain the same names used in written sections
* contain the same hierarchy numbers
* include every direct documented submodule
* exclude undocumented or obsolete functionality

### 12. Add the figure title

Use:

```text
Figure <number>: Hierarchical Diagram of <Module Name> Module
```

Example:

```text
Figure 8: Hierarchical Diagram of Branches Module
```

If an existing figure sequence exists, preserve or continue it.

Do not invent a final figure number when the correct sequence cannot be safely determined.

### 13. Add the figure description

Immediately after the diagram, add a concise description.

Example:

```text
This figure illustrates the Branches Module, which consists of Branch List, Branch Details, Capacity Settings, Lead Time Settings, Branch Monitoring, and Branch Status submodules.
```

The figure description should summarize the hierarchy.

Do not repeat the complete functionality of every submodule.

### 14. Write submodule descriptions

Every submodule must have:

* a numbered heading
* descriptive prose

Example:

```markdown
### 1.2.1 Branch List

The Branch List submodule displays all registered branches together with their identifying information and current availability.
```

Descriptions must be based on implemented functionality.

When relevant, describe:

* information displayed
* records managed
* actions available
* settings configurable
* statuses shown
* filters provided
* permission differences
* data scope differences, such as all-branch visibility for Owner and assigned-branch visibility for Admin
* relationships to surrounding functionality

Do not force every description to mention every category.

### 15. Document dashboards appropriately

A dashboard may be treated as a module.

Do not automatically make every KPI card a submodule.

Group dashboard areas according to meaningful functional purpose.

Example:

```text
Dashboard
4.1
│
├── Verification Queue
│   4.1.1
├── Counter Alerts
│   4.1.2
└── Quick Actions
    4.1.3
```

A KPI should become a submodule only when it represents a meaningful independent functional area.

### 16. Document tables appropriately

A table is normally part of a submodule.

Describe:

* what records are displayed
* important information presented
* meaningful filtering or search
* relevant actions

Do not create submodules for individual columns.

### 17. Document detail and management sheets

A detail or management sheet may become a submodule when it represents substantial functionality.

Describe the information and actions available through the sheet.

Do not describe implementation details such as:

```text
React Sheet
drawer component
right-side panel component
```

Describe the functional area instead.

### 18. Document forms

Describe forms as part of their relevant submodule unless the form represents a substantial independent workflow.

Explain:

* purpose
* type of information collected
* resulting operation
* relevant permission restrictions

Do not document every ordinary field separately.

### 19. Document filters, search, sorting, and pagination

Describe these as capabilities of the surrounding submodule.

Do not normally create independent:

```text
Search
Filters
Sorting
Pagination
```

submodules.

Do not create separate submodules for `Results`, `Empty Results`, `Clear Filters`, or similar listing states unless the application exposes them as independently meaningful surfaces. Document them inside the listing or table submodule.

### 20. Document actions

Describe meaningful actions naturally inside the relevant submodule.

Examples may include:

* create
* edit
* view
* approve
* reject
* assign
* archive
* restore
* update status
* export

Do not promote ordinary action commands into modules or submodules. Actions such as `Add Product`, `Invite Staff`, `Add Task`, `Open Conversation`, `Sync PayMongo`, `Save Review`, `Approve Design`, `Return for Revision`, `Resolve`, `Reopen`, `Save Design`, `Share Design`, `Export`, and `Add to Cart` should be described inside the parent module or submodule unless the application exposes a dedicated management surface or substantial workflow for that action.

If the implementation exposes multiple related actions as one substantial workflow, name the documented submodule after the workflow rather than after the button labels. For example, use a name such as `Design Output and Ordering` instead of `Save, Share, Export, and Cart` when documenting designer output actions.

Do not produce a button inventory unless explicitly requested.

### 21. Document permissions

Describe role permissions from the user's functional perspective.

Do not expose internal authorization implementation unnecessarily.

Do not invent permissions.

Verify them from repository evidence.

### 22. Synchronize existing documentation

When updating or synchronizing existing documentation, compare implementation against documentation.

Check for:

* missing modules
* missing submodules
* configured modules incorrectly grouped as scaffolded submodules
* configured modules duplicated as redundant top-level modules
* provider integrations or embedded record sections incorrectly promoted to modules
* removed functionality
* renamed functionality
* changed hierarchy
* changed permissions
* changed tables
* changed sheets
* changed forms
* changed filters
* changed actions
* changed statuses
* stale diagrams
* stale figure descriptions

Preserve accurate content.

Update only what needs correction or expansion.

### 23. Verify diagram consistency

For every module, confirm:

* parent module name matches
* hierarchy number matches
* every direct submodule appears in the diagram
* every diagram node has corresponding prose
* no obsolete nodes remain
* nested relationships are accurate
* figure description matches the diagram

### 24. Verify prose consistency

Follow:

```text
.agents/rules/documentation-style.md
```

Confirm:

* present tense is used for implemented functionality
* descriptions are complete prose
* terminology matches the application
* wording is formal and direct
* promotional language is absent
* implementation jargon is absent unless requested
* hierarchy justification such as `rather than a separate module` is absent from final module prose
* vague descriptions are avoided
* repeated wording is controlled

### 25. Persist documentation

Create or update files only under:

```text
docs/modules/
```

Recommended pattern:

```text
docs/modules/<role>/modules.md
```

Use the repository's established structure when one already exists.

## Required output structure

A normal module section should follow this pattern:

````markdown
## 1.2 Branches Module

The Branches Module provides centralized management of branch information, operational settings, capacity configuration, monitoring, and availability.

### Figure 8: Hierarchical Diagram of Branches Module

```mermaid
flowchart TB
    M["Branches<br/>1.2"]
    M --> A["Branch List<br/>1.2.1"]
    M --> B["Branch Details<br/>1.2.2"]
    M --> C["Capacity Settings<br/>1.2.3"]
    M --> D["Lead Time Settings<br/>1.2.4"]
    M --> E["Branch Monitoring<br/>1.2.5"]
    M --> F["Branch Status<br/>1.2.6"]
````

This figure illustrates the Branches Module, which consists of Branch List, Branch Details, Capacity Settings, Lead Time Settings, Branch Monitoring, and Branch Status submodules.

### 1.2.1 Branch List

The Branch List submodule displays all registered branches together with their identifying information and current availability.

### 1.2.2 Branch Details

The Branch Details submodule presents the complete information associated with a selected branch and provides access to available branch-management functions.

### 1.2.3 Capacity Settings

The Capacity Settings submodule allows authorized users to configure the operational or production capacity assigned to a branch.

````

Continue for all remaining submodules.

## Prose requirement

Do not use bullet lists or ordered lists as module or submodule descriptions.

Incorrect:

```text
### Branch List

- Shows branches
- Shows status
- Shows capacity
````

Correct:

```text
### 1.2.1 Branch List

The Branch List submodule displays registered branches together with identifying information, operational status, capacity information, and current availability.
```

Bullets may be used internally during repository inspection but not as substitutes for final descriptive documentation.

## Verification mode

When the user asks only to verify or review documentation:

* Inspect implementation.
* Inspect existing documentation.
* Compare the two.
* Report discrepancies.
* Do not modify documentation unless explicitly requested.

Report issues such as:

* missing module
* missing submodule
* obsolete documentation
* inaccurate description
* incorrect permission
* incorrect hierarchy
* diagram mismatch
* inconsistent numbering
* terminology mismatch

## Update mode

When the user asks to update or synchronize documentation:

* Perform the verification process first.
* Modify only affected documentation.
* Preserve accurate existing content where possible.
* Update diagrams together with prose.
* Maintain established numbering unless hierarchy changes require adjustment.

## Completion criteria

The task is complete only when:

* requested roles have been inspected
* relevant current code evidence has been checked before writing
* module discovery considered meaningful non-sidebar surfaces such as topbar, dashboard, sheets, actions, and nested workflows
* documented modules match implemented functionality
* configured routed modules are classified according to primary navigation, implemented management surfaces, and non-redundant hierarchy
* overlapping configured routes are nested under the strongest implemented module instead of duplicated
* provider integrations and embedded record sections are documented under the workflow where they appear
* final module prose omits hierarchy justification unless the user requested an audit note
* meaningful submodules are represented
* module introductions are present
* every submodule has descriptive prose
* diagrams exist for modules containing submodules
* diagram hierarchy matches written hierarchy
* numbering is consistent
* figure descriptions match diagrams
* terminology matches the application
* permissions are supportable by repository evidence
* no unsupported functionality was invented
* Markdown structure is valid
* only permitted documentation files were modified

## Completion response

When finished, report:

* documentation files created or updated
* roles covered
* modules documented or synchronized
* concise implementation evidence inspected
* whether diagrams were created or updated
* any discrepancies found
* any functionality that could not be verified

Do not reproduce the complete documentation in the completion response unless the user requests it.
