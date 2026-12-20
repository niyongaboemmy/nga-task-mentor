import axios from "../utils/axiosConfig";
import type { ReportCardAccess, ReportCardAccessCode } from "./reportCardApi";

/**
 * The signed-in student's own report cards (server: myCardsOverview and
 * myTermCard in controllers/reportCard.controller.ts). Every card follows the
 * school's release rules: published, the school's / year's / term's / grade's
 * / class's switch, and the holds on the student.
 */

/** open = can be read; waiting = not published yet; blocked = closed by the school. */
export type MyCardState = "open" | "waiting" | "blocked";

export interface MyCardEntry {
  term: string;
  academic_year: string;
  state: MyCardState;
  code: ReportCardAccessCode | null;
  message: string | null;
  can_download: boolean;
  download_code: ReportCardAccessCode | null;
  download_message: string | null;
  /** Only for a card that can be read. */
  report_card_id: number | null;
  published_at: string | null;
  version: number | null;
}

export interface MyCardsOverview {
  student_id: number;
  cards: MyCardEntry[];
}

export interface MyCardSubject {
  subject_id: number;
  name: string;
  teacher: string | null;
  total: number | null;
  grade: string | null;
  remark: string | null;
  passed: boolean | null;
}

export interface MyTermCard {
  term: string;
  academic_year: string;
  published_at: string | null;
  report_card_id: number;
  version: number;
  /** false = no position: a mark is missing and the class ranks only complete cards. */
  ranked: boolean;
  student: { name: string; class_name: string | null; grade_name: string | null; program_name: string | null; registration_number: string | null };
  school: { name: string | null };
  pass_mark: number;
  summary: {
    average: number | null;
    grade: string | null;
    remark: string | null;
    subjects_counted: number;
    subjects_passed: number;
    position: number | null;
    position_of: number | null;
  };
  groups: Array<{ name: string; subjects: MyCardSubject[] }>;
  attendance: { present: number; absent: number; late: number; total: number };
  attributes: Array<{ attribute_name: string; rating: string }>;
  comments: { class_teacher: string | null; head_teacher: string | null };
  next_term_begins_on: string | null;
  access: ReportCardAccess;
}

export const MyReportCardsApi = {
  async overview(): Promise<MyCardsOverview> {
    return (await axios.get("/report-cards/mine")).data.data;
  },
  async termCard(params: { term: string; academic_year: string }): Promise<MyTermCard> {
    return (await axios.get("/report-cards/mine/card", { params })).data.data;
  },
};
