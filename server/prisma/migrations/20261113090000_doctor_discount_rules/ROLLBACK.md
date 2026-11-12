# Doctor discount rules rollback

Revert the application release and keep this additive migration in place to retain doctor rule ownership and applied discount names. Existing numeric bill totals continue to be readable by the previous application. Avoid editing attributed bills while running the previous application because it does not update their discount-rule attribution.

Before a database rollback, verify that there are no doctor-scoped discount rules or recorded discount names. If either exists, retain the migration to preserve that data. When both checks are empty and the previous application is deployed, a forward migration can drop `DiscountRule_doctorId_active_name_key`, `DiscountRule_doctorId_isActive_idx`, `DiscountRule_doctorId_fkey`, `DiscountRule.doctorId`, and `PaymentDiscount.ruleName`.
