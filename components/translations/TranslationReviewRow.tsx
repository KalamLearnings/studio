"use client";

/**
 * One translation on the review page (I18N R-10): the English next to the
 * translation, its register, status, gate results and glossary terms, the
 * clip where one exists, and Approve or Edit and approve. Presentational: the
 * page owns selection, the keyboard and the request.
 */

import * as React from "react";
import { formatDistanceToNow } from "date-fns";
import { Check, Loader2, Pencil, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { PlayTakeButton, type PlayTakeHandle } from "@/components/audio/takes/PlayTakeButton";
import type { TranslationReviewItem } from "@/lib/api/translationReview";
import {
  canApprove,
  canEdit,
  editCategories,
  feedbackActivityLabel,
  isVoiced,
  itemTitle,
  pluralCategoriesOf,
  textDirection,
  type ReviewEdit,
} from "@/lib/translations/review";
import { cn } from "@/lib/utils";

const STATUS_TEXT: Record<TranslationReviewItem["status"], string> = {
  ready: "Ready",
  pending: "Being made",
  failed: "Failed",
  stale: "Old English",
};

const KIND_TEXT: Record<TranslationReviewItem["kind"], string> = {
  app_string: "App string",
  instruction: "Instruction",
  feedback: "Feedback",
  label: "Label",
};

export interface TranslationReviewRowHandle {
  play: () => void;
  startEdit: () => void;
  cancelEdit: () => boolean;
  saveEdit: () => void;
}

interface Props {
  item: TranslationReviewItem;
  locale: string;
  selected: boolean;
  busy: boolean;
  message: { tone: "error" | "info"; text: string } | null;
  onSelect: () => void;
  onApprove: (edit?: ReviewEdit) => void;
  onEditingChange: (editing: boolean) => void;
}

function TextBlock({ text, dir, lang, muted }: { text: string | null; dir: "rtl" | "ltr"; lang: string; muted?: boolean }) {
  if (text === null) return <p className="text-sm italic text-muted-foreground">No translation yet</p>;
  return (
    <p
      dir={dir}
      lang={lang}
      className={cn("whitespace-pre-wrap break-words text-base leading-relaxed", dir === "rtl" && "text-xl leading-loose", muted && "text-muted-foreground")}
    >
      {text}
    </p>
  );
}

function FormsBlock({ forms, dir, lang }: { forms: Record<string, string>; dir: "rtl" | "ltr"; lang: string }) {
  return (
    <dl className="space-y-1">
      {Object.entries(forms).map(([category, text]) => (
        <div key={category} className="flex gap-2">
          <dt className="w-12 shrink-0 pt-1 text-xs uppercase text-muted-foreground">{category}</dt>
          <dd dir={dir} lang={lang} className={cn("whitespace-pre-wrap break-words text-base leading-relaxed", dir === "rtl" && "text-xl leading-loose")}>
            {text}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export const TranslationReviewRow = React.forwardRef<TranslationReviewRowHandle, Props>(function TranslationReviewRow(
  { item, locale, selected, busy, message, onSelect, onApprove, onEditingChange },
  ref
) {
  const dir = textDirection(locale);
  const play = React.useRef<PlayTakeHandle>(null);
  const container = React.useRef<HTMLDivElement>(null);
  const firstField = React.useRef<HTMLTextAreaElement>(null);
  const [editing, setEditing] = React.useState(false);
  const categories = React.useMemo(
    () => (item.englishForms ? editCategories(item, pluralCategoriesOf(locale)) : []),
    [item, locale]
  );
  const [text, setText] = React.useState(item.text ?? "");
  const [forms, setForms] = React.useState<Record<string, string>>({});

  const begin = React.useCallback(() => {
    if (!canEdit(item)) return;
    setText(item.text ?? "");
    setForms(Object.fromEntries(categories.map((c) => [c, item.forms?.[c] ?? ""])));
    setEditing(true);
  }, [item, categories]);

  const save = React.useCallback(() => {
    if (!editing) return;
    onApprove(item.englishForms ? { forms } : { text });
  }, [editing, item.englishForms, forms, text, onApprove]);

  React.useEffect(() => onEditingChange(editing), [editing, onEditingChange]);
  React.useEffect(() => {
    if (editing) firstField.current?.focus();
  }, [editing]);
  // A finished approval (the row's stamp moved) closes the editor.
  React.useEffect(() => setEditing(false), [item.updatedAt]);
  React.useEffect(() => {
    if (selected) container.current?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  React.useImperativeHandle(ref, () => ({
    play: () => play.current?.toggle(),
    startEdit: begin,
    cancelEdit: () => {
      if (!editing) return false;
      setEditing(false);
      return true;
    },
    saveEdit: save,
  }));

  const englishText = item.englishForms ? null : item.english;

  return (
    <div
      ref={container}
      onClick={onSelect}
      className={cn(
        "rounded-lg border bg-card p-4 transition-shadow",
        selected ? "border-primary ring-2 ring-primary/40" : "hover:border-foreground/20",
        item.reviewedAt && !selected && "opacity-80"
      )}
      data-selected={selected || undefined}
    >
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="font-mono text-sm font-medium" title={item.keys.join("\n") || item.entityId}>
          {itemTitle(item)}
        </span>
        <Badge variant="outline">{KIND_TEXT[item.kind]}</Badge>
        <Badge variant="outline" className="capitalize">
          {item.register}
        </Badge>
        {item.feedback ? (
          <Badge variant="outline" title={`Activity ${item.feedback.activityId}\nSlot ${item.feedback.slot}`}>
            {feedbackActivityLabel(item)}
          </Badge>
        ) : null}
        {isVoiced(item) ? <Badge className="bg-sky-600 hover:bg-sky-600">Voiced</Badge> : null}
        <Badge variant={item.status === "failed" ? "destructive" : item.status === "ready" ? "secondary" : "outline"}>
          {STATUS_TEXT[item.status]}
        </Badge>
        {item.reviewedAt ? (
          <Badge className="bg-emerald-600 hover:bg-emerald-600">
            <Check className="mr-1 h-3 w-3" /> Approved {formatDistanceToNow(new Date(item.reviewedAt), { addSuffix: true })}
          </Badge>
        ) : null}
        {item.model === "reviewer-edit" ? <Badge variant="outline">Edited by reviewer</Badge> : null}
        <span className="ml-auto text-xs text-muted-foreground">
          changed {formatDistanceToNow(new Date(item.updatedAt), { addSuffix: true })}
        </span>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-1">
          <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">English</div>
          {item.englishForms ? <FormsBlock forms={item.englishForms} dir="ltr" lang="en" /> : <TextBlock text={englishText} dir="ltr" lang="en" />}
        </div>
        <div className="space-y-1">
          <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Translation ({locale})</div>
          {editing ? (
            item.englishForms ? (
              <div className="space-y-2">
                {categories.map((category, i) => (
                  <label key={category} className="flex items-start gap-2">
                    <span className="w-12 shrink-0 pt-2 text-xs uppercase text-muted-foreground">{category}</span>
                    <Textarea
                      ref={i === 0 ? firstField : undefined}
                      dir={dir}
                      lang={locale}
                      rows={2}
                      value={forms[category] ?? ""}
                      onChange={(e) => setForms((f) => ({ ...f, [category]: e.target.value }))}
                      className={cn("text-base", dir === "rtl" && "text-xl leading-loose")}
                    />
                  </label>
                ))}
              </div>
            ) : (
              <Textarea
                ref={firstField}
                dir={dir}
                lang={locale}
                rows={Math.min(8, Math.max(2, Math.ceil((item.english ?? "").length / 60)))}
                value={text}
                onChange={(e) => setText(e.target.value)}
                className={cn("text-base", dir === "rtl" && "text-xl leading-loose")}
              />
            )
          ) : item.forms ? (
            <FormsBlock forms={item.forms} dir={dir} lang={locale} />
          ) : (
            <TextBlock text={item.text} dir={dir} lang={locale} muted={item.status === "stale"} />
          )}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
        {item.gates ? (
          item.gates.ok ? (
            <span className="rounded bg-emerald-50 px-2 py-0.5 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">Gates pass</span>
          ) : (
            item.gates.failures.map((failure) => (
              <span key={failure} className="rounded bg-red-50 px-2 py-0.5 text-red-700 dark:bg-red-950 dark:text-red-300">
                Gate: {failure}
              </span>
            ))
          )
        ) : null}
        {item.glossary.map((term) => (
          <span
            key={term.id}
            className={cn(
              "rounded px-2 py-0.5",
              term.found ? "bg-sky-50 text-sky-800 dark:bg-sky-950 dark:text-sky-200" : "bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200"
            )}
            title={term.found ? "The translation uses the glossary term" : "The glossary term is missing"}
          >
            {term.id.replace(/-/g, " ")} → <span dir={dir} lang={locale}>{term.say}</span> {term.found ? "✓" : "missing"}
          </span>
        ))}
        {item.error ? <span className="text-red-700 dark:text-red-300">Failed: {item.error}</span> : null}
        {item.status === "stale" ? (
          <span className="text-muted-foreground">Made from older English; the new translation is on its way.</span>
        ) : null}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {item.audioUrl ? <PlayTakeButton url={item.audioUrl} label="Play clip" handleRef={play} /> : null}
        {editing ? (
          <>
            <Button size="sm" onClick={(e) => (e.stopPropagation(), save())} disabled={busy}>
              {busy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Check className="mr-1 h-3.5 w-3.5" />} Save and approve
            </Button>
            <Button size="sm" variant="ghost" onClick={(e) => (e.stopPropagation(), setEditing(false))} disabled={busy}>
              <X className="mr-1 h-3.5 w-3.5" /> Cancel
            </Button>
            <span className="text-xs text-muted-foreground">⌘ Enter saves, Esc cancels</span>
          </>
        ) : (
          <>
            <Button size="sm" onClick={(e) => (e.stopPropagation(), onApprove())} disabled={busy || !canApprove(item)}>
              {busy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Check className="mr-1 h-3.5 w-3.5" />}
              {item.reviewedAt ? "Approve again" : "Approve"}
            </Button>
            <Button size="sm" variant="outline" onClick={(e) => (e.stopPropagation(), begin())} disabled={busy || !canEdit(item)}>
              <Pencil className="mr-1 h-3.5 w-3.5" /> Edit and approve
            </Button>
          </>
        )}
        {message ? (
          <span className={cn("text-sm", message.tone === "error" ? "text-destructive" : "text-muted-foreground")}>{message.text}</span>
        ) : null}
      </div>
    </div>
  );
});
