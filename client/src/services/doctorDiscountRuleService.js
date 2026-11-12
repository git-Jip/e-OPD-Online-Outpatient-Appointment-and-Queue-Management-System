import { api } from "./api.js";

const managedRulesPath = "/doctor/managed-discount-rules";

export async function getDoctorDiscountRules() {
  const { data } = await api.get("/doctor/discount-rules");
  return data.discountRules;
}

export async function getManagedDoctorDiscountRules() {
  const { data } = await api.get(managedRulesPath);
  return data.discountRules;
}

export async function saveManagedDoctorDiscountRule(id, rule) {
  if (id) {
    await api.put(`${managedRulesPath}/${id}`, rule);
  } else {
    await api.post(managedRulesPath, rule);
  }
}

export async function removeManagedDoctorDiscountRule(id) {
  await api.delete(`${managedRulesPath}/${id}`);
}
