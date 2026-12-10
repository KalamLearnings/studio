"use client";

/**
 * What parents reported from the app's Settings > Language (I18N R-12): the
 * language, the screen they picked, their note and the app version. A report
 * has no reporter, so there is nothing to reply to. Shows the selected
 * language's reports; a switch shows every language's. Presentational.
 */

import * as React from "react";
import { formatDistanceToNow } from "date-fns";
import { Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { TranslationReportsPage } from "@/lib/api/translationReports";
import { reportCounts, reportsFor, screenLabel } from "@/lib/translations/reports";

interface Props {
  locale: string;
  data: TranslationReportsPage | undefined;
  loading: boolean;
  error: string | null;
}

export function TranslationReports({ locale, data, loading, error }: Props) {
  const [everyLanguage, setEveryLanguage] = React.useState(false);
  const reports = React.useMemo(() => reportsFor(data?.reports ?? [], everyLanguage ? null : locale), [data, everyLanguage, locale]);
  const counts = React.useMemo(() => reportCounts(data?.reports ?? []), [data]);
  const others = Object.entries(counts)
    .filter(([code]) => code !== locale)
    .reduce((sum, [, n]) => sum + n, 0);

  return (
    <section className="space-y-3 border-t pt-6" aria-labelledby="parent-reports-title">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="parent-reports-title" className="text-lg font-semibold">
            Parent reports
          </h2>
          <p className="text-sm text-muted-foreground">
            Sent from the app&apos;s Settings, behind the parental gate. Each has a language, the screen the parent picked, a note and the app version; nothing says who sent it.
          </p>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={everyLanguage} onChange={(e) => setEveryLanguage(e.target.checked)} />
          Every language{others > 0 && !everyLanguage ? ` (${others} more)` : ""}
        </label>
      </div>

      {loading ? (
        <div className="flex items-center text-muted-foreground">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading reports...
        </div>
      ) : null}
      {error ? <p className="text-sm text-destructive">The reports could not be loaded: {error}</p> : null}
      {data && reports.length === 0 ? <p className="py-4 text-sm text-muted-foreground">No reports{everyLanguage ? "" : " for this language"}.</p> : null}

      <ul className="space-y-2">
        {reports.map((r) => (
          <li key={r.id} className="rounded-md border p-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary">{r.locale}</Badge>
              <span className="font-medium">{screenLabel(r.screen)}</span>
              <span className="text-muted-foreground">
                app {r.appVersion}, {formatDistanceToNow(new Date(r.createdAt), { addSuffix: true })}
              </span>
            </div>
            {r.note ? <p className="mt-1 whitespace-pre-wrap">{r.note}</p> : <p className="mt-1 text-muted-foreground">No note.</p>}
          </li>
        ))}
      </ul>
      {data && data.total > data.reports.length ? (
        <p className="text-xs text-muted-foreground">Showing the newest {data.reports.length} of {data.total}.</p>
      ) : null}
    </section>
  );
}
