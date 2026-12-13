import React, { useState } from "react";
import { ArrowLeft, Check, Copy, KeyRound } from "lucide-react";
import { AuthStatus, TwinApiClient } from "../api/client";
import { CloudDynastyEmblem } from "./CloudDynastyEmblem";

interface AuthGateProps {
  authStatus: AuthStatus;
  onAuthenticated: (apiKey: string) => void;
  onCancel?: () => void;
}

export function AuthGate({
  authStatus,
  onAuthenticated,
  onCancel,
}: AuthGateProps) {
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [bootstrapLabel, setBootstrapLabel] = useState("Operations Admin");
  const [issuedKey, setIssuedKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = apiKeyInput.trim();
    if (!trimmed) {
      setError("Enter an authorized workspace API key.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const testClient = new TwinApiClient(trimmed);
      await testClient.listScenarios();
      onAuthenticated(trimmed);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Authentication failed. Verify your key."
      );
    } finally {
      setBusy(false);
    }
  };

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const created = await TwinApiClient.bootstrapAdmin(
        bootstrapLabel.trim() || "Operations Admin"
      );
      setIssuedKey(created.api_key);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Bootstrap failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async () => {
    if (!issuedKey) return;
    await navigator.clipboard.writeText(issuedKey);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="min-h-screen cd-cosmos-canvas flex items-center justify-center p-6">
      <div className="w-full max-w-md rounded-[14px] border border-[#D8D5CC] dark:border-[#252F3D] bg-white/95 dark:bg-[#101827]/90 backdrop-blur-md p-7 shadow-[0_20px_60px_rgba(0,0,0,0.28)]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 text-[#080F1D] dark:text-[#F4F3EF]">
            <CloudDynastyEmblem size={28} />
            <div>
              <h1 className="font-dynasty text-xl font-semibold tracking-tight">
                Cloud Dynasty
              </h1>
              <p className="num text-[10px] uppercase tracking-[0.14em] text-[#8E6F38] dark:text-[#C8A96B]">
                Sovereign Access
              </p>
            </div>
          </div>
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#566378] dark:text-[#929CAB] hover:text-[#080F1D] dark:hover:text-[#F4F3EF] whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Sandbox Explorer
            </button>
          )}
        </div>
        <p className="mt-3 text-sm text-[#566378] dark:text-[#929CAB]">
          Sign in with an Analyst or Admin key for saved scenarios, grounded AI Q&amp;A, and Governance.
        </p>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-[10px] border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200"
          >
            {error}
          </div>
        )}

        {issuedKey ? (
          <div className="mt-5 space-y-4">
            <div className="rounded-[10px] border border-[#C8A96B]/50 bg-[#C8A96B]/10 p-3.5 text-xs text-[#6B5121] dark:text-[#E8D5AA]">
              Store this initial administrator API key in a password manager now. It is
              shown once and kept strictly in memory for this session.
            </div>
            <div className="flex items-center justify-between gap-2 rounded-[10px] border border-[#D8D5CC] dark:border-[#252F3D] bg-[#F4F3EF] dark:bg-[#080F1D] px-3 py-2">
              <code className="num text-xs text-[#080F1D] dark:text-[#F4F3EF] break-all">
                {issuedKey}
              </code>
              <button
                type="button"
                onClick={handleCopy}
                className="shrink-0 rounded-md border border-[#D8D5CC] dark:border-[#252F3D] px-2.5 py-1 text-xs font-medium text-[#080F1D] dark:text-[#D9E0E8] hover:bg-black/5 dark:hover:bg-white/5"
              >
                {copied ? (
                  <span className="inline-flex items-center gap-1">
                    <Check className="h-3.5 w-3.5" /> Copied
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1">
                    <Copy className="h-3.5 w-3.5" /> Copy
                  </span>
                )}
              </button>
            </div>
            <button
              type="button"
              onClick={() => onAuthenticated(issuedKey)}
              className="cd-btn-outline w-full border border-[#315D91] dark:border-[#C8A96B]/70 bg-[#080F1D] dark:bg-[#101827] px-4 py-2.5 text-sm font-medium text-[#F4F3EF] hover:bg-[#315D91] dark:hover:bg-[#18243A]"
            >
              Enter Control Center
            </button>
          </div>
        ) : authStatus.mode === "unclaimed" || authStatus.canBootstrap ? (
          <form onSubmit={handleBootstrap} className="mt-6 space-y-4">
            <p className="text-sm text-[#3E4A5C] dark:text-[#D9E0E8] leading-relaxed">
              This workspace has no administrator key yet. Claim ownership to
              generate a one-time Admin key.
            </p>
            <div>
              <label
                htmlFor="claim-label"
                className="block text-xs font-medium text-[#3E4A5C] dark:text-[#D9E0E8]"
              >
                Administrator Key Label
              </label>
              <input
                id="claim-label"
                type="text"
                value={bootstrapLabel}
                onChange={(e) => setBootstrapLabel(e.target.value)}
                className="mt-1.5 w-full rounded-[10px] border border-[#D8D5CC] dark:border-[#252F3D] bg-white dark:bg-[#080F1D] px-3 py-2 text-sm text-[#080F1D] dark:text-[#F4F3EF] focus:outline-none focus:ring-2 focus:ring-[#C8A96B]/60"
                required
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="cd-btn-outline w-full border border-[#315D91] dark:border-[#C8A96B]/70 bg-[#080F1D] dark:bg-[#101827] px-4 py-2.5 text-sm font-medium text-[#F4F3EF] hover:bg-[#315D91] dark:hover:bg-[#18243A] disabled:opacity-50"
            >
              {busy ? "Claiming Workspace..." : "Claim Workspace & Generate Key"}
            </button>
          </form>
        ) : (
          <form onSubmit={handleSignIn} className="mt-6 space-y-4">
            <div>
              <label
                htmlFor="workspace-key"
                className="block text-xs font-medium text-[#3E4A5C] dark:text-[#D9E0E8]"
              >
                Workspace API Key
              </label>
              <div className="relative mt-1.5">
                <KeyRound className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#929CAB]" />
                <input
                  id="workspace-key"
                  type="password"
                  autoComplete="off"
                  placeholder="cd_..."
                  value={apiKeyInput}
                  onChange={(e) => setApiKeyInput(e.target.value)}
                  className="num w-full rounded-[10px] border border-[#D8D5CC] dark:border-[#252F3D] bg-white dark:bg-[#080F1D] pl-9 pr-3 py-2 text-sm text-[#080F1D] dark:text-[#F4F3EF] focus:outline-none focus:ring-2 focus:ring-[#C8A96B]/60"
                  required
                />
              </div>
              <p className="mt-1.5 text-xs text-[#566378] dark:text-[#929CAB]">
                Held strictly in browser memory and never written to disk storage.
              </p>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="cd-btn-outline w-full border border-[#315D91] dark:border-[#C8A96B]/70 bg-[#080F1D] dark:bg-[#101827] px-4 py-2.5 text-sm font-medium text-[#F4F3EF] hover:bg-[#315D91] dark:hover:bg-[#18243A] disabled:opacity-50"
            >
              {busy ? "Verifying Credential..." : "Sign In"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
