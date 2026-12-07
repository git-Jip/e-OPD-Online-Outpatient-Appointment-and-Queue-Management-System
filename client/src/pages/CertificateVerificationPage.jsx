import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { HospitalLogo } from "../components/common/HospitalLogo.jsx";

export function CertificateVerificationPage() {
  const { token } = useParams();
  const [checked, setChecked] = useState(null);
  const loading = checked?.token !== token;
  const result = loading ? null : checked.result;
  useEffect(() => {
    const controller = new AbortController();
    const apiUrl = import.meta.env.VITE_API_URL ?? "http://localhost:4000/api";
    fetch(`${apiUrl}/certificates/verify/${encodeURIComponent(token)}`, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => { if (!response.ok) throw new Error("Unavailable"); return response.json(); })
      .then((result) => { if (!controller.signal.aborted) setChecked({ token, result }); })
      .catch(() => { if (!controller.signal.aborted) setChecked({ token, result: null }); });
    return () => controller.abort();
  }, [token]);
  return (
    <main className="min-h-dvh bg-canvas-soft px-4 py-10 sm:py-16">
      <div className="mx-auto max-w-xl">
        <HospitalLogo />
        <section className="surface-card mt-8 p-6 sm:p-8">
          <p className="text-sm font-semibold text-accent-700">Certificate verification</p>
          <h1 className="mt-3 text-2xl font-semibold text-ink">{loading ? "Checking certificate…" : result?.verified ? "Certificate issued by e-OPD" : "Certificate could not be verified"}</h1>
          {loading ? <p role="status" className="mt-4 text-ink-soft">Please wait while we check this certificate.</p> : result?.verified ? <>
            <dl className="mt-6 space-y-4 text-sm">
              {[["Document", result.documentType ?? "Medical certificate"], ["Certificate number", result.certificateNumber], [result.issuer ? "Issued by" : "Issuing doctor", result.issuer || result.doctorName], ...(result.signedAutomatically ? [["Attending doctor", result.doctorName], ["PRC License No.", result.licenseNumber]] : []), ["Issue date", result.issueDate], ...(result.validUntil ? [["Valid until", result.validUntil]] : [])].map(([label, value]) => (
                <div key={label}><dt className="text-ink-soft">{label}</dt><dd className="mt-1 break-words font-semibold text-ink">{value}</dd></div>
              ))}
            </dl>
            {result.signedAutomatically ? <p className="mt-5 text-sm leading-6 text-ink-soft">The attending doctor’s saved signature was applied automatically to confirm the recorded consultation. This document does not certify medical findings or fitness.</p> : null}
            {result.expired ? <p className="status-error mt-6">This certificate is past its stated validity date.</p> : null}
            <p className="mt-6 border-t border-hairline pt-5 text-sm leading-6 text-ink-soft">Check that these details match the document you received. Patient information is kept private.</p>
          </> : <p className="mt-4 text-sm leading-6 text-ink-soft">This link may be incorrect, or the certificate may not have been released or may have been replaced. Please contact the hospital if you need help.</p>}
        </section>
        <Link to="/" className="mt-6 inline-block text-sm font-semibold text-brand-700">Go to e-OPD</Link>
      </div>
    </main>
  );
}
