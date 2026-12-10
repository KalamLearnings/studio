"use client";

/**
 * Translations review (I18N R-10). With no native reviewers, the owner is the
 * reviewer: pick a language and a register, read the English next to the
 * translation with its gate results and glossary terms, play the clip, and
 * Approve or Edit and approve. Covers app strings, lesson instructions and
 * labels. An approval stamps the backend row; the app's next
 * `npm run i18n:translate` copies approved text into its bundle and lock, and
 * no later translate run replaces it.
 *
 * Keyboard-first: j/k move, a approves, e edits, Cmd+Enter saves, p plays,
 * 1 to 4 switch filters, [ and ] page, / searches.
 */

import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Keyboard, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TranslationReports } from "@/components/translations/TranslationReports";
import { TranslationReviewRow, type TranslationReviewRowHandle } from "@/components/translations/TranslationReviewRow";
import { useBackendCapabilities } from "@/lib/backend/useBackendCapabilities";
import { useTranslationReports } from "@/lib/hooks/useTranslationReports";
import { useApproveTranslation, useReviewLocales, useTranslationReview } from "@/lib/hooks/useTranslationReview";
import type { ReviewFilter, ReviewKind, ReviewRegister, TranslationReviewQuery } from "@/lib/api/translationReview";
import {
  KEYBOARD_HELP,
  REVIEW_FILTERS,
  REVIEW_KINDS,
  REVIEW_REGISTERS,
  keyAction,
  kindsFor,
  reviewErrorText,
  type ReviewEdit,
} from "@/lib/translations/review";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 50;
const FILTER_VALUES = REVIEW_FILTERS.map((f) => f.value);

type RowMessage = { tone: "error" | "info"; text: string };

function useParam<T extends string>(name: string, allowed: readonly T[], fallback: T): T {
  const params = useSearchParams();
  const value = params.get(name) as T | null;
  return value && allowed.includes(value) ? value : fallback;
}

