/**
 * Foundation Settings Persistence (Phase 6f — Isolated Footing module)
 *
 * এতদিন Footing Design panel-এ allowable bearing pressure শুধু একটা
 * per-footing manual text input ছিল — প্রতিটা ফুটিং ডিজাইন করার সময়
 * ইঞ্জিনিয়ারকে বারবার একই geotechnical report-এর মান টাইপ করতে
 * হতো, যেহেতু একটা প্রজেক্টে সাধারণত পুরো সাইট জুড়ে একটাই bearing
 * capacity value থাকে (নির্দিষ্ট geotechnical zone ভাগ থাকলে ভিন্ন
 * কথা, কিন্তু সেটা edge case — সেই জন্যই per-footing override এখনো
 * রাখা হয়েছে, শুধু ডিফল্ট মান আর বারবার টাইপ করা লাগবে না)।
 *
 * generalNotesFirestore.ts এর প্যাটার্ন অনুসরণ করা হয়েছে — plain
 * async function, single project-wide document, কোনো hook/JSX না।
 */

import { doc, getDoc, setDoc, serverTimestamp } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { firestorePaths } from "@/lib/firebase/schema";

export interface FoundationSettings {
  /** kPa — geotechnical report থেকে ইঞ্জিনিয়ার সরবরাহ করেন, এই app কোনো geotechnical analysis করে না। */
  defaultAllowableBearingPressureKPa: number;
}

export async function saveFoundationSettings(
  projectId: string,
  settings: FoundationSettings
): Promise<void> {
  const ref = doc(db(), firestorePaths.foundationSettings(projectId));
  await setDoc(ref, { ...settings, updatedAt: serverTimestamp() });
}

/** কখনো সেট করা না হলে null (কোনো hardcoded fake default দিয়ে ভুল bearing pressure ধরে নেওয়া উচিত না — ইঞ্জিনিয়ারকে অন্তত একবার এই মান দিতেই হবে)। */
export async function fetchFoundationSettings(
  projectId: string
): Promise<FoundationSettings | null> {
  const ref = doc(db(), firestorePaths.foundationSettings(projectId));
  const snapshot = await getDoc(ref);
  if (!snapshot.exists()) return null;
  const { updatedAt: _updatedAt, ...settings } = snapshot.data();
  return settings as FoundationSettings;
}
