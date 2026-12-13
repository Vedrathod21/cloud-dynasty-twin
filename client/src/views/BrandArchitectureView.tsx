import React, { useState } from "react";
import { ArrowUpRight, Check, Copy } from "lucide-react";
import entranceImg from "../../../src/assets/images/cloud_dynasty_entrance_1797149359500.jpg";
import lightRealmImg from "../../../src/assets/images/cloud_dynasty_light_realm_1797149359781.jpg";
import twinCoreImg from "../../../src/assets/images/cloud_dynasty_twin_core_1797149359110.jpg";
import { RunResponse } from "../api/client";
import { CloudDynastyEmblem, DynastyImage } from "../components/CloudDynastyEmblem";
import { Card, fmtMoney, fmtPct } from "../components/UiPrimitives";

export type NavTarget =
  | "overview"
  | "floor"
  | "supply"
  | "finance"
  | "scenarios"
  | "ai"
  | "governance"
  | "dynasty";

const PALETTE_SWATCHES = [
  { name: "Infinite Black", hex: "#030509", role: "Primary Canvas" },
  { name: "Midnight Navy", hex: "#080F1D", role: "Depth Layer" },
  { name: "Cloud Silver", hex: "#D9E0E8", role: "Intelligence" },
  { name: "Eternal Ivory", hex: "#F4F3EF", role: "Light Realm" },
  { name: "Royal Platinum", hex: "#AAB7C8", role: "Hairline Craft" },
  { name: "Dynasty Gold", hex: "#C8A96B", role: "Prestige Accent" },
  { name: "Cosmic Blue", hex: "#315D91", role: "Infinity" },
  { name: "Nebula Violet", hex: "#6550A0", role: "Atmospheric Depth" },
];

const IDENTITY_PRINCIPLES = [
  {
    num: "01",
    title: "Eternal",
    detail: "Timeless architectural restraint that stands independent of passing interface trends.",
  },
  {
    num: "02",
    title: "Celestial",
    detail: "Layered midnight depth, atmospheric stillness, and spatial clarity across horizons.",
  },
  {
    num: "03",
    title: "Sovereign",
    detail: "Decisive authority, disciplined hierarchy, and singular institutional identity.",
  },
  {
    num: "04",
    title: "Intelligent",
    detail: "Mathematical precision, deterministic rigor, and explainable operational foresight.",
  },
];

const ECOSYSTEM_DIVISIONS: Array<{
  index: string;
  title: string;
  summary: string;
  target: NavTarget;
}> = [
  {
    index: "01",
    title: "Digital Twin Floor",
    summary: "Real-time workstation OEE, staggered preventive maintenance, and shock propagation graphs.",
    target: "floor",
  },
  {
    index: "02",
    title: "Supply & ML Intelligence",
    summary: "Tier-2 vendor concentration mapping, alternate-source optimization, and 7-day stock-out risk.",
    target: "supply",
  },
  {
    index: "03",
    title: "Financial & LP Engine",
    summary: "180-day cash-flow velocity, mitigation NPV/ROI, Simplex LP mix, and safety-stock frontiers.",
    target: "finance",
  },
  {
    index: "04",
    title: "Explainable AI & Governance",
    summary: "Evidence-backed recommendations, grounded Gemini reasoning, RBAC keys, and signed webhooks.",
    target: "ai",
  },
];