function TranslationsReview() {
  const router = useRouter();
  const params = useSearchParams();
  const capabilities = useBackendCapabilities();
  const locales = useReviewLocales(capabilities.translationReview);
  const codes = React.useMemo(() => (locales.data ?? []).map((l) => l.code), [locales.data]);
  const locale = useParam<string>("locale", codes, codes.includes("ar") ? "ar" : codes[0] ?? "");
  const register = useParam<ReviewRegister>("register", ["child", "parent"], "child");
  const filter = useParam<ReviewFilter>("filter", FILTER_VALUES, "unreviewed");
  const kindParam = params.get("kind") as ReviewKind | null;
  const kind = kindParam && kindsFor(register).includes(kindParam) ? kindParam : undefined;
  const page = Math.max(0, Number(params.get("page") ?? "0") || 0);
  const searchParam = params.get("q") ?? "";
  const [search, setSearch] = React.useState(searchParam);
  React.useEffect(() => setSearch(searchParam), [searchParam]);

  const query: TranslationReviewQuery | null = locale
    ? { locale, register, kind, filter, q: searchParam || undefined, offset: page * PAGE_SIZE, limit: PAGE_SIZE }
    : null;
  const list = useTranslationReview(capabilities.translationReview ? query : null);
  const approve = useApproveTranslation(query);
  const reports = useTranslationReports(capabilities.translationReview);
  const items = React.useMemo(() => list.data?.items ?? [], [list.data]);

  const [selected, setSelected] = React.useState(0);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [messages, setMessages] = React.useState<Record<string, RowMessage>>({});
  const [editing, setEditing] = React.useState(false);
  const [showKeys, setShowKeys] = React.useState(false);
  const rows = React.useRef(new Map<string, TranslationReviewRowHandle>());
  const searchBox = React.useRef<HTMLInputElement>(null);

  const setParams = React.useCallback(
    (changes: Record<string, string | null>) => {
      const next = new URLSearchParams(params.toString());
      for (const [k, v] of Object.entries(changes)) {
        if (v === null || v === "") next.delete(k);
        else next.set(k, v);
      }
      if (!("page" in changes)) next.delete("page");
      router.replace(`/review/translations?${next.toString()}`);
    },
    [params, router]
  );

  // A new page of rows starts at the top.
  const pageKey = JSON.stringify(query);
  React.useEffect(() => {
    setSelected(0);
    setMessages({});
  }, [pageKey]);

  const idOf = (i: number) => (items[i] ? `${items[i].entityType}:${items[i].entityId}` : "");

  const doApprove = React.useCallback(
    async (index: number, edit?: ReviewEdit) => {
      const item = items[index];
      if (!item || busyId) return;
      const id = `${item.entityType}:${item.entityId}`;
      setBusyId(id);
      const outcome = await approve(item, edit);
      setBusyId(null);
      if (!outcome.ok) {
        setMessages((m) => ({ ...m, [id]: { tone: "error", text: outcome.message } }));
        return;
      }
      const notes = [
        outcome.revoicing ? "Approved; the clip is being made again with this text." : "Approved.",
        outcome.gateFailures.length > 0 ? `Gates still flag: ${outcome.gateFailures.join(", ")}.` : "",
      ].filter(Boolean);
      setMessages((m) => ({ ...m, [id]: { tone: "info", text: notes.join(" ") } }));
      setSelected((s) => (s === index ? Math.min(index + 1, items.length - 1) : s));
    },
    [items, busyId, approve]
  );

  const total = list.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = !!target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);
      if (target?.tagName === "SELECT") return;
      const action = keyAction(event, typing);
      if (!action) return;
      const row = rows.current.get(idOf(selected));
      if (typeof action === "object") {
        event.preventDefault();
        setParams({ filter: action.filter });
        return;
      }
      switch (action) {
        case "next":
          event.preventDefault();
          setSelected((s) => Math.min(s + 1, Math.max(0, items.length - 1)));
          break;
        case "previous":
          event.preventDefault();
          setSelected((s) => Math.max(0, s - 1));
          break;
        case "approve":
          event.preventDefault();
          void doApprove(selected);
          break;
        case "edit":
          event.preventDefault();
          row?.startEdit();
          break;
        case "save":
          if (editing) {
            event.preventDefault();
            row?.saveEdit();
          }
          break;
        case "cancel":
          if (row?.cancelEdit()) event.preventDefault();
          else if (typing) (target as HTMLElement).blur();
          break;
        case "play":
          event.preventDefault();
          row?.play();
          break;
        case "search":
          event.preventDefault();
          searchBox.current?.focus();
          break;
        case "nextPage":
          if (page + 1 < pages) setParams({ page: String(page + 1) });
          break;
        case "previousPage":
          if (page > 0) setParams({ page: String(page - 1) });
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!capabilities.translationReview) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold">Translations</h1>
        <p className="rounded-md border p-3 text-sm text-muted-foreground">
          This environment&apos;s backend has no translation review yet. Switch to the development environment to review translations.
        </p>
      </div>
    );
  }

  const counts = list.data?.counts;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Translations</h1>
          <p className="text-sm text-muted-foreground">
            Approve each translation, or edit it and approve. Approved text is never replaced by a later translate run; the app picks it up on its next{" "}
            <code>npm run i18n:translate</code>.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={() => setShowKeys((s) => !s)}>
            <Keyboard className="mr-1 h-4 w-4" /> Keys
          </Button>
          <Button variant="outline" size="sm" onClick={() => void list.refetch()} disabled={list.isFetching}>
            <RefreshCw className={cn("mr-1 h-4 w-4", list.isFetching && "animate-spin")} /> Refresh
          </Button>
        </div>
      </div>

      {showKeys ? (
        <div className="flex flex-wrap gap-x-6 gap-y-1 rounded-md border bg-muted/40 p-3 text-sm">
          {KEYBOARD_HELP.map(([keys, what]) => (
            <span key={keys}>
              <kbd className="rounded border bg-background px-1.5 py-0.5 font-mono text-xs">{keys}</kbd> {what}
            </span>
          ))}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm">
          Language
          <select
            className="h-9 rounded-md border bg-background px-2 text-sm"
            value={locale}
            onChange={(e) => setParams({ locale: e.target.value })}
            disabled={!locales.data}
          >
            {(locales.data ?? []).map((l) => (
              <option key={l.code} value={l.code}>
                {l.englishName} ({l.nativeName}){l.status === "backfilling" ? ", not live" : ""}
              </option>
            ))}
          </select>
        </label>
        <div className="inline-flex rounded-md border p-0.5" role="group" aria-label="Register">
          {REVIEW_REGISTERS.map((r) => (
            <button
              key={r.value}
              type="button"
              title={r.hint}
              onClick={() => setParams({ register: r.value, kind: null })}
              className={cn("rounded px-3 py-1 text-sm", register === r.value ? "bg-primary text-primary-foreground" : "hover:bg-muted")}
            >
              {r.label}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm">
          Show
          <select className="h-9 rounded-md border bg-background px-2 text-sm" value={kind ?? ""} onChange={(e) => setParams({ kind: e.target.value || null })}>
            <option value="">Everything</option>
            {REVIEW_KINDS.filter((k) => kindsFor(register).includes(k.value)).map((k) => (
              <option key={k.value} value={k.value}>
                {k.label}
              </option>
            ))}
          </select>
        </label>
        <form
          className="ml-auto"
          onSubmit={(e) => {
            e.preventDefault();
            setParams({ q: search.trim() || null });
            searchBox.current?.blur();
          }}
        >
          <Input ref={searchBox} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search text or key ( / )" className="h-9 w-64" />
        </form>
      </div>

      <div className="flex flex-wrap gap-1 border-b">
        {REVIEW_FILTERS.map((f) => (
          <button
            key={f.value}
            type="button"
            onClick={() => setParams({ filter: f.value })}
            className={cn(
              "-mb-px border-b-2 px-3 py-2 text-sm",
              filter === f.value ? "border-primary font-medium" : "border-transparent text-muted-foreground hover:text-foreground"
            )}
          >
            {f.label}
            {counts ? <span className="ml-1.5 rounded-full bg-muted px-1.5 text-xs">{counts[f.value]}</span> : null}
          </button>
        ))}
      </div>

      {locales.error ? <p className="text-sm text-destructive">The languages could not be loaded: {reviewErrorText(locales.error)}</p> : null}
      {locales.data && locales.data.length === 0 ? (
        <p className="py-12 text-center text-muted-foreground">No language is being translated in this environment.</p>
      ) : null}
      {list.isLoading ? (
        <div className="flex items-center justify-center py-12 text-muted-foreground">
          <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading translations...
        </div>
      ) : null}
      {list.error ? <p className="text-sm text-destructive">The translations could not be loaded: {reviewErrorText(list.error)}</p> : null}
      {list.data && items.length === 0 ? (
        <p className="py-12 text-center text-muted-foreground">
          {filter === "unreviewed" ? "Everything here is approved." : filter === "failed" ? "Nothing fails its gates." : "Nothing to show."}
        </p>
      ) : null}

      <div className={cn("space-y-3", list.isFetching && !list.isLoading && "opacity-70")}>
        {items.map((item, index) => {
          const id = `${item.entityType}:${item.entityId}`;
          return (
            <TranslationReviewRow
              key={id}
              ref={(handle) => {
                if (handle) rows.current.set(id, handle);
                else rows.current.delete(id);
              }}
              item={item}
              locale={locale}
              selected={index === selected}
              busy={busyId === id}
              message={messages[id] ?? null}
              onSelect={() => setSelected(index)}
              onApprove={(edit) => void doApprove(index, edit)}
              onEditingChange={index === selected ? setEditing : noop}
            />
          );
        })}
      </div>

      {list.data && total > PAGE_SIZE ? (
        <div className="flex items-center justify-center gap-3 py-2 text-sm">
          <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setParams({ page: String(page - 1) })}>
            Previous
          </Button>
          <span>
            Page {page + 1} of {pages} ({total} translations)
          </span>
          <Button variant="outline" size="sm" disabled={page + 1 >= pages} onClick={() => setParams({ page: String(page + 1) })}>
            Next
          </Button>
        </div>
      ) : null}

      <TranslationReports
        locale={locale}
        data={reports.data}
        loading={reports.isLoading}
        error={reports.error ? reviewErrorText(reports.error) : null}
      />
    </div>
  );
}

function noop() {}

export default function TranslationsReviewPage() {
  return (
    <React.Suspense fallback={null}>
      <TranslationsReview />
    </React.Suspense>
  );
}
