/**
 * Load Combination Application (Phase 6f)
 *
 * সমস্যা: solver (backend C++ engine) combination-aware না — এটা শুধু
 * raw LoadCase[] নেয় এবং সরাসরি সলভ করে। LoadCombination (LRFD/ASD)
 * এতদিন শুধু PDF রিপোর্টে দেখানোর জন্য সংরক্ষিত ছিল, কখনো solver-এ
 * ফিড হতো না — মানে "Run Analysis" চাপলে ইঞ্জিনিয়ার যা loadCases
 * সক্রিয় রেখেছেন তার raw superposition-ই ফলাফল হিসেবে আসত, কোনো
 * নির্দিষ্ট factored/unfactored combination না।
 *
 * সমাধান: "Solver কখনো JavaScript/TypeScript এ লিখবেন না" — এই
 * আর্কিটেকচারাল নিয়ম মেনে, combination factoring solving না (এটা
 * শুধু input-এর magnitude scale করা, কোনো matrix/equilibrium সমাধান
 * না) — তাই এটা frontend এ করা নিয়ম ভাঙে না। এই মডিউল একটা নির্বাচিত
 * LoadCombination অনুযায়ী raw LoadCase[]-কে factored LoadCase[]-এ
 * রূপান্তর করে, buildAnalysisPayload-এ পাঠানোর আগে — backend
 * অপরিবর্তিত থাকে, শুধু ইতিমধ্যে-factored force পায়।
 *
 * factor ম্যাচ হয় LoadCase.patternId → LoadPattern.category →
 * LoadCombination.factors[].patternCategory দিয়ে। কোনো pattern
 * category-র জন্য combination-এ factor না থাকলে সেই category-র সব
 * load case বাদ যায় (factor = 0 ধরা হয়, অর্থাৎ সেই combination-এ
 * অংশগ্রহণ করে না) — এটাই standard combination সিমান্টিক্স (যেমন
 * "1.4D"-তে Live load থাকে না, বাদ যাওয়াই ঠিক আচরণ)।
 */

import type { LoadCase, LoadPattern } from "@/lib/types/load";
import type { LoadCombination } from "@/lib/loads/loadCombinations";

export interface FactoredLoadCaseResult {
  factoredLoadCases: LoadCase[];
  /** যে pattern category গুলোর factor combination এ পাওয়া যায়নি (তথ্যের জন্য, ভুল বোঝাবুঝি এড়াতে UI তে দেখানো যেতে পারে)। */
  unmatchedCategories: string[];
}

function scaleLoadCase(loadCase: LoadCase, factor: number): LoadCase {
  switch (loadCase.applicationType) {
    case "point":
      return {
        ...loadCase,
        forceX: loadCase.forceX * factor,
        forceY: loadCase.forceY * factor,
        forceZ: loadCase.forceZ * factor,
      };
    case "uniform-line":
      return {
        ...loadCase,
        intensityY: loadCase.intensityY * factor,
        intensityX: loadCase.intensityX !== undefined ? loadCase.intensityX * factor : undefined,
        intensityZ: loadCase.intensityZ !== undefined ? loadCase.intensityZ * factor : undefined,
      };
    case "uniform-area":
      return {
        ...loadCase,
        intensity: loadCase.intensity * factor,
      };
    case "temperature-change":
      // তাপমাত্রা পরিবর্তন force না, একটা physical প্রপার্টি — LRFD/ASD
      // load factor সরাসরি তাপমাত্রায় প্রয়োগ করা হয় না বাস্তব কোডে
      // (ACI/ASCE 7 তে temperature effect আলাদাভাবে factor পায় সংশ্লিষ্ট
      // combination টার্মে, raw °C স্কেল করে না) — তাই এটি অপরিবর্তিত
      // থাকে; ভবিষ্যতে temperature-নির্দিষ্ট factor দরকার হলে এখানে
      // যোগ করা যাবে।
      return loadCase;
    default:
      return loadCase;
  }
}

/**
 * একটা নির্বাচিত LoadCombination অনুযায়ী raw loadCases-কে factor করে।
 * Combination এ যে pattern category-র factor নেই, সেই category-র
 * loadCases বাদ পড়ে যায় (রেজাল্ট আর্রেতে থাকে না)।
 */
export function applyLoadCombination(
  loadCases: LoadCase[],
  patterns: LoadPattern[],
  combination: LoadCombination
): FactoredLoadCaseResult {
  const patternCategoryById = new Map(patterns.map((p) => [p.patternId, p.category]));
  const factorByCategory = new Map(combination.factors.map((f) => [f.patternCategory, f.factor]));

  const factoredLoadCases: LoadCase[] = [];
  const unmatchedCategories = new Set<string>();

  for (const loadCase of loadCases) {
    const category = patternCategoryById.get(loadCase.patternId);
    if (!category) {
      // patternId dangling reference — মূল pipeline এও এটা handle হয় না,
      // তাই এখানেও চুপচাপ বাদ দেওয়া হচ্ছে (backend আগেও এই ক্ষেত্রে
      // lookup error দিত)।
      continue;
    }
    const factor = factorByCategory.get(category);
    if (factor === undefined) {
      unmatchedCategories.add(category);
      continue; // এই combination এ এই category অংশগ্রহণ করে না
    }
    if (factor === 0) continue; // শূন্য factor মানে কোনো contribution নেই
    factoredLoadCases.push(scaleLoadCase(loadCase, factor));
  }

  return { factoredLoadCases, unmatchedCategories: Array.from(unmatchedCategories) };
}