export function BrandArchitectureView({
  runData,
  onNavigate,
}: {
  runData: RunResponse | null;
  onNavigate: (target: NavTarget) => void;
}) {
  const [copiedHex, setCopiedHex] = useState<string | null>(null);

  const copyColor = async (hex: string) => {
    try {
      await navigator.clipboard.writeText(hex);
      setCopiedHex(hex);
      setTimeout(() => setCopiedHex(null), 1600);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  return (
    <div className="space-y-14 pb-8">
      {/* 01 · THE ENTRANCE */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 flex flex-col justify-between rounded-[14px] border border-[#D8D5CC] dark:border-[#252F3D] bg-white/90 dark:bg-[#080F1D]/90 backdrop-blur-md p-7 sm:p-10">
          <div className="space-y-5">
            <div className="flex items-center gap-3 text-[#080F1D] dark:text-[#D9E0E8]">
              <CloudDynastyEmblem size={30} />
              <span className="num text-[11px] uppercase tracking-[0.16em] text-[#8E6F38] dark:text-[#C8A96B]">
                01 · The Entrance · The Dynasty Begins
              </span>
            </div>

            <h1 className="font-dynasty text-4xl sm:text-5xl font-semibold tracking-tight leading-[1.08] text-[#080F1D] dark:text-[#F4F3EF]">
              We were never made to fit the sky.{" "}
              <em className="font-normal italic text-[#315D91] dark:text-[#C8A96B]">
                We were made to redefine infinity.
              </em>
            </h1>

            <p className="max-w-xl text-sm sm:text-base leading-relaxed text-[#566378] dark:text-[#AAB7C8]">
              Beyond Boundaries, Beyond Time. Built on Vision, United by Purpose,
              Defined by Infinity — governing operational simulation, supply chain
              resilience, and capital allocation inside one sovereign architecture.
            </p>
          </div>

          <div className="mt-8 pt-6 border-t border-[#D8D5CC] dark:border-[#252F3D] flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate("overview")}
                className="cd-btn-outline inline-flex items-center gap-2 border border-[#315D91] dark:border-[#C8A96B]/70 bg-[#080F1D] dark:bg-[#101827] px-5 py-2.5 text-xs font-medium text-[#F4F3EF] hover:bg-[#315D91] dark:hover:bg-[#18243A] whitespace-nowrap shrink-0"
              >
                Enter Control Center <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate("scenarios")}
                className="cd-btn-outline inline-flex items-center gap-2 border border-[#D8D5CC] dark:border-[#252F3D] px-4 py-2.5 text-xs font-medium text-[#080F1D] dark:text-[#D9E0E8] hover:border-[#315D91] dark:hover:border-[#AAB7C8] whitespace-nowrap shrink-0"
              >
                Open Scenario Lab
              </button>
            </div>
            <span className="num text-[11px] uppercase tracking-[0.12em] text-[#566378] dark:text-[#929CAB]">
              Cloud Dynasty · Founding Philosophy
            </span>
          </div>
        </div>

        <div className="lg:col-span-5 relative overflow-hidden rounded-[14px] border border-[#D8D5CC] dark:border-[#252F3D] min-h-[280px]">
          <DynastyImage
            src={entranceImg}
            alt="Obsidian architectural spire above silver cloud strata beneath infinite cosmos"
            fallbackTitle="Cloud Dynasty Spire"
            className="h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#030509]/85 via-[#030509]/20 to-transparent" />
          <div className="absolute bottom-5 left-5 right-5 flex items-end justify-between gap-3">
            <div>
              <p className="num text-[10px] uppercase tracking-[0.14em] text-[#C8A96B]">
                Celestial Sovereignty
              </p>
              <p className="font-dynasty text-xl text-[#F4F3EF]">
                Royal in presence. Futuristic in execution.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 02 · THE IDENTITY */}
      <section className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4 pb-3 border-b border-[#D8D5CC] dark:border-[#252F3D]">
          <div>
            <p className="num text-[11px] uppercase tracking-[0.14em] text-[#8E6F38] dark:text-[#C8A96B]">
              02 · The Identity · The DNA of a Dynasty
            </p>
            <h2 className="font-dynasty text-3xl font-semibold text-[#080F1D] dark:text-[#F4F3EF]">
              Infinite Possibilities, One Eternal Dynasty
            </h2>
          </div>
          <p className="text-xs text-[#566378] dark:text-[#929CAB]">
            Eternal in identity · Never bound by temporary trends
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {IDENTITY_PRINCIPLES.map((p) => (
            <div
              key={p.num}
              className="pt-4 border-t border-[#D8D5CC] dark:border-[#252F3D] space-y-2"
            >
              <div className="font-dynasty text-3xl font-normal italic text-[#8E6F38] dark:text-[#C8A96B]">
                {p.num}
              </div>
              <h3 className="font-dynasty text-2xl font-semibold text-[#080F1D] dark:text-[#F4F3EF]">
                {p.title}
              </h3>
              <p className="text-xs leading-relaxed text-[#566378] dark:text-[#929CAB]">
                {p.detail}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* 03 · THE EMPIRE & 04 · THE CREATION */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-5 relative overflow-hidden rounded-[14px] border border-[#D8D5CC] dark:border-[#252F3D] min-h-[280px]">
          <DynastyImage
            src={twinCoreImg}
            alt="Precision dark architectural digital twin core connected by cosmic blue and gold pathways"
            fallbackTitle="Digital Twin Core"
            className="h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#030509]/85 via-[#030509]/15 to-transparent" />
          <div className="absolute bottom-5 left-5 right-5">
            <p className="num text-[10px] uppercase tracking-[0.14em] text-[#C8A96B]">
              04 · The Creation · Ideas Into Reality
            </p>
            <p className="font-dynasty text-2xl text-[#F4F3EF]">
              Operational Twin Architecture
            </p>
          </div>
        </div>

        <Card className="lg:col-span-7 flex flex-col justify-between">
          <div>
            <p className="num text-[11px] uppercase tracking-[0.14em] text-[#8E6F38] dark:text-[#C8A96B]">
              03 · The Empire · The Ecosystem
            </p>
            <h2 className="mt-1 font-dynasty text-3xl font-semibold text-[#080F1D] dark:text-[#F4F3EF]">
              Interconnected Operational Intelligence
            </h2>
          </div>

          <div className="mt-5 divide-y divide-[#E3E0D7] dark:divide-[#252F3D]">
            {ECOSYSTEM_DIVISIONS.map((div) => (
              <button
                key={div.index}
                type="button"
                onClick={() => onNavigate(div.target)}
                className="w-full py-3.5 first:pt-0 last:pb-0 flex items-center justify-between gap-4 text-left group"
              >
                <div className="flex items-baseline gap-4 min-w-0">
                  <span className="num text-xs text-[#8E6F38] dark:text-[#C8A96B] shrink-0">
                    {div.index}
                  </span>
                  <div className="min-w-0">
                    <div className="font-dynasty text-lg font-semibold text-[#080F1D] dark:text-[#F4F3EF] group-hover:text-[#315D91] dark:group-hover:text-[#C8A96B] transition-colors">
                      {div.title}
                    </div>
                    <p className="text-xs text-[#566378] dark:text-[#929CAB]">
                      {div.summary}
                    </p>
                  </div>
                </div>
                <ArrowUpRight className="h-4 w-4 shrink-0 text-[#929CAB] group-hover:text-[#080F1D] dark:group-hover:text-[#C8A96B] transition-colors" />
              </button>
            ))}
          </div>
        </Card>
      </section>

      {/* 05 · THE VISION — THE LIGHT REALM */}
      <section className="rounded-[14px] border border-[#D8D5CC] bg-[#F4F3EF] text-[#080F1D] overflow-hidden shadow-[0_20px_60px_rgba(0,0,0,0.22)]">
        <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-7 p-8 sm:p-11 flex flex-col justify-between gap-8">
            <div className="space-y-4">
              <p className="num text-[11px] uppercase tracking-[0.16em] text-[#315D91]">
                05 · The Vision · A Different Dimension
              </p>
              <h2 className="font-dynasty text-3xl sm:text-4xl font-semibold tracking-tight leading-tight text-[#080F1D]">
                Not everything extraordinary lives in darkness.{" "}
                <em className="font-normal italic text-[#315D91]">
                  Some things are born in light.
                </em>
              </h2>
              <p className="max-w-xl text-sm leading-relaxed text-[#465264]">
                A space dedicated to clarity, imagination, and the limitless
                possibilities of creation — where stochastic risk gives way to
                tested foresight before a single policy shifts on the floor.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={() => onNavigate("scenarios")}
                className="cd-btn-outline inline-flex items-center gap-2 border border-[#080F1D] bg-[#080F1D] px-5 py-2.5 text-xs font-medium text-[#F4F3EF] hover:bg-[#315D91] hover:border-[#315D91] whitespace-nowrap shrink-0"
              >
                Discover the Vision <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
              <span className="num text-[11px] text-[#566378]">
                Eternal Ivory Realm · #F4F3EF
              </span>
            </div>
          </div>

          <div className="lg:col-span-5 min-h-[260px]">
            <DynastyImage
              src={lightRealmImg}
              alt="Sunlit eternal ivory and brushed platinum architectural pavilion above serene white clouds"
              fallbackTitle="The Light Realm"
              variant="light"
              className="h-full w-full object-cover"
            />
          </div>
        </div>
      </section>

      {/* 06 · THE LEGACY — LIVE EVIDENCE & SIGNATURE PALETTE */}
      <section className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4 pb-3 border-b border-[#D8D5CC] dark:border-[#252F3D]">
          <div>
            <p className="num text-[11px] uppercase tracking-[0.14em] text-[#8E6F38] dark:text-[#C8A96B]">
              06 · The Legacy · Stories That Remain
            </p>
            <h2 className="font-dynasty text-3xl font-semibold text-[#080F1D] dark:text-[#F4F3EF]">
              Signature Palette &amp; Live Operational Benchmark
            </h2>
          </div>
          {runData && (
            <span className="num text-xs text-[#566378] dark:text-[#929CAB]">
              Active Twin ({runData.scenario.id}) · Fill{" "}
              {fmtPct(runData.summary.fill_rate?.mean ?? 0)} · Profit{" "}
              {fmtMoney(runData.summary.profit?.mean ?? 0)}
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
          {PALETTE_SWATCHES.map((sw) => (
            <button
              key={sw.hex}
              type="button"
              onClick={() => void copyColor(sw.hex)}
              className="group text-left rounded-[12px] border border-[#D8D5CC] dark:border-[#252F3D] bg-white/85 dark:bg-[#101827]/80 p-2.5 hover:border-[#315D91] dark:hover:border-[#C8A96B] transition-colors"
            >
              <div
                className="h-12 w-full rounded-[8px] border border-black/10 dark:border-white/10"
                style={{ backgroundColor: sw.hex }}
              />
              <div className="mt-2.5 text-xs font-medium text-[#080F1D] dark:text-[#F4F3EF] truncate">
                {sw.name}
              </div>
              <div className="mt-0.5 flex items-center justify-between gap-1 num text-[11px] text-[#566378] dark:text-[#929CAB]">
                <span>{copiedHex === sw.hex ? "Copied" : sw.hex}</span>
                {copiedHex === sw.hex ? (
                  <Check className="h-3 w-3 text-[#C8A96B]" />
                ) : (
                  <Copy className="h-3 w-3 opacity-0 group-hover:opacity-100 transition-opacity" />
                )}
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* 07 · THE CONNECTION & MANIFESTO */}
      <section className="rounded-[14px] border border-[#D8D5CC] dark:border-[#252F3D] bg-white/90 dark:bg-[#080F1D]/90 p-8 sm:p-10 text-center space-y-6">
        <div className="flex justify-center text-[#080F1D] dark:text-[#D9E0E8]">
          <CloudDynastyEmblem size={38} />
        </div>
        <div className="space-y-2">
          <p className="num text-[11px] uppercase tracking-[0.16em] text-[#8E6F38] dark:text-[#C8A96B]">
            07 · The Connection · The Dynasty Manifesto
          </p>
          <h2 className="font-dynasty text-3xl sm:text-5xl font-semibold tracking-tight text-[#080F1D] dark:text-[#F4F3EF]">
            Beyond Boundaries. Beyond Time.
          </h2>
          <p className="max-w-2xl mx-auto text-sm text-[#566378] dark:text-[#929CAB]">
            The Future Has No Ceiling · An Empire of Infinite Possibilities · Where
            Vision Becomes Legacy · Born Beyond the Ordinary.
          </p>
        </div>

        <div className="flex flex-wrap justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => onNavigate("overview")}
            className="cd-btn-outline border border-[#315D91] dark:border-[#C8A96B]/70 bg-[#080F1D] dark:bg-[#101827] px-5 py-2 text-xs font-medium text-[#F4F3EF] hover:bg-[#315D91] dark:hover:bg-[#18243A]"
          >
            Executive Overview
          </button>
          <button
            type="button"
            onClick={() => onNavigate("ai")}
            className="cd-btn-outline border border-[#D8D5CC] dark:border-[#252F3D] px-5 py-2 text-xs font-medium text-[#080F1D] dark:text-[#D9E0E8] hover:border-[#315D91] dark:hover:border-[#AAB7C8]"
          >
            AI Insights
          </button>
          <button
            type="button"
            onClick={() => onNavigate("governance")}
            className="cd-btn-outline border border-[#D8D5CC] dark:border-[#252F3D] px-5 py-2 text-xs font-medium text-[#080F1D] dark:text-[#D9E0E8] hover:border-[#315D91] dark:hover:border-[#AAB7C8]"
          >
            Governance &amp; Keys
          </button>
        </div>
      </section>
    </div>
  );
}
