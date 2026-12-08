import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { money } from "@/lib/format";

// Display-only summary line shown wherever a Year filter narrows a finance view — the total
// still outstanding on invoices from before that year. Never mutates anything: it's a live
// sum over existing invoices, not an opening-balance ledger entry (see fees.balanceBroughtForward).
export function BalanceBroughtForward({ academicYearId }: { academicYearId: string }) {
  const { data } = useQuery({
    queryKey: ["balance-brought-forward", academicYearId],
    queryFn: () => api.fees.invoices.balanceBroughtForward(academicYearId),
    enabled: !!academicYearId,
  });
  if (!academicYearId || data == null) return null;
  return (
    <div className="no-print rounded-md border bg-muted/40 px-3 py-2 text-sm flex items-center gap-2">
      <span className="text-muted-foreground">Balance brought forward from previous years:</span>
      <span className="font-semibold">{money(data)}</span>
    </div>
  );
}
