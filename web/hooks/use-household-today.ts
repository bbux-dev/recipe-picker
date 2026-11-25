import { useEffect, useState } from "react";
import { calendarDateInTimeZone } from "@shared/dates.ts";

/** Today's calendar date in the household's time zone, kept current across midnight and tab returns. */
export function useHouseholdToday(timeZone: string) {
  const [today, setToday] = useState(() => calendarDateInTimeZone(new Date(), timeZone));

  useEffect(() => {
    const update = () => setToday(calendarDateInTimeZone(new Date(), timeZone));
    const timer = window.setInterval(update, 30_000);
    window.addEventListener("focus", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, [timeZone]);

  return today;
}
