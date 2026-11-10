import { expect } from "@playwright/test";

// Read the native form value while all selection is performed through the UI.
export function nativeSelect(combobox) {
  return combobox.locator('xpath=ancestor::*[@data-searchable-select][1]').locator("select").first();
}

export async function selectDropdown(combobox, value) {
  const select = nativeSelect(combobox);
  await expect.poll(() => select.evaluate((element, expected) =>
    [...element.options].some((option) => option.value === expected), value)).toBe(true);
  const label = await select.evaluate((element, expected) => {
    const option = [...element.options].find((item) => item.value === expected);
    if (!option) throw new Error(`No choice exists for ${expected}.`);
    if (option.disabled || option.parentElement?.disabled) throw new Error(`Choice ${expected} is disabled.`);
    return option.label;
  }, value);
  if (await combobox.evaluate((element) => element.readOnly)) await combobox.click();
  else await combobox.fill(label);
  await combobox.page().getByRole("option", { name: label, exact: true }).and(
    combobox.page().locator(`[data-value=${JSON.stringify(value)}]`),
  ).click();
}
