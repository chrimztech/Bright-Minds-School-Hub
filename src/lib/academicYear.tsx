import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, type AcademicYear } from "@/lib/api";
import { useAuth } from "@/lib/auth";

// The single, app-wide "which year am I looking at" switcher (dashboard + header). Every
// page that used to keep its own local Year <Select> now reads this instead, so changing
// it in one place changes every page's data at once, and the choice is saved per-account
// (see AuthController#setSelectedYear) so it follows the user across logins/devices.
//
// selectedYearId is "" for "All years" (transaction-list pages show everything unfiltered)
// or a concrete AcademicYear id. Pages with a "live roster + read-only history" shape
// (Pupils, a class roster, Transport assignments) should treat anything other than the
// *current* year's id — including "" — as "show the live, editable state", and only a
// specific *past* year as "reconstruct read-only history for that year". See
// isHistoricalYear below.
type AcademicYearCtx = {
  years: AcademicYear[];
  currentYear?: AcademicYear;
  selectedYearId: string;
  selectedYear?: AcademicYear;
  setSelectedYearId: (id: string) => void;
  isHistoricalYear: boolean;
  isLoading: boolean;
};

const Ctx = createContext<AcademicYearCtx>({
  years: [],
  selectedYearId: "",
  setSelectedYearId: () => {},
  isHistoricalYear: false,
  isLoading: true,
});

export function AcademicYearProvider({ children }: { children: ReactNode }) {
  const { user, setSelectedAcademicYearId } = useAuth();
  const { data: years = [], isLoading } = useQuery({
    queryKey: ["years-global"],
    queryFn: () => api.academicYears.list(),
    enabled: !!user,
  });
  const currentYear = years.find((y) => y.isCurrent);

  const [selectedYearId, setSelectedYearIdState] = useState("");
  // Seeds the picker once from the account's saved preference as soon as both the user
  // and the year list are available — falling back to the current year the first time a
  // user ever uses this (no preference saved yet). Only runs once per login (tracked via
  // the ref below), so it never stomps on a choice made later in the same session.
  const [seeded, setSeeded] = useState(false);
  useEffect(() => {
    if (seeded || !user || years.length === 0) return;
    const saved = user.selectedAcademicYearId;
    const validSaved = saved && years.some((y) => y.id === saved) ? saved : "";
    setSelectedYearIdState(validSaved || currentYear?.id || "");
    setSeeded(true);
  }, [seeded, user, years, currentYear]);
  // A sign-out/sign-in (different account) must reseed from that account's own saved
  // preference rather than keep whatever the previous user had selected.
  useEffect(() => {
    if (!user) setSeeded(false);
  }, [user]);

  const setSelectedYearId = useCallback(
    (id: string) => {
      setSelectedYearIdState(id);
      setSelectedAcademicYearId(id || null);
      api.auth.setSelectedYear(id || undefined).catch(() => {
        // Best-effort persistence — the in-memory selection for this session already
        // changed above, so a transient network error here just means next login falls
        // back to the last successfully-saved year instead of this one.
      });
    },
    [setSelectedAcademicYearId],
  );

  const selectedYear = years.find((y) => y.id === selectedYearId);
  const isHistoricalYear = !!selectedYearId && selectedYearId !== currentYear?.id;

  const value = useMemo(
    () => ({ years, currentYear, selectedYearId, selectedYear, setSelectedYearId, isHistoricalYear, isLoading }),
    [years, currentYear, selectedYearId, selectedYear, setSelectedYearId, isHistoricalYear, isLoading],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useAcademicYear = () => useContext(Ctx);
