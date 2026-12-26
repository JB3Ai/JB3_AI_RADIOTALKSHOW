import * as React from "react";
import { useEffect, useMemo, useState } from "react";
import {
  Play,
  Link2,
  Check,
  Copy,
  Globe,
  Lock,
  Trash2,
  Clock,
  HardDrive,
  Search,
  RefreshCw,
  ExternalLink,
  Plus,
  Radio,
  LogIn,
  CloudUpload,
} from "lucide-react";
import { formatTime, isSafeHttpUrl, type Episode } from "../types";
import { getCachedEpisodeCover } from "../audioCache";

interface ShowsPageProps {
  isSignedIn: boolean;
  currentUid: string | null;
  activeEpisodeId: string;
  myEpisodes: Episode[];
  sharedEpisodes: Episode[];
  cachedIds: Set<string>;
  isLoadingShared: boolean;
  onSignIn: () => void;
  onPlayEpisode: (episode: Episode) => void;
  onCopyLink: (episode: Episode) => void;
  onRemixEpisode: (episode: Episode) => void;
  onToggleVisibility: (episode: Episode) => void;
  onDeleteEpisode: (episode: Episode) => void;
  onRefreshShared: () => void;
  onNewShow: () => void;
}

type ShowFilter = "all" | "dual" | "solo" | "cached" | "shared" | "exported";

function EpisodeCoverThumb({
  episodeId,
  title,
  coverArtUrl,
}: {
  episodeId: string;
  title: string;
  coverArtUrl?: string;
}) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let objUrl: string | null = null;
    getCachedEpisodeCover(episodeId)
      .then((blob) => {
        if (!active) return;
        if (blob) {
          objUrl = URL.createObjectURL(blob);
          setUrl(objUrl);
        } else if (coverArtUrl && isSafeHttpUrl(coverArtUrl)) {
          setUrl(coverArtUrl);
        } else {
          setUrl(null);
        }
      })
      .catch(() => {
        if (active && coverArtUrl && isSafeHttpUrl(coverArtUrl)) {
          setUrl(coverArtUrl);
        }
      });
    return () => {
      active = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [episodeId, coverArtUrl]);

  if (url) {
    return (
      <img
        src={url}
        alt={`Cover for ${title}`}
        className="w-16 h-16 rounded-xl object-cover border border-white/10 shrink-0"
      />
    );
  }
  return (
    <div className="w-16 h-16 rounded-xl bg-black/50 border border-brand-teal/25 flex items-center justify-center shrink-0">
      <Radio className="w-6 h-6 text-brand-cyan/70" />
    </div>
  );
}

