"use client";

/**
 * ReaderLanguages: every language edition of a book's v2 reader, with its
 * status, the translated text next to the English source, the narration of
 * each page (words highlighted as it plays) and the regenerate actions.
 *
 * What the backend offers today: "Retry failed" (saving the stored source
 * again requeues every language that is not ready). Everything else the view
 * needs is a documented gap (READER_GAPS): the editions list itself, and
 * regenerating a language or a single page.
 */

import * as React from "react";
import { AlertTriangle, Loader2, Pause, Play, RefreshCw, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ApiError } from "@/lib/api/client";
import type { EditionLocale, EditionStatus, EditionUnit } from "@/lib/api/bookReader";
import { useReaderEditions, useReaderSource, useRetryFailedReader } from "@/lib/hooks/useReaderSource";
import {
  activeWordId,
  describePlan,
  editionRows,
  formatDuration,
  isRetryable,
  isRtl,
  localeProgress,
  planRegenerate,
  READER_GAPS,
  renderUnitText,
  sumPlans,
  wordPieces,
  type EditionRow,
} from "@/lib/books/readerEditions";
import { displayStoryText } from "@/lib/books/storyWords";
import type { ReaderSourceContent } from "@/lib/books/readerSource";
import { resolveAudioUrl } from "@/lib/services/audioService";
import { cn } from "@/lib/utils";
import { ConfirmSpendDialog } from "./ConfirmSpendDialog";
import { GapButton } from "./GapButton";
import { useNarrationPlayer, type NarrationPlayer } from "./useNarrationPlayer";

const STATUS_BADGE: Record<EditionStatus, { label: string; variant: BadgeProps["variant"] }> = {
  ready: { label: "Ready", variant: "default" },
  pending: { label: "Working", variant: "secondary" },
  failed: { label: "Failed", variant: "destructive" },
  stale: { label: "Out of date", variant: "outline" },
  missing: { label: "Not queued", variant: "outline" },
};

/** Urdu is set in Nastaliq, Arabic in Naskh (the vowelled face Review uses). */
function scriptClass(code: string): string {
  if (code === "ur") return "font-nastaliq leading-[2.1]";
  return isRtl(code) ? "font-naskh leading-loose" : "";
}

export function ReaderLanguages({ bookId }: { bookId: string }) {
  const source = useReaderSource(bookId);
  const editions = useReaderEditions(bookId);
  const player = useNarrationPlayer();
  const [selected, setSelected] = React.useState<string | null>(null);
  const [confirmRetry, setConfirmRetry] = React.useState(false);
  const retry = useRetryFailedReader(bookId);

  const sourceContent = source.data?.source?.content ?? null;
  const locales = editions.data?.locales ?? [];
  const current = locales.find((l) => l.code === selected) ?? locales.find(isRetryable) ?? locales[0] ?? null;

  if (source.isLoading || editions.isLoading) {
    return (
      <div className="flex items-center gap-2 py-10 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading languages...
      </div>
    );
  }

  if (!sourceContent) {
    return (
      <div className="rounded-md border border-dashed p-6 text-sm text-muted-foreground">
        This book has no reader source yet. Save one in the Source tab and its languages appear here.
      </div>
    );
  }

  if (editions.isError) {
    return (
      <EditionsUnavailable
        error={editions.error}
        pages={sourceContent.edition.pages.length}
        onRetryFailed={() => setConfirmRetry(true)}
        retryDialog={
          <RetryFailedDialog
            open={confirmRetry}
            onOpenChange={setConfirmRetry}
            locales={[]}
            pending={retry.isPending}
            onConfirm={() => runRetry(retry, () => setConfirmRetry(false))}
          />
        }
        onRefresh={() => editions.refetch()}
      />
    );
  }

  const retryable = locales.filter(isRetryable);
  const english = locales.find((l) => l.code === "en") ?? null;

  return (
    <TooltipProvider>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">
            {sourceContent.edition.pages.length} pages · {locales.length} languages ·{" "}
            {locales.filter((l) => l.status === "ready").length} ready
            {retryable.length > 0 && <span className="text-destructive"> · {retryable.length} need attention</span>}
          </p>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => editions.refetch()}
              disabled={editions.isFetching}
            >
              <RefreshCw className={cn("mr-1.5 h-3.5 w-3.5", editions.isFetching && "animate-spin")} />
              Refresh
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={retryable.length === 0 || retry.isPending}
              onClick={() => setConfirmRetry(true)}
            >
              {retry.isPending ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : (
                <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
              )}
              Retry failed{retryable.length > 0 && ` (${retryable.length})`}
            </Button>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-[250px_minmax(0,1fr)]">
          <LocaleList
            locales={locales}
            currentCode={current?.code ?? null}
            onSelect={(code) => {
              player.stop();
              setSelected(code);
            }}
          />
          {current && <LocalePane locale={current} english={english} source={sourceContent} player={player} />}
        </div>
      </div>

      <RetryFailedDialog
        open={confirmRetry}
        onOpenChange={setConfirmRetry}
        locales={retryable}
        pending={retry.isPending}
        onConfirm={() => runRetry(retry, () => setConfirmRetry(false))}
      />
    </TooltipProvider>
  );
}

