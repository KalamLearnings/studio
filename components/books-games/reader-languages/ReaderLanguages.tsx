"use client";

/**
 * ReaderLanguages: every language edition of a book's v2 reader, with its
 * status, the translated text next to the English source, the narration of
 * each page (words highlighted as it plays) and the regenerate actions.
 *
 * Regenerating a language, one page's text or narration, and retrying what
 * failed all go through the backend's requeue routes behind a confirm dialog
 * that states the credit they spend; the backend worker does the paid calls.
 */

import * as React from "react";
import { AlertTriangle, Loader2, Pause, Play, RefreshCw, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { EditionLocale, EditionStatus, EditionUnit, RegenerateResult, RegenerateWhat } from "@/lib/api/bookReader";
import {
  useReaderEditions,
  useReaderSource,
  useRegenerateReaderLocale,
  useRegenerateReaderUnit,
  useRetryFailedReaderLocale,
} from "@/lib/hooks/useReaderSource";
import {
  activeWordId,
  describePlan,
  editionRows,
  formatDuration,
  isRetryable,
  isRtl,
  localeProgress,
  planRegenerate,
  planRetry,
  retryUnits,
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

/** A requeue the person has asked for and not yet confirmed. */
export type ReaderAction =
  | { kind: "retry"; locales: EditionLocale[] }
  | { kind: "locale"; locale: EditionLocale }
  | {
      kind: "unit";
      locale: EditionLocale;
      unit: EditionUnit;
      label: string;
      what: RegenerateWhat;
    };

type OnAction = (action: ReaderAction) => void;

export function ReaderLanguages({ bookId }: { bookId: string }) {
  const source = useReaderSource(bookId);
  const editions = useReaderEditions(bookId);
  const player = useNarrationPlayer();
  const [selected, setSelected] = React.useState<string | null>(null);
  const [action, setAction] = React.useState<ReaderAction | null>(null);
  const retryLocale = useRetryFailedReaderLocale(bookId);
  const regenLocale = useRegenerateReaderLocale(bookId);
  const regenUnit = useRegenerateReaderUnit(bookId);
  const busy = retryLocale.isPending || regenLocale.isPending || regenUnit.isPending;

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
    return <EditionsUnavailable error={editions.error} onRefresh={() => editions.refetch()} />;
  }

  const retryable = locales.filter(isRetryable);
  const english = locales.find((l) => l.code === "en") ?? null;

  const confirm = async () => {
    if (!action) return;
    try {
      let results: RegenerateResult[];
      if (action.kind === "retry") {
        results = [];
        for (const l of action.locales) results.push(await retryLocale.mutateAsync({ locale: l.code }));
      } else if (action.kind === "locale") {
        results = [
          await regenLocale.mutateAsync({
            locale: action.locale.code,
            what: { text: true, audio: true },
          }),
        ];
      } else {
        results = [
          await regenUnit.mutateAsync({
            locale: action.locale.code,
            unitId: action.unit.id,
            what: action.what,
          }),
        ];
      }
      toast.success(`Queued ${describeQueued(results)}. Progress updates here.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not queue the work.");
    } finally {
      setAction(null);
    }
  };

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
              disabled={retryable.length === 0 || busy}
              onClick={() => setAction({ kind: "retry", locales: retryable })}
            >
              {busy ? (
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
          {current && (
            <LocalePane
              locale={current}
              english={english}
              source={sourceContent}
              player={player}
              busy={busy}
              onAction={setAction}
            />
          )}
        </div>
      </div>

      {action && <ActionDialog action={action} pending={busy} onCancel={() => setAction(null)} onConfirm={confirm} />}
    </TooltipProvider>
  );
}

/** `5 units (3 translations and 2 voice calls)` across what the routes answered. */
function describeQueued(results: RegenerateResult[]): string {
  const units = results.reduce((n, r) => n + r.unitsQueued, 0);
  const calls = describePlan({
    translations: results.reduce((n, r) => n + r.translationCalls, 0),
    voiceCalls: results.reduce((n, r) => n + r.voiceCalls, 0),
  });
  return `${units} unit${units === 1 ? "" : "s"} (${calls})`;
}

/** The confirm dialog for each kind of requeue, with the estimated paid calls. */
function ActionDialog({
  action,
  pending,
  onCancel,
  onConfirm,
}: {
  action: ReaderAction;
  pending: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const common = {
    open: true,
    pending,
    onConfirm,
    onOpenChange: (open: boolean) => !open && onCancel(),
  };
  if (action.kind === "retry") {
    const plan = sumPlans(action.locales.map(planRetry));
    return (
      <ConfirmSpendDialog
        {...common}
        title={
          action.locales.length === 1 ? `Retry failed: ${action.locales[0].englishName}` : "Retry failed languages"
        }
        what={action.locales.map((l) => `${l.englishName}: ${retryUnitsLine(l)}`)}
        cost={`up to ${describePlan(plan)}`}
        notes={[
          "Only units that failed or are out of date are redone. Ready units are not touched and not charged, and finished text of a failed unit is kept (only its narration runs again).",
          "The backend works in the background; the exact calls are shown once it is queued.",
        ]}
        confirmLabel="Retry failed"
      />
    );
  }
  if (action.kind === "locale") {
    const l = action.locale;
    const plan = planRegenerate(l, l.units);
    return (
      <ConfirmSpendDialog
        {...common}
        title={`Regenerate ${l.englishName}`}
        what={[
          `All ${l.units.length} units of ${l.englishName}, translated and narrated again from the English source.`,
        ]}
        cost={describePlan(plan)}
        notes={[
          "This redoes units that are already ready and charges for them. The current edition stays served until the new one is complete; it publishes under a new revision.",
        ]}
        confirmLabel="Regenerate language"
      />
    );
  }
  const { locale, unit, label, what } = action;
  const plan = planRegenerate(locale, [unit], what);
  const part = what.text ? "text" : "narration";
  return (
    <ConfirmSpendDialog
      {...common}
      title={`Regenerate ${part}: ${label}`}
      what={[
        what.text
          ? `${label} in ${locale.englishName}: translated again${unit.voiced ? " and narrated again" : ""}.`
          : `${label} in ${locale.englishName}: narrated again from its current translation.`,
      ]}
      cost={describePlan(plan)}
      notes={[
        unit.voiced && what.text
          ? "Narration always follows its text, so the page is voiced again too."
          : "The translation stays as it is.",
      ]}
      confirmLabel={what.text ? "Regenerate text" : "Regenerate audio"}
    />
  );
}

function retryUnitsLine(l: EditionLocale): string {
  const n = retryUnits(l).length;
  const p = localeProgress(l);
  return n > 0 ? `${n} of ${p.total} units to redo` : "the language itself is requeued (no unit to redo)";
}

function EditionsUnavailable({ error, onRefresh }: { error: unknown; onRefresh: () => void }) {
  return (
    <div className="space-y-4 rounded-md border p-5">
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
        <div className="space-y-1 text-sm">
          <p className="font-medium">Could not load the language editions.</p>
          <p className="text-muted-foreground">{error instanceof Error ? error.message : "Try again in a moment."}</p>
        </div>
      </div>
      <Button type="button" variant="outline" size="sm" onClick={onRefresh}>
        <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Check again
      </Button>
    </div>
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
              {!l.live && <p className="mt-1 text-[11px] text-muted-foreground">Not live yet</p>}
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
  busy,
  onAction,
}: {
  locale: EditionLocale;
  english: EditionLocale | null;
  source: ReaderSourceContent;
  player: NarrationPlayer;
  busy: boolean;
  onAction: OnAction;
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
            {isRetryable(locale) && (
              <Button
                type="button"
                size="sm"
                disabled={busy}
                onClick={() => onAction({ kind: "retry", locales: [locale] })}
              >
                <RotateCcw className="mr-1.5 h-3.5 w-3.5" /> Retry failed
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => onAction({ kind: "locale", locale })}
            >
              <RotateCcw className="mr-1.5 h-3.5 w-3.5" /> Regenerate language
            </Button>
          </div>
        </div>
        {locale.status === "failed" && (
          <div className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs">
            <p className="font-medium text-destructive">
              Failed after {locale.attempts} attempt
              {locale.attempts === 1 ? "" : "s"}
            </p>
            <p className="mt-0.5 break-words text-destructive/90">{locale.error ?? "No reason was recorded."}</p>
            {locale.rejectedText && (
              <p className="mt-1 break-words text-muted-foreground">Turned down text: {locale.rejectedText}</p>
            )}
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
          <PageRow
            key={row.key}
            row={row}
            enRow={enRows?.[i] ?? null}
            locale={locale}
            player={player}
            busy={busy}
            onAction={onAction}
          />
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
  busy,
  onAction,
}: {
  row: EditionRow;
  enRow: EditionRow | null;
  locale: EditionLocale;
  player: NarrationPlayer;
  busy: boolean;
  onAction: OnAction;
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
        <RowActions unit={unit} locale={locale} label={row.label} busy={busy} onAction={onAction} />
      </div>
    </li>
  );
}

/** A row's page-level regenerate: its text (which voices a narrated page again) or only its narration. */
function RowActions({
  unit,
  locale,
  label,
  busy,
  onAction,
}: {
  unit: EditionUnit | null;
  locale: EditionLocale;
  label: string;
  busy: boolean;
  onAction: OnAction;
}) {
  if (!unit) return null;
  const ask = (what: RegenerateWhat) => onAction({ kind: "unit", locale, unit, label, what });
  return (
    <div className="flex gap-1">
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="h-6 px-2 text-xs"
        disabled={busy}
        aria-label={`Regenerate text for ${label} in ${locale.englishName}`}
        onClick={() => ask({ text: true, audio: unit.voiced })}
      >
        <RotateCcw className="mr-1 h-3 w-3" /> Text
      </Button>
      {unit.voiced && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-6 px-2 text-xs"
          disabled={busy || !unit.text}
          title={unit.text ? undefined : "Nothing to narrate yet"}
          aria-label={`Regenerate audio for ${label} in ${locale.englishName}`}
          onClick={() => ask({ text: false, audio: true })}
        >
          <RotateCcw className="mr-1 h-3 w-3" /> Audio
        </Button>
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
