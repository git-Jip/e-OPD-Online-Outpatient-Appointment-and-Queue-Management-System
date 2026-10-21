import test from "node:test";
import assert from "node:assert/strict";
import { minorUnits, decimalMoney, billAmounts } from "../../../shared/lanMoney.js";

test("LAN bills use exact cents across base charges, services and discounts", () => {
  assert.deepEqual(billAmounts("100.15", [{ amount: "0.10" }, { amount: "0.20" }], "0.05"),
    { subtotal: "100.45", totalDiscount: "0.05", amountDue: "100.40" });
  assert.equal(decimalMoney(minorUnits("0.01") + minorUnits("000000.09")), "0.10");
  assert.equal(decimalMoney(minorUnits("1000000.00")), "1000000.00");
});
test("malformed, excessive, zero-settlement and over-discount inputs cannot become cash bills", () => {
  for (const value of ["1e2", "0.001", "-1", "NaN", "Infinity", "1000000.01", "1\n", "1,000"]) assert.throws(() => minorUnits(value));
  for (const discount of ["1.00", "1.01"]) assert.throws(() => billAmounts("1.00", [], discount));
  assert.throws(() => billAmounts("1000000.00", [{ amount: "0.01" }], "0"));
});
