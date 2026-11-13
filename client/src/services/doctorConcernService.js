import { api } from "./api.js";
import { resolvePwaConcernId } from "./pwaOffline/index.js";

const concernsPath = "/doctor/managed-concerns";

export async function getManagedConcerns() {
  const { data } = await api.get(concernsPath);
  return data.concerns;
}

export async function saveManagedConcern(id, label) {
  const resolvedId = id ? await resolvePwaConcernId(id) : null;
  const { data } = resolvedId
    ? await api.put(`${concernsPath}/${resolvedId}`, { label })
    : await api.post(concernsPath, { label });
  return data;
}

export async function removeManagedConcern(id) {
  const resolvedId = await resolvePwaConcernId(id);
  const { data } = await api.delete(`${concernsPath}/${resolvedId}`);
  return data;
}
