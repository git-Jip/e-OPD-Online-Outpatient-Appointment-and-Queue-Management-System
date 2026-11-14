import { useEffect, useState } from "react";
import { getDoctorPicture } from "../../services/doctorPictureService.js";

export function DoctorAvatar({ name, picture, className = "", previewUrl }) {
  const [loaded, setLoaded] = useState(null);
  const [failedSource, setFailedSource] = useState("");
  const doctorId = picture?.doctorId;
  const revision = picture?.revision;
  const key = doctorId ? `${doctorId}:${revision}` : "";
  const source = previewUrl || (loaded?.key === key ? loaded.dataUrl : "");
  const initials = name?.split(" ").filter(Boolean).slice(0, 2).map(word => word[0]).join("").toUpperCase() || "MD";

  useEffect(() => {
    if (!doctorId || previewUrl) return;
    const controller = new AbortController();
    getDoctorPicture({ doctorId, revision }, controller.signal).then(result => {
      if (!controller.signal.aborted && result.revision === revision) {
        setLoaded({ key: `${doctorId}:${revision}`, dataUrl: result.picture?.dataUrl });
      }
    }).catch(() => {});
    return () => controller.abort();
  }, [doctorId, revision, previewUrl]);

  return (
    <span className={`relative inline-grid shrink-0 place-items-center overflow-hidden rounded-full ${className}`}>
      {source && source !== failedSource ? (
        <img src={source} alt={`Profile picture of ${name}`} onError={() => setFailedSource(source)}
          className="absolute inset-0 h-full w-full object-cover" />
      ) : <span aria-hidden="true">{initials}</span>}
    </span>
  );
}
