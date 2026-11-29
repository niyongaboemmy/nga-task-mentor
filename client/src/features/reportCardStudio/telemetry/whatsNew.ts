/** In-app "What's new" entries (newest first). Strings live here so they can be translated later. */
export interface WhatsNewEntry {
  id: string;
  date: string;
  title: string;
  items: string[];
}

export const WHATS_NEW: WhatsNewEntry[] = [
  {
    id: "studio-1.0",
    date: "December 2026",
    title: "Report Card Studio",
    items: [
      "Design your school's own report card on one screen: start from Normal, TVET or Cambridge, then edit on the card.",
      "Year cards for every programme, with the term columns and the year block your template sets.",
      "Export the card you are designing, or the whole class, as a PDF.",
      "A QR code on every approved card that anyone can scan to check it is genuine.",
      "Teachers fill in comments and decisions in one grid, on the real card or across all their classes in My comments.",
      "Publishing shows how much extra data entry it asks of teachers before you confirm.",
    ],
  },
];

export const WHATS_NEW_STRINGS = {
  button: "What's new",
  title: "What's new in Amashuri report cards",
  close: "Close",
  unread: "New",
} as const;

export const LATEST_WHATS_NEW = WHATS_NEW[0]?.id ?? "";
