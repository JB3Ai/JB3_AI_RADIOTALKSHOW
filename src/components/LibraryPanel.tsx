import * as React from "react";
import { useMemo, useState } from "react";
import {
  Library,
  Globe,
  Lock,
  Trash2,
  X,
  RefreshCw,
  LogIn,
  Clock,
  Radio,
  Search,
  Copy,
  HardDrive,
} from "lucide-react";
import { formatTime, type Episode } from "../types";

interface LibraryPanelProps {
  isOpen: boolean;
  isSignedIn: boolean;
  currentUid: string | null;
  activeEpisodeId: string;
  myEpisodes: Episode[];
  sharedEpisodes: Episode[];
  cachedIds: Set<string>;
  isLoadingShared: boolean;
  onClose: () => void;
  onSignIn: () => void;
  onSelectEpisode: (episode: Episode) => void;
  onRemixEpisode: (episode: Episode) => void;
  onToggleVisibility: (episode: Episode) => void;
  onDeleteEpisode: (episode: Episode) => void;
  onRefreshShared: () => void;
}

type FilterMode = "all" | "dual" | "solo" | "cached";

export function LibraryPanel({
  isOpen,
  isSignedIn,
  currentUid,
  activeEpisodeId,
  myEpisodes,
  sharedEpisodes,
  cachedIds,
  isLoadingShared,
  onClose,
  onSignIn,
  onSelectEpisode,
  onRemixEpisode,
  onToggleVisibility,
  onDeleteEpisode,
  onRefreshShared,
}: LibraryPanelProps) {
  const [tab, setTab] = useState<"mine" | "shared">(isSignedIn ? "mine" : "shared");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<FilterMode>("all");

  const rawList = tab === "mine" ? myEpisodes : sharedEpisodes;

  const filteredList = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rawList.filter((ep) => {
      if (filter === "dual" && ep.hostsCount !== 2) return false;
      if (filter === "solo" && ep.hostsCount !== 1) return false;
      if (filter === "cached" && !cachedIds.has(ep.id)) return false;
      if (!q) return true;
      return (
        ep.title.toLowerCase().includes(q) ||
        ep.subject.toLowerCase().includes(q) ||
        ep.authorName.toLowerCase().includes(q)
      );
    });
  }, [rawList, query, filter, cachedIds]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/60 backdrop-blur-xs">
      <div
        className="w-full max-w-md h-full bg-brand-panel border-l border-brand-teal/25 flex flex-col shadow-2xl"
        role="dialog"
        aria-label="Episode Library"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <Library className="w-4 h-4 text-brand-cyan" />
            <h2 className="font-header font-semibold text-sm text-zinc-100">
              Episode Library
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
            aria-label="Close library"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-5 pt-3 pb-2 space-y-2.5 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex rounded-lg bg-black/40 border border-white/10 p-0.5">
              <button
                type="button"
                onClick={() => setTab("mine")}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                  tab === "mine"
                    ? "bg-brand-cyan/20 text-brand-cyan"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                My Episodes ({myEpisodes.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab("shared");
                  onRefreshShared();
                }}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                  tab === "shared"
                    ? "bg-brand-cyan/20 text-brand-cyan"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                Shared Library ({sharedEpisodes.length})
              </button>
            </div>

            {tab === "shared" && (
              <button
                type="button"
                onClick={onRefreshShared}
                disabled={isLoadingShared}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-brand-cyan hover:bg-white/5 transition-colors disabled:opacity-40"
                title="Refresh shared library"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoadingShared ? "animate-spin" : ""}`} />
              </button>
            )}
          </div>

          {/* Search & Filters */}
          {(tab === "shared" || isSignedIn) && rawList.length > 0 && (
            <div className="space-y-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search title, topic, or creator..."
                  className="w-full rounded-lg bg-black/50 border border-white/10 pl-8 pr-8 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-brand-cyan"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200"
                    aria-label="Clear search"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5">
                {([
                  ["all", "All"],
                  ["dual", "Dual Host"],
                  ["solo", "Solo"],
                  ["cached", "WAV Ready"],
                ] as Array<[FilterMode, string]>).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setFilter(key)}
                    className={`px-2 py-1 rounded text-[11px] font-medium border transition-colors ${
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
          )}
        </div>

        {/* Content */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-3 space-y-2.5">
          {tab === "mine" && !isSignedIn ? (
            <div className="rounded-xl border border-white/10 bg-black/30 p-6 text-center space-y-3 mt-4">
              <Radio className="w-7 h-7 text-brand-cyan mx-auto" />
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-zinc-100">
                  Sync your studio across devices
                </h3>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  Sign in with Google to save generated episodes, edit scripts later, and publish favorites to the shared library.
                </p>
              </div>
              <button
                type="button"
                onClick={onSignIn}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-brand-cyan text-black text-xs font-semibold hover:opacity-90 transition-opacity"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Sign in with Google</span>
              </button>
            </div>
          ) : filteredList.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/15 p-8 text-center text-xs text-zinc-400 mt-4">
              {rawList.length > 0
                ? "No episodes match your current search or filter."
                : tab === "mine"
                ? "No saved episodes yet. Generate an episode to see it here."
                : isLoadingShared
                ? "Loading shared episodes..."
                : "No episodes have been published to the shared library yet."}
            </div>
          ) : (
            filteredList.map((ep) => {
              const isActive = ep.id === activeEpisodeId;
              const isOwner = Boolean(currentUid && ep.ownerId === currentUid);
              const isCached = cachedIds.has(ep.id);

              return (
                <div
                  key={ep.id}
                  className={`rounded-xl border p-3.5 transition-colors ${
                    isActive
                      ? "bg-brand-cyan/10 border-brand-cyan/50"
                      : "bg-black/30 border-white/10 hover:border-white/20"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectEpisode(ep);
                      onClose();
                    }}
                    className="w-full text-left space-y-1.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm font-semibold text-zinc-100 leading-snug line-clamp-2">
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

                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-zinc-400">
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
                  </button>

                  <div className="flex items-center justify-end gap-1.5 mt-2.5 pt-2.5 border-t border-white/5">
                    <button
                      type="button"
                      onClick={() => {
                        onRemixEpisode(ep);
                        onClose();
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] text-zinc-300 hover:text-brand-cyan hover:bg-white/5 transition-colors"
                      title="Create your own editable copy"
                    >
                      <Copy className="w-3 h-3" />
                      <span>Remix</span>
                    </button>

                    {isOwner && (
                      <>
                        <button
                          type="button"
                          onClick={() => onToggleVisibility(ep)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] text-zinc-300 hover:text-brand-cyan hover:bg-white/5 transition-colors"
                        >
                          {ep.visibility === "shared" ? (
                            <>
                              <Lock className="w-3 h-3" />
                              <span>Make Private</span>
                            </>
                          ) : (
                            <>
                              <Globe className="w-3 h-3" />
                              <span>Share</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteEpisode(ep)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] text-zinc-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Delete</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer note */}
        <div className="px-5 py-3 border-t border-white/10 text-[11px] text-zinc-500 shrink-0">
          Scripts sync to the cloud. Studio WAV audio caches locally in your browser and can be rebuilt on any device.
        </div>
      </div>
    </div>
  );
}
