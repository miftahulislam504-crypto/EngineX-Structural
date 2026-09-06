import { create } from "zustand";
import type { FoundationSettings } from "@/lib/design/foundationSettingsFirestore";

interface FoundationSettingsStoreState {
  /** প্রজেক্ট Firestore থেকে load হওয়ার আগে null — এই অবস্থায় Footing panel এ ডিফল্ট bearing pressure ফাঁকা/prompt-only থাকা উচিত, কোনো hardcoded fallback দেখানো ঠিক না। */
  settings: FoundationSettings | null;
  isLoading: boolean;
  setSettings: (settings: FoundationSettings | null) => void;
  setLoading: (loading: boolean) => void;
}

/**
 * useSupportOverrideStore.ts এর একই কারণে — Footing Design panel ও
 * ভবিষ্যতে Combined/Strip/Mat/Pile foundation panel (আলাদা component,
 * একই sidebar tab-এর ভিন্ন sub-view হতে পারে) দুজনেরই একই project-wide
 * default bearing pressure পড়তে হবে। ছোট shared store, Firestore-ই
 * source of truth (foundationSettingsFirestore.ts) — এই store শুধু
 * client-side reflection, generalNotes/loadStore এর মতোই প্যাটার্ন।
 */
export const useFoundationSettingsStore = create<FoundationSettingsStoreState>((set) => ({
  settings: null,
  isLoading: true,
  setSettings: (settings) => set({ settings }),
  setLoading: (isLoading) => set({ isLoading }),
}));
