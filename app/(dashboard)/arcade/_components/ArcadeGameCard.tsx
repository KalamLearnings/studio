"use client";

/**
 * One arcade game in the catalogue (GM-548): price, free and unlocked,
 * active, the unlock rule, and the star thresholds per age tier. The card
 * holds its own form; Save sends only what changed (`buildCatalogueEdit`).
 * Unlock rules are edited with the shared AvailabilityManager, as on the game
 * editor.
 */

import * as React from "react";
import { Loader2, RotateCcw, Save, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AvailabilityManager, type NewAvailabilityInput } from "@/components/books-games/AvailabilityManager";
import {
  useCreateGameAvailability,
  useDeleteGameAvailability,
  useUpdateArcadeCatalogue,
} from "@/lib/hooks/useGames";
import type { AgeTier, ArcadeCatalogueEntry } from "@/lib/api/games";
import {
  AGE_TIER_LABELS,
  AGE_TIERS,
  buildCatalogueEdit,
  formFromEntry,
  unlockLabel,
  withDefaultThresholds,
  type CatalogueForm,
} from "@/lib/arcade/catalogueValidation";

const STAR_COLUMNS = ["1 star", "2 stars", "3 stars"];

export function ArcadeGameCard({ entry }: { entry: ArcadeCatalogueEntry }) {
  const [form, setForm] = React.useState<CatalogueForm>(() => formFromEntry(entry));
  const [rulesOpen, setRulesOpen] = React.useState(false);
  const [deletingRuleId, setDeletingRuleId] = React.useState<string | null>(null);

  const save = useUpdateArcadeCatalogue();
  const createRule = useCreateGameAvailability();
  const deleteRule = useDeleteGameAvailability();

  // A saved or refreshed entry resets the form to what the server holds.
  React.useEffect(() => setForm(formFromEntry(entry)), [entry]);

  const { errors, edit } = React.useMemo(() => buildCatalogueEdit(form, entry), [form, entry]);

  const setThreshold = (tier: AgeTier, index: number, value: string) =>
    setForm((prev) => {
      const tierValues = [...prev.thresholds[tier]] as [string, string, string];
      tierValues[index] = value;
      return { ...prev, thresholds: { ...prev.thresholds, [tier]: tierValues } };
    });

  const handleSave = () => {
    if (edit) save.mutate({ gameId: entry.game_id, data: edit });
  };

  const handleCreateRule = (input: NewAvailabilityInput) =>
    createRule.mutate({
      gameId: entry.game_id,
      data: {
        availability_type: input.prerequisite_topic_id ? "store_unlockable" : "store_always",
        curriculum_id: input.curriculum_id,
        prerequisite_type: input.prerequisite_topic_id ? "topic" : undefined,
        prerequisite_topic_id: input.prerequisite_topic_id,
      },
    });

  const handleDeleteRule = (ruleId: string) => {
    setDeletingRuleId(ruleId);
    deleteRule.mutate({ gameId: entry.game_id, ruleId }, { onSettled: () => setDeletingRuleId(null) });
  };

  const defaults = entry.default_star_thresholds;

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-4">
          <div>
            <CardTitle className="text-lg">{entry.title}</CardTitle>
            <CardDescription className="font-mono text-xs">{entry.game_key}</CardDescription>
          </div>
          <div className="flex items-center gap-2">
            {!entry.scored && <Badge variant="secondary">Not scored by the server</Badge>}
            {entry.scored && entry.star_thresholds === null && (
              <Badge variant="destructive">No star thresholds: runs are refused</Badge>
            )}
            <Button size="sm" onClick={handleSave} disabled={!edit || save.isPending}>
              {save.isPending ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Save className="mr-2 h-4 w-4" />
              )}
              Save
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        {/* Store terms */}
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor={`price-${entry.game_id}`}>Price (coins)</Label>
            <Input
              id={`price-${entry.game_id}`}
              type="number"
              min={0}
              step={1}
              className="max-w-[10rem]"
              value={form.price}
              onChange={(e) => setForm((prev) => ({ ...prev, price: e.target.value }))}
            />
            {errors.price && <p className="text-xs text-destructive">{errors.price}</p>}
          </div>

          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={form.unlocked_by_default}
              onCheckedChange={(c) => setForm((prev) => ({ ...prev, unlocked_by_default: !!c }))}
            />
            Free and unlocked for every child (no purchase)
          </label>

          <label className="flex items-center gap-2 text-sm">
            <Switch
              checked={form.is_active}
              onCheckedChange={(c) => setForm((prev) => ({ ...prev, is_active: c }))}
              aria-label="Active in the arcade"
            />
            Active in the arcade
          </label>

          <div className="space-y-1">
            <Label>Unlock</Label>
            <p className="text-sm">{unlockLabel(entry.unlock)}</p>
            <Button variant="outline" size="sm" onClick={() => setRulesOpen(true)}>
              Edit unlock rules ({entry.availability_rules.length})
            </Button>
            {form.unlocked_by_default && entry.availability_rules.length > 0 && (
              <p className="text-xs text-muted-foreground">
                While the game is free and unlocked, its store rules do not apply.
              </p>
            )}
          </div>
        </div>

        {/* Star thresholds */}
        {entry.scored ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="flex items-center gap-1">
                <Star className="h-4 w-4" /> Star thresholds (score needed)
              </Label>
              {defaults && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setForm((prev) => withDefaultThresholds(prev, entry))}
                >
                  <RotateCcw className="mr-2 h-4 w-4" />
                  Use defaults
                </Button>
              )}
            </div>
            <div className="grid grid-cols-[minmax(8rem,auto)_repeat(3,minmax(0,1fr))] items-center gap-2 text-sm">
              <span />
              {STAR_COLUMNS.map((c) => (
                <span key={c} className="text-xs font-medium text-muted-foreground">
                  {c}
                </span>
              ))}
              {AGE_TIERS.map((tier) => (
                <React.Fragment key={tier}>
                  <span className="text-sm">{AGE_TIER_LABELS[tier]}</span>
                  {form.thresholds[tier].map((value, i) => (
                    <Input
                      key={i}
                      type="number"
                      min={1}
                      step={1}
                      aria-label={`${AGE_TIER_LABELS[tier]} ${STAR_COLUMNS[i]}`}
                      placeholder={defaults ? String(defaults[tier][i]) : ""}
                      value={value}
                      onChange={(e) => setThreshold(tier, i, e.target.value)}
                    />
                  ))}
                  {errors[tier] && (
                    <p className="col-span-4 text-xs text-destructive">{errors[tier]}</p>
                  )}
                </React.Fragment>
              ))}
            </div>
            {defaults && (
              <p className="text-xs text-muted-foreground">
                Defaults (the scoring proposal, 30, 60 and 90 percent of the best test score):{" "}
                {AGE_TIERS.map((t) => `${t} ${defaults[t].join(" / ")}`).join("; ")}.
              </p>
            )}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            The server has no scoring rules for this game, so it has no stars.
          </p>
        )}
      </CardContent>

      <Dialog open={rulesOpen} onOpenChange={setRulesOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Unlock rules: {entry.title}</DialogTitle>
          </DialogHeader>
          <AvailabilityManager
            rules={entry.availability_rules}
            isCreating={createRule.isPending}
            deletingRuleId={deletingRuleId}
            onCreate={handleCreateRule}
            onDelete={handleDeleteRule}
          />
        </DialogContent>
      </Dialog>
    </Card>
  );
}
