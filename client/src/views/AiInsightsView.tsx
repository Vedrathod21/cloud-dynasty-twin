import React, { useEffect, useMemo, useState } from "react";
import { Send } from "lucide-react";
import {
  AiAssistantAnswer,
  TwinApiClient,
  TwinInsightsSnapshot,
} from "../api/client";
import {
  Card,
  ErrorBanner,
  SectionHeader,
  SkeletonGrid,
} from "../components/UiPrimitives";

const SUGGESTED_QUESTIONS = [
  "Why does Apex Metals cause such a steep fill-rate drop under S1, and what recovers it?",
  "Which workstation bottleneck constrains profit most under a demand surge?",
  "How much working capital does S5 free up, and what risk does it introduce?",
];

export function AiInsightsView({
  client,
  scenarioId,
}: {
  client: TwinApiClient;
  scenarioId: string;
}) {
  const [snapshot, setSnapshot] = useState<TwinInsightsSnapshot | null>(null);
  const [aiStatus, setAiStatus] = useState<{
    gemini_configured: boolean;
    model: string;
  } | null>(null);
  const [domainFilter, setDomainFilter] = useState("All");
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<AiAssistantAnswer | null>(null);
  const [askError, setAskError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadInsights = async () => {
    setLoading(true);
    setError(null);
    try {
      const [ins, status] = await Promise.all([
        client.getAiInsights(),
        client.getAiStatus(),
      ]);
      setSnapshot(ins);
      setAiStatus(status);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load AI intelligence."
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadInsights();
  }, [client]);

  const domains = useMemo(() => {
    if (!snapshot) return ["All"];
    return ["All", ...Array.from(new Set(snapshot.insights.map((i) => i.domain)))];
  }, [snapshot]);

  const filteredInsights = useMemo(() => {
    if (!snapshot) return [];
    if (domainFilter === "All") return snapshot.insights;
    return snapshot.insights.filter((i) => i.domain === domainFilter);
  }, [snapshot, domainFilter]);

  const submitQuestion = async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    setAsking(true);
    setAskError(null);
    try {
      const res = await client.askAi(trimmed, scenarioId);
      setAnswer(res);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "AI assistant request failed.";
      setAskError(
        msg.toLowerCase().includes("forbidden")
          ? "Interactive Gemini Q&A requires signing in with an Analyst or Admin key via Admin Sign In in the toolbar. Explainable insights and anomalies below remain open in Sandbox Explorer."
          : msg
      );
    } finally {
      setAsking(false);
    }
  };

  if (loading) return <SkeletonGrid count={3} />;
  if (error) return <ErrorBanner message={error} onRetry={loadInsights} />;
  if (!snapshot) return null;

  return (
    <div className="space-y-6">
      <SectionHeader
        kicker="06 · AI Intelligence Platform"
        title="Explainable Operational Intelligence & Grounded AI Assistant"
        subtitle="Every insight links directly to simulated paired-CRN evidence, causal reasoning, confidence, and residual risks"
      />

      {snapshot.anomalies.length > 0 && (
        <Card>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Detected Operational Anomalies ({snapshot.anomalies.length})
          </h3>
          <div className="mt-3 divide-y divide-slate-200 dark:divide-slate-800">
            {snapshot.anomalies.map((a) => (
              <div
                key={a.id}
                className="py-3 first:pt-0 last:pb-0 flex flex-wrap items-baseline justify-between gap-2"
              >
                <div>
                  <span className="text-xs font-semibold uppercase text-rose-700 dark:text-rose-400">
                    {a.severity}
                  </span>{" "}
                  <span className="text-xs font-medium text-slate-900 dark:text-slate-100">
                    · {a.entity} · {a.metric}
                  </span>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                    {a.summary}
                  </p>
                </div>
                <span className="num text-xs text-slate-500 dark:text-slate-400 shrink-0">
                  Observed {a.observed} vs {a.baseline}
                </span>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card>
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Grounded Natural-Language Analyst ({scenarioId})
            </h3>
            <p className="text-xs text-[#566378] dark:text-[#929CAB]">
              {client.isGuest
                ? "Sandbox Explorer can inspect all Explainable Insights and Anomalies below · Sign in with an Analyst or Admin key for live Gemini Q&A"
                : aiStatus?.gemini_configured
                ? `Server Gemini reasoning active (${aiStatus.model}) · Strictly grounded in Digital Twin metrics`
                : "Server GEMINI_API_KEY not configured yet · Add GEMINI_API_KEY in workspace Secrets to enable interactive Q&A"}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 mb-3">
          {SUGGESTED_QUESTIONS.map((sq) => (
            <button
              key={sq}
              type="button"
              onClick={() => {
                setQuestion(sq);
                void submitQuestion(sq);
              }}
              className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-left text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {sq}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitQuestion(question);
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            placeholder={`Ask about ${scenarioId} bottlenecks, cash flow, suppliers, or trade-offs...`}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
          <button
            type="submit"
            disabled={asking || !question.trim()}
            className="cd-btn-outline inline-flex items-center gap-1.5 border border-[#315D91] dark:border-[#C8A96B]/65 bg-[#080F1D] dark:bg-[#101827] px-4 py-2 text-xs font-medium text-[#F4F3EF] hover:bg-[#315D91] dark:hover:bg-[#18243A] disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5 text-[#C8A96B]" />
            {asking ? "Analyzing..." : "Ask Analyst"}
          </button>
        </form>

        {askError && (
          <div className="mt-4">
            <ErrorBanner message={askError} />
          </div>
        )}

        {answer && (
          <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3 text-xs">
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
              <span>
                Scenario {answer.scenario_id} · Model {answer.model} ·{" "}
                {answer.data_provenance}
              </span>
              <span>{answer.confidence_note}</span>
            </div>
            <p className="text-sm text-slate-900 dark:text-slate-100 leading-relaxed">
              {answer.answer}
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
              <div>
                <h4 className="font-semibold text-slate-800 dark:text-slate-200 mb-1">
                  Supporting Data
                </h4>
                <ul className="list-disc pl-4 space-y-1 text-slate-600 dark:text-slate-300">
                  {answer.supporting_data.map((d, idx) => (
                    <li key={idx}>{d}</li>
                  ))}
                </ul>
              </div>
              <div>
                <h4 className="font-semibold text-slate-800 dark:text-slate-200 mb-1">
                  Recommended Actions & Trade-offs
                </h4>
                <ul className="list-disc pl-4 space-y-1 text-slate-600 dark:text-slate-300">
                  {answer.recommended_actions.map((a, idx) => (
                    <li key={idx}>{a}</li>
                  ))}
                  {answer.potential_risks.map((r, idx) => (
                    <li key={`r-${idx}`} className="text-amber-700 dark:text-amber-300">
                      Risk: {r}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )}
      </Card>

      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Explainable Domain Insights
          </h3>
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-800 p-0.5">
            {domains.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDomainFilter(d)}
                className={`rounded-[8px] px-2.5 py-1 text-xs transition-colors ${
                  domainFilter === d
                    ? "bg-[#080F1D] text-[#F4F3EF] dark:bg-[#315D91]"
                    : "text-[#566378] dark:text-[#929CAB] hover:text-[#080F1D] dark:hover:text-[#F4F3EF]"
                }`}
              >
                {d}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filteredInsights.map((ins) => (
            <Card key={ins.id} className="space-y-3">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {ins.domain} · {ins.data_provenance}
                </span>
                <span className="text-xs font-semibold uppercase text-amber-700 dark:text-amber-400">
                  {ins.severity}
                </span>
              </div>
              <h4 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {ins.title}
              </h4>
              <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                {ins.reasoning}
              </p>
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1.5 text-xs">
                <p className="font-medium text-slate-800 dark:text-slate-200">
                  Supporting Evidence:
                </p>
                <ul className="list-disc pl-4 space-y-0.5 text-slate-600 dark:text-slate-400">
                  {ins.supporting_data.map((sd, idx) => (
                    <li key={idx}>{sd}</li>
                  ))}
                </ul>
              </div>
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 text-xs space-y-1 text-slate-600 dark:text-slate-300">
                <p>
                  <strong className="text-slate-900 dark:text-slate-100">Action:</strong>{" "}
                  {ins.recommended_action}
                </p>
                <p>
                  <strong className="text-slate-900 dark:text-slate-100">Impact:</strong>{" "}
                  {ins.expected_impact}
                </p>
                <p>
                  <strong className="text-slate-900 dark:text-slate-100">Confidence:</strong>{" "}
                  {ins.confidence} ·{" "}
                  <strong className="text-slate-900 dark:text-slate-100">Risks:</strong>{" "}
                  {ins.potential_risks}
                </p>
              </div>
            </Card>
          ))}
        </div>
      </div>
    </div>
  );
}
