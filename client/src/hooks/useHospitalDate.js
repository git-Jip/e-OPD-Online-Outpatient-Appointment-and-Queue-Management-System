import { useEffect, useState } from "react";
import { getHospitalDateText } from "../utils/date.js";

export function useHospitalDate() {
  const [today, setToday] = useState(getHospitalDateText);

  useEffect(() => {
    let timer;
    function refresh() {
      const now = new Date();
      const date = getHospitalDateText(now);
      setToday(date);
      window.clearTimeout(timer);
      // Manila stays at UTC+8. Refresh at its next midnight, including when
      // the browser itself is in a different time zone.
      const nextMidnight = new Date(`${date}T00:00:00+08:00`).getTime() + 86_400_000;
      timer = window.setTimeout(refresh, Math.max(1, nextMidnight - now.getTime()));
    }
    function refreshWhenVisible() {
      if (document.visibilityState === "visible") refresh();
    }
    refresh();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, []);

  return today;
}
