import type { ReactElement } from "react";
import type { ModelId, RecordedModelSummary } from "behavon/inspector";
import type { ModelStatusCounts } from "../api/devtools-client.js";
import type { ModelStatusFilter } from "../models/inspector-model.js";
import type {
  ModelActivityRole,
  RecentActivityOverlay,
} from "../models/recent-activity.js";

export interface ModelExplorerSidebarProps {
  readonly allModels: readonly RecordedModelSummary[];
  /** Models matching the search in the session; more than `allModels.length` means the list was cut. */
  readonly totalModelCount: number;
  readonly declaredWatchCount?: number;
  readonly unmatchedDefaults?: number;
  /** Active and disposed Models among all `totalModelCount` matches. */
  readonly statusCounts: ModelStatusCounts;
  readonly filteredModels: readonly RecordedModelSummary[];
  readonly selectedModelId: ModelId | null;
  readonly search: string;
  readonly statusFilter: ModelStatusFilter;
  readonly includeDisposed: boolean;
  readonly showActivityOverlay: boolean;
  readonly recentActivity: RecentActivityOverlay;
  readonly onSelectModel: (modelId: ModelId) => void;
  readonly onSearchChange: (query: string) => void;
  readonly onStatusFilterChange: (filter: ModelStatusFilter) => void;
  readonly onIncludeDisposedChange: (include: boolean) => void;
}

const STATUS_FILTERS: readonly { readonly id: ModelStatusFilter; readonly label: string }[] = [
  { id: "all", label: "All" },
  { id: "active", label: "Active" },
  { id: "disposed", label: "Disposed" },
  { id: "error", label: "Error" },
];

function sidebarActivityPillClass(role: ModelActivityRole): string {
  switch (role) {
    case "entry-commit":
    case "entry":
      return "activity-pill-entry";
    case "committed":
      return "activity-pill-committed";
    case "rolled-back":
    case "discarded":
      return "activity-pill-rollback";
    case "invoked":
      return "activity-pill-invoked";
  }
}

export function ModelExplorerSidebar({
  allModels,
  totalModelCount,
  declaredWatchCount = 0,
  unmatchedDefaults = 0,
  statusCounts,
  filteredModels,
  selectedModelId,
  search,
  statusFilter,
  includeDisposed,
  showActivityOverlay,
  recentActivity,
  onSelectModel,
  onSearchChange,
  onStatusFilterChange,
  onIncludeDisposedChange,
}: ModelExplorerSidebarProps): ReactElement {
  const activeCount = statusCounts.active;
  const disposedCount = statusCounts.disposed;

  return (
    <aside className="sidebar" data-testid="model-explorer">
      <div className="sidebar-header">
        <div className="sidebar-title-row">
          <h2 className="panel-title">Models</h2>
          <span className="summary-pill">
            {activeCount} active · {disposedCount} disposed
          </span>
        </div>

        <input
          type="search"
          className="input-search"
          placeholder="Search Model name or #id…"
          aria-label="Search Models"
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
        />

        <div className="filter-pills">
          {STATUS_FILTERS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`pill-btn ${statusFilter === item.id ? "active" : ""}`}
              onClick={() => onStatusFilterChange(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={includeDisposed}
            onChange={(e) => onIncludeDisposedChange(e.target.checked)}
          />
          <span>Include disposed instances</span>
        </label>
      </div>

      {declaredWatchCount > 0 && (
        <div className="empty-hint" role="status" data-testid="unmatched-view-defaults">
          {unmatchedDefaults} of {declaredWatchCount} declared Watches have no matching Model in this list.
        </div>
      )}

      {totalModelCount > allModels.length && (
        <div className="empty-hint" role="status" data-testid="model-list-truncated">
          Showing {allModels.length} of {totalModelCount} Models. Search by name or #id to find the others.
        </div>
      )}

      <div className="model-list">
        {filteredModels.length === 0 ? (
          <div className="empty-hint">No matching Model instances.</div>
        ) : (
          filteredModels.map((model) => {
            const isSelected = model.id === selectedModelId;
            const statusClass =
              model.hasTerminalError || model.disposeReason === "error"
                ? "status-error"
                : `status-${model.status}`;
            const waveActivity = showActivityOverlay
              ? recentActivity.byModelId[model.id]
              : undefined;
            const activityCardClass =
              waveActivity !== undefined ? `model-card-wave model-card-wave-${waveActivity.role}` : "";
            return (
              <button
                key={model.id}
                type="button"
                data-testid={`model-item-${model.id}`}
                className={`model-card ${activityCardClass} ${isSelected ? "selected" : ""}`}
                onClick={() => onSelectModel(model.id)}
              >
                <div className="model-card-top">
                  <span className="model-name">
                    {model.name} <span className="model-id">#{model.id}</span>
                  </span>
                  <span className={`status-badge ${statusClass}`}>
                    {model.status === "disposed" && model.disposeReason !== undefined
                      ? `disposed (${model.disposeReason})`
                      : model.status}
                  </span>
                </div>
                <div className="model-card-meta">
                  <span>evals: {model.evaluationCount}</span>
                  <span>commits: {model.commitCount}</span>
                  {model.lifetimeMs !== undefined && (
                    <span>{model.lifetimeMs.toFixed(1)}ms</span>
                  )}
                  {model.discoveredBeforeAttach && (
                    <span className="tag-muted" title="Created before Collector attached">
                      pre-attach
                    </span>
                  )}
                </div>
                {waveActivity !== undefined && (
                  <div className="model-card-activity" title={waveActivity.headline}>
                    <span className={`activity-pill ${sidebarActivityPillClass(waveActivity.role)}`}>
                      {waveActivity.badgeLabel}
                    </span>
                    <span className="model-card-cause">{waveActivity.headline}</span>
                  </div>
                )}
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
}