function runRetry(retry: ReturnType<typeof useRetryFailedReader>, done: () => void) {
  retry.mutate(undefined, {
    onSuccess: (saved) => {
      done();
      toast.success(
        saved.queued > 0
          ? `Queued ${saved.queued} language${saved.queued === 1 ? "" : "s"} again. Progress updates here.`
          : "Nothing to retry: every language is ready or already working.",
      );
    },
    onError: (e) => {
      done();
      toast.error(e instanceof Error ? e.message : "Could not queue the retry.");
    },
  });
}

function RetryFailedDialog({
  open,
  onOpenChange,
  locales,
  pending,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  locales: EditionLocale[];
  pending: boolean;
  onConfirm: () => void;
}) {
  const known = locales.length > 0;
  const plan = sumPlans(
    locales.map((l) =>
      planRegenerate(
        l,
        l.units.filter((u) => u.status !== "ready"),
      ),
    ),
  );
  return (
    <ConfirmSpendDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Retry failed languages"
      what={
        known
          ? locales.map((l) => {
              const p = localeProgress(l);
              return `${l.englishName}: ${p.total - p.ready} of ${p.total} units to redo`;
            })
          : ["Every language that is not ready, saved again from the stored source."]
      }
      cost={known ? `up to ${describePlan(plan)}` : "not known here: the language list is unavailable"}
      notes={[
        "Saves the stored English source again. Languages that are ready are not touched and not charged. Finished pages of a failed language are kept.",
        "This runs for every failed language at once; the backend has no per-language retry yet.",
      ]}
      confirmLabel="Retry failed"
      pending={pending}
      onConfirm={onConfirm}
    />
  );
}

function EditionsUnavailable({
  error,
  pages,
  onRetryFailed,
  retryDialog,
  onRefresh,
}: {
  error: unknown;
  pages: number;
  onRetryFailed: () => void;
  retryDialog: React.ReactNode;
  onRefresh: () => void;
}) {
  const missingRoute = error instanceof ApiError && error.status === 404;
  return (
    <TooltipProvider>
      <div className="space-y-4 rounded-md border p-5">
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
          <div className="space-y-1 text-sm">
            <p className="font-medium">
              {missingRoute
                ? "The backend does not list a book's language editions yet."
                : "Could not load the language editions."}
            </p>
            <p className="text-muted-foreground">
              {missingRoute
                ? `This book's source has ${pages} pages. Per-language status, translated text and narration cannot be shown until the backend offers the route below.`
                : error instanceof Error
                  ? error.message
                  : "Try again in a moment."}
            </p>
            {missingRoute && <p className="font-mono text-xs text-muted-foreground">{READER_GAPS.list.endpoint}</p>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onRefresh}>
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Check again
          </Button>
          <Button type="button" size="sm" onClick={onRetryFailed}>
            <RotateCcw className="mr-1.5 h-3.5 w-3.5" /> Retry failed
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          Retry failed works without the list: it saves the stored source again, which requeues every language that is
          not ready.
        </p>
      </div>
      {retryDialog}
    </TooltipProvider>
  );
}

