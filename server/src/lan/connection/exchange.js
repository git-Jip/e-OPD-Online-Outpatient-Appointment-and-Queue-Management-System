// Fixed HTTPS origin and no redirects. TLS/authentication/HTML failures never
// count as an outage. Only bounded transport failures may qualify a standby.
export function createCloudExchange(origin, fetcher = fetch, { sync = false } = {}) {
  return async (path, input) => {
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), sync || path.startsWith("handover/") ? 10000 : 1900);
    timer.unref();
    try {
      if (sync && !["submit", "status"].includes(path)) throw new Error("Unsupported evidence transport path.");
      const response = await fetcher(`${origin}${sync ? "/api/lan-sync/v1" : "/api/clinic-outage/v1"}/${path}`, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input), redirect: "error", signal: controller.signal });
      if (!response.ok || !/^application\/json\b/i.test(response.headers.get("content-type") ?? "")) throw new Error("Cloud control was not authenticated.");
      const chunks = []; let size = 0;
      for await (const chunk of response.body) {
        size += chunk.length;
        if (size > (path === "checkpoints/read" ? 52494336 : 131072)) throw new Error("Cloud control exceeds byte bound.");
        chunks.push(chunk);
      }
      return JSON.parse(Buffer.concat(chunks));
    } catch (error) {
      const transport = controller.signal.aborted || ["ECONNREFUSED", "ECONNRESET", "ENETUNREACH", "EHOSTUNREACH", "ENOTFOUND", "EAI_AGAIN", "UND_ERR_CONNECT_TIMEOUT", "ETIMEDOUT"].includes(error.cause?.code);
      if (transport) throw Object.assign(new Error("Cloud transport unavailable."), { code: "CLOUD_TRANSPORT_UNAVAILABLE" });
      throw error;
    } finally { clearTimeout(timer); }
  };
}
