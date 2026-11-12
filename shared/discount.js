export function calculateRuleDiscountCents(subtotalCents, rule) {
  const valueHundredths = Math.round(Number(rule.value) * 100);

  return rule.valueType === "PERCENTAGE"
    ? Math.round((subtotalCents * valueHundredths) / 10_000)
    : Math.min(subtotalCents, valueHundredths);
}