function LocaleList({
  locales,
  currentCode,
  onSelect,
}: {
  locales: EditionLocale[];
  currentCode: string | null;
  onSelect: (code: string) => void;
}) {
  return (
    <ul className="space-y-1.5 self-start" aria-label="Languages">
      {locales.map((l) => {
        const p = localeProgress(l);
        const badge = STATUS_BADGE[l.status];
        const pct = p.total ? Math.round((p.ready / p.total) * 100) : 0;
        return (
          <li key={l.code}>
            <button
              type="button"
              onClick={() => onSelect(l.code)}
              aria-current={currentCode === l.code}
              className={cn(
                "w-full rounded-md border px-3 py-2 text-left transition-colors hover:bg-muted/50",
                currentCode === l.code && "border-primary bg-muted/60",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate text-sm font-medium">
                  {l.englishName}
                  <span
                    dir={isRtl(l.code) ? "rtl" : "ltr"}
                    className={cn("ml-1.5 text-xs font-normal text-muted-foreground", isRtl(l.code) && "font-naskh")}
                  >
                    {l.nativeName}
                  </span>
                </span>
                <Badge variant={badge.variant} className="shrink-0">
                  {badge.label}
                </Badge>
              </div>
              <div className="mt-1.5 flex items-center gap-2">
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                  <div
                    className={cn("h-full", l.status === "failed" ? "bg-destructive" : "bg-primary")}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <span className="text-xs tabular-nums text-muted-foreground">
                  {p.ready}/{p.total}
                </span>
              </div>
              {l.localeStatus === "backfilling" && (
                <p className="mt-1 text-[11px] text-muted-foreground">Not live yet</p>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function LocalePane({
  locale,
  english,
  source,
  player,
}: {
  locale: EditionLocale;
  english: EditionLocale | null;
  source: ReaderSourceContent;
  player: NarrationPlayer;
}) {
  const rows = React.useMemo(() => editionRows(source, locale), [source, locale]);
  const enRows = React.useMemo(() => (english ? editionRows(source, english) : null), [source, english]);
  const progress = localeProgress(locale);
  const badge = STATUS_BADGE[locale.status];
  const isSource = locale.code === "en";
  const rtl = isRtl(locale.code);

  return (
    <section className="min-w-0 rounded-md border">
      <header className="space-y-2 border-b p-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-base font-semibold">
            {locale.englishName}
            <span
              dir={rtl ? "rtl" : "ltr"}
              className={cn("ml-2 text-sm font-normal text-muted-foreground", rtl && "font-naskh")}
            >
              {locale.nativeName}
            </span>
          </h3>
          <Badge variant={badge.variant}>{badge.label}</Badge>
          <span className="text-xs tabular-nums text-muted-foreground">
            {progress.ready}/{progress.total} units
            {progress.pending > 0 && ` · ${progress.pending} waiting`}
            {progress.failed > 0 && ` · ${progress.failed} failed`}
          </span>
          <span className="text-xs text-muted-foreground">
            {isSource ? "Source language (narrated, not translated)" : rtl ? "Right to left" : "Left to right"}
          </span>
          <div className="ml-auto flex items-center gap-2">
            <GapButton
              size="sm"
              variant="outline"
              endpoint={READER_GAPS.regenerateLocale.endpoint}
              why={READER_GAPS.regenerateLocale.why}
            >
              <RotateCcw className="mr-1.5 h-3.5 w-3.5" /> Regenerate language
            </GapButton>
          </div>
        </div>
        {locale.status === "failed" && (
          <div className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs">
            <p className="font-medium text-destructive">
              Failed after {locale.attempts} attempt{locale.attempts === 1 ? "" : "s"}
            </p>
            <p className="mt-0.5 break-words text-destructive/90">{locale.error ?? "No reason was recorded."}</p>
          </div>
        )}
        {locale.publishedRevision && (
          <p className="text-xs text-muted-foreground">
            Published as <span className="font-mono">{locale.publishedRevision}</span>
          </p>
        )}
      </header>

      <div className="grid grid-cols-[84px_minmax(0,1fr)_minmax(0,1fr)_132px] gap-x-4 border-b bg-muted/40 px-3 py-1.5 text-xs font-medium text-muted-foreground">
        <span />
        <span>English source</span>
        <span className={cn(rtl && "text-right")}>{isSource ? "Narrated text" : locale.englishName}</span>
        <span className="text-right">Narration</span>
      </div>
      <ul className="divide-y">
        {rows.map((row, i) => (
          <PageRow key={row.key} row={row} enRow={enRows?.[i] ?? null} locale={locale} player={player} />
        ))}
      </ul>
    </section>
  );
}

function PageRow({
  row,
  enRow,
  locale,
  player,
}: {
  row: EditionRow;
  enRow: EditionRow | null;
  locale: EditionLocale;
  player: NarrationPlayer;
}) {
  const rtl = isRtl(locale.code);
  const unit = row.main;
  const playKey = `${locale.code}:${row.key}`;
  const audioUrl = unit?.audioUrl ? resolveAudioUrl(unit.audioUrl) : null;
  const isPlaying = player.playingKey === playKey;
  const activeId = isPlaying && unit ? activeWordId(unit.cues, player.positionMs) : null;
  const englishText = renderEnglish(row.sourceMain, enRow?.main ?? null);

  return (
    <li className="grid grid-cols-[84px_minmax(0,1fr)_minmax(0,1fr)_132px] items-start gap-x-4 px-3 py-3">
      <div className="pt-0.5 text-xs font-medium text-muted-foreground">{row.label}</div>

      <div className="space-y-1.5 text-sm">
        <p>{englishText || <span className="text-muted-foreground">(empty)</span>}</p>
        {row.sourceAlt && <p className="text-xs italic text-muted-foreground">Picture: {row.sourceAlt}</p>}
        {row.sourceChoices.map((c, j) => (
          <p key={j} className="text-xs text-muted-foreground">
            {j + 1}. {c}
          </p>
        ))}
      </div>

      <div className="min-w-0 space-y-1.5">
        <UnitText unit={unit} rtl={rtl} code={locale.code} activeId={activeId} />
        {row.alt && <UnitText unit={row.alt} rtl={rtl} code={locale.code} small label="Picture" />}
        {row.choices.map((c, j) => (
          <UnitText key={c.id} unit={c} rtl={rtl} code={locale.code} small number={j + 1} />
        ))}
      </div>

      <div className="flex flex-col items-end gap-1.5">
        {unit?.voiced ? (
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7"
              disabled={!audioUrl}
              title={audioUrl ? undefined : "No narration yet"}
              aria-label={isPlaying ? `Pause ${row.label}` : `Play ${row.label}`}
              onClick={() => audioUrl && player.toggle(playKey, audioUrl)}
            >
              {isPlaying ? <Pause className="mr-1 h-3.5 w-3.5" /> : <Play className="mr-1 h-3.5 w-3.5" />}
              {isPlaying ? "Pause" : "Play"}
            </Button>
            <span className="text-xs tabular-nums text-muted-foreground">
              {audioUrl ? formatDuration(unit.durationMs) : "no audio"}
            </span>
            {player.failedKey === playKey && <span className="text-xs text-destructive">Could not play</span>}
          </>
        ) : (
          <span className="text-xs text-muted-foreground">not narrated</span>
        )}
        <RowActions unit={unit} locale={locale} />
      </div>
    </li>
  );
}

/** A row's page-level regenerate: both parts are gaps today, so they show disabled with the missing route. */
function RowActions({ unit, locale }: { unit: EditionUnit | null; locale: EditionLocale }) {
  if (!unit) return null;
  return (
    <div className="flex gap-1">
      <GapButton
        size="sm"
        variant="ghost"
        className="h-6 px-2 text-xs"
        endpoint={READER_GAPS.regenerateUnit.endpoint}
        why={READER_GAPS.regenerateUnit.why}
        aria-label={`Regenerate text for ${locale.englishName}`}
      >
        <RotateCcw className="mr-1 h-3 w-3" /> Text
      </GapButton>
      {unit.voiced && (
        <GapButton
          size="sm"
          variant="ghost"
          className="h-6 px-2 text-xs"
          endpoint={READER_GAPS.regenerateUnit.endpoint}
          why={READER_GAPS.regenerateUnit.why}
          aria-label={`Regenerate audio for ${locale.englishName}`}
        >
          <RotateCcw className="mr-1 h-3 w-3" /> Audio
        </GapButton>
      )}
    </div>
  );
}

function renderEnglish(sourceText: string | null, en: EditionUnit | null): string {
  if (!sourceText) return "";
  const spelling = (id: string) => en?.words[id];
  return displayStoryText(sourceText, (id) => spelling(id) ?? "[word]");
}

function UnitText({
  unit,
  rtl,
  code,
  activeId,
  small,
  label,
  number,
}: {
  unit: EditionUnit | null;
  rtl: boolean;
  code: string;
  activeId?: string | null;
  small?: boolean;
  label?: string;
  number?: number;
}) {
  if (!unit) return <p className="text-xs text-muted-foreground">Not generated</p>;
  const failed = unit.status === "failed";
  const waiting = unit.status === "pending" || unit.status === "missing";
  if (!unit.text) {
    return (
      <div className="space-y-0.5 text-xs">
        <Badge variant={failed ? "destructive" : "secondary"} className="font-normal">
          {failed ? "Failed" : waiting ? "Waiting" : STATUS_BADGE[unit.status].label}
        </Badge>
        {failed && <p className="break-words text-destructive">{unit.error ?? "No reason was recorded."}</p>}
      </div>
    );
  }
  const rendered = renderUnitText(unit);
  return (
    <div className="space-y-0.5">
      {label && (
        <span dir="ltr" className="block text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
          {label}
        </span>
      )}
      <p
        dir={rtl ? "rtl" : "ltr"}
        className={cn(small ? "text-xs text-muted-foreground" : rtl ? "text-base" : "text-sm", scriptClass(code))}
      >
        {number && <bdi className="text-muted-foreground">{number}. </bdi>}
        {activeId !== undefined && unit.voiced
          ? wordPieces(rendered).map((w) => (
              <React.Fragment key={w.id}>
                <span className={cn("rounded-sm", activeId === w.id && "bg-amber-200 text-foreground")}>{w.text}</span>
                {w.space}
              </React.Fragment>
            ))
          : rendered}
      </p>
      {failed && <p className="break-words text-xs text-destructive">{unit.error ?? "No reason was recorded."}</p>}
      {unit.status === "pending" && <p className="text-xs text-muted-foreground">Being redone</p>}
    </div>
  );
}
