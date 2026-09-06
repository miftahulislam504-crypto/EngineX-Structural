/**
 * Footing ↔ Column Reaction Lookup (Phase 6f)
 *
 * FootingElement এ কোনো explicit columnId/linkedColumnId ফিল্ড নেই
 * (element.ts দেখুন — শুধু location: Point3D)। সম্পর্কটা geometry
 * দিয়ে ধরা হয়, ঠিক Hub থেকে যেভাবে আসে — একটা কলামের base point
 * (startPoint, যেহেতু Y কমই থাকে base এ) footing এর location এর
 * সাথে মিলবে। এই একই coordinate-matching pattern
 * nodeDisplacementLookup.ts এ ব্যবহৃত হয়েছে (3-decimal-rounded key,
 * backend NodeGraph.index_of() এর সাথে সামঞ্জস্যপূর্ণ)।
 */

import type { ColumnElement, FootingElement } from "@/lib/types/element";
import type { AnalysisNode, ReactionForce } from "@/lib/analysis/runAnalysis";

const COORD_DECIMALS = 3;

function coordKey(x: number, y: number, z: number): string {
  return `${x.toFixed(COORD_DECIMALS)},${y.toFixed(COORD_DECIMALS)},${z.toFixed(COORD_DECIMALS)}`;
}

/**
 * একটা footing এর location এর সবচেয়ে কাছের column খুঁজে বের করে
 * (X-Z প্লেনে, since footing base level এ বসে কিন্তু column এর
 * startPoint/endPoint এর Y একদম footing location.y এর সমান নাও হতে
 * পারে সামান্য modeling ভিন্নতায়) — tolerance 50mm (0.05m), সাধারণ
 * column-to-footing offset (pedestal ইত্যাদি) এর চেয়ে ছোট রাখা হয়েছে
 * যাতে ভুল column ম্যাচ না হয়।
 */
const MATCH_TOLERANCE_M = 0.05;

export function findColumnForFooting(
  footing: FootingElement,
  columns: ColumnElement[]
): ColumnElement | null {
  let closest: ColumnElement | null = null;
  let closestDistSq = Infinity;

  for (const col of columns) {
    // কলামের যে প্রান্ত footing এর Y এর কাছাকাছি সেটাই base ধরা হচ্ছে
    const base =
      Math.abs(col.startPoint.y - footing.location.y) <= Math.abs(col.endPoint.y - footing.location.y)
        ? col.startPoint
        : col.endPoint;
    const dx = base.x - footing.location.x;
    const dz = base.z - footing.location.z;
    const distSq = dx * dx + dz * dz;
    if (distSq < closestDistSq) {
      closestDistSq = distSq;
      closest = col;
    }
  }

  if (closest && Math.sqrt(closestDistSq) <= MATCH_TOLERANCE_M) return closest;
  return null;
}

export interface FootingReactionLookupResult {
  /** kN, vertical (Y-direction) reaction — sign convention backend/ReactionLayer এর মতোই (compression/downward reaction সাধারণত ধনাত্মক ধরা হয়, নিচে magnitude নেওয়া হয়েছে যেহেতু bearing pressure সবসময় ধনাত্মক)। */
  axialReactionKN: number;
  matchedColumnLabel: string;
}

/**
 * একটা footing এর জন্য column base reaction খুঁজে বের করে —
 * geometry দিয়ে column ম্যাচ করে, তারপর সেই column-base coordinate
 * দিয়ে nodes[] এ index খুঁজে, সেই index এর reactionForces থেকে fy
 * নেয়। কোনো ধাপে মিল না পেলে null (ভুল/আন্দাজ করা মান দেখানোর বদলে
 * — ইঞ্জিনিয়ারকে জানানো উচিত যে auto-fill সম্ভব হয়নি)।
 */
export function lookupFootingColumnReaction(
  footing: FootingElement,
  columns: ColumnElement[],
  nodes: AnalysisNode[],
  reactionForces: ReactionForce[]
): FootingReactionLookupResult | null {
  const column = findColumnForFooting(footing, columns);
  if (!column) return null;

  const base =
    Math.abs(column.startPoint.y - footing.location.y) <= Math.abs(column.endPoint.y - footing.location.y)
      ? column.startPoint
      : column.endPoint;

  const nodeIndex = nodes.findIndex(
    (n) => coordKey(n.x, n.y, n.z) === coordKey(base.x, base.y, base.z)
  );
  if (nodeIndex === -1) return null;

  const reaction = reactionForces.find((r) => r.nodeIndex === nodeIndex);
  if (!reaction) return null;

  return {
    axialReactionKN: Math.abs(reaction.fy),
    matchedColumnLabel: column.label,
  };
}
