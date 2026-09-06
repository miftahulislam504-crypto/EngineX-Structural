"use client";

import { useEffect, useMemo, useState } from "react";
import { useElementsStore } from "@/lib/elements/useElementsStore";
import { useLibraryStore } from "@/lib/library/useLibraryStore";
import { runFootingDesign, type FootingDesignReport } from "@/lib/design/footingDesign";
import type { ColumnElement, FootingElement } from "@/lib/types/element";
import { generateFootingDetailing } from "@/lib/detailing/generateFootingDetailing";
import { useDetailingStore } from "@/lib/detailing/useDetailingStore";
import { persistDesignResult } from "@/lib/design/firestore";
import { persistDetailingResult } from "@/lib/detailing/firestore";
import { useProjectIdStore } from "@/lib/projects/useProjectIdStore";
import { useAnalysisResultStore } from "@/lib/analysis/useAnalysisResultStore";
import { lookupFootingColumnReaction } from "@/lib/design/footingColumnReactionLookup";
import { useFoundationSettingsStore } from "@/lib/design/useFoundationSettingsStore";
import {
  fetchFoundationSettings,
  saveFoundationSettings,
} from "@/lib/design/foundationSettingsFirestore";

function fmt(v: number, decimals = 1): string {
  return Number.isFinite(v) ? v.toFixed(decimals) : "—";
}

/**
 * Phase 6e — Footing Design panel। ACI 318-19 Chapter 13. এই app
 * কোনো geotechnical analysis করে না — allowable bearing pressure
 * geotechnical report থেকে ইঞ্জিনিয়ার সরবরাহ করেন (project-wide
 * ডিফল্ট হিসেবে সেভ করা যায়, প্রতিটা ফুটিং এ override করার সুযোগও
 * থাকে)।
 *
 * Phase 6f — Column axial reaction (service ও factored) এখন
 * geometry-matching দিয়ে auto-fill করা যায় (footingColumnReactionLookup.ts):
 * প্রতিবার "Fill from Analysis" চাপলে সর্বশেষ Linear Static run এর
 * reaction store (useAnalysisResultStore) থেকে matched column-এর
 * axial reaction টেনে আনা হয়। যেহেতু একই store এ একবারে একটাই run-এর
 * ডেটা থাকে, service (ASD combo) ও factored (LRFD combo) — দুটো
 * আলাদা "Fill" বাটন, ইঞ্জিনিয়ারকে দুইবার Analysis panel এ গিয়ে
 * উপযুক্ত combination দিয়ে রান করে ফিরে আসতে হয়। Auto-fill সবসময়
 * override করা যায় — ম্যাচ না পাওয়া গেলে (elements sync মিসম্যাচ,
 * বা model এ ভিন্ন geometry) ফিল্ড খালি/অপরিবর্তিত থাকে এবং একটা
 * সতর্কতা দেখানো হয়, silently ভুল মান বসানো হয় না।
 */
