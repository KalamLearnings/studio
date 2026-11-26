"use client";

import * as React from "react";
import {
  Play,
  Pause,
  Volume2,
  MoreVertical,
  Trash2,
  Download,
  Copy,
  Pencil,
  Tag,
  RotateCcw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { AUDIO_CATEGORIES, type AudioAsset } from "@/lib/types/audio";
import { AssetStatusBadge } from "@/components/assets/AssetStatusBadge";
import { useBackendCapabilities } from "@/lib/backend/useBackendCapabilities";

interface AudioTableProps {
  audioAssets: AudioAsset[];
  playingId: string | null;
  onTogglePlay: (id: string) => void;
  onEdit: (audio: AudioAsset) => void;
  onLabel: (audio: AudioAsset) => void;
  onRetire: (audio: AudioAsset) => void;
  onRestore: (audio: AudioAsset) => void;
  onCopyUrl: (url: string) => void;
}

const formatDuration = (ms?: number): string => {
  // Unknown duration (older rows uploaded before duration capture) — show a
  // dash rather than a misleading 0:00
  if (!ms) return "—";
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
};

const AudioRow = React.memo(function AudioRow({
  audio,
  isPlaying,
  onTogglePlay,
  onEdit,
  onLabel,
  onRetire,
  onRestore,
  onCopyUrl,
}: {
  audio: AudioAsset;
  isPlaying: boolean;
  onTogglePlay: (id: string) => void;
  onEdit: (audio: AudioAsset) => void;
  onLabel: (audio: AudioAsset) => void;
  onRetire: (audio: AudioAsset) => void;
  onRestore: (audio: AudioAsset) => void;
  onCopyUrl: (url: string) => void;
}) {
  // Without the asset registry (PROD) a clip has no status to change.
  const { assetRegistry } = useBackendCapabilities();
  return (
    <tr className="border-b hover:bg-muted/50">
      <td className="p-3">
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8"
          onClick={() => onTogglePlay(audio.id)}
        >
          {isPlaying ? (
            <Pause className="h-4 w-4" />
          ) : (
            <Play className="h-4 w-4" />
          )}
        </Button>
      </td>
      <td className="p-3">
        <div className="flex items-center gap-2">
          <Volume2 className="h-4 w-4 text-muted-foreground" />
          <span className="font-medium">{audio.displayName || audio.name}</span>
          <AssetStatusBadge status={audio.status} />
        </div>
      </td>
      <td className="p-3">
        <span className="rounded-full bg-muted px-2 py-1 text-xs">
          {AUDIO_CATEGORIES[audio.category]?.label || audio.category}
        </span>
      </td>
      <td className="p-3">
        {audio.tags && audio.tags.length > 0 ? (
          <div className="flex flex-wrap gap-1">
            {audio.tags.slice(0, 3).map((tag) => (
              <span
                key={tag}
                className="rounded bg-primary/10 px-1.5 py-0.5 text-xs text-primary"
              >
                {tag}
              </span>
            ))}
            {audio.tags.length > 3 && (
              <span className="text-xs text-muted-foreground">
                +{audio.tags.length - 3}
              </span>
            )}
          </div>
        ) : (
          <span className="text-xs text-muted-foreground">-</span>
        )}
      </td>
      <td className="p-3 text-muted-foreground">
        {formatDuration(audio.durationMs)}
      </td>
      <td className="p-3 text-muted-foreground">
        {audio.createdAt
          ? new Date(audio.createdAt).toLocaleDateString()
          : "N/A"}
      </td>
      <td className="p-3 text-right">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon">
              <MoreVertical className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => onEdit(audio)}>
              <Pencil className="mr-2 h-4 w-4" />
              Edit
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onCopyUrl(audio.url)}>
              <Copy className="mr-2 h-4 w-4" />
              Copy URL
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <a href={audio.url} download={audio.name}>
                <Download className="mr-2 h-4 w-4" />
                Download
              </a>
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={audio.status === null}
              onClick={() => onLabel(audio)}
            >
              <Tag className="mr-2 h-4 w-4" />
              Label
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {/* Nothing is deleted (D9): retiring is a status change; the file
                keeps playing where it is already used. A superseded clip
                was replaced: change the newer one. */}
            {audio.status === "retired" ? (
              <DropdownMenuItem onClick={() => onRestore(audio)}>
                <RotateCcw className="mr-2 h-4 w-4" />
                Restore
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem
                className="text-destructive"
                disabled={audio.status === "superseded" || !assetRegistry}
                onClick={() => onRetire(audio)}
              >
                <Trash2 className="mr-2 h-4 w-4" />
                Retire
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </td>
    </tr>
  );
});

export function AudioTable({
  audioAssets,
  playingId,
  onTogglePlay,
  onEdit,
  onLabel,
  onRetire,
  onRestore,
  onCopyUrl,
}: AudioTableProps) {
  return (
    <div className="rounded-md border">
      <table className="w-full">
        <thead>
          <tr className="border-b bg-muted/50">
            <th className="p-3 text-left text-sm font-medium w-12"></th>
            <th className="p-3 text-left text-sm font-medium">Name</th>
            <th className="p-3 text-left text-sm font-medium">Category</th>
            <th className="p-3 text-left text-sm font-medium">Tags</th>
            <th className="p-3 text-left text-sm font-medium">Duration</th>
            <th className="p-3 text-left text-sm font-medium">Created</th>
            <th className="p-3 text-right text-sm font-medium">Actions</th>
          </tr>
        </thead>
        <tbody>
          {audioAssets.map((audio) => (
            <AudioRow
              key={audio.id}
              audio={audio}
              isPlaying={playingId === audio.id}
              onTogglePlay={onTogglePlay}
              onEdit={onEdit}
              onLabel={onLabel}
              onRetire={onRetire}
              onRestore={onRestore}
              onCopyUrl={onCopyUrl}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}
