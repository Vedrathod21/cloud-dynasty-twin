import React, { useEffect, useMemo, useState } from "react";
import {
  Activity,
  Bot,
  Compass,
  Cpu,
  DollarSign,
  KeyRound,
  LogOut,
  Moon,
  Play,
  Settings2,
  Sliders,
  Sun,
  Truck,
} from "lucide-react";
import {
  AuthStatus,
  RecommendationItem,
  RunResponse,
  ScenarioListItem,
  TwinApiClient,
} from "./api/client";
import { AuthGate } from "./components/AuthGate";
import {
  CelestialScrollProgress,
  CloudDynastyEmblem,
} from "./components/CloudDynastyEmblem";
import { ErrorBanner, SkeletonGrid } from "./components/UiPrimitives";
import { AiInsightsView } from "./views/AiInsightsView";
import { BrandArchitectureView, NavTarget } from "./views/BrandArchitectureView";
import { FinanceOptimizeView } from "./views/FinanceOptimizeView";
import { GovernanceIntegrationsView } from "./views/GovernanceIntegrationsView";
import { OverviewView } from "./views/OverviewView";
import { ScenarioLabView } from "./views/ScenarioLabView";
import { SupplyInventoryView } from "./views/SupplyInventoryView";
import { TwinFloorView } from "./views/TwinFloorView";

type SectionId = NavTarget;

const NAV_ITEMS: Array<{
  id: SectionId;
  label: string;
  topBar?: boolean;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "overview", label: "Overview", topBar: true, icon: Activity },
  { id: "floor", label: "Twin Floor", topBar: true, icon: Cpu },
  { id: "supply", label: "Supply & ML", icon: Truck },
  { id: "finance", label: "Finance & LP", icon: DollarSign },
  { id: "scenarios", label: "Scenario Lab", topBar: true, icon: Sliders },
  { id: "ai", label: "AI Insights", topBar: true, icon: Bot },
  { id: "governance", label: "Governance", icon: Settings2 },
  { id: "dynasty", label: "Dynasty", topBar: true, icon: Compass },
];