export function FootingDesignPanel() {
  const elements = useElementsStore((s) => s.elements);
  const materials = useLibraryStore((s) => s.materialLibrary.materials);
  const setDetailingResult = useDetailingStore((s) => s.setResult);
  const projectId = useProjectIdStore((s) => s.projectId);

  const footings = useMemo(
    () => elements.filter((e): e is FootingElement => e.category === "footing"),
    [elements]
  );
  const columns = useMemo(
    () => elements.filter((e): e is ColumnElement => e.category === "column"),
    [elements]
  );

  const [selectedFootingId, setSelectedFootingId] = useState<string>("");
  const selectedFooting = footings.find((f) => f.elementId === selectedFootingId) ?? null;
  const footingMaterial = selectedFooting
    ? materials.find((m) => m.materialId === selectedFooting.materialId)
    : undefined;
  const isConcrete = footingMaterial?.type === "concrete";

  // Phase 6f — সর্বশেষ Linear Static run এর reaction ডেটা ও কোন
  // combination দিয়ে run হয়েছে তার লেবেল (AnalysisPanel এ combination
  // নাম sourceAnalysisType এ embed করা হয়, দেখুন useAnalysisResultStore.ts)।
  const reactionForces = useAnalysisResultStore((s) => s.reactionForces);
  const analysisNodes = useAnalysisResultStore((s) => s.nodes);
  const reactionSourceLabel = useAnalysisResultStore((s) => s.sourceAnalysisType);
  const [fillMessage, setFillMessage] = useState<string | null>(null);

  // Phase 6f — project-wide default allowable bearing pressure।
  // প্রথমবার panel mount হলে Firestore থেকে fetch করা হয় (Load Store
  // এর মতো fully client-reflected global store না — এই সেটিং শুধু
  // এই panel এই ব্যবহৃত, তাই lazy fetch যথেষ্ট, app-wide subscription
  // দরকার নেই)।
  const foundationSettings = useFoundationSettingsStore((s) => s.settings);
  const setFoundationSettings = useFoundationSettingsStore((s) => s.setSettings);
  const foundationSettingsLoading = useFoundationSettingsStore((s) => s.isLoading);
  const setFoundationSettingsLoading = useFoundationSettingsStore((s) => s.setLoading);
  const [bearingOverridden, setBearingOverridden] = useState(false);

  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    setFoundationSettingsLoading(true);
    fetchFoundationSettings(projectId)
      .then((settings) => {
        if (cancelled) return;
        setFoundationSettings(settings);
      })
      .catch((e) => console.error("Failed to fetch foundation settings:", e))
      .finally(() => {
        if (!cancelled) setFoundationSettingsLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  const [servicePointLoadKN, setServicePointLoadKN] = useState("");
  const [factoredPointLoadKN, setFactoredPointLoadKN] = useState("");
  const [allowableBearingPressureKPa, setAllowableBearingPressureKPa] = useState("");
  const [isSquareFooting, setIsSquareFooting] = useState(true);
  const [columnWidthMm, setColumnWidthMm] = useState("400");
  const [columnDepthMm, setColumnDepthMm] = useState("400");
  const [effectiveCoverMm, setEffectiveCoverMm] = useState("75");

  // Project-wide default bearing pressure লোড হলে, ইঞ্জিনিয়ার এখনো
  // ম্যানুয়ালি override না করা থাকলে সেটাই field এ বসিয়ে দেওয়া হয়।
  // bearingOverridden true হয়ে গেলে (ইঞ্জিনিয়ার নিজে টাইপ করেছেন)
  // আর কখনো silently overwrite করা হয় না।
  useEffect(() => {
    if (bearingOverridden) return;
    if (foundationSettings) {
      setAllowableBearingPressureKPa(String(foundationSettings.defaultAllowableBearingPressureKPa));
    }
  }, [foundationSettings, bearingOverridden]);

  async function handleSaveAsProjectDefault() {
    if (!projectId) return;
    const value = Number(allowableBearingPressureKPa);
    if (!Number.isFinite(value) || value <= 0) return;
    const settings = { defaultAllowableBearingPressureKPa: value };
    try {
      await saveFoundationSettings(projectId, settings);
      setFoundationSettings(settings);
      setBearingOverridden(false); // এখন থেকে এটাই নতুন project default, override অবস্থা রিসেট
    } catch (e) {
      console.error("Failed to save foundation settings:", e);
    }
  }

  function handleFillReaction(target: "service" | "factored") {
    if (!selectedFooting) return;
    if (!analysisNodes || !reactionForces) {
      setFillMessage("সর্বশেষ কোনো Linear Static analysis run পাওয়া যায়নি। আগে Analysis panel থেকে একটা run করুন।");
      return;
    }
    const match = lookupFootingColumnReaction(selectedFooting, columns, analysisNodes, reactionForces);
    if (!match) {
      setFillMessage(
        "এই footing এর সাথে মেলে এমন কোনো column base reaction পাওয়া যায়নি — geometry মিলছে না, তাই মান ম্যানুয়ালি দিন।"
      );
      return;
    }
    if (target === "service") {
      setServicePointLoadKN(match.axialReactionKN.toFixed(2));
    } else {
      setFactoredPointLoadKN(match.axialReactionKN.toFixed(2));
    }
    setFillMessage(
      `"${match.matchedColumnLabel}" কলাম থেকে ${match.axialReactionKN.toFixed(2)} kN বসানো হয়েছে (উৎস: ${
        reactionSourceLabel ?? "সর্বশেষ run"
      })। এই মান সঠিক combination থেকে এসেছে কিনা যাচাই করুন।`
    );
  }

  const [report, setReport] = useState<FootingDesignReport | null>(null);

  function handleRunDesign() {
    if (!selectedFooting || !footingMaterial || footingMaterial.type !== "concrete") return;
    const fy = footingMaterial.rebarFy ?? 414;
    const fc = footingMaterial.fc;

    const input = {
      elementLabel: selectedFooting.label,
      servicePointLoadKN: Number(servicePointLoadKN) || 0,
      factoredPointLoadKN: Number(factoredPointLoadKN) || 0,
      allowableBearingPressureKPa: Number(allowableBearingPressureKPa) || 0,
      isSquareFooting,
      columnWidthMm: Number(columnWidthMm) || 400,
      columnDepthMm: Number(columnDepthMm) || 400,
      thicknessMm: selectedFooting.thickness,
      effectiveCoverMm: Number(effectiveCoverMm) || 75,
      fcMPa: fc,
      fyMPa: fy,
    };
    const result = runFootingDesign(input);
    setReport(result);
    setDetailingSent(false);
    if (projectId) {
      persistDesignResult(projectId, {
        elementId: selectedFooting.elementId,
        elementLabel: selectedFooting.label,
        elementCategory: "footing",
        status: result.overallStatus === "error" ? "fail" : result.overallStatus,
        detail: { input, report: result },
      }).catch((e) => console.error("Failed to persist footing design result:", e));
    }
  }

  const [detailingBarDiameterMm, setDetailingBarDiameterMm] = useState("16");
  const [detailingSent, setDetailingSent] = useState(false);

  function handleSendToDetailing() {
    if (!selectedFooting || !report) return;
    const detailing = generateFootingDetailing({
      elementId: selectedFooting.elementId,
      elementLabel: selectedFooting.label,
      effectiveCoverMm: Number(effectiveCoverMm) || 75,
      barDiameterMm: Number(detailingBarDiameterMm) || 16,
      report,
    });
    setDetailingResult(detailing);
    setDetailingSent(true);
    if (projectId) {
      persistDetailingResult(projectId, detailing).catch((e) =>
        console.error("Failed to persist footing detailing result:", e)
      );
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-sm font-medium text-text-primary mb-1">Footing Design</h3>
        <p className="text-xs text-text-muted mb-3">
          ACI 318-19 Chapter 13 — soil bearing sizing, flexural design, one-way and punching shear.
        </p>
        <p className="text-xs text-status-holdText bg-status-holdBg border border-status-holdBorder rounded-md px-2.5 py-2 mb-2">
          This app does not perform geotechnical analysis — enter the allowable bearing pressure from your
          geotechnical report, and the column reaction from the Analysis results (column base end force).
        </p>

        <label className="block text-xs text-text-muted mb-1">Footing</label>
        <select
          value={selectedFootingId}
          onChange={(e) => {
            setSelectedFootingId(e.target.value);
            setReport(null);
          }}
          className="w-full rounded-md bg-surface-card border border-surface-border text-text-primary text-sm px-2.5 py-2 mb-2"
        >
          <option value="">Select a footing...</option>
          {footings.map((f) => (
            <option key={f.elementId} value={f.elementId}>
              {f.label}
            </option>
          ))}
        </select>

        {selectedFooting && !isConcrete && (
          <p className="text-xs text-status-holdText bg-status-holdBg border border-status-holdBorder rounded-md px-2.5 py-2 mb-2">
            This footing&apos;s material is not concrete — RC design does not apply.
          </p>
        )}
      </div>

      {selectedFooting && isConcrete && (
        <>
          <p className="text-xs text-text-muted">Thickness: {selectedFooting.thickness}mm (from element)</p>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs text-text-muted mb-1">Service Axial Load Pa (kN)</label>
              <div className="flex gap-1">
                <input
                  type="number"
                  step="any"
                  value={servicePointLoadKN}
                  onChange={(e) => setServicePointLoadKN(e.target.value)}
                  placeholder="unfactored"
                  className="w-full rounded-md bg-surface-card border border-surface-border text-text-primary text-xs px-2 py-1.5"
                />
                <button
                  type="button"
                  onClick={() => handleFillReaction("service")}
                  title="Fill from the most recent Linear Static analysis run (use an ASD/service combination)"
                  className="shrink-0 rounded-md border border-surface-border px-2 text-xs text-text-muted hover:text-text-primary"
                >
                  Fill
                </button>
              </div>
            </div>
            <div>
              <label className="block text-xs text-text-muted mb-1">Factored Axial Load Pu (kN)</label>
              <div className="flex gap-1">
                <input
                  type="number"
                  step="any"
                  value={factoredPointLoadKN}
                  onChange={(e) => setFactoredPointLoadKN(e.target.value)}
                  className="w-full rounded-md bg-surface-card border border-surface-border text-text-primary text-xs px-2 py-1.5"
                />
                <button
                  type="button"
                  onClick={() => handleFillReaction("factored")}
                  title="Fill from the most recent Linear Static analysis run (use an LRFD combination)"
                  className="shrink-0 rounded-md border border-surface-border px-2 text-xs text-text-muted hover:text-text-primary"
                >
                  Fill
                </button>
              </div>
            </div>
          </div>

          {fillMessage && (
            <p className="text-xs text-text-muted bg-surface-card border border-surface-border rounded-md px-2.5 py-2">
              {fillMessage}
              {reactionSourceLabel && <> Last run: {reactionSourceLabel}.</>}
            </p>
          )}

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs text-text-muted mb-1">
                Allowable Bearing Pressure qa (kPa){" "}
                {!bearingOverridden && foundationSettings && !foundationSettingsLoading && (
                  <span className="text-text-muted">(project default)</span>
                )}
              </label>
              <div className="flex gap-1">
                <input
                  type="number"
                  step="any"
                  value={allowableBearingPressureKPa}
                  onChange={(e) => {
                    setAllowableBearingPressureKPa(e.target.value);
                    setBearingOverridden(true);
                  }}
                  placeholder="from geotech report"
                  className="w-full rounded-md bg-surface-card border border-surface-border text-text-primary text-xs px-2 py-1.5"
                />
                <button
                  type="button"
                  onClick={handleSaveAsProjectDefault}
                  title="Save this value as the project-wide default for all footings"
                  className="shrink-0 rounded-md border border-surface-border px-2 text-xs text-text-muted hover:text-text-primary"
                >
                  Set default
                </button>
              </div>
            </div>
            <div>
              <label className="block text-xs text-text-muted mb-1">Effective Cover (mm)</label>
              <input
                type="number"
                step="any"
                value={effectiveCoverMm}
                onChange={(e) => setEffectiveCoverMm(e.target.value)}
                className="w-full rounded-md bg-surface-card border border-surface-border text-text-primary text-xs px-2 py-1.5"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs text-text-muted mb-1">Column Width (mm)</label>
              <input
                type="number"
                step="any"
                value={columnWidthMm}
                onChange={(e) => setColumnWidthMm(e.target.value)}
                className="w-full rounded-md bg-surface-card border border-surface-border text-text-primary text-xs px-2 py-1.5"
              />
            </div>
            <div>
              <label className="block text-xs text-text-muted mb-1">Column Depth (mm)</label>
              <input
                type="number"
                step="any"
                value={columnDepthMm}
                onChange={(e) => setColumnDepthMm(e.target.value)}
                className="w-full rounded-md bg-surface-card border border-surface-border text-text-primary text-xs px-2 py-1.5"
              />
            </div>
          </div>

          <label className="flex items-center gap-1.5 text-xs text-text-secondary">
            <input
              type="checkbox"
              checked={isSquareFooting}
              onChange={(e) => setIsSquareFooting(e.target.checked)}
            />
            Square footing
          </label>

          <button
            type="button"
            onClick={handleRunDesign}
            className="w-full rounded-md bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium py-2 transition-colors"
          >
            ▶ Run Footing Design
          </button>

          {report && (
            <div className="rounded-md bg-surface border border-surface-border px-3 py-2.5 space-y-2">
              <div>
                <label className="block text-xs text-text-muted mb-1">Mesh Bar Diameter (mm)</label>
                <input
                  type="number"
                  step="any"
                  value={detailingBarDiameterMm}
                  onChange={(e) => setDetailingBarDiameterMm(e.target.value)}
                  className="w-full rounded-md bg-surface-card border border-surface-border text-text-primary text-xs px-2 py-1.5"
                />
              </div>
              <button
                type="button"
                onClick={handleSendToDetailing}
                className="w-full rounded-md bg-status-activeText hover:opacity-90 text-white text-sm font-medium py-2 transition-colors"
              >
                {detailingSent ? "✓ Sent to Detailing Model" : "🔩 Send to Detailing Model"}
              </button>
            </div>
          )}
        </>
      )}

      {report && <FootingDesignReportView report={report} />}
    </div>
  );
}

function FootingDesignReportView({ report }: { report: FootingDesignReport }) {
  const statusStyle =
    report.overallStatus === "ok"
      ? "bg-status-activeBg border-status-activeBorder text-status-activeText"
      : report.overallStatus === "warning"
        ? "bg-status-holdBg border-status-holdBorder text-status-holdText"
        : "bg-red-50 border-red-200 text-red-600";
  const statusIcon = report.overallStatus === "ok" ? "✓" : report.overallStatus === "warning" ? "⚠" : "✗";

  return (
    <div className="space-y-3">
      <div className={`rounded-md border px-3 py-2.5 ${statusStyle}`}>
        <p className="text-xs font-medium">
          {statusIcon} {report.elementLabel} — {report.overallStatus.toUpperCase()}
        </p>
      </div>

      <div className="rounded-md bg-surface border border-surface-border px-3 py-2.5 space-y-1">
        <p className="text-xs text-text-muted font-medium mb-1">Sizing (Soil Bearing)</p>
        <p className="text-xs text-text-secondary">
          Required: {report.sizing.widthMm}mm × {report.sizing.lengthMm}mm (area {fmt(report.sizing.requiredAreaM2, 2)}m²)
        </p>
        <p className="text-xs text-text-secondary">Net allowable pressure: {fmt(report.sizing.netAllowablePressureKPa)} kPa</p>
      </div>

      <div className="rounded-md bg-surface border border-surface-border px-3 py-2.5 space-y-1">
        <p className="text-xs text-text-muted font-medium mb-1">Flexural Reinforcement</p>
        <p className="text-xs text-text-secondary">
          Direction X: As = {fmt(report.flexuralDesignX.governingAsMm2, 0)} mm²/m (M = {fmt(report.momentX.momentKNmPerM)}
          kN·m/m)
        </p>
        <p className="text-xs text-text-secondary">
          Direction Z: As = {fmt(report.flexuralDesignZ.governingAsMm2, 0)} mm²/m (M = {fmt(report.momentZ.momentKNmPerM)}
          kN·m/m)
        </p>
      </div>

      <div className="rounded-md bg-surface border border-surface-border px-3 py-2.5 space-y-1">
        <p className="text-xs text-text-muted font-medium mb-1">One-Way Shear</p>
        <p className="text-xs text-text-secondary">
          Direction X: Vu = {fmt(report.oneWayShearX.factoredShearKNPerM)} kN/m, φVc ={" "}
          {fmt(report.oneWayShearX.phiVcKNPerM)} kN/m — {report.oneWayShearX.adequate ? "OK" : "NOT adequate"}
        </p>
        <p className="text-xs text-text-secondary">
          Direction Z: Vu = {fmt(report.oneWayShearZ.factoredShearKNPerM)} kN/m, φVc ={" "}
          {fmt(report.oneWayShearZ.phiVcKNPerM)} kN/m — {report.oneWayShearZ.adequate ? "OK" : "NOT adequate"}
        </p>
      </div>

      <div className="rounded-md bg-surface border border-surface-border px-3 py-2.5 space-y-1">
        <p className="text-xs text-text-muted font-medium mb-1">Punching Shear</p>
        <p className="text-xs text-text-secondary">
          φVc = {fmt(report.punchingShear.phiVcKN)} kN — utilization{" "}
          {Number.isFinite(report.punchingShear.utilizationRatio)
            ? `${(report.punchingShear.utilizationRatio * 100).toFixed(0)}%`
            : "—"}{" "}
          ({report.punchingShear.adequate ? "adequate" : "NOT adequate"})
        </p>
      </div>

      {report.allWarnings.length > 0 && (
        <div className="rounded-md bg-surface border border-surface-border px-3 py-2.5 space-y-1.5">
          <p className="text-xs text-text-muted font-medium">Warnings:</p>
          {report.allWarnings.map((w, i) => (
            <p key={i} className="text-xs text-status-holdText leading-relaxed">
              {w}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
