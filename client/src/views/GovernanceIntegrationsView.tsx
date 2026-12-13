import React, { useEffect, useState } from "react";
import {
  ApiKeyRow,
  AuditRow,
  IntegrationsStatus,
  Role,
  TwinApiClient,
  WebhookDelivery,
  WebhookPublic,
} from "../api/client";
import {
  Card,
  ErrorBanner,
  SectionHeader,
  SkeletonGrid,
} from "../components/UiPrimitives";

export function GovernanceIntegrationsView({
  client,
}: {
  client: TwinApiClient;
}) {
  const [status, setStatus] = useState<IntegrationsStatus | null>(null);
  const [webhooks, setWebhooks] = useState<WebhookPublic[]>([]);
  const [deliveries, setDeliveries] = useState<WebhookDelivery[]>([]);
  const [keys, setKeys] = useState<ApiKeyRow[]>([]);
  const [audit, setAudit] = useState<AuditRow[]>([]);

  const [csvEntity, setCsvEntity] = useState<"suppliers" | "materials" | "products" | "workstations">("suppliers");
  const [csvText, setCsvText] = useState("");
  const [importMsg, setImportMsg] = useState<string | null>(null);

  const [whName, setWhName] = useState("");
  const [whUrl, setWhUrl] = useState("");
  const [keyLabel, setKeyLabel] = useState("");
  const [keyRole, setKeyRole] = useState<Role>("analyst");
  const [newIssuedSecret, setNewIssuedSecret] = useState<string | null>(null);

  const [adminRestricted, setAdminRestricted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadGovernance = async () => {
    setLoading(true);
    setError(null);
    setAdminRestricted(false);
    try {
      const st = await client.getIntegrationsStatus();
      setStatus(st);
      try {
        const [wh, k, au] = await Promise.all([
          client.listWebhooks(),
          client.listApiKeys(),
          client.listAudit(30),
        ]);
        setWebhooks(wh.webhooks);
        setDeliveries(wh.recent_deliveries);
        setKeys(k);
        setAudit(au);
      } catch (adminErr) {
        if (adminErr instanceof Error && adminErr.message.toLowerCase().includes("forbidden")) {
          setAdminRestricted(true);
        } else {
          setAdminRestricted(true);
        }
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load governance status."
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadGovernance();
  }, [client]);

  if (loading) return <SkeletonGrid count={3} />;
  if (error) return <ErrorBanner message={error} onRetry={loadGovernance} />;
  if (!status) return null;

  return (
    <div className="space-y-6">
      <SectionHeader
        kicker="07 · Governance & Integrations"
        title="Enterprise Integrations & Security Governance"
        subtitle="ERPNext calibration, CSV master-data import/export, signed webhooks, RBAC API keys, and audit logs"
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                ERPNext Calibration Connector
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {status.erpnext.configured
                  ? `Connected · ${status.erpnext.base_url} (${
                      status.erpnext.has_credentials ? "Auth ready" : "Missing credentials"
                    })`
                  : "Standalone mode (ERPNEXT_URL unset)"}
              </p>
            </div>
            <button
              type="button"
              disabled={!status.erpnext.configured || adminRestricted}
              onClick={async () => {
                try {
                  const res = await client.syncErpNext(true);
                  setImportMsg(
                    `ERPNext dry-run returned ${res.calibrations.length} calibrations.`
                  );
                } catch (err) {
                  setImportMsg(
                    err instanceof Error ? err.message : "ERPNext sync failed."
                  );
                }
              }}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 disabled:opacity-50"
            >
              Dry-Run Sync
            </button>
          </div>

          <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Master-Data CSV Export / Import
              </h4>
              <button
                type="button"
                onClick={async () => {
                  const csv = await client.exportMasterData(csvEntity, "csv");
                  setCsvText(typeof csv === "string" ? csv : JSON.stringify(csv, null, 2));
                }}
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Load Current {csvEntity} CSV
              </button>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={csvEntity}
                onChange={(e) =>
                  setCsvEntity(
                    e.target.value as
                      | "suppliers"
                      | "materials"
                      | "products"
                      | "workstations"
                  )
                }
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="suppliers">suppliers</option>
                <option value="materials">materials</option>
                <option value="products">products</option>
                <option value="workstations">workstations</option>
              </select>
              <button
                type="button"
                disabled={adminRestricted || !csvText.trim()}
                onClick={async () => {
                  try {
                    const res = await client.importMasterData({
                      entity: csvEntity,
                      csv: csvText,
                      dry_run: true,
                    });
                    setImportMsg(
                      `Dry-run validated ${res.processed} ${res.entity} rows.`
                    );
                  } catch (err) {
                    setImportMsg(
                      err instanceof Error ? err.message : "CSV validation failed."
                    );
                  }
                }}
                className="cd-btn-outline border border-[#315D91] dark:border-[#C8A96B]/65 bg-[#080F1D] dark:bg-[#101827] px-3 py-1.5 text-xs font-medium text-[#F4F3EF] disabled:opacity-50"
              >
                Validate CSV (Dry Run)
              </button>
            </div>
            <textarea
              rows={4}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              placeholder="Click 'Load Current CSV' or paste master-data CSV..."
              className="num w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5 text-xs text-slate-900 dark:text-slate-100"
            />
            {importMsg && (
              <p className="text-xs text-blue-700 dark:text-blue-400">{importMsg}</p>
            )}
          </div>
        </Card>

        <Card>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            API Key Management & RBAC
          </h3>
          {adminRestricted ? (
            <p className="mt-2 text-xs text-[#566378] dark:text-[#929CAB]">
              {client.isGuest
                ? "Sandbox Explorer can inspect integration status and export CSV master data on the left. API key issuance, webhooks, and audit logs require signing in with an Admin key."
                : "Signed-in key does not hold admin permissions. API key issuance, webhooks, and audit logs require an admin credential."}
            </p>
          ) : (
            <div className="mt-3 space-y-4">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!keyLabel.trim()) return;
                  const created = await client.createApiKey(
                    keyLabel.trim(),
                    keyRole
                  );
                  setNewIssuedSecret(created.api_key);
                  setKeyLabel("");
                  setKeys(await client.listApiKeys());
                }}
                className="flex flex-wrap gap-2"
              >
                <input
                  type="text"
                  placeholder="Key label (e.g. Ops Analyst)"
                  value={keyLabel}
                  onChange={(e) => setKeyLabel(e.target.value)}
                  className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                />
                <select
                  value={keyRole}
                  onChange={(e) => setKeyRole(e.target.value as Role)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value="viewer">viewer</option>
                  <option value="analyst">analyst</option>
                  <option value="admin">admin</option>
                </select>
                <button
                  type="submit"
                  className="cd-btn-outline border border-[#315D91] dark:border-[#C8A96B]/65 bg-[#080F1D] dark:bg-[#101827] px-3 py-1.5 text-xs font-medium text-[#F4F3EF]"
                >
                  Issue Key
                </button>
              </form>

              {newIssuedSecret && (
                <div className="rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/30 p-2.5 text-xs text-amber-900 dark:text-amber-200">
                  New key (copy now): <code className="num">{newIssuedSecret}</code>
                </div>
              )}

              <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {keys.map((k) => (
                  <div key={k.id} className="py-2 flex items-center justify-between gap-2">
                    <div>
                      <span className="font-medium text-slate-900 dark:text-slate-100">
                        {k.label}
                      </span>{" "}
                      <span className="num text-slate-500 dark:text-slate-400">
                        · {k.role} · {k.id}
                      </span>
                    </div>
                    {k.revoked_at ? (
                      <span className="text-slate-400">Revoked</span>
                    ) : (
                      <button
                        type="button"
                        onClick={async () => {
                          await client.revokeApiKey(k.id);
                          setKeys(await client.listApiKeys());
                        }}
                        className="text-rose-600 dark:text-rose-400 hover:underline"
                      >
                        Revoke
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </Card>
      </div>

      {!adminRestricted && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Outbound HMAC Webhooks ({webhooks.length})
            </h3>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!whName.trim() || !whUrl.trim()) return;
                await client.createWebhook({
                  name: whName.trim(),
                  url: whUrl.trim(),
                  events: ["run.completed", "job.completed"],
                });
                setWhName("");
                setWhUrl("");
                const w = await client.listWebhooks();
                setWebhooks(w.webhooks);
                setDeliveries(w.recent_deliveries);
              }}
              className="mt-3 flex flex-wrap gap-2"
            >
              <input
                type="text"
                placeholder="Name"
                value={whName}
                onChange={(e) => setWhName(e.target.value)}
                className="w-36 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
              />
              <input
                type="url"
                placeholder="https://erp.example.com/hook"
                value={whUrl}
                onChange={(e) => setWhUrl(e.target.value)}
                className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
              />
              <button
                type="submit"
                className="cd-btn-outline border border-[#315D91] dark:border-[#C8A96B]/65 bg-[#080F1D] dark:bg-[#101827] px-3 py-1.5 text-xs font-medium text-[#F4F3EF]"
              >
                Register
              </button>
            </form>
            <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {webhooks.length === 0 ? (
                <p className="text-slate-500 dark:text-slate-400 py-2">
                  No webhook subscriptions configured.
                </p>
              ) : (
                webhooks.map((w) => (
                  <div key={w.id} className="py-2 flex items-center justify-between gap-2">
                    <div className="truncate">
                      <span className="font-medium text-slate-900 dark:text-slate-100">
                        {w.name}
                      </span>{" "}
                      <span className="text-slate-500 dark:text-slate-400">
                        {w.url}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={async () => {
                          await client.testWebhook(w.id);
                          const res = await client.listWebhooks();
                          setDeliveries(res.recent_deliveries);
                        }}
                        className="text-blue-600 dark:text-blue-400 hover:underline"
                      >
                        Test
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await client.deleteWebhook(w.id);
                          const res = await client.listWebhooks();
                          setWebhooks(res.webhooks);
                        }}
                        className="text-rose-600 dark:text-rose-400 hover:underline"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))
              )}
              {deliveries.length > 0 && (
                <p className="pt-2 text-[11px] text-slate-500 dark:text-slate-400">
                  Latest delivery: {deliveries[0].event} ·{" "}
                  {deliveries[0].success ? "Delivered" : deliveries[0].error ?? "Failed"}
                </p>
              )}
            </div>
          </Card>

          <Card>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Security & Operations Audit Log
            </h3>
            <div className="mt-3 max-h-60 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                    <th className="py-1.5 pr-2 font-medium">Action</th>
                    <th className="py-1.5 pr-2 font-medium">Actor</th>
                    <th className="py-1.5 font-medium">Detail</th>
                  </tr>
                </thead>
                <tbody>
                  {audit.map((a) => (
                    <tr
                      key={a.id}
                      className="border-b border-slate-100 dark:border-slate-800/60"
                    >
                      <td className="py-1.5 pr-2 font-mono text-slate-900 dark:text-slate-100">
                        {a.action}
                      </td>
                      <td className="py-1.5 pr-2 text-slate-600 dark:text-slate-400">
                        {a.actor} ({a.role})
                      </td>
                      <td className="py-1.5 text-slate-600 dark:text-slate-400 truncate max-w-[200px]">
                        {a.detail}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
