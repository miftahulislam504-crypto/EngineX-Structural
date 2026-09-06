import { create } from "zustand";
import type { ElementEndForce, ReactionForce, AnalysisNode } from "@/lib/analysis/runAnalysis";

interface AnalysisResultStoreState {
  /** সর্বশেষ সফল analysis run এর element end forces — Design Engine (Phase 6) এর প্রধান ইনপুট। */
  elementEndForces: ElementEndForce[] | null;
  /**
   * Phase 6f — সর্বশেষ সফল Linear Static run এর support reaction
   * (nodeIndex দিয়ে nodes[] এর সাথে positionally মেলে)। শুধু Linear
   * Static এ populate হয় (P-Delta/Nonlinear/RSA backend এখনো নিজস্ব
   * inline dict-builder ব্যবহার করে, reactionForces পাঠায় না) —
   * Footing/Foundation design panel এর column base reaction
   * auto-populate এর জন্য দরকার।
   */
  reactionForces: ReactionForce[] | null;
  /** reactionForces[i].nodeIndex দিয়ে এই array এর সাথে position মেলে — node এর (x,y,z) কোঅর্ডিনেট দরকার হয় কোন column/footing এর reaction সেটা geometry দিয়ে ম্যাচ করতে। */
  nodes: AnalysisNode[] | null;
  /** কোন analysis type থেকে এই forces এসেছে (Design panel এ দেখানোর জন্য, যাতে ইঞ্জিনিয়ার বোঝেন কোন run এর ডেটা)। এখন combination-এর নামও এতে embed থাকে (AnalysisPanel দেখুন)। */
  sourceAnalysisType: string | null;
  setElementEndForces: (forces: ElementEndForce[] | null, sourceAnalysisType: string | null) => void;
  /** Linear Static run এর পর reactionForces + nodes সেট করতে — elementEndForces এর label (sourceAnalysisType) অপরিবর্তিত রেখে। */
  setReactionData: (reactionForces: ReactionForce[] | null, nodes: AnalysisNode[] | null) => void;
}

/**
 * AnalysisPanel এর result state (linearStaticResult, pdeltaResult
 * ইত্যাদি) সম্পূর্ণ local (useState), তাই Design Engine panel সেখান
 * থেকে সরাসরি পড়তে পারে না। elementEndForces-কে (Design এর জন্য
 * প্রাসঙ্গিক অংশটুকু) এই ছোট shared store এ আলাদা রাখা হয়েছে —
 * পুরো AnalysisPanel state কে global করার বদলে, শুধু যা দরকার তা।
 * AnalysisPanel প্রতিটা সফল run এর পর এই store আপডেট করে (elementEndForces
 * থাকলেই — Modal/Buckling এ থাকে না, তাই সেগুলো store touch করে না)।
 *
 * Phase 6f — একই প্যাটার্নে reactionForces/nodes যোগ হয়েছে, যেটা
 * আগে শুধু viewport visualization (ReactionLayer) এ যেত, Design
 * panel এ কখনো পৌঁছাত না।
 */
export const useAnalysisResultStore = create<AnalysisResultStoreState>((set) => ({
  elementEndForces: null,
  reactionForces: null,
  nodes: null,
  sourceAnalysisType: null,
  setElementEndForces: (elementEndForces, sourceAnalysisType) =>
    set({ elementEndForces, sourceAnalysisType }),
  setReactionData: (reactionForces, nodes) => set({ reactionForces, nodes }),
}));