export function App() {
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [apiKey, setApiKey] = useState<string | null>(null);
  const [isGuest, setIsGuest] = useState(true);
  const [showAuthModal, setShowAuthModal] = useState(false);

  const [theme, setTheme] = useState<"light" | "dark">(() => {
    if (typeof window !== "undefined") {
      const saved = window.localStorage.getItem("cd_theme");
      if (saved === "light" || saved === "dark") return saved;
    }
    return "dark";
  });

  const [section, setSection] = useState<SectionId>("overview");
  const [scenarios, setScenarios] = useState<ScenarioListItem[]>([]);
  const [activeScenarioId, setActiveScenarioId] = useState("S1");
  const [runData, setRunData] = useState<RunResponse | null>(null);
  const [recommendations, setRecommendations] = useState<RecommendationItem[]>([]);

  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [runningMc, setRunningMc] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    window.localStorage.setItem("cd_theme", theme);
  }, [theme]);

  const enterGuestExplorer = async () => {
    try {
      const guest = await TwinApiClient.startGuestSession();
      setApiKey(guest.token);
      setIsGuest(true);
      setShowAuthModal(false);
    } catch (err) {
      setWorkspaceError(
        err instanceof Error
          ? err.message
          : "Unable to connect to Cloud Dynasty server."
      );
    }
  };

  useEffect(() => {
    Promise.all([TwinApiClient.getAuthStatus(), TwinApiClient.startGuestSession()])
      .then(([status, guest]) => {
        setAuthStatus(status);
        setApiKey(guest.token);
        setIsGuest(true);
      })
      .catch((err) =>
        setWorkspaceError(
          err instanceof Error
            ? err.message
            : "Unable to connect to Cloud Dynasty server."
        )
      );
  }, []);

  const client = useMemo(
    () => (apiKey ? new TwinApiClient(apiKey) : null),
    [apiKey]
  );

  const loadScenariosAndInitialRun = async (c: TwinApiClient, targetId: string) => {
    setLoadingWorkspace(true);
    setWorkspaceError(null);
    try {
      const [scList, recs, simRun] = await Promise.all([
        c.listScenarios(),
        c.getRecommendations(),
        c.runSimulation({ scenario_id: targetId, runs: 20 }),
      ]);
      setScenarios(scList);
      setRecommendations(recs);
      setRunData(simRun);
    } catch (err) {
      setWorkspaceError(
        err instanceof Error ? err.message : "Failed to initialize workspace."
      );
    } finally {
      setLoadingWorkspace(false);
    }
  };

  useEffect(() => {
    if (client) {
      void loadScenariosAndInitialRun(client, activeScenarioId);
    }
  }, [client]);

  const handleRunSimulation = async (scenarioId = activeScenarioId) => {
    if (!client) return;
    setRunningMc(true);
    setWorkspaceError(null);
    try {
      const res = await client.runSimulation({ scenario_id: scenarioId, runs: 20 });
      setRunData(res);
    } catch (err) {
      setWorkspaceError(
        err instanceof Error ? err.message : "Simulation execution failed."
      );
    } finally {
      setRunningMc(false);
    }
  };

  if (!authStatus || (!client && !showAuthModal)) {
    return (
      <div className="min-h-screen cd-cosmos-canvas p-8">
        {workspaceError ? (
          <div className="max-w-lg mx-auto">
            <ErrorBanner message={workspaceError} />
          </div>
        ) : (
          <div className="max-w-5xl mx-auto">
            <SkeletonGrid count={4} />
          </div>
        )}
      </div>
    );
  }

  if (showAuthModal) {
    return (
      <AuthGate
        authStatus={authStatus}
        onCancel={client ? () => setShowAuthModal(false) : undefined}
        onAuthenticated={(key) => {
          setApiKey(key);
          setIsGuest(false);
          setShowAuthModal(false);
          void TwinApiClient.getAuthStatus().then(setAuthStatus);
        }}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col cd-cosmos-canvas text-[#080F1D] dark:text-[#F4F3EF]">
      <CelestialScrollProgress />

      {/* Strict 3-Zone Transparent Midnight Glass Header */}
      <header className="sticky top-0 z-30 h-16 border-b border-[#D8D5CC] dark:border-[#252F3D] bg-[#F4F3EF]/85 dark:bg-[#030509]/80 backdrop-blur-xl">
        <div className="mx-auto flex h-full max-w-[1440px] items-center justify-between gap-8 px-6">
          {/* Zone 1: Custom Silver-White Emblem & Wordmark */}
          <button
            type="button"
            onClick={() => setSection("overview")}
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0 text-left text-[#080F1D] dark:text-[#F4F3EF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8A96B]"
          >
            <CloudDynastyEmblem size={24} />
            <span className="font-dynasty text-xl font-semibold tracking-wide whitespace-nowrap shrink-0">
              Cloud Dynasty
            </span>
          </button>

          {/* Zone 2: Minimal Editorial Menu (5 single-line links) */}
          <nav
            aria-label="Primary sections"
            className="hidden md:flex items-center gap-7 text-xs tracking-wide whitespace-nowrap shrink-0"
          >
            {NAV_ITEMS.filter((n) => n.topBar).map((item) => {
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  className={`relative py-1 whitespace-nowrap shrink-0 transition-colors duration-200 ${
                    active
                      ? "font-semibold text-[#080F1D] dark:text-[#F4F3EF]"
                      : "text-[#566378] dark:text-[#929CAB] hover:text-[#080F1D] dark:hover:text-[#D9E0E8]"
                  }`}
                >
                  {item.label}
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 -bottom-0.5 h-[1.5px] bg-gradient-to-r from-[#AAB7C8] via-[#C8A96B] to-[#AAB7C8]"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single Primary Action */}
          <div className="whitespace-nowrap shrink-0">
            <button
              type="button"
              disabled={runningMc}
              onClick={() => void handleRunSimulation(activeScenarioId)}
              className="cd-btn-outline inline-flex items-center gap-2 border border-[#315D91] dark:border-[#C8A96B]/65 bg-[#080F1D] dark:bg-[#101827] px-4 py-2 text-xs font-medium text-[#F4F3EF] hover:bg-[#315D91] dark:hover:bg-[#162238] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Play className="h-3.5 w-3.5 text-[#C8A96B]" />
              {runningMc ? "Simulating..." : "Run Monte Carlo"}
            </button>
          </div>
        </div>
      </header>

      {/* Workspace Control Toolbar */}
      <div className="border-b border-[#D8D5CC] dark:border-[#252F3D]/80 bg-white/70 dark:bg-[#080F1D]/75 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 px-6 py-2.5">
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-2 text-xs text-[#566378] dark:text-[#929CAB]">
              <span>Active Scenario</span>
              <select
                value={activeScenarioId}
                onChange={(e) => {
                  const next = e.target.value;
                  setActiveScenarioId(next);
                  void handleRunSimulation(next);
                }}
                className="num rounded-[10px] border border-[#D8D5CC] dark:border-[#252F3D] bg-white dark:bg-[#101827] px-2.5 py-1 text-xs font-medium text-[#080F1D] dark:text-[#F4F3EF] focus:outline-none focus:ring-1 focus:ring-[#C8A96B]"
              >
                {scenarios.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.id} · {s.name}
                  </option>
                ))}
              </select>
            </label>
            <span className="num text-[11px] text-[#566378] dark:text-[#929CAB]">
              {isGuest ? "Sandbox Explorer" : "Authenticated Workspace"} · 180-Day
              Horizon · CRN Paired
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Toggle color theme"
              onClick={() => setTheme((t) => (t === "light" ? "dark" : "light"))}
              className="inline-flex items-center gap-1.5 rounded-[10px] border border-[#D8D5CC] dark:border-[#252F3D] px-2.5 py-1 text-xs text-[#3E4A5C] dark:text-[#D9E0E8] hover:border-[#315D91] dark:hover:border-[#AAB7C8] transition-colors whitespace-nowrap shrink-0"
            >
              {theme === "light" ? (
                <>
                  <Moon className="h-3.5 w-3.5" /> Midnight
                </>
              ) : (
                <>
                  <Sun className="h-3.5 w-3.5 text-[#C8A96B]" /> Light Realm
                </>
              )}
            </button>
            {isGuest ? (
              <button
                type="button"
                onClick={() => setShowAuthModal(true)}
                className="inline-flex items-center gap-1.5 rounded-[10px] border border-[#D8D5CC] dark:border-[#252F3D] px-2.5 py-1 text-xs font-medium text-[#080F1D] dark:text-[#D9E0E8] hover:border-[#315D91] dark:hover:border-[#C8A96B] transition-colors whitespace-nowrap shrink-0"
              >
                <KeyRound className="h-3.5 w-3.5 text-[#C8A96B]" />{" "}
                {authStatus.canBootstrap ? "Claim Admin Key" : "Admin Sign In"}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void enterGuestExplorer()}
                className="inline-flex items-center gap-1.5 rounded-[10px] border border-[#D8D5CC] dark:border-[#252F3D] px-2.5 py-1 text-xs text-[#3E4A5C] dark:text-[#D9E0E8] hover:border-[#315D91] dark:hover:border-[#AAB7C8] transition-colors whitespace-nowrap shrink-0"
              >
                <LogOut className="h-3.5 w-3.5" /> Exit to Sandbox
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Main Workspace Grid */}
      <div className="mx-auto w-full flex-1 flex max-w-[1440px] flex-col lg:flex-row gap-6 px-6 py-7">
        <aside className="lg:w-52 shrink-0">
          <div className="flex lg:flex-col gap-1 overflow-x-auto pb-2 lg:pb-0">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  className={`flex items-center gap-2.5 whitespace-nowrap rounded-[11px] px-3 py-2 text-xs font-medium transition-colors duration-200 ${
                    active
                      ? "border border-[#315D91]/40 dark:border-[#C8A96B]/45 bg-[#080F1D] text-[#F4F3EF] dark:bg-[#101827] dark:text-[#F4F3EF]"
                      : "border border-transparent text-[#566378] dark:text-[#929CAB] hover:bg-black/5 dark:hover:bg-white/5 hover:text-[#080F1D] dark:hover:text-[#D9E0E8]"
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      active ? "text-[#C8A96B]" : ""
                    }`}
                  />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </aside>

        <main className="min-w-0 flex-1 space-y-5">
          {workspaceError && (
            <ErrorBanner
              message={workspaceError}
              onRetry={() =>
                client
                  ? void loadScenariosAndInitialRun(client, activeScenarioId)
                  : void enterGuestExplorer()
              }
            />
          )}

          {loadingWorkspace || !client ? (
            <SkeletonGrid count={4} />
          ) : (
            <>
              {section === "overview" && (
                <OverviewView
                  runData={runData}
                  recommendations={recommendations}
                  loading={loadingWorkspace}
                  onOpenDynasty={() => setSection("dynasty")}
                />
              )}
              {section === "floor" && (
                <TwinFloorView client={client} scenarioId={activeScenarioId} />
              )}
              {section === "supply" && (
                <SupplyInventoryView client={client} scenarioId={activeScenarioId} />
              )}
              {section === "finance" && (
                <FinanceOptimizeView client={client} scenarioId={activeScenarioId} />
              )}
              {section === "scenarios" && (
                <ScenarioLabView
                  client={client}
                  scenarios={scenarios}
                  activeScenarioId={activeScenarioId}
                  onSelectScenario={(id) => {
                    setActiveScenarioId(id);
                    void handleRunSimulation(id);
                  }}
                  onScenariosChanged={async () => {
                    setScenarios(await client.listScenarios());
                  }}
                  onRunApplied={(res) => setRunData(res)}
                />
              )}
              {section === "ai" && (
                <AiInsightsView client={client} scenarioId={activeScenarioId} />
              )}
              {section === "governance" && (
                <GovernanceIntegrationsView client={client} />
              )}
              {section === "dynasty" && (
                <BrandArchitectureView
                  runData={runData}
                  onNavigate={(target) => setSection(target)}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Monumental Dynasty Footer */}
      <footer className="mt-10 border-t border-[#D8D5CC] dark:border-[#252F3D] bg-white/60 dark:bg-[#030509]/90">
        <div className="mx-auto max-w-[1440px] px-6 py-10 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-6">
            <div className="flex items-center gap-3">
              <CloudDynastyEmblem size={24} animated={false} />
              <span className="text-xs text-[#566378] dark:text-[#929CAB]">
                Built on Vision, United by Purpose, Defined by Infinity.
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-6 text-xs text-[#566378] dark:text-[#929CAB]">
              <button
                type="button"
                onClick={() => setSection("dynasty")}
                className="hover:text-[#080F1D] dark:hover:text-[#C8A96B] transition-colors"
              >
                Seven Pillars
              </button>
              <button
                type="button"
                onClick={() => setSection("scenarios")}
                className="hover:text-[#080F1D] dark:hover:text-[#C8A96B] transition-colors"
              >
                Scenario Lab
              </button>
              <button
                type="button"
                onClick={() => setSection("governance")}
                className="hover:text-[#080F1D] dark:hover:text-[#C8A96B] transition-colors"
              >
                Governance
              </button>
            </div>
          </div>

          <div className="pt-4 border-t border-[#D8D5CC]/70 dark:border-[#252F3D]/70 flex flex-wrap items-baseline justify-between gap-4">
            <div className="font-dynasty text-3xl sm:text-5xl font-semibold tracking-[0.06em] text-[#080F1D] dark:text-[#D9E0E8]">
              CLOUD DYNASTY
            </div>
            <p className="num text-[11px] uppercase tracking-[0.14em] text-[#8E6F38] dark:text-[#C8A96B]">
              Beyond Boundaries · Beyond Time
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
export default App;
