"use client";

/**
 * ReaderLanguages: every language edition of a book's v2 reader, with its
 * status, the translated text next to the English source, the narration of
 * each page (words highlighted as it plays) and the regenerate actions.
 *
 * Regenerating a language, one page's text or narration, and retrying what
 * failed all go through the backend's requeue routes behind a confirm dialog
 * that states the credit they spend; the backend worker does the paid calls.
 *
 * A queued language is not always being worked on. The backend says what each
 * one is doing and whether the translator or the voice is refusing us: a
 * stopped language gets a notice and a button to start it again, and a
 * refusing service gets a notice above every language.
 */

import * as React from "react";
import { formatDistanceToNow } from "date-fns";
import { AlertTriangle, Loader2, Pause, Play, RefreshCw, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  isAlreadyRunning,
  isEditionsRouteMissing,
  type EditionLocale,
  type EditionStatus,
  type EditionUnit,
  type RegenerateResult,
  type RegenerateWhat,
  type ServiceStatus,
} from "@/lib/api/bookReader";
import {
  useReaderEditions,
  useReaderSource,
  useRegenerateReaderLocale,
  useRegenerateReaderUnit,
  useRetryFailedReaderLocale,
} from "@/lib/hooks/useReaderSource";
import { useWords } from "@/lib/hooks/useWords";
import {
  describeOutcomes,
  describeOutstanding,
  describePlan,
  describeServiceFailure,
  describeWork,
  editionRows,
  formatDuration,
  isQueued,
  isRetryable,
  isStopped,
  localeBadge,
  localeProgress,
  needsAttention,
  planRequeue,
  planRetry,
  queuedWork,
  renderUnitText,
  scriptClass,
  sumPlans,
  unitNote,
  wordPieces,
  type EditionRow,
  type RegeneratePlan,
  type RequeueOutcome,
} from "@/lib/books/readerEditions";
import type { ReaderSourceContent } from "@/lib/books/readerSource";
import { resolveAudioUrl } from "@/lib/services/audioService";
import { useEnvironmentStore } from "@/lib/stores/environmentStore";
import { cn } from "@/lib/utils";
import { ConfirmSpendDialog } from "./ConfirmSpendDialog";
import { useActiveWord, useNarrationPlayer, type NarrationPlayer } from "./useNarrationPlayer";

const STATUS_BADGE: Record<EditionStatus, { label: string; variant: BadgeProps["variant"] }> = {
  ready: { label: "Ready", variant: "default" },
  pending: { label: "Working", variant: "secondary" },
  failed: { label: "Failed", variant: "destructive" },
  stale: { label: "Out of date", variant: "outline" },
  missing: { label: "Not queued", variant: "outline" },
};

const BADGE_TONE: Record<ReturnType<typeof localeBadge>["tone"], BadgeProps["variant"]> = {
  ok: "default",
  busy: "secondary",
  bad: "destructive",
  quiet: "outline",
};

const WORKING_TITLE = "This language is being worked on";
const STOPPED_TITLE = "Start this language again first";

/** A requeue the person has asked for and not yet confirmed. */
type ReaderAction =
  | { kind: "retry"; locales: EditionLocale[] }
  /** A queued language that stopped: the worker is started again for what is left. */
  | { kind: "start"; locale: EditionLocale; label: string }
  | { kind: "locale"; locale: EditionLocale }
  | {
      kind: "unit";
      locale: EditionLocale;
      unit: EditionUnit;
      label: string;
      what: RegenerateWhat;
    };

type OnAction = (action: ReaderAction) => void;

/** Word id to the word library's spelling, for the `{{word:<id>}}` tokens. */
type Spelling = ReadonlyMap<string, string>;

const BOTH: RegenerateWhat = { text: true, audio: true };

/** What an action will run, from the list as it stood when the person asked. */
function actionPlan(action: Exclude<ReaderAction, { kind: "retry" | "start" }>): RegeneratePlan {
  return action.kind === "locale"
    ? planRequeue(action.locale, action.locale.units, BOTH)
    : planRequeue(action.locale, [action.unit], action.what);
}