export function ShowsPage({
  isSignedIn,
  currentUid,
  activeEpisodeId,
  myEpisodes,
  sharedEpisodes,
  cachedIds,
  isLoadingShared,
  onSignIn,
  onPlayEpisode,
  onCopyLink,
  onRemixEpisode,
  onToggleVisibility,
  onDeleteEpisode,
  onRefreshShared,
  onNewShow,
}: ShowsPageProps) {
  const [scope, setScope] = useState<"mine" | "shared">(isSignedIn ? "mine" : "shared");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<ShowFilter>("all");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const sourceList = scope === "mine" ? myEpisodes : sharedEpisodes;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sourceList.filter((ep) => {
      if (filter === "dual" && ep.hostsCount !== 2) return false;
      if (filter === "solo" && ep.hostsCount !== 1) return false;
      if (filter === "cached" && !cachedIds.has(ep.id)) return false;
      if (filter === "shared" && ep.visibility !== "shared") return false;
      if (
        filter === "exported" &&
        !isSafeHttpUrl(ep.renderedAudioUrl || "") &&
        !isSafeHttpUrl(ep.driveFileUrl || "")
      ) {
        return false;
      }
      if (!q) return true;
      return (
        ep.title.toLowerCase().includes(q) ||
        ep.subject.toLowerCase().includes(q) ||
        ep.authorName.toLowerCase().includes(q) ||
        (ep.sourceUrl || "").toLowerCase().includes(q)
      );
    });
  }, [sourceList, query, filter, cachedIds]);

  const handleCopy = (ep: Episode) => {
    onCopyLink(ep);
    setCopiedId(ep.id);
    window.setTimeout(() => setCopiedId((prev) => (prev === ep.id ? null : prev)), 1800);
  };

  const handleCopyDirectUrl = (key: string, url: string) => {
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedId(key);
    window.setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 1800);
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-4 md:px-6 py-5 md:py-7">
      <div className="max-w-6xl mx-auto space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-display text-xl md:text-2xl font-bold tracking-wide text-zinc-100">
              Completed Shows
            </h2>
            <p className="text-xs sm:text-sm text-zinc-400">
              Browse finished episodes, copy direct show links, open source references, or launch playback in the studio.
            </p>
          </div>

          <button
            type="button"
            onClick={onNewShow}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-header font-semibold bg-brand-cyan text-black hover:opacity-90 transition-opacity"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Show</span>
          </button>
        </div>

        {/* Scope Tabs + Search + Filters */}
        <div className="rounded-xl bg-brand-panel border border-brand-teal/25 p-3.5 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex rounded-lg bg-black/40 border border-white/10 p-0.5">
              <button
                type="button"
                onClick={() => setScope("mine")}
                className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                  scope === "mine"
                    ? "bg-brand-cyan/20 text-brand-cyan"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                My Shows ({myEpisodes.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setScope("shared");
                  onRefreshShared();
                }}
                className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                  scope === "shared"
                    ? "bg-brand-cyan/20 text-brand-cyan"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                Shared Feed ({sharedEpisodes.length})
              </button>
            </div>

            <div className="flex items-center gap-2 flex-1 min-w-[200px] max-w-sm">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search shows, topics, or URLs..."
                  className="w-full rounded-lg bg-black/50 border border-white/10 pl-8 pr-3 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-brand-cyan"
                />
              </div>

              {scope === "shared" && (
                <button
                  type="button"
                  onClick={onRefreshShared}
                  disabled={isLoadingShared}
                  className="p-2 rounded-lg text-zinc-400 hover:text-brand-cyan bg-black/30 border border-white/10 transition-colors disabled:opacity-40"
                  title="Refresh shared shows"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoadingShared ? "animate-spin" : ""}`} />
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ["all", "All"],
                ["dual", "Dual Host"],
                ["solo", "Solo"],
                ["cached", "WAV Ready"],
                ["exported", "Rendered Links"],
                ["shared", "Public Links"],
              ] as Array<[ShowFilter, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`px-2.5 py-1 rounded text-[11px] font-medium border transition-colors ${
                  filter === key
                    ? "bg-brand-cyan/15 border-brand-cyan/40 text-brand-cyan"
                    : "bg-black/30 border-white/10 text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Shows Grid */}
        {scope === "mine" && !isSignedIn ? (
          <div className="rounded-2xl border border-white/10 bg-brand-panel p-8 text-center space-y-3">
            <Radio className="w-8 h-8 text-brand-cyan mx-auto" />
            <h3 className="text-base font-semibold text-zinc-100">
              Sign in to see your completed shows
            </h3>
            <p className="text-xs text-zinc-400 max-w-md mx-auto leading-relaxed">
              Your generated episodes, scripts, and shareable show links stay organized here once signed in.
            </p>
            <button
              type="button"
              onClick={onSignIn}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-brand-cyan text-black text-xs font-semibold hover:opacity-90"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Sign in with Google</span>
            </button>
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/15 bg-black/20 p-10 text-center space-y-2">
            <p className="text-sm text-zinc-300 font-medium">
              {sourceList.length > 0 ? "No shows match your filter" : "No completed shows yet"}
            </p>
            <p className="text-xs text-zinc-500">
              {sourceList.length > 0
                ? "Try clearing your search or choosing another filter."
                : "Generate your first episode from Start or Studio to build your show catalog."}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filtered.map((ep) => {
              const isOwner = Boolean(currentUid && ep.ownerId === currentUid);
              const isCached = cachedIds.has(ep.id);
              const isActive = ep.id === activeEpisodeId;
              const isCopied = copiedId === ep.id;
              const shareUrl = `${window.location.origin}${window.location.pathname}?episode=${encodeURIComponent(ep.id)}`;
              const safeSourceUrl = isSafeHttpUrl(ep.sourceUrl) ? ep.sourceUrl : "";
              const safeRenderedUrl = isSafeHttpUrl(ep.renderedAudioUrl || "")
                ? ep.renderedAudioUrl!
                : "";
              const safeDriveUrl = isSafeHttpUrl(ep.driveFileUrl || "") ? ep.driveFileUrl! : "";

              return (
                <article
                  key={ep.id}
                  className={`rounded-xl border bg-brand-panel p-4 flex flex-col gap-3 transition-colors ${
                    isActive
                      ? "border-brand-cyan/60"
                      : "border-brand-teal/20 hover:border-white/20"
                  }`}
                >
                  <div className="flex items-start gap-3.5">
                    <EpisodeCoverThumb
                      episodeId={ep.id}
                      title={ep.title}
                      coverArtUrl={ep.coverArtUrl}
                    />

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="font-header font-semibold text-sm text-zinc-100 leading-snug line-clamp-2">
                          {ep.title}
                        </h3>
                        <span
                          className={`shrink-0 inline-flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                            ep.visibility === "shared"
                              ? "text-brand-cyan border-brand-cyan/30 bg-brand-cyan/10"
                              : "text-zinc-400 border-white/10 bg-black/40"
                          }`}
                        >
                          {ep.visibility === "shared" ? (
                            <Globe className="w-2.5 h-2.5" />
                          ) : (
                            <Lock className="w-2.5 h-2.5" />
                          )}
                          {ep.visibility}
                        </span>
                      </div>

                      <p className="text-xs text-zinc-400 line-clamp-2">{ep.subject}</p>

                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-zinc-400 pt-0.5">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {formatTime(ep.totalDuration)}
                        </span>
                        <span>•</span>
                        <span>{ep.hostsCount === 1 ? "Solo" : "Dual"}</span>
                        {isCached && (
                          <>
                            <span>•</span>
                            <span className="inline-flex items-center gap-1 text-emerald-400">
                              <HardDrive className="w-3 h-3" />
                              WAV
                            </span>
                          </>
                        )}
                        <span>•</span>
                        <span className="truncate">{ep.authorName}</span>
                      </div>
                    </div>
                  </div>

                  {/* Show Link, Final Rendered Links & Source Reference Row */}
                  <div className="space-y-1.5 rounded-lg bg-black/30 border border-white/5 px-3 py-2 text-[11px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-zinc-400 truncate">
                        {ep.visibility === "shared" ? shareUrl : "Private show — share to enable public link"}
                      </span>
                      {ep.visibility === "shared" && (
                        <button
                          type="button"
                          onClick={() => handleCopy(ep)}
                          className="inline-flex items-center gap-1 text-brand-cyan hover:opacity-80 shrink-0 font-medium"
                        >
                          {isCopied ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-400" />
                              <span className="text-emerald-300">Copied</span>
                            </>
                          ) : (
                            <>
                              <Link2 className="w-3 h-3" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>

                    {(safeRenderedUrl || safeDriveUrl) && (
                      <div className="pt-1.5 mt-1 border-t border-white/5 space-y-1">
                        <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                          Final Rendered Version
                        </div>
                        {safeRenderedUrl && (
                          <div className="flex items-center justify-between gap-2">
                            <a
                              href={safeRenderedUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 text-brand-cyan hover:opacity-80 transition-opacity min-w-0"
                            >
                              <CloudUpload className="w-3 h-3 shrink-0" />
                              <span className="truncate font-medium">Open Cloud WAV</span>
                              <ExternalLink className="w-2.5 h-2.5 shrink-0 opacity-75" />
                            </a>
                            <button
                              type="button"
                              onClick={() => handleCopyDirectUrl(`${ep.id}-cloud`, safeRenderedUrl)}
                              className="text-zinc-400 hover:text-brand-cyan shrink-0"
                              title="Copy Cloud WAV link"
                            >
                              {copiedId === `${ep.id}-cloud` ? (
                                <Check className="w-3 h-3 text-emerald-400" />
                              ) : (
                                <Link2 className="w-3 h-3" />
                              )}
                            </button>
                          </div>
                        )}
                        {safeDriveUrl && (
                          <div className="flex items-center justify-between gap-2">
                            <a
                              href={safeDriveUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 text-emerald-300 hover:opacity-80 transition-opacity min-w-0"
                            >
                              <HardDrive className="w-3 h-3 shrink-0" />
                              <span className="truncate font-medium">Open in Google Drive</span>
                              <ExternalLink className="w-2.5 h-2.5 shrink-0 opacity-75" />
                            </a>
                            <button
                              type="button"
                              onClick={() => handleCopyDirectUrl(`${ep.id}-drive`, safeDriveUrl)}
                              className="text-zinc-400 hover:text-emerald-300 shrink-0"
                              title="Copy Google Drive link"
                            >
                              {copiedId === `${ep.id}-drive` ? (
                                <Check className="w-3 h-3 text-emerald-400" />
                              ) : (
                                <Link2 className="w-3 h-3" />
                              )}
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {safeSourceUrl && (
                      <a
                        href={safeSourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-zinc-400 hover:text-brand-cyan transition-colors max-w-full"
                      >
                        <ExternalLink className="w-3 h-3 shrink-0" />
                        <span className="truncate">Source: {safeSourceUrl}</span>
                      </a>
                    )}
                  </div>

                  {/* Actions */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 mt-auto">
                    <button
                      type="button"
                      onClick={() => onPlayEpisode(ep)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-brand-cyan/15 border border-brand-cyan/40 text-brand-cyan hover:bg-brand-cyan/25 transition-colors"
                    >
                      <Play className="w-3 h-3 fill-current" />
                      <span>Open in Studio</span>
                    </button>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onRemixEpisode(ep)}
                        className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] text-zinc-300 hover:text-brand-cyan hover:bg-white/5 transition-colors"
                        title="Clone episode into a new draft"
                      >
                        <Copy className="w-3 h-3" />
                        <span>Remix</span>
                      </button>

                      {isOwner && (
                        <>
                          <button
                            type="button"
                            onClick={() => onToggleVisibility(ep)}
                            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] text-zinc-300 hover:text-brand-cyan hover:bg-white/5 transition-colors"
                          >
                            {ep.visibility === "shared" ? (
                              <>
                                <Lock className="w-3 h-3" />
                                <span>Unshare</span>
                              </>
                            ) : (
                              <>
                                <Globe className="w-3 h-3" />
                                <span>Share Link</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteEpisode(ep)}
                            className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                            aria-label="Delete episode"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