export function ReaderLanguages({ bookId }: { bookId: string }) {
  const source = useReaderSource(bookId);
  const editions = useReaderEditions(bookId);
  const player = useNarrationPlayer();
  const { words } = useWords();
  const spelling = React.useMemo<Spelling>(() => new Map(words.map((w) => [w.id, w.arabic])), [words]);
  const [selected, setSelected] = React.useState<string | null>(null);
  const [action, setAction] = React.useState<ReaderAction | null>(null);
  const retryLocale = useRetryFailedReaderLocale(bookId);
  const regenLocale = useRegenerateReaderLocale(bookId);
  const regenUnit = useRegenerateReaderUnit(bookId);
  const busy = retryLocale.isPending || regenLocale.isPending || regenUnit.isPending;

  const sourceContent = source.data?.source?.content ?? null;
  const locales = editions.data?.locales ?? [];
  // Chosen once, when the list first arrives: a later refresh never moves the pane by itself.
  const opening = locales.find(needsAttention) ?? locales[0] ?? null;
  if (selected === null && opening) setSelected(opening.code);
  const current = locales.find((l) => l.code === selected) ?? opening;
  const currentCode = current?.code ?? null;

  const { stop } = player;
  React.useEffect(() => stop, [currentCode, stop]);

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
  const attention = locales.filter(needsAttention);
  const working = locales.filter((l) => isQueued(l) && !isStopped(l));
  const english = locales.find((l) => l.code === "en") ?? null;
  const failing = (editions.data?.services ?? []).filter((s) => s.failing);

  const confirm = async () => {
    if (!action) return;
    const jobs =
      action.kind === "retry" || action.kind === "start"
        ? (action.kind === "retry" ? action.locales : [action.locale]).map((l) => ({
            name: l.englishName,
            plan: planRetry(l),
            // Both go through retry-failed: it resets what failed and starts the worker for what is left.
            run: () => retryLocale.mutateAsync({ locale: l.code }),
          }))
        : [
            {
              name: action.locale.englishName,
              plan: actionPlan(action),
              run: () =>
                action.kind === "locale"
                  ? regenLocale.mutateAsync({ locale: action.locale.code, what: BOTH })
                  : regenUnit.mutateAsync({ locale: action.locale.code, unitId: action.unit.id, what: action.what }),
            },
          ];
    // One language at a time, each to its own outcome: one refusal does not hide what the others queued.
    const outcomes: RequeueOutcome[] = [];
    for (const job of jobs) outcomes.push(await settle(job));
    setAction(null);
    const said = describeOutcomes(outcomes);
    if (said.queued) toast.success(said.queued);
    if (said.alreadyRunning) toast.info(said.alreadyRunning);
    if (said.failed) toast.error(said.failed);
  };

  return (
    <TooltipProvider>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">
            {sourceContent.edition.pages.length} pages · {locales.length} languages ·{" "}
            {locales.filter((l) => l.status === "ready").length} ready
            {working.length > 0 && ` · ${working.length} working`}
            {attention.length > 0 && <span className="text-destructive"> · {attention.length} need attention</span>}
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

        {failing.map((s) => (
          <ServiceNotice key={s.service} service={s} />
        ))}

        <div className="grid gap-4 lg:grid-cols-[250px_minmax(0,1fr)]">
          <LocaleList locales={locales} currentCode={currentCode} onSelect={setSelected} />
          {current && (
            <LocalePane
              locale={current}
              english={english}
              source={sourceContent}
              spelling={spelling}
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

/** Runs one language's requeue to an outcome; a route that says the language is already running is not an error. */
async function settle(job: {
  name: string;
  plan: RegeneratePlan;
  run: () => Promise<RegenerateResult>;
}): Promise<RequeueOutcome> {
  try {
    const result = await job.run();
    return result.alreadyRunning
      ? { name: job.name, kind: "already-running" }
      : { name: job.name, kind: "queued", work: queuedWork(job.plan, result) };
  } catch (e) {
    if (isAlreadyRunning(e)) return { name: job.name, kind: "already-running" };
    return { name: job.name, kind: "failed", reason: e instanceof Error ? e.message : "could not queue the work" };
  }
}

/** The confirm dialog for each kind of requeue, with the paid calls it will run. */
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
  if (action.kind === "start") {
    const l = action.locale;
    return (
      <ConfirmSpendDialog
        {...common}
        title={`${action.label}: ${l.englishName}`}
        what={[`${l.englishName}: ${describeOutstanding(l)}`]}
        cost={describePlan(planRetry(l))}
        notes={[
          "Only what is not finished runs. Ready units are not touched and not charged.",
          "If the service is still refusing us, nothing is charged and the language stays on hold.",
        ]}
        confirmLabel={action.label}
      />
    );
  }
  if (action.kind === "retry") {
    const plan = sumPlans(action.locales.map(planRetry));
    return (
      <ConfirmSpendDialog
        {...common}
        title={
          action.locales.length === 1 ? `Retry failed: ${action.locales[0].englishName}` : "Retry failed languages"
        }
        what={action.locales.map((l) => `${l.englishName}: ${describeOutstanding(l)}`)}
        cost={describePlan(plan)}
        notes={[
          "Everything that is not ready runs: failed units are redone, and units the language never reached are translated and narrated for the first time.",
          "Ready units are not touched and not charged. A failed unit keeps its finished text (only its narration runs again).",
        ]}
        confirmLabel="Retry failed"
      />
    );
  }
  const plan = actionPlan(action);
  if (action.kind === "locale") {
    const l = action.locale;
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
  const others = plan.units - 1;
  return (
    <ConfirmSpendDialog
      {...common}
      title={`Regenerate ${what.text ? "text" : "narration"}: ${label}`}
      what={[
        what.text
          ? `${label} in ${locale.englishName}: translated again${unit.voiced ? " and narrated again" : ""}.`
          : `${label} in ${locale.englishName}: narrated again from its current translation.`,
        ...(others > 0
          ? [
              `${locale.englishName} did not finish, so its ${others} other unfinished unit${others === 1 ? " runs" : "s run"} too.`,
            ]
          : []),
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

function EditionsUnavailable({ error, onRefresh }: { error: unknown; onRefresh: () => void }) {
  const environment = useEnvironmentStore((s) => s.environment);
  if (isEditionsRouteMissing(error)) {
    return (
      <div className="flex items-start gap-3 rounded-md border border-dashed p-5 text-sm">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />
        <div className="space-y-1">
          <p className="font-medium">Languages are not available on {environment.toUpperCase()}.</p>
          <p className="text-muted-foreground">
            This environment&apos;s backend does not have the language editions yet. The Source tab works as before.
          </p>
        </div>
      </div>
    );
  }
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

/** A service that is refusing us, for the whole page: it holds up every language that still needs it. */
function ServiceNotice({ service }: { service: ServiceStatus }) {
  const words = describeServiceFailure(service);
  if (!words || !service.error) return null;
  return (
    <div role="alert" className="flex items-start gap-3 rounded-md border border-destructive/40 bg-destructive/5 p-3">
      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
      <div className="min-w-0 space-y-1 text-sm">
        <p className="font-medium text-destructive">{words.title}</p>
        <p>{words.action}</p>
        <p className="break-words text-xs text-muted-foreground">
          Last tried {formatDistanceToNow(new Date(service.error.at), { addSuffix: true })}.
          {service.error.message && ` It answered: ${service.error.message}`}
        </p>
      </div>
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
        const badge = localeBadge(l);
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
                    dir={l.readingDirection}
                    className={cn(
                      "ml-1.5 text-xs font-normal text-muted-foreground",
                      l.readingDirection === "rtl" && "font-naskh",
                    )}
                  >
                    {l.nativeName}
                  </span>
                </span>
                <Badge variant={BADGE_TONE[badge.tone]} className="shrink-0">
                  {badge.label}
                </Badge>
              </div>
              <div className="mt-1.5 flex items-center gap-2">
                <div
                  role="progressbar"
                  aria-label={`${p.ready} of ${p.total} units ready`}
                  aria-valuemin={0}
                  aria-valuemax={p.total}
                  aria-valuenow={p.ready}
                  className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"
                >
                  <div
                    className={cn("h-full", l.status === "failed" ? "bg-destructive" : "bg-primary")}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <span aria-hidden className="text-xs tabular-nums text-muted-foreground">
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
  spelling,
  player,
  busy,
  onAction,
}: {
  locale: EditionLocale;
  english: EditionLocale | null;
  source: ReaderSourceContent;
  spelling: Spelling;
  player: NarrationPlayer;
  busy: boolean;
  onAction: OnAction;
}) {
  const rows = React.useMemo(() => editionRows(source, locale), [source, locale]);
  const enRows = React.useMemo(() => (english ? editionRows(source, english) : null), [source, english]);
  const progress = localeProgress(locale);
  const badge = localeBadge(locale);
  const isSource = locale.code === "en";
  const rtl = locale.readingDirection === "rtl";
  const queued = isQueued(locale);
  const work = describeWork(locale);
  const lastActivity = locale.work?.lastActivityAt ? new Date(locale.work.lastActivityAt) : null;

  return (
    <section className="min-w-0 rounded-md border">
      <header className="space-y-2 border-b p-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-base font-semibold">
            {locale.englishName}
            <span
              dir={locale.readingDirection}
              className={cn("ml-2 text-sm font-normal text-muted-foreground", rtl && "font-naskh")}
            >
              {locale.nativeName}
            </span>
          </h3>
          <Badge variant={BADGE_TONE[badge.tone]}>{badge.label}</Badge>
          <span className="text-xs tabular-nums text-muted-foreground">
            {progress.ready}/{progress.total} units
            {progress.failed > 0 && ` · ${progress.failed} failed`}
            {progress.unfinished > 0 && ` · ${progress.unfinished} ${work && !work.stopped ? "waiting" : "not finished"}`}
          </span>
          <span className="text-xs text-muted-foreground">
            {isSource ? "Source language (narrated, not translated)" : rtl ? "Right to left" : "Left to right"}
          </span>
          {work ? (
            // No regenerate while the language is queued: a second requeue would pay for the same work twice.
            !work.stopped && (
              <p role="status" className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> {work.text}
              </p>
            )
          ) : (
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
          )}
        </div>
        {work?.stopped && (
          <div
            role="status"
            className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs"
          >
            <AlertTriangle className="h-4 w-4 shrink-0 text-destructive" />
            <p className="min-w-0 flex-1">
              <span className="font-medium text-destructive">{work.text}</span>
              {lastActivity && (
                <span className="text-muted-foreground">
                  {" "}
                  Last touched {formatDistanceToNow(lastActivity, { addSuffix: true })}.
                </span>
              )}
            </p>
            <Button
              type="button"
              size="sm"
              disabled={busy}
              onClick={() => onAction({ kind: "start", locale, label: work.action })}
            >
              <RotateCcw className="mr-1.5 h-3.5 w-3.5" /> {work.action}
            </Button>
          </div>
        )}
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
            spelling={spelling}
            player={player}
            locked={busy || queued}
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
  spelling,
  player,
  locked,
  onAction,
}: {
  row: EditionRow;
  enRow: EditionRow | null;
  locale: EditionLocale;
  spelling: Spelling;
  player: NarrationPlayer;
  /** true: a requeue is being sent or the language is queued, so nothing here can be regenerated. */
  locked: boolean;
  onAction: OnAction;
}) {
  const unit = row.main;
  const playKey = `${locale.code}:${row.key}`;
  const audioUrl = unit?.audioUrl ? resolveAudioUrl(unit.audioUrl) : null;
  const isPlaying = player.playingKey === playKey;
  const english = (text: string | null, voicedAs: EditionUnit["words"] = {}) =>
    renderUnitText(text, voicedAs, spelling);
  const text = { locale, spelling };

  return (
    <li className="grid grid-cols-[84px_minmax(0,1fr)_minmax(0,1fr)_132px] items-start gap-x-4 px-3 py-3">
      <div className="pt-0.5 text-xs font-medium text-muted-foreground">{row.label}</div>

      <div className="space-y-1.5 text-sm">
        <p>
          {english(row.sourceMain, enRow?.main?.words) || <span className="text-muted-foreground">(empty)</span>}
        </p>
        {row.sourceAlt && <p className="text-xs italic text-muted-foreground">Picture: {english(row.sourceAlt)}</p>}
        {row.sourceChoices.map((c, j) => (
          <p key={j} className="text-xs text-muted-foreground">
            {j + 1}. {english(c)}
          </p>
        ))}
      </div>

      <div className="min-w-0 space-y-1.5">
        <UnitText {...text} unit={unit} narration={{ player, playing: isPlaying }} />
        {row.alt && <UnitText {...text} unit={row.alt} small label="Picture" />}
        {row.choices.map((c, j) => (
          <UnitText key={c.id} {...text} unit={c} small number={j + 1} />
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
        <RowActions unit={unit} locale={locale} label={row.label} locked={locked} onAction={onAction} />
      </div>
    </li>
  );
}

/** A row's page-level regenerate: its text (which voices a narrated page again) or only its narration. */
function RowActions({
  unit,
  locale,
  label,
  locked,
  onAction,
}: {
  unit: EditionUnit | null;
  locale: EditionLocale;
  label: string;
  locked: boolean;
  onAction: OnAction;
}) {
  if (!unit) return null;
  const ask = (what: RegenerateWhat) => onAction({ kind: "unit", locale, unit, label, what });
  const workingTitle = isStopped(locale) ? STOPPED_TITLE : isQueued(locale) ? WORKING_TITLE : undefined;
  return (
    <div className="flex gap-1">
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="h-6 px-2 text-xs"
        disabled={locked}
        title={workingTitle}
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
          disabled={locked || !unit.text}
          title={workingTitle ?? (unit.text ? undefined : "Nothing to narrate yet")}
          aria-label={`Regenerate audio for ${label} in ${locale.englishName}`}
          onClick={() => ask({ text: false, audio: true })}
        >
          <RotateCcw className="mr-1 h-3 w-3" /> Audio
        </Button>
      )}
    </div>
  );
}

function UnitText({
  unit,
  locale,
  spelling,
  narration,
  small,
  label,
  number,
}: {
  unit: EditionUnit | null;
  locale: EditionLocale;
  spelling: Spelling;
  /** The row's narrated text: its words are highlighted while its clip plays. */
  narration?: { player: NarrationPlayer; playing: boolean };
  small?: boolean;
  label?: string;
  number?: number;
}) {
  if (!unit) return <p className="text-xs text-muted-foreground">Not generated</p>;
  const failed = unit.status === "failed";
  const note = unitNote(locale, unit);
  if (!unit.text) {
    return (
      <div className="space-y-0.5 text-xs">
        <Badge variant={failed ? "destructive" : "secondary"} className="font-normal">
          {failed ? "Failed" : (note ?? STATUS_BADGE[unit.status].label)}
        </Badge>
        {failed && <p className="break-words text-destructive">{unit.error ?? "No reason was recorded."}</p>}
      </div>
    );
  }
  const rtl = locale.readingDirection === "rtl";
  const rendered = renderUnitText(unit.text, unit.words, spelling);
  return (
    <div className="space-y-0.5">
      {label && (
        <span dir="ltr" className="block text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
          {label}
        </span>
      )}
      <p
        dir={locale.readingDirection}
        className={cn(small ? "text-xs text-muted-foreground" : rtl ? "text-base" : "text-sm", scriptClass(locale))}
      >
        {number && <bdi className="text-muted-foreground">{number}. </bdi>}
        {narration && unit.voiced ? <NarratedWords text={rendered} cues={unit.cues} {...narration} /> : rendered}
      </p>
      {failed && <p className="break-words text-xs text-destructive">{unit.error ?? "No reason was recorded."}</p>}
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}

/** A narrated text word by word; the only part of the view that follows the playhead. */
function NarratedWords({
  text,
  cues,
  player,
  playing,
}: {
  text: string;
  cues: EditionUnit["cues"];
  player: NarrationPlayer;
  playing: boolean;
}) {
  const activeId = useActiveWord(player, playing, cues);
  return wordPieces(text).map((w) => (
    <React.Fragment key={w.id}>
      <span className={cn("rounded-sm", activeId === w.id && "bg-amber-200 text-foreground")}>{w.text}</span>
      {w.space}
    </React.Fragment>
  ));
}
