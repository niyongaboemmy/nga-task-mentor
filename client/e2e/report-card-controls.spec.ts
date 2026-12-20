/* eslint-disable @typescript-eslint/no-explicit-any -- the mocked API reads loose JSON bodies */
/**
 * E2E: report card controls (release settings, student access, history, the
 * workbench's leave-out and publish dialogs, subject weights on the sample
 * card, and what a student sees when a card is held).
 *
 * The API is fully mocked: a catch-all answers every /api call, so nothing
 * reaches a real server. Every screen is shot on a desktop (1440x900) and a
 * phone (390x844), in light and dark, into $RC_SHOTS (default
 * test-results/report-card-controls-shots). All names are invented.
 *
 *   npx vite --port 5174   (the dev server, in another terminal)
 *   RC_SHOTS=/some/dir npx playwright test e2e/report-card-controls.spec.ts --project=chromium
 *   (RC_CHROME=/path/to/chrome-headless-shell uses that browser when the pinned build is not installed)
 */
import fs from "node:fs";
import { test, expect, type Page, type Route } from "@playwright/test";
import { CORS_HEADERS } from "./helpers/auth";

const SHOTS = process.env.RC_SHOTS || "test-results/report-card-controls-shots";

// A machine whose Playwright browser cache holds another Chromium build than the pinned one can point at it.
if (process.env.RC_CHROME)
  test.use({ launchOptions: { executablePath: process.env.RC_CHROME } });

test.skip(
  ({ browserName }) => browserName !== "chromium",
  "mocked sign-in runs on Chromium",
);
test.skip(
  () => test.info().project.name === "mobile",
  "this spec sets its own phone viewport",
);
test.beforeAll(() => fs.mkdirSync(SHOTS, { recursive: true }));

const SIZES = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "phone", width: 390, height: 844 },
] as const;
const THEMES = ["light", "dark"] as const;
type Size = (typeof SIZES)[number];
type Theme = (typeof THEMES)[number];

const TERM = "Term 1";
const YEAR = "2030-2031";
const PERIOD = { term: TERM, academic_year: YEAR };

const STAFF_PERMISSIONS = [
  "ASSIGNMENTS_MANAGE_ANY",
  "QUIZZES_MANAGE_ANY",
  "QUIZZES_GRADE",
  "REPORT_CARDS_VIEW_ALL",
  "REPORT_CARDS_CREATE",
  "REPORT_CARDS_EDIT",
  "REPORT_CARDS_REVIEW",
  "REPORT_CARDS_APPROVE",
  "REPORT_CARDS_PUBLISH",
  "REPORT_CARDS_COMMENT",
  "REPORT_CARDS_EXPORT_PDF",
  "REPORT_CARD_TEMPLATES_MANAGE",
  "DASHBOARD_VIEW_INSTRUCTOR",
  "ACADEMICS_VIEW",
  "COURSES_VIEW",
  "COURSES_VIEW_GRADES",
  "USERS_VIEW_ALL",
];
const STUDENT_PERMISSIONS = [
  "USERS_VIEW_SELF",
  "COURSES_VIEW",
  "COURSES_VIEW_OWN_GRADES",
  "REPORT_CARDS_VIEW_OWN",
  "REPORT_CARDS_EXPORT_PDF",
  "DASHBOARD_VIEW_STUDENT",
  "ACADEMICS_VIEW",
];

const USERS = {
  admin: {
    id: "1",
    user_id: 1,
    first_name: "Dara",
    last_name: "Mbeki",
    email: "dara.mbeki@school.example",
    role: "admin",
    roleId: 1,
    roleName: "super_admin",
    localPermissions: STAFF_PERMISSIONS,
  },
  student: {
    id: "48",
    user_id: 48,
    first_name: "Avo",
    last_name: "Lindqvist",
    email: "avo.lindqvist@school.example",
    role: "student",
    roleId: 3,
    roleName: "student",
    localPermissions: STUDENT_PERMISSIONS,
  },
};

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({
    status,
    contentType: "application/json",
    headers: CORS_HEADERS,
    body: JSON.stringify(body),
  });

// ─── Mock data ───────────────────────────────────────────────────────────────

const FIELDS = [
  "complete_marks_only",
  "audience_student",
  "audience_parent",
  "audience_teacher",
  "student_download",
] as const;
const SCHOOL = {
  complete_marks_only: false,
  audience_student: true,
  audience_parent: true,
  audience_teacher: true,
  student_download: true,
};
const NONE = {
  complete_marks_only: null,
  audience_student: null,
  audience_parent: null,
  audience_teacher: null,
  student_download: null,
};
const FROM_SCHOOL = {
  complete_marks_only: "school",
  audience_student: "school",
  audience_parent: "school",
  audience_teacher: "school",
  student_download: "school",
};
const ALL = {
  complete_marks_only: true,
  audience_student: true,
  audience_parent: true,
  audience_teacher: true,
  student_download: true,
};
const counts = (published: number, over: Record<string, number> = {}) => ({
  students: 6,
  cards: 5,
  published,
  approved: 0,
  view_held: 0,
  download_held: 0,
  print_held: 0,
  left_out: 0,
  ...over,
});

const overview = () => ({
  ...PERIOD,
  fields: [...FIELDS],
  school: { ...SCHOOL },
  grades: [
    {
      grade_id: 10,
      name: "Senior Four",
      own: { ...NONE, audience_parent: false },
      effective: { ...SCHOOL, audience_parent: false },
      sources: { ...FROM_SCHOOL, audience_parent: "grade" },
      class_group_ids: [1, 2],
      published: 5,
    },
    {
      grade_id: 11,
      name: "Senior Five",
      own: { ...NONE },
      effective: { ...SCHOOL },
      sources: { ...FROM_SCHOOL },
      class_group_ids: [3],
      published: 0,
    },
  ],
  classes: [
    {
      class_group_id: 1,
      name: "Senior Four Alpha",
      grade_id: 10,
      grade_name: "Senior Four",
      program_name: "Sciences",
      own: { ...NONE, student_download: false },
      effective: { ...SCHOOL, audience_parent: false, student_download: false },
      sources: {
        ...FROM_SCHOOL,
        audience_parent: "grade",
        student_download: "class_group",
      },
      counts: counts(5, {
        view_held: 1,
        download_held: 1,
        print_held: 2,
        left_out: 1,
      }),
    },
    {
      class_group_id: 2,
      name: "Senior Four Beta",
      grade_id: 10,
      grade_name: "Senior Four",
      program_name: "Humanities and Languages",
      own: { ...NONE, complete_marks_only: true },
      effective: {
        ...SCHOOL,
        audience_parent: false,
        complete_marks_only: true,
      },
      sources: {
        ...FROM_SCHOOL,
        audience_parent: "grade",
        complete_marks_only: "class_group",
      },
      counts: counts(0),
    },
    {
      class_group_id: 3,
      name: "Senior Five Gamma",
      grade_id: 11,
      grade_name: "Senior Five",
      program_name: null,
      own: { ...NONE },
      effective: { ...SCHOOL },
      sources: { ...FROM_SCHOOL },
      counts: counts(0),
    },
  ],
  can: { ...ALL },
  can_hold: true,
});

const holds = (over: Record<string, unknown> = {}) => ({
  view: false,
  download: false,
  print: false,
  approval: false,
  reason: null,
  approval_reason: null,
  ...over,
});

/** A mix: no holds, each hold, every hold with a long reason, a draft card and a student with no card. */
const accessStudents = () => [
  {
    student_id: 101,
    name: "Avo Lindqvist",
    registration_number: "R-2030-101",
    card: {
      id: 501,
      status: "published",
      version: 1,
      published_at: "2026-03-28T08:00:00Z",
      holds: holds(),
    },
  },
  {
    student_id: 102,
    name: "Bexley Okoro",
    registration_number: "R-2030-102",
    card: {
      id: 502,
      status: "published",
      version: 2,
      published_at: "2026-03-28T08:00:00Z",
      holds: holds({ view: true, reason: "Fees to clear" }),
    },
  },
  {
    student_id: 103,
    name: "Cirro Vantongeren-Abernathy",
    registration_number: "R-2030-103",
    card: {
      id: 503,
      status: "published",
      version: 1,
      published_at: "2026-03-28T08:00:00Z",
      holds: holds({
        download: true,
        print: true,
        reason: "Library books to return before the card can leave the school",
      }),
    },
  },
  {
    student_id: 104,
    name: "Delphine Marwa",
    registration_number: null,
    card: {
      id: 504,
      status: "approved",
      version: 0,
      published_at: null,
      holds: holds({
        approval: true,
        approval_reason: "Waiting for a late exam paper",
      }),
    },
  },
  {
    student_id: 105,
    name: "Emeka Solberg",
    registration_number: "R-2030-105",
    card: {
      id: 505,
      status: "published",
      version: 1,
      published_at: "2026-03-28T08:00:00Z",
      holds: holds({
        view: true,
        download: true,
        print: true,
        reason: "Records under review",
      }),
    },
  },
  {
    student_id: 106,
    name: "Fenna Kiplagat",
    registration_number: "R-2030-106",
    card: null,
  },
];

const events = () => [
  {
    id: 6,
    scope: "card",
    scope_id: null,
    class_group_id: 1,
    report_card_id: 503,
    student_id: 103,
    student_name: "Cirro Vantongeren-Abernathy",
    field: "print_hold",
    old_value: "off",
    new_value: "on",
    reason: "Library books to return before the card can leave the school",
    actor_name: "Dara Mbeki",
    at: new Date(Date.now() - 20 * 60_000).toISOString(),
  },
  {
    id: 5,
    scope: "card",
    scope_id: null,
    class_group_id: 1,
    report_card_id: 502,
    student_id: 102,
    student_name: "Bexley Okoro",
    field: "view_hold",
    old_value: "off",
    new_value: "on",
    reason: "Fees to clear",
    actor_name: "Dara Mbeki",
    at: new Date(Date.now() - 3 * 3600_000).toISOString(),
  },
  {
    id: 4,
    scope: "card",
    scope_id: null,
    class_group_id: 1,
    report_card_id: 504,
    student_id: 104,
    student_name: "Delphine Marwa",
    field: "approval_hold",
    old_value: "off",
    new_value: "on",
    reason: "Waiting for a late exam paper",
    actor_name: "Ilse Tanaka",
    at: new Date(Date.now() - 26 * 3600_000).toISOString(),
  },
  {
    id: 3,
    scope: "class_group",
    scope_id: 1,
    class_group_id: 1,
    report_card_id: null,
    student_id: null,
    student_name: null,
    field: "student_download",
    old_value: "inherited",
    new_value: "off",
    reason: null,
    actor_name: "Dara Mbeki",
    at: new Date(Date.now() - 3 * 86400_000).toISOString(),
  },
  {
    id: 2,
    scope: "grade",
    scope_id: 10,
    class_group_id: null,
    report_card_id: null,
    student_id: null,
    student_name: null,
    field: "audience_parent",
    old_value: "inherited",
    new_value: "off",
    reason: "Parents' evening comes first",
    actor_name: "Ilse Tanaka",
    at: "2026-03-02T10:00:00.000Z",
  },
  {
    id: 1,
    scope: "school",
    scope_id: null,
    class_group_id: null,
    report_card_id: null,
    student_id: null,
    student_name: null,
    field: "complete_marks_only",
    old_value: "on",
    new_value: "off",
    reason: null,
    actor_name: null,
    at: "2026-02-20T10:00:00.000Z",
  },
];

const SCHEME = {
  builder: "normal",
  tvet: {
    district: "",
    sector: "",
    school_email: "",
    school_phone: "",
    headmaster_name: "",
    qualification_title: "",
    default_module_weight: 100,
    module_weights: {},
    show_attendance: false,
    show_attributes: false,
  },
  category_weights: { CW: 15, HW: 10, MD: 25, EOT: 50 },
  pass_mark: 50,
  attributes: ["Punctuality", "Team work", "Respect"],
  subject_groups: [],
  show_position: true,
  show_class_average: true,
  show_subject_teacher: true,
  head_title: "Head Teacher",
  require_distinct_approver: false,
};
const BANDS = [
  { min: 80, letter: "A", remark: "Excellent" },
  { min: 65, letter: "B", remark: "Very good" },
  { min: 50, letter: "C", remark: "Good" },
  { min: 0, letter: "D", remark: "Needs support" },
];
const PROFILE = {
  school_id: 1,
  name: "Sample Hill School",
  address: "12 Example Road",
  district: "Northfield",
  contact_email: "office@school.example",
  contact_phone: "0700 000 000",
  sector: null,
  trade: null,
  qualification_title: null,
  head_teacher_name: "Ilse Tanaka",
  logo_url: null,
};

const SUBJECTS = [
  { subject_id: 11, name: "Mathematics", code: "MAT" },
  { subject_id: 12, name: "Physics", code: "PHY" },
  { subject_id: 13, name: "History and Citizenship Education", code: "HIS" },
  { subject_id: 14, name: "English Language", code: "ENG" },
];

const wbStudent = (
  id: number,
  name: string,
  status: string,
  h: Record<string, unknown> = {},
  over: Record<string, unknown> = {},
) => ({
  student_id: id,
  name,
  registration_number: `R-2030-${id}`,
  gender: id % 2 ? "F" : "M",
  card: {
    id: 500 + id,
    uuid: `uuid-${id}`,
    status,
    version: status === "published" ? 1 : 0,
    reviewed_at: null,
    approved_at: null,
    published_at: null,
    publish_at: null,
    returned_reason: null,
    editable: status === "draft",
    holds: holds(h),
  },
  subjects: Object.fromEntries(
    SUBJECTS.map((s, i) => [
      s.subject_id,
      { total: 58 + ((id * 7 + i * 5) % 38), missing: 0, covered: 100 },
    ]),
  ),
  missing_marks: 0,
  counted: true,
  average: 60 + ((id * 3) % 30),
  has_comment: true,
  attributes_rated: 3,
  attendance_days: 58,
  attendance_source: "imported",
  blockers: [],
  warnings: [],
  changed_since_approval: 0,
  actions:
    status === "draft"
      ? ["review"]
      : status === "reviewed"
        ? ["approve", "return"]
        : status === "approved"
          ? ["publish", "reopen"]
          : ["unpublish"],
  ...over,
});

const workbenchStudents = () => [
  wbStudent(1, "Avo Lindqvist", "approved"),
  wbStudent(2, "Bexley Okoro", "approved", {
    view: true,
    reason: "Fees to clear",
  }),
  wbStudent(3, "Cirro Vantongeren-Abernathy", "approved", {
    download: true,
    print: true,
    reason: "Library books to return",
  }),
  wbStudent(4, "Delphine Marwa", "approved", {
    approval: true,
    approval_reason: "Waiting for a late exam paper",
  }),
  wbStudent(
    5,
    "Emeka Solberg",
    "reviewed",
    {},
    { missing_marks: 2, counted: false },
  ),
  wbStudent(6, "Fenna Kiplagat", "reviewed", {
    approval: true,
    approval_reason: "Marks under query with the subject teacher",
  }),
  wbStudent(7, "Goran Achterberg", "draft"),
  wbStudent(8, "Hana Oyelaran", "published", {
    print: true,
    reason: "Records under review",
  }),
];

const workbench = () => {
  const students = workbenchStudents();
  const n = (f: (s: (typeof students)[number]) => unknown) =>
    students.filter(f).length;
  return {
    class_group: {
      id: 1,
      name: "Senior Four Alpha",
      grade_id: 10,
      grade_name: "Senior Four",
      program_name: "Sciences",
    },
    release: {
      settings: {
        complete_marks_only: true,
        audience_student: true,
        audience_parent: false,
        audience_teacher: true,
        student_download: false,
      },
      sources: {
        complete_marks_only: "school",
        audience_student: "school",
        audience_parent: "grade",
        audience_teacher: "school",
        student_download: "class_group",
      },
    },
    ...PERIOD,
    cycle: {
      id: 1,
      marks_due_at: null,
      review_due_at: null,
      publish_at: null,
      next_term_begins_on: null,
    },
    scheme: {
      attributes: SCHEME.attributes,
      pass_mark: 50,
      require_distinct_approver: false,
      category_weights: SCHEME.category_weights,
    },
    subjects: SUBJECTS.map((s) => ({
      subject_id: s.subject_id,
      name: s.name,
      code: s.code,
      teachers: ["Ilse Tanaka"],
      i_teach: false,
      mapped_cards: students.length,
      total_cards: students.length,
      missing_marks: s.subject_id === 12 ? 2 : 0,
      signoff: {
        status: "submitted",
        submitted_by: "Ilse Tanaka",
        submitted_at: "2026-03-20T09:00:00Z",
        returned_reason: null,
      },
    })),
    students,
    counts: {
      draft: n((s) => s.card.status === "draft"),
      reviewed: n((s) => s.card.status === "reviewed"),
      approved: n((s) => s.card.status === "approved"),
      published: n((s) => s.card.status === "published"),
      scheduled: 0,
      ready: 3,
      left_out: n((s) => s.card.holds.approval),
      incomplete: 1,
      print_held: n((s) => s.card.holds.print),
      view_held: n((s) => s.card.holds.view),
      download_held: n((s) => s.card.holds.download),
    },
    blockers: [],
    can: {
      review: true,
      approve: true,
      publish: true,
      edit_settings: true,
      comment: true,
      manage_release: true,
      leave_out: true,
      export_pdf: true,
    },
    roster_complete: true,
  };
};

const weightSubjects = () => ({
  builder: "normal",
  class_group_id: 1,
  class_name: "Senior Four Alpha",
  default_weight: 1,
  limits: { min: 0.01, max: 1000, step: 0.5 },
  subjects: SUBJECTS.map((s) => ({
    ...s,
    category: null,
    weight: s.subject_id === 12 ? 2 : 1,
    source: s.subject_id === 12 ? "school" : "default",
    mis_weight: null,
    override: s.subject_id === 12 ? 2 : null,
  })),
});

/** The first class is still collecting marks (deadline passed), the last one is fully published. */
const cycles = () => {
  const list = overview().classes;
  return {
  ...PERIOD,
  subjects_off: 2,
  classes: list.map((c, i) => {
    const collecting = i === 0;
    const done = list.length > 1 && i === list.length - 1;
    return {
    class_group_id: c.class_group_id,
    name: c.name,
    grade_name: c.grade_name,
    program_name: c.program_name,
    students: 8,
    counts: done
      ? { draft: 0, reviewed: 0, approved: 0, published: 8, not_started: 0 }
      : collecting
        ? { draft: 6, reviewed: 0, approved: 0, published: 0, not_started: 2 }
        : { draft: 1, reviewed: 2, approved: 4, published: 1, not_started: 0 },
    subjects_total: 4,
    subjects_submitted: collecting ? 1 : 4,
    waiting_subjects: collecting
      ? [
          { subject_id: 21, name: "Applied Mathematics", teachers: ["Ines Karlsen"], mine: true },
          { subject_id: 22, name: "Entrepreneurship and Small Business Management for Technicians", teachers: ["Bo Lindahl", "Mara Okello Vance"], mine: false },
          { subject_id: 23, name: "Web Design", teachers: [], mine: false },
        ]
      : [],
    i_teach: collecting,
    cycle: {
      id: c.class_group_id,
      marks_due_at: collecting ? "2020-03-02T08:00:00.000Z" : null,
      review_due_at: collecting ? "2020-03-09T08:00:00.000Z" : null,
      publish_at: null,
      next_term_begins_on: collecting ? "2020-04-20" : null,
    },
    };
  }),
  can: {
    review: true,
    approve: true,
    publish: true,
    edit_settings: true,
    comment: true,
    manage_release: true,
    leave_out: true,
    export_pdf: true,
  },
  };
};

/** Assessments nobody has a mark on: one with work handed in, one on an approved card, one with a very long name. */
const emptyAssessments = () => [
  { kind: "quiz", id: 71, title: "Embedded System Software - Test", subject_id: 21, subject_name: "Development of 3D Models", subject_code: "SPEDM301", class_groups: ["Senior Four Alpha"], teachers: ["Ines Karlsen"], created_by: "Ines Karlsen", created_at: "2030-09-20T08:00:00.000Z", at: "2030-09-28T08:00:00.000Z", closed: true, category: "FA", expected: 10, submissions: 0, locked: false, url: "/quizzes/71/submissions" },
  { kind: "assignment", id: 72, title: "Research and write-up on the history of microcontrollers and their use in everyday household appliances", subject_id: 22, subject_name: "Entrepreneurship and Small Business Management for Technicians", subject_code: "GENEN302", class_groups: ["Senior Four Alpha", "Senior Four Beta"], teachers: ["Bo Lindahl", "Mara Okello Vance"], created_by: "Bo Lindahl", created_at: "2030-09-10T08:00:00.000Z", at: "2030-09-30T08:00:00.000Z", closed: true, category: null, expected: 19, submissions: 4, locked: false, url: "/assignments/72" },
  { kind: "manual", id: 73, title: "Oral presentation", subject_id: 21, subject_name: "Development of 3D Models", subject_code: "SPEDM301", class_groups: ["Senior Four Alpha"], teachers: ["Ines Karlsen"], created_by: null, created_at: "2030-09-22T08:00:00.000Z", at: null, closed: true, category: "CA", expected: 10, submissions: 0, locked: true, url: "/grades/subjects/21" },
  { kind: "quiz", id: 74, title: "Week 9 revision quiz", subject_id: 23, subject_name: "Web Design", subject_code: "SPEWD301", class_groups: ["Senior Five Gamma"], teachers: [], created_by: "Tomas Reyes", created_at: "2030-10-01T08:00:00.000Z", at: "2031-01-10T08:00:00.000Z", closed: false, category: null, expected: 0, submissions: 0, locked: false, url: "/quizzes/74/submissions" },
];
const cleanupList = (st: { items: any[]; removed: any[] }) => ({
  ...PERIOD,
  items: st.items,
  removed: st.removed,
  totals: {
    empty: st.items.length,
    marks_expected: st.items.reduce((n, i) => n + (i.expected ?? 0), 0),
    subjects: new Set(st.items.map((i) => i.subject_id)).size,
    locked: st.items.filter((i) => i.locked).length,
    with_submissions: st.items.filter((i) => i.submissions > 0).length,
  },
});

// ─── Setup ───────────────────────────────────────────────────────────────────

interface Mock {
  calls: { method: string; path: string; body?: unknown }[];
  /** Paths the catch-all answered (nothing specific mocked them). */
  fallback: Set<string>;
}

/** What the student's own card answers: 200 with the card, or a refusal code. */
type StudentCard =
  | { ok: true; canDownload: boolean; downloadCode?: string }
  | { ok: false; code: string };

async function setup(
  page: Page,
  opts: {
    size: Size;
    theme: Theme;
    as?: keyof typeof USERS;
    studentCard?: StudentCard;
  },
): Promise<Mock> {
  const mock: Mock = { calls: [], fallback: new Set() };
  const periodOwn: Record<string, Record<string, boolean | null>> = {};
  const user = USERS[opts.as ?? "admin"];
  const state = {
    overview: overview(),
    access: accessStudents(),
    workbench: workbench(),
    weights: weightSubjects(),
    cleanup: { items: emptyAssessments() as any[], removed: [] as any[] },
    // Physics is not taught in the first term and already has two assessments mapped there.
    subjectTerms: {
      academic_year: YEAR,
      builder: "normal",
      subjects: SUBJECTS.map((x) => ({
        ...x,
        category: null,
        classes: 2,
        weight: 1,
        weight_source: "default",
        off_terms: x.subject_id === 12 ? [TERM] : ([] as string[]),
        mapped: x.subject_id === 12 ? { [TERM]: 2 } : {},
      })),
    },
  };

  if (process.env.RC_DEBUG) {
    page.on("pageerror", (e) =>
      console.log("PAGEERROR", e.message.slice(0, 600)),
    );
    page.on(
      "console",
      (m) =>
        m.type() === "error" && console.log("CONSOLE", m.text().slice(0, 400)),
    );
    page.on("close", () =>
      console.log("FALLBACK", [...mock.fallback].join(" | ")),
    );
  }
  await page.addInitScript(
    ({ u, theme }) => {
      localStorage.setItem("token", "fake-e2e-jwt");
      localStorage.setItem("user", JSON.stringify(u));
      localStorage.setItem("isAuthenticated", "true");
      localStorage.setItem("theme", theme);
      // The app switcher's first-time hint would cover the menu.
      document.cookie = "nga_sw=open; path=/";
      sessionStorage.setItem("nga.installDismissedThisSession", "1");
      sessionStorage.setItem("nga.installPillHidden", "1");
    },
    { u: user, theme: opts.theme },
  );

  // The API lives at <origin>/api/...; the dev server's own modules (/taskmentor/src/.../api/...) are left alone.
  await page.route(
    (url) => url.pathname.startsWith("/api/"),
    (route) => {
      const req = route.request();
      const method = req.method();
      if (method === "OPTIONS")
        return route.fulfill({ status: 204, headers: CORS_HEADERS });
      const url = new URL(req.url());
      const path = url.pathname.replace(/^.*?\/api/, "");
      const q = url.searchParams;
      let body: any;
      try {
        body = method === "GET" ? undefined : req.postDataJSON();
      } catch {
        body = undefined;
      }
      mock.calls.push({ method, path, body });
      const ok = (data: unknown, extra: Record<string, unknown> = {}) =>
        json(route, { success: true, data, ...extra });

      if (path === "/auth/me")
        return ok({
          user,
          roles: [{ role_id: user.roleId, name: user.roleName }],
          permissions: [],
          currentAcademicYear: {
            academic_year_id: 1,
            name: YEAR,
            is_current: 1,
          },
          currentAcademicTerms: [
            { academic_term_id: 1, name: TERM, is_current: 1 },
          ],
        });
      if (path === "/academics/years")
        return ok([{ academic_year_id: 1, name: YEAR, is_current: 1 }]);
      if (path === "/academics/terms")
        return ok([
          {
            academic_term_id: 1,
            academic_year_id: 1,
            name: TERM,
            is_current: 1,
          },
          {
            academic_term_id: 2,
            academic_year_id: 1,
            name: "Term 2",
            is_current: 0,
          },
        ]);

      // Settings page
      if (path === "/report-cards/scheme")
        return method === "GET"
          ? ok({ scheme: SCHEME, bands: BANDS })
          : ok({ scheme: { ...SCHEME, ...(body?.scheme ?? {}) } });
      if (path === "/report-cards/card-logo")
        return ok({
          source: "none",
          url: null,
          logo_height: 64,
          logo_max_width: 200,
          etag: "e1",
          can_edit: true,
          school: {
            name: PROFILE.name,
            logo_url: null,
            has_documents_logo: false,
            can_edit: true,
          },
        });
      if (path === "/courses")
        return json(route, {
          success: true,
          count: SUBJECTS.length,
          data: SUBJECTS.map((s) => ({
            id: s.subject_id,
            title: s.name,
            code: s.code,
          })),
        });
      if (path === "/report-cycles/release-settings") {
        if (method === "GET") return ok(state.overview);
        const { scope, scope_id, settings } = body as {
          scope: string;
          scope_id?: number;
          settings: Record<string, boolean | null>;
        };
        if (scope === "school") {
          Object.assign(state.overview.school, settings);
          return ok({ scope, effective: state.overview.school });
        }
        if (scope === "term" || scope === "year") {
          // The whole school for one period: kept here, answered like the server does.
          const own = (periodOwn[scope] ??= {});
          Object.assign(own, settings);
          const effective = { ...state.overview.school } as Record<string, boolean>;
          for (const [k, v] of Object.entries(settings)) if (v != null) effective[k] = v;
          return ok({ scope, own, effective });
        }
        const row: any =
          scope === "grade"
            ? state.overview.grades.find((g) => g.grade_id === scope_id)
            : state.overview.classes.find((c) => c.class_group_id === scope_id);
        for (const [k, v] of Object.entries(settings)) {
          row.own[k] = v;
          row.effective[k] = v ?? (state.overview.school as any)[k];
          row.sources[k] = v == null ? "school" : scope;
        }
        return ok({
          scope,
          scope_id,
          own: row.own,
          effective: row.effective,
          sources: row.sources,
        });
      }
      if (path === "/report-cycles/access") {
        const c =
          state.overview.classes.find(
            (x) => x.class_group_id === Number(q.get("class_group_id")),
          ) ?? state.overview.classes[0];
        return ok({
          class_group: {
            id: c.class_group_id,
            name: c.name,
            grade_id: c.grade_id,
            grade_name: c.grade_name,
          },
          ...PERIOD,
          students: c.class_group_id === 1 ? state.access : [],
          can_hold: true,
        });
      }
      if (path === "/report-cards/students-off") {
        const { student_ids, on_card } = body as { student_ids: number[]; on_card: boolean };
        for (const st of state.access as Array<{ student_id: number; on_card?: boolean }>) if (student_ids.includes(st.student_id)) st.on_card = on_card;
        return ok({ changed: student_ids, refused: [], students: student_ids.map((id) => ({ student_id: id, on_card })) });
      }
      if (path === "/report-cards/holds") {
        const { card_ids, holds: change } = body as {
          card_ids: number[];
          holds: Record<string, boolean>;
          reason?: string;
        };
        const results = card_ids.map((id) => {
          const s = state.access.find((x) => x.card?.id === id);
          if (s?.card) Object.assign(s.card.holds, change);
          const w = state.workbench.students.find((x) => x.card.id === id);
          if (w)
            Object.assign(
              w.card.holds,
              change,
              "approval" in change
                ? {
                    approval_reason: change.approval
                      ? (body.reason ?? null)
                      : null,
                  }
                : {},
            );
          return {
            report_card_id: id,
            student_id: s?.student_id ?? w?.student_id ?? null,
            ok: true,
            holds: s?.card?.holds ?? w?.card.holds,
          };
        });
        return json(route, {
          success: true,
          message: `${card_ids.length} report cards updated`,
          data: {
            ok: card_ids.length,
            failed: 0,
            changed: card_ids.length,
            results,
          },
        });
      }
      if (path === "/report-cycles/control-events")
        return ok({ events: events() });

      // Workbench
      // Empty assessments (super admin clean-up)
      if (path === "/marks-cleanup") return ok(cleanupList(state.cleanup));
      if (path === "/marks-cleanup/remove" || path === "/marks-cleanup/restore") {
        const picks = (body?.items ?? []) as Array<{ kind: string; id: number }>;
        const keys = new Set(picks.map((p) => `${p.kind}:${p.id}`));
        const removing = path.endsWith("/remove");
        const from = removing ? state.cleanup.items : state.cleanup.removed;
        const moved = from.filter((i: any) => keys.has(`${i.kind}:${i.id}`));
        if (removing) {
          state.cleanup.items = state.cleanup.items.filter((i: any) => !moved.includes(i));
          state.cleanup.removed = [...moved.map((i: any) => ({ kind: i.kind, id: i.id, title: i.title, subject_id: i.subject_id, subject_name: i.subject_name, removed_by_name: "Dara Mensah", removed_at: "2030-10-12T09:00:00.000Z" })), ...state.cleanup.removed];
        } else {
          state.cleanup.removed = state.cleanup.removed.filter((i: any) => !moved.includes(i));
          state.cleanup.items = [...emptyAssessments().filter((i) => keys.has(`${i.kind}:${i.id}`)), ...state.cleanup.items];
        }
        return ok({ done: moved.map((i: any) => ({ kind: i.kind, id: i.id, title: i.title })), refused: [] });
      }
      if (path === "/report-cycles") return ok(cycles());
      if (path === "/report-cycles/workbench") return ok(state.workbench);
      if (path === "/report-cards/transition") {
        const ids = (body?.report_card_ids ?? body?.card_ids ?? []) as number[];
        return json(route, {
          success: true,
          message: "done",
          data: {
            action: body?.action,
            ok: ids.length,
            failed: 0,
            results: ids.map((id) => ({
              report_card_id: id,
              student_id: id - 500,
              ok: true,
              status: "published",
            })),
          },
        });
      }
      if (path === "/report-cards/structure")
        return ok({
          builder: "normal",
          structure: { categories: ["CW", "HW", "MD", "EOT"] },
          competence_thresholds: {
            specific: 70,
            general: 60,
            complementary: 50,
          },
          pass_mark: 50,
        });

      // Templates page
      if (path === "/report-cards/templates/school")
        return ok({ profile: PROFILE, can_edit: true, source: "mis" });
      if (path === "/report-cards/templates/modules")
        return ok({ modules: [], default_module_weight: 100 });
      if (path === "/report-cards/templates/map-formative")
        return ok({
          ...PERIOD,
          scanned: 0,
          already_mapped: 0,
          mapped: 0,
          by_kind: { quiz: 0, assignment: 0, manual: 0 },
          subjects: 0,
          cards_updated: 0,
          dry_run: true,
        });
      if (path === "/report-cards/component-weights")
        return ok({
          components: [
            { key: "class_work", label: "Class work" },
            { key: "quiz", label: "Quizzes" },
          ],
          default: {},
          subject: null,
          effective: {},
        });
      if (path === "/report-cards/subject-terms") {
        if (method === "PUT") {
          for (const id of body.subject_ids as number[]) {
            const sub = state.subjectTerms.subjects.find((x) => x.subject_id === id)!;
            sub.off_terms = body.enabled
              ? sub.off_terms.filter((t) => t !== body.term)
              : [...new Set([...sub.off_terms, body.term])];
          }
          return json(route, {
            success: true,
            message: `Switched ${body.enabled ? "on" : "off"} for ${body.term}.`,
            data: { changed: body.subject_ids.length, off: [], frozen_cards: 0 },
          });
        }
        const names = String(url.searchParams.get("terms") ?? "").split(",").filter(Boolean);
        return ok({
          ...state.subjectTerms,
          terms: names.map((term) => ({ term, off: 0, frozen_cards: 0 })),
        });
      }
      if (path === "/report-cards/subject-weights") return ok(state.weights);
      const w = path.match(/^\/report-cards\/subject-weights\/(\d+)$/);
      if (w && method === "PUT") {
        const s = state.weights.subjects.find(
          (x) => x.subject_id === Number(w[1]),
        )!;
        s.weight = body.weight ?? 1;
        s.override = body.weight;
        s.source = body.weight == null ? "default" : "school";
        return ok({ subject_id: s.subject_id, weight: s.weight });
      }

      // The student's own card
      if (/^\/report-cards\/(student|preview)\/\d+$/.test(path)) {
        const c = opts.studentCard ?? {
          ok: false as const,
          code: "NOT_PUBLISHED",
        };
        if (!c.ok)
          return json(
            route,
            {
              success: false,
              code: c.code,
              message: "This report card is not available.",
            },
            c.code === "NOT_PUBLISHED" ? 404 : 403,
          );
        return ok({
          report_card: {
            id: 501,
            uuid: "uuid-501",
            student_id: 48,
            ...PERIOD,
            status: "published",
            version: 1,
            published_at: "2026-03-28T08:00:00Z",
            class_teacher_comment: null,
            attendance: { present: 58, absent: 2, late: 1, total_days: 60 },
          },
          grades: [],
          attributes: [],
          subject_names: {},
          raw_assessments: [],
          access: {
            audience: "student",
            can_download: c.canDownload,
            download_code: c.downloadCode ?? null,
            download_message: null,
          },
        });
      }

      // A student's own report cards: one open term, one the school has not released, one not ready.
      if (path === "/report-cards/mine")
        return ok({
          student_id: user.user_id,
          cards: [
            { term: "Term 1", academic_year: YEAR, state: "open", code: null, message: null, can_download: true, download_code: null, download_message: null, report_card_id: 5001, published_at: "2030-12-12T09:00:00Z", version: 1 },
            { term: "Term 2", academic_year: YEAR, state: "blocked", code: "AUDIENCE_OFF", message: "Not released", can_download: false, download_code: "AUDIENCE_OFF", download_message: null, report_card_id: null, published_at: null, version: null },
            { term: "Term 3", academic_year: YEAR, state: "waiting", code: "NOT_PUBLISHED", message: null, can_download: false, download_code: "NOT_PUBLISHED", download_message: null, report_card_id: null, published_at: null, version: null },
          ],
        });
      if (path === "/report-cards/mine/card") {
        if (url.searchParams.get("term") !== "Term 1") return json(route, { success: false, code: "AUDIENCE_OFF", message: "Not released" }, 403);
        const sub = (id: number, name: string, teacher: string, total: number, grade: string) => ({ subject_id: id, name, teacher, total, grade, remark: total >= 50 ? "Pass" : "Below the pass mark", passed: total >= 50 });
        return ok({
          term: "Term 1",
          academic_year: YEAR,
          published_at: "2030-12-12T09:00:00Z",
          report_card_id: 5001,
          version: 1,
          ranked: true,
          student: { name: "Avo Lindqvist", class_name: "Year 1 A", grade_name: "Year 1", program_name: null, registration_number: "REG-0048" },
          school: { name: "Example Academy" },
          pass_mark: 50,
          summary: { average: 71.4, grade: "B", remark: "Good", subjects_counted: 6, subjects_passed: 5, position: 4, position_of: 28 },
          groups: [
            { name: "Core subjects", subjects: [sub(1, "Mathematics", "Ruth Adeyemi", 84, "A"), sub(2, "English", "Clara Vasquez", 77, "B"), sub(3, "Physics", "Jonas Bekele", 43, "E")] },
            { name: "General subjects", subjects: [sub(4, "Entrepreneurship", "Mira Okafor", 69, "C"), sub(5, "Kinyarwanda", "Paulo Rivas", 91, "A"), sub(6, "Citizenship", "Ines Calder", 64, "C")] },
          ],
          attendance: { present: 58, absent: 2, late: 1, total: 60 },
          attributes: [
            { attribute_name: "Punctuality", rating: "Very good" },
            { attribute_name: "Teamwork", rating: "Good" },
          ],
          comments: { class_teacher: "A steady term with strong work in languages. Physics needs more practice.", head_teacher: "Well done. Keep it up." },
          next_term_begins_on: "2031-01-08",
          access: { audience: "student", can_download: true, download_code: null, download_message: null },
        });
      }

      // Quiz results page: one quiz, its attempts and the class of its subject.
      if (path === "/quizzes/901") return ok({ id: 901, title: "Quiz 1: Web UI introduction", description: "", total_points: 10, created_by: 1, can_manage: true, can_grade: true });
      if (path === "/quizzes/901/submissions") {
        const att = (n: number, name: string, pct: number, over: Record<string, unknown> = {}) => ({
          id: 700 + n,
          submission_id: 700 + n,
          student_id: 300 + n,
          student_name: name,
          student_email: `${name.split(" ")[0].toLowerCase()}@school.example`,
          completed_at: "2030-11-19T09:21:00Z",
          time_taken: 120 + n * 37,
          total_score: (pct / 10).toFixed(2),
          max_score: "10.00",
          percentage: pct,
          status: "completed",
          grade_status: "auto_graded",
          attempt_number: 1,
          ...over,
        });
        return ok([
          att(1, "Avo Lindqvist", 100),
          att(2, "Bexley Okoro", 90, { grade_status: "graded" }),
          att(3, "Cirro Vantongeren-Abernathy", 85),
          att(4, "Delphine Marwa", 72),
          att(5, "Emeka Solberg", 64),
          att(6, "Fenna Kiplagat", 40),
          att(7, "Goran Achterberg", 0, { grade_status: "pending", total_score: "0.00" }),
          att(8, "Halima Otieno-Brandt", 0, { status: "in_progress", grade_status: "pending", completed_at: null, time_taken: 0 }),
        ]);
      }
      if (path === "/quizzes/901/students") {
        const names = ["Avo Lindqvist", "Bexley Okoro", "Cirro Vantongeren-Abernathy", "Delphine Marwa", "Emeka Solberg", "Fenna Kiplagat", "Goran Achterberg", "Halima Otieno-Brandt", "Ikenna Vasquez", "Jorun Mbeki"];
        return ok(names.map((name, i) => ({ id: 301 + i, name, email: `${name.split(" ")[0].toLowerCase()}@school.example` })));
      }

      mock.fallback.add(`${method} ${path}`);
      return json(route, { success: true, data: [] });
    },
  );
  return mock;
}

const shot = async (
  page: Page,
  name: string,
  size: Size,
  theme: Theme,
  fullPage = true,
) => {
  // A full-page shot starts from the top, so the fixed header is drawn where it belongs.
  if (fullPage) await page.evaluate(() => window.scrollTo(0, 0));
  // Let fonts, transitions and toasts settle.
  await page.waitForTimeout(350);
  await page.screenshot({
    path: `${SHOTS}/${name}-${size.name}-${theme}.png`,
    fullPage,
  });
};

/** Nothing may be wider than the phone (a table may scroll inside its own panel). */
const expectNoSidewaysScroll = async (page: Page) => {
  const wide = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth - vw <= 1) return [];
    // Name what sticks out: elements past the right edge that no scrolling or clipping parent holds in.
    const clipped = (el: Element) => {
      for (
        let p = el.parentElement;
        p && p !== document.body;
        p = p.parentElement
      ) {
        const o = getComputedStyle(p).overflowX;
        if (o !== "visible" && p.getBoundingClientRect().right <= vw + 1)
          return true;
      }
      return false;
    };
    const out: string[] = [];
    for (const el of Array.from(document.body.querySelectorAll("*"))) {
      const r = el.getBoundingClientRect();
      if (r.width && r.right > vw + 1 && !clipped(el))
        out.push(
          `${el.tagName.toLowerCase()}[${el.getAttribute("data-testid") ?? ""}].${String(el.getAttribute("class") ?? "").slice(0, 90)} right=${Math.round(r.right)}`,
        );
      if (out.length >= 6) break;
    }
    if (out.length) return out;
    // Nothing obvious: list whatever reaches past the edge, clipped or not.
    for (const el of Array.from(document.body.querySelectorAll("*"))) {
      const r = el.getBoundingClientRect();
      if (r.right > vw + 1)
        out.push(
          `${el.tagName.toLowerCase()}.${String(el.getAttribute("class") ?? "").slice(0, 90)} left=${Math.round(r.left)} right=${Math.round(r.right)} ${getComputedStyle(el).position}`,
        );
      if (out.length >= 8) break;
    }
    return [
      `scrollWidth ${document.documentElement.scrollWidth} > ${vw}`,
      ...out,
    ];
  });
  expect(wide, "the page scrolls sideways").toEqual([]);
};

/** The owner's rules: flat (no shadow) and blue only, checked on what the screens render. */
const expectFlatAndBlue = async (page: Page, rootSelector: string) => {
  const bad = await page.evaluate((sel) => {
    const out: string[] = [];
    for (const root of Array.from(document.querySelectorAll(sel))) {
      for (const el of [root, ...Array.from(root.querySelectorAll("*"))]) {
        const cls = typeof el.className === "string" ? el.className : "";
        if (
          /(^|\s|:)(shadow(-(sm|md|lg|xl|2xl|inner))?|bg-gradient-\S+)(\s|$)/.test(
            cls,
          ) ||
          /(violet|purple|indigo|sky|cyan|fuchsia|teal)-\d/.test(cls)
        )
          out.push(`${el.tagName.toLowerCase()}.${cls.slice(0, 120)}`);
      }
    }
    return out;
  }, rootSelector);
  expect(bad, "shadow, gradient or a non-blue accent").toEqual([]);
};

/** Every real button in `root` is a pill. */
const expectRoundButtons = async (page: Page, rootSelector: string) => {
  const square = await page.evaluate((sel) => {
    const out: string[] = [];
    for (const root of Array.from(document.querySelectorAll(sel))) {
      // A dropdown's trigger is a form field (it matches the inputs), not a button.
      for (const b of Array.from(
        root.querySelectorAll(
          'button:not([aria-haspopup="listbox"]):not([role="combobox"])',
        ),
      )) {
        const r = b.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        const radius = parseFloat(getComputedStyle(b).borderTopLeftRadius) || 0;
        if (radius < Math.min(r.height / 2, 12) - 0.5)
          out.push(
            `${(b.getAttribute("data-testid") || b.textContent || b.getAttribute("aria-label") || "").trim().slice(0, 50)} (${radius}px)`,
          );
      }
    }
    return out;
  }, rootSelector);
  expect(square, "buttons that are not rounded-full").toEqual([]);
};

/** The shared Modal has no dialog role: find its panel from its heading, and tag it for the checks. */
const MODAL = '[data-e2e-modal="1"]';
const modalOf = async (page: Page, title: RegExp) => {
  const heading = page.getByRole("heading", { name: title });
  await expect(heading).toBeVisible();
  await heading.evaluate((h) =>
    h
      .closest(".fixed.inset-0")
      ?.querySelector(":scope > div > div")
      ?.setAttribute("data-e2e-modal", "1"),
  );
  return page.locator(MODAL);
};

// ─── The screens ─────────────────────────────────────────────────────────────

for (const size of SIZES) {
  test.describe(size.name, () => {
    // The size belongs to the browser context: a full-page shot puts the context's viewport back afterwards.
    test.use({
      viewport: { width: size.width, height: size.height },
      hasTouch: size.name === "phone",
    });
    for (const theme of THEMES) {
      const tag = `${size.name} ${theme}`;

      test(`settings: release switches, a toast and a help tip (${tag})`, async ({
        page,
      }) => {
        const mock = await setup(page, { size, theme });
        await page.goto("/taskmentor/report-cards/settings?tab=access");
        const student = page.getByTestId("release-switch-audience_student");
        await expect(student).toBeVisible({ timeout: 20_000 });
        await expect(page.locator("html")).toHaveClass(
          theme === "dark" ? /dark/ : /^(?!.*dark)/,
        );
        await shot(page, "settings-full", size, theme);
        if (size.name === "phone") await expectNoSidewaysScroll(page);
        await expectFlatAndBlue(
          page,
          "#release, #marks-completeness, #access, #history",
        );
        await expectRoundButtons(
          page,
          "#release, #marks-completeness, #access, #history",
        );

        // A release switch saves and says so.
        await page.locator("#release").scrollIntoViewIfNeeded();
        await expect(student).toHaveAttribute("aria-checked", "true");
        await student.click();
        await expect(student).toHaveAttribute("aria-checked", "false");
        await expect(page.locator(".Toastify__toast").first()).toBeVisible();
        expect(
          mock.calls.some(
            (c) =>
              c.method === "PUT" &&
              c.path === "/report-cycles/release-settings" &&
              (c.body as any).settings.audience_student === false,
          ),
        ).toBe(true);
        await shot(page, "settings-release-toast", size, theme, false);

        // A help tip opens next to its "?" and stays on screen.
        const tip = page.locator("#release").getByTestId("info-tip").first();
        await tip.scrollIntoViewIfNeeded();
        await tip.click();
        const bubble = page.getByRole("tooltip");
        await expect(bubble).toBeVisible();
        const box = (await bubble.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(size.width);
        expect(box.y).toBeGreaterThanOrEqual(0);
        await shot(page, "settings-info-tip", size, theme, false);
        await page.keyboard.press("Escape");
        await expect(bubble).toHaveCount(0);
      });

      test(`settings: subjects per term, each subject's weight and the card preview (${tag})`, async ({
        page,
      }) => {
        const mock = await setup(page, { size, theme });
        await page.goto("/taskmentor/report-cards/settings");
        // The page opens on Subjects: one switch per subject and term.
        const grid = page.getByTestId("subject-grid");
        await expect(grid).toBeVisible({ timeout: 20_000 });
        await expect(page.getByTestId("subject-switch-12-0")).toHaveAttribute("aria-checked", "false");
        await expect(page.getByTestId("subject-paused-12")).toContainText("2 paused");
        await shot(page, "settings-subjects", size, theme);
        if (size.name === "phone") await expectNoSidewaysScroll(page);
        await expectFlatAndBlue(page, "#rc-subjects");
        await expectRoundButtons(page, "#rc-subjects");

        // Switching a subject off saves at once and says so.
        const maths = page.getByTestId("subject-switch-11-0");
        await maths.click();
        await expect(maths).toHaveAttribute("aria-checked", "false");
        await expect(page.locator(".Toastify__toast").first()).toBeVisible();
        expect(
          mock.calls.some(
            (c) =>
              c.method === "PUT" &&
              c.path === "/report-cards/subject-terms" &&
              (c.body as any).enabled === false &&
              (c.body as any).subject_ids[0] === 11,
          ),
        ).toBe(true);
        await shot(page, "settings-subjects-toast", size, theme, false);

        // Marks: the template in use, the four shares, and every subject's own weight.
        await page.getByTestId("settings-tab-marks").click();
        await expect(page.getByTestId("settings-builder")).toBeVisible();
        await expect(page.getByTestId("weights-list")).toBeVisible();
        const weight = page.getByTestId("weight-input-11");
        await weight.fill("3");
        await weight.press("Enter");
        await expect(page.getByTestId("weight-source-11")).toContainText("Set by your school");
        expect(
          mock.calls.some(
            (c) => c.method === "PUT" && c.path === "/report-cards/subject-weights/11" && (c.body as any).weight === 3,
          ),
        ).toBe(true);
        await shot(page, "settings-marks", size, theme);
        if (size.name === "phone") await expectNoSidewaysScroll(page);
        await expectFlatAndBlue(page, "#rc-module-weights, #rc-pass");
        await expectRoundButtons(page, "#rc-module-weights, #rc-pass");

        // The card: the preview follows the display switches.
        await page.getByTestId("settings-tab-card").click();
        await expect(page.getByTestId("card-preview")).toBeVisible();
        await shot(page, "settings-card", size, theme);
        if (size.name === "phone") await expectNoSidewaysScroll(page);
      });

      test(`settings: a grade and a class scope (${tag})`, async ({ page }) => {
        await setup(page, { size, theme });
        await page.goto("/taskmentor/report-cards/settings#release");
        await expect(
          page.getByTestId("release-switch-audience_student"),
        ).toBeVisible({ timeout: 20_000 });
        const bar = page.getByTestId("scope-bar");
        await page.getByTestId("scope-grade").click();
        await bar.getByRole("combobox", { name: "Grade" }).click();
        await page.getByRole("option", { name: "Senior Four" }).click();
        // The grade turned parents off itself; the rest comes from the school.
        await expect(
          page.getByTestId("release-switch-audience_parent"),
        ).toHaveAttribute("aria-checked", "false");
        await bar.scrollIntoViewIfNeeded();
        await shot(page, "settings-scope-grade", size, theme, false);
        await page.getByTestId("scope-class_group").click();
        await bar.getByRole("combobox", { name: "Class" }).click();
        await page.getByRole("option", { name: "Senior Four Alpha" }).click();
        await expect(
          page.getByTestId("release-switch-student_download"),
        ).toHaveAttribute("aria-checked", "false");
        await bar.scrollIntoViewIfNeeded();
        await shot(page, "settings-scope-class", size, theme, false);
        await shot(page, "settings-scope-class-full", size, theme);
        if (size.name === "phone") await expectNoSidewaysScroll(page);
      });

      test(`settings: student access with holds and a student with no card, then history (${tag})`, async ({
        page,
      }) => {
        const mock = await setup(page, { size, theme });
        await page.goto("/taskmentor/report-cards/settings?class=1#access");
        const access = page.locator("#access");
        await expect(access.getByText("Bexley Okoro").first()).toBeVisible({
          timeout: 20_000,
        });
        await expect(access.getByText("Fenna Kiplagat").first()).toBeVisible();
        await access.scrollIntoViewIfNeeded();
        await shot(page, "settings-access", size, theme, false);
        await shot(page, "settings-access-full", size, theme);
        if (size.name === "phone") await expectNoSidewaysScroll(page);

        // The switch columns line up: same width, same centre, on every row.
        if (size.name === "desktop") {
          const cols = await access.evaluate((root) => {
            const byRow = new Map<number, number[]>();
            for (const s of Array.from(
              root.querySelectorAll('[role="switch"]'),
            )) {
              const r = s.getBoundingClientRect();
              const y = Math.round(r.top + r.height / 2);
              byRow.set(y, [...(byRow.get(y) ?? []), Math.round(r.left)]);
            }
            return [...byRow.values()];
          });
          const full = cols.filter((c) => c.length >= 3);
          expect(full.length).toBeGreaterThan(1);
          for (const c of full) expect(c).toEqual(full[0]);
        }

        // Lifting a hold saves and says so.
        const held = access
          .locator('[role="switch"][aria-checked="false"]:not([disabled])')
          .first();
        await held.scrollIntoViewIfNeeded();
        await held.click();
        await expect(page.locator(".Toastify__toast").first()).toBeVisible();
        expect(
          mock.calls.some(
            (c) => c.method === "PUT" && c.path === "/report-cards/holds",
          ),
        ).toBe(true);
        await shot(page, "settings-access-toast", size, theme, false);

        await page.getByTestId("settings-tab-history").click();
        const history = page.locator("#history");
        await history.scrollIntoViewIfNeeded();
        await expect(history.getByText("Dara Mbeki").first()).toBeVisible();
        await shot(page, "settings-history", size, theme, false);
      });

      test(`workbench: chips, hold icons, the Left out tab and the leave-out dialog (${tag})`, async ({
        page,
      }) => {
        const mock = await setup(page, { size, theme });
        await page.goto(
          `/taskmentor/report-cards/1?term=${encodeURIComponent(TERM)}&year=${YEAR}&table=1`,
        );
        await expect(page.getByText("Avo Lindqvist").first()).toBeVisible({
          timeout: 20_000,
        });
        await shot(page, "workbench", size, theme);
        if (size.name === "phone") await expectNoSidewaysScroll(page);

        await page.getByTestId("leave-out-row-501").scrollIntoViewIfNeeded();
        await page.getByTestId("leave-out-row-501").click();
        const reason = page.getByTestId("leave-out-reason");
        await expect(reason).toBeVisible();
        await expect(page.getByTestId("leave-out-confirm")).toBeDisabled();
        await reason.fill("Fees query with the bursar");
        await expect(page.getByTestId("leave-out-confirm")).toBeEnabled();
        const leaveOut = await modalOf(page, /^Leave Avo Lindqvist out\?$/);
        await page.waitForTimeout(400); // the dialog springs in
        await shot(page, "workbench-leave-out-dialog", size, theme, false);
        await expectRoundButtons(page, MODAL);
        await expectFlatAndBlue(page, MODAL);
        const lb = (await leaveOut.boundingBox())!;
        const cb = (await page.getByTestId("leave-out-confirm").boundingBox())!;
        expect(
          lb.x + lb.width - (cb.x + cb.width),
          "the buttons keep clear of the dialog's edge",
        ).toBeGreaterThanOrEqual(12);
        expect(lb.y + lb.height - (cb.y + cb.height)).toBeGreaterThanOrEqual(
          12,
        );
        await page.getByTestId("leave-out-confirm").click();
        await expect(page.locator(".Toastify__toast").first()).toBeVisible();
        expect(
          mock.calls.some(
            (c) =>
              c.method === "PUT" &&
              c.path === "/report-cards/holds" &&
              (c.body as any).holds.approval === true &&
              (c.body as any).reason === "Fees query with the bursar",
          ),
        ).toBe(true);
        await shot(page, "workbench-left-out-toast", size, theme, false);

        await page
          .getByRole("tab", { name: /Left out/ })
          .or(page.getByRole("button", { name: /^Left out/ }))
          .first()
          .click();
        await expect(
          page.getByText("Waiting for a late exam paper").first(),
        ).toBeVisible();
        await shot(page, "workbench-left-out-tab", size, theme);
      });

      test(`workbench: the publish dialog with its audience switches (${tag})`, async ({
        page,
      }) => {
        await setup(page, { size, theme });
        await page.goto(
          `/taskmentor/report-cards/1?term=${encodeURIComponent(TERM)}&year=${YEAR}&table=1`,
        );
        await expect(page.getByText("Avo Lindqvist").first()).toBeVisible({
          timeout: 20_000,
        });
        await page.getByLabel("Select Avo Lindqvist").first().check();
        await page.getByLabel("Select Bexley Okoro").first().check();
        await page
          .getByTestId("bulk-actions")
          .getByRole("button", { name: /^Publish \(/ })
          .click();
        const dialog = await modalOf(page, /^Publish \d+ report cards?$/);
        await expect(dialog.getByRole("switch").first()).toBeVisible();
        await page.waitForTimeout(400);
        await shot(page, "workbench-publish-dialog", size, theme, false);
        await expectRoundButtons(page, MODAL);
        await expectFlatAndBlue(page, MODAL);
        const nb = (await page.getByTestId("publish-now").boundingBox())!;
        const box = (await dialog.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(size.width);
        expect(box.x + box.width - (nb.x + nb.width)).toBeGreaterThanOrEqual(
          12,
        );
      });

      test(`templates: the sample card, a weight changed in its popover, weights at a glance (${tag})`, async ({
        page,
      }) => {
        const mock = await setup(page, { size, theme });
        await page.goto("/taskmentor/report-cards/templates");
        const picker = page.getByTestId("sample-class-picker");
        await expect(picker).toBeVisible({ timeout: 20_000 });
        await shot(page, "templates-example", size, theme);
        await picker.scrollIntoViewIfNeeded();
        await picker.click();
        await page.getByRole("option", { name: "Senior Four Alpha" }).click();
        const chip = page.getByTestId("weight-chip-12");
        await expect(chip).toBeVisible();
        await shot(page, "templates", size, theme);
        if (size.name === "phone") await expectNoSidewaysScroll(page);

        await chip.scrollIntoViewIfNeeded();
        await chip.click();
        const input = page.getByTestId("weight-input");
        await expect(input).toBeVisible();
        await input.fill("3.5");
        await shot(page, "templates-weight-popover", size, theme, false);
        const pop = (await page.getByTestId("weight-popover").boundingBox())!;
        expect(pop.x).toBeGreaterThanOrEqual(0);
        expect(pop.x + pop.width).toBeLessThanOrEqual(size.width);
        expect(pop.y).toBeGreaterThanOrEqual(0);
        expect(pop.y + pop.height).toBeLessThanOrEqual(size.height);
        await expect(page.getByTestId("weight-preview")).toBeVisible();
        await expectRoundButtons(page, '[data-testid="weight-popover"]');
        await expectFlatAndBlue(page, '[data-testid="weight-popover"]');
        await input.press("Enter");
        await expect(page.locator(".Toastify__toast").first()).toBeVisible();
        expect(
          mock.calls.some(
            (c) =>
              c.method === "PUT" &&
              c.path === "/report-cards/subject-weights/12" &&
              (c.body as any).weight === 3.5,
          ),
        ).toBe(true);
        await shot(page, "templates-weight-saved", size, theme, false);
      });

      test(`student: what a held or unreleased card says (${tag})`, async ({
        page,
      }) => {
        for (const [name, card] of [
          ["view-held", { ok: false, code: "VIEW_HELD" }],
          ["not-released", { ok: false, code: "AUDIENCE_OFF" }],
          [
            "download-off",
            { ok: true, canDownload: false, downloadCode: "DOWNLOAD_OFF" },
          ],
        ] as [string, StudentCard][]) {
          await page.unrouteAll({ behavior: "ignoreErrors" });
          await setup(page, { size, theme, as: "student", studentCard: card });
          await page.goto("/taskmentor/dashboard");
          const panel = page.getByTestId("report-card-panel");
          await expect(panel).toBeVisible({ timeout: 20_000 });
          await expect(
            panel.locator("[data-access-code]").first(),
          ).toBeVisible();
          await panel.scrollIntoViewIfNeeded();
          await shot(page, `student-${name}`, size, theme, false);
          await expectRoundButtons(page, '[data-testid="report-card-panel"]');
          if (size.name === "phone") await expectNoSidewaysScroll(page);
        }
      });
    }
  });
}

// ─── The class page redesign: next step, step cards, marks three ways, the teacher's lens, previews ───

const RD_NAMES = ["Nia Okoro", "Ben Achterberg", "Lea Marchetti", "Kofi Darko", "Ines Calder", "Omar Fadel", "Tessa Lindqvist", "Paulo Rivas", "Zuri Mwangi", "Hugo Brandt", "Selma Aksoy", "Dario Conti"];
const RD_SUBJECTS: Array<[number, string, string, string, number[], boolean]> = [
  // id, name, code, teacher, missing per assessment (0 length = not mapped), mine
  [21, "Development of Web User Interface", "WUI", "Mira Okafor", [7, 5, 2], true],
  [22, "Embedded Systems Hardware Designs", "ESH", "Jonas Bekele", [9, 6], false],
  [23, "Applied Mathematics I", "MAT", "Ruth Adeyemi", [4], false],
  [24, "Web Application Development Using JavaScript", "JS", "Mira Okafor", [3, 1], true],
  [25, "Maintain Professional Conversation (English)", "ENG", "Clara Vasquez", [2], false],
  [26, "Graphic User Interface Design", "GUI", "Mira Okafor", [], true],
  [27, "Programming Fundamentals Using C", "C", "Amina Sow", [0], false],
];
const RD_TITLES = ["Quiz 2: responsive page layouts with flexbox and CSS grid", "Practical: landing page", "End of term assessment"];

const redesignWorkbench = (teacher: boolean) => {
  const base = workbench();
  const students = RD_NAMES.map((name, i) => {
    const subjects: Record<number, unknown> = {};
    let missing = 0;
    RD_SUBJECTS.forEach(([sid, , , , gaps], c) => {
      if (!gaps.length) return;
      const items = gaps
        .map((m, k) => ({ m, k }))
        .filter(({ m, k }) => (i + k * 3 + c) % RD_NAMES.length < m)
        .map(({ k }) => ({ assessment_type: "quiz", assessment_id: sid * 10 + k, category: "FA", title: RD_TITLES[k], href: `/quizzes/${sid * 10 + k}/grades` }));
      missing += items.length;
      subjects[sid] = { total: 52 + ((i * 7 + c * 11) % 41), missing: items.length, covered: 60, missing_items: items };
    });
    return {
      ...wbStudent(i + 1, name, "draft"),
      subjects,
      missing_marks: missing,
      counted: missing === 0,
      has_comment: i > 1,
      attendance_days: i % 3 ? 40 : 0,
      blockers: missing ? [{ code: "MISSING_MARKS", message: `${missing} marks are missing` }] : [],
    };
  });
  return {
    ...base,
    class_group: { ...base.class_group, name: "Year 1 A" },
    subjects: RD_SUBJECTS.map(([subject_id, name, code, t, gaps, mine]) => ({
      subject_id,
      name,
      code,
      teachers: [t],
      i_teach: teacher && mine,
      mapped_cards: gaps.length ? students.length : 0,
      total_cards: students.length,
      missing_marks: students.reduce((a, st) => a + (((st.subjects as any)[subject_id]?.missing as number) ?? 0), 0),
      signoff: { status: subject_id === 27 ? "submitted" : "open", submitted_by: subject_id === 27 ? t : null, submitted_at: null, returned_reason: null },
    })),
    students,
    counts: { draft: students.length, reviewed: 0, approved: 0, published: 0, scheduled: 0, ready: students.filter((x) => !x.missing_marks).length, incomplete: students.filter((x) => x.missing_marks).length },
    blockers: [
      { code: "MISSING_MARKS", students: students.filter((x) => x.missing_marks).length, example: "Marks are missing" },
      { code: "NO_COMMENT", students: 2, example: "Class teacher's comment is empty" },
    ],
    can: teacher
      ? { review: false, approve: false, publish: false, edit_settings: false, comment: false, manage_release: false, leave_out: false, export_pdf: false }
      : { review: true, approve: true, publish: true, edit_settings: true, comment: true, manage_release: true, leave_out: true, export_pdf: true },
  };
};

const openRedesign = async (page: Page, size: Size, theme: Theme, teacher: boolean, query = "") => {
  const mock = await setup(page, { size, theme });
  const reminders: unknown[] = [];
  // Registered after setup's catch-all, so these win.
  await page.route(
    (url) => url.pathname.endsWith("/api/report-cycles/workbench"),
    (route) => json(route, { success: true, data: redesignWorkbench(teacher) }),
  );
  await page.route(
    (url) => url.pathname.endsWith("/api/report-cycles/remind-marks"),
    (route) => {
      reminders.push(route.request().postDataJSON());
      return json(route, { success: true, message: "Reminder sent to 4 teachers.", data: { teachers: 4, unreachable: 0, subjects: 6 } });
    },
  );
  await page.goto(`/taskmentor/report-cards/1?term=${encodeURIComponent(TERM)}&year=${YEAR}${query}`);
  return { mock, reminders };
};

for (const size of SIZES) {
  test.describe(`class page redesign, ${size.name}`, () => {
    test.use({ viewport: { width: size.width, height: size.height } });
    for (const theme of THEMES) {
      const tag = `${size.name}, ${theme}`;

      test(`reviewer: next step, steps, marks three ways, reminders, table on demand (${tag})`, async ({ page }) => {
        const { reminders } = await openRedesign(page, size, theme, false);
        const hero = page.getByTestId("next-step");
        await expect(hero).toContainText("Collect the missing marks", { timeout: 20_000 });
        await expect(page.getByTestId("workbench-matrix")).toHaveCount(0);
        await shot(page, "redesign-class", size, theme);
        if (size.name === "phone") await expectNoSidewaysScroll(page);
        for (const root of ['[data-testid="next-step"]', '[data-testid="approval-flow"]', '[data-testid="students-section"]']) {
          await expectRoundButtons(page, root);
          await expectFlatAndBlue(page, root);
        }

        await page.getByTestId("subject-22").getByRole("button").first().click();
        await expect(page.getByTestId("subject-22").getByText(RD_TITLES[0])).toBeVisible();
        await shot(page, "redesign-subject-open", size, theme);

        await page.getByTestId("marks-by-teacher").click();
        await expect(page.getByTestId("marks-by-teacher-list")).toContainText("Jonas Bekele");
        await shot(page, "redesign-by-teacher", size, theme);
        await page.getByTestId("marks-by-student").click();
        await expect(page.getByTestId("marks-by-student-grid")).toContainText("Nia Okoro");
        await shot(page, "redesign-by-student", size, theme);
        if (size.name === "phone") await expectNoSidewaysScroll(page);
        await expectRoundButtons(page, '[data-testid="approval-flow"]');

        await page.getByTestId("next-step-action").click();
        await expect(page.locator(".Toastify__toast").first()).toContainText("Reminder sent to 4 teachers.");
        expect(reminders.length).toBe(1);
        await expect(page.getByTestId("next-step-action")).toContainText("reminded");

        await page.getByTestId("flow-step-comments").getByRole("tab").click();
        await expect(page.getByTestId("class-teacher-rings")).toContainText("10 of 12 written");
        await shot(page, "redesign-comments", size, theme);
        await page.getByTestId("flow-step-publish").getByRole("tab").click();
        await expect(page.getByTestId("publish-audience-summary")).toBeVisible();
        await shot(page, "redesign-publish", size, theme);

        await page.getByTestId("students-toggle").click();
        await expect(page.getByTestId("workbench-matrix")).toBeVisible();
        await shot(page, "redesign-table-open", size, theme);
      });

      test(`teacher: own marks, where to start, who is missing (${tag})`, async ({ page }) => {
        await openRedesign(page, size, theme, true);
        const next = page.getByTestId("teacher-next");
        await expect(next).toContainText(/Enter \d+ marks/, { timeout: 20_000 });
        await expect(page.getByTestId("teacher-start")).toContainText("Start here");
        await shot(page, "redesign-teacher", size, theme);
        if (size.name === "phone") await expectNoSidewaysScroll(page);
        for (const root of ['[data-testid="teacher-view"]']) {
          await expectRoundButtons(page, root);
          await expectFlatAndBlue(page, root);
        }
        // The start row stays inside its card however long the assessment's name is.
        const card = (await next.boundingBox())!;
        const start = (await page.getByTestId("teacher-start").boundingBox())!;
        expect(start.x).toBeGreaterThanOrEqual(card.x);
        expect(start.x + start.width).toBeLessThanOrEqual(card.x + card.width + 1);

        await page.getByTestId("my-subject-21").getByRole("button", { name: /Quiz 2.*missing/ }).click();
        await expect(page.getByTestId("gap-names-quiz:210")).toBeVisible();
        await shot(page, "redesign-teacher-names", size, theme);
        if (size.name === "phone") await expectNoSidewaysScroll(page);
      });

      test(`preview: every card from the header, one student after another (${tag})`, async ({ page }) => {
        await openRedesign(page, size, theme, false, "&lens=class");
        await page.getByTestId("preview-cards").click({ timeout: 20_000 });
        const pager = page.getByTestId("preview-pager");
        await expect(pager).toContainText("1 of 12");
        await pager.getByRole("button", { name: "Next student" }).click();
        await expect(pager).toContainText("2 of 12");
        await page.keyboard.press("ArrowLeft");
        await page.keyboard.press("ArrowLeft");
        await expect(pager).toContainText("12 of 12");
        await shot(page, "redesign-preview", size, theme, false);
      });
    }
  });
}

// ─── Report cards home ───────────────────────────────────────────────────────

for (const size of SIZES) {
  test.describe(`report cards home, ${size.name}`, () => {
    test.use({ viewport: { width: size.width, height: size.height }, hasTouch: size.name === "phone" });
    for (const theme of THEMES) {
      test(`home: the school ring, the stage pipeline, class details on demand, and back from settings (${size.name}, ${theme})`, async ({ page }) => {
        await setup(page, { size, theme });
        await page.goto("/taskmentor/report-cards");
        const hero = page.getByTestId("school-pipeline");
        await expect(hero.getByTestId("stage-pipeline")).toBeVisible({ timeout: 20_000 });
        await expect(hero.getByTestId("tile-subjects-off")).toContainText("2");
        await expect(hero.getByTestId("tile-deadlines")).toContainText("1 overdue");
        await shot(page, "home", size, theme);
        if (size.name === "phone") await expectNoSidewaysScroll(page);

        // Who is still to submit opens inside the card, however long a subject's name is.
        const card = page.getByTestId("class-1");
        await card.getByTestId("details-1").click();
        await expect(card.getByText("Applied Mathematics")).toBeVisible();
        await expect(card.getByText("No teacher assigned")).toBeVisible();
        await shot(page, "home-details", size, theme);
        if (size.name === "phone") await expectNoSidewaysScroll(page);
        await expectRoundButtons(page, '[data-testid="class-1"]');
        await expectFlatAndBlue(page, '[data-testid="school-pipeline"]');

        // A stage filters the classes; the chip brings them all back.
        await hero.getByTestId("stage-4").click();
        await expect(page.getByTestId("class-1")).toHaveCount(0);
        await shot(page, "home-stage", size, theme, false);
        await page.getByTestId("clear-stage").click();
        await expect(page.getByTestId("class-1")).toBeVisible();

        // Settings and back again.
        await hero.getByTestId("tile-subjects-off").click();
        await expect(page).toHaveURL(/report-cards\/settings\?tab=subjects/);
        const back = page.getByTestId("page-back");
        await expect(back).toBeVisible({ timeout: 20_000 });
        await shot(page, "home-settings-back", size, theme, false);
        await back.click();
        await expect(page.getByTestId("school-pipeline")).toBeVisible();
      });
    }
  });
}

// ─── Empty assessments ───────────────────────────────────────────────────────

for (const size of SIZES) {
  test.describe(`empty assessments, ${size.name}`, () => {
    test.use({ viewport: { width: size.width, height: size.height }, hasTouch: size.name === "phone" });
    for (const theme of THEMES) {
      test(`clean-up: found from report cards, picked, removed and put back (${size.name}, ${theme})`, async ({ page }) => {
        const mock = await setup(page, { size, theme });
        await page.goto("/taskmentor/report-cards");
        await page.getByTestId("cleanup-link").click({ timeout: 20_000 });
        await expect(page.getByTestId("row-quiz-71")).toBeVisible({ timeout: 20_000 });
        await expect(page.getByTestId("figure-marks")).toContainText("39");
        await shot(page, "cleanup", size, theme);
        if (size.name === "phone") await expectNoSidewaysScroll(page);
        await expectFlatAndBlue(page, '[data-testid="cleanup-list"]');

        // The locked one can't be picked; select all takes the two finished ones (not the quiz still to come).
        await expect(page.getByTestId("row-manual-73").getByRole("checkbox")).toBeDisabled();
        await page.getByTestId("pick-all").check();
        await expect(page.getByTestId("cleanup-bar")).toContainText("2 selected");
        await shot(page, "cleanup-picked", size, theme, false);
        await expectRoundButtons(page, '[data-testid="cleanup-bar"]');
        await page.getByTestId("cleanup-remove").click();
        await expect(page.getByText("Remove 2 assessments?")).toBeVisible();
        await shot(page, "cleanup-confirm", size, theme, false);
        await page.getByRole("button", { name: "Remove", exact: true }).click();
        await expect(page.getByTestId("row-quiz-71")).toHaveCount(0);
        expect(mock.calls.some((c) => c.method === "POST" && c.path === "/marks-cleanup/remove" && c.body?.items?.length === 2)).toBe(true);
        await shot(page, "cleanup-removed-toast", size, theme, false);

        // Put one back from the Removed tab.
        await page.getByTestId("cleanup-tab-removed").click();
        await expect(page.getByTestId("removed-quiz-71")).toContainText("removed by Dara Mensah");
        await shot(page, "cleanup-removed-tab", size, theme);
        await page.getByTestId("restore-quiz-71").click();
        await expect(page.getByTestId("removed-quiz-71")).toHaveCount(0);
        await page.getByTestId("cleanup-tab-empty").click();
        await expect(page.getByTestId("row-quiz-71")).toBeVisible();
      });
    }
  });
}

for (const size of SIZES) {
  test.describe(`no report card, ${size.name}`, () => {
    test.use({ viewport: { width: size.width, height: size.height }, hasTouch: size.name === "phone" });
    for (const theme of THEMES) {
      test(`no card: a student is left off the term's cards and put back (${size.name}, ${theme})`, async ({ page }) => {
        const mock = await setup(page, { size, theme });
        await page.goto("/taskmentor/report-cards/settings?class=1#access");
        const access = page.locator("#access");
        await expect(access.getByText("Delphine Marwa").first()).toBeVisible({ timeout: 20_000 });
        // A published card is taken back before its student can be left off.
        await expect(page.getByTestId("access-card-101")).toBeDisabled();
        const sw = page.getByTestId("access-card-104");
        await sw.scrollIntoViewIfNeeded();
        await expect(sw).toHaveAttribute("aria-checked", "true");
        await sw.click();
        await expect(sw).toHaveAttribute("aria-checked", "false");
        await expect(page.locator(".Toastify__toast").first()).toContainText("no report card this term");
        expect(mock.calls.some((c) => c.method === "PUT" && c.path === "/report-cards/students-off" && c.body?.on_card === false && c.body?.student_ids?.[0] === 104)).toBe(true);
        await expect(page.getByTestId("access-off-104")).toBeVisible();
        for (const k of ["view", "download", "print"]) await expect(page.getByTestId(`access-${k}-104`)).toBeDisabled();
        await expect(page.getByTestId("access-filter-off")).toContainText("No card (1)");
        await shot(page, "no-card", size, theme, false);
        if (size.name === "phone") await expectNoSidewaysScroll(page);
        await expectFlatAndBlue(page, "#access");
        await expectRoundButtons(page, "#access");

        await page.getByTestId("access-filter-off").click();
        await expect(page.getByTestId("access-row-104")).toBeVisible();
        await expect(page.getByTestId("access-row-101")).toHaveCount(0);
        // Put back: nobody is left in the "No card" list.
        await sw.click();
        await expect(page.getByTestId("access-filter-off")).toContainText("No card (0)");
        await expect(page.getByTestId("access-no-match")).toContainText("Every student of this class gets a report card.");
        await page.getByTestId("access-filter-all").click();
        await expect(sw).toHaveAttribute("aria-checked", "true");
        expect(mock.calls.some((c) => c.method === "PUT" && c.path === "/report-cards/students-off" && c.body?.on_card === true)).toBe(true);
      });
    }
  });
}

for (const size of SIZES) {
  test.describe(`quiz results, ${size.name}`, () => {
    test.use({ viewport: { width: size.width, height: size.height }, hasTouch: size.name === "phone" });
    for (const theme of THEMES) {
      test(`quiz results: the class in one list, filtered by state and grade (${size.name}, ${theme})`, async ({ page }) => {
        await setup(page, { size, theme });
        await page.goto("/taskmentor/quizzes/901/submissions");
        await expect(page.getByTestId("results-list")).toBeVisible({ timeout: 20_000 });
        // 6 marked of a class of 10; two never started, one waits for a mark, one is in progress.
        await expect(page.getByTestId("results-headline")).toContainText("6 of 10 students marked");
        await expect(page.getByTestId("filter-no_mark")).toContainText("2");
        await expect(page.getByTestId("filter-to_grade")).toContainText("1");
        await expect(page.getByTestId("figure-best")).toContainText("100%");
        await shot(page, "quiz-results", size, theme);
        if (size.name === "phone") await expectNoSidewaysScroll(page);
        await expectFlatAndBlue(page, '[data-testid="quiz-results"]');
        await expectRoundButtons(page, '[data-testid="quiz-results"]');

        // Students with no mark, each with a button to record one.
        await page.getByTestId("results-show-missing").click();
        await expect(page.locator('[data-testid^="row-"]')).toHaveCount(2);
        await expect(page.getByTestId("record-309")).toBeVisible();
        await shot(page, "quiz-results-no-mark", size, theme, false);

        // A grade bar filters the list to that grade.
        await page.getByTestId("band-A").click();
        await expect(page.locator('[data-testid^="row-"]')).toHaveCount(2);
        await page.getByTestId("band-clear").click();
        await page.getByTestId("results-search").fill("fenna");
        await expect(page.locator('[data-testid^="row-"]')).toHaveCount(1);
      });
    }
  });
}

// ─── Student access by term or year, and the student's own report cards ──────

for (const size of SIZES) {
  test.describe(`student card access, ${size.name}`, () => {
    test.use({ viewport: { width: size.width, height: size.height }, hasTouch: size.name === "phone" });
    for (const theme of THEMES) {
      test(`access by term: the whole school for this term, then back to the level above (${size.name}, ${theme})`, async ({ page }) => {
        const mock = await setup(page, { size, theme });
        await page.goto("/taskmentor/report-cards/settings?tab=access");
        const student = page.getByTestId("release-switch-audience_student");
        await expect(student).toBeVisible({ timeout: 20_000 });
        await page.getByTestId("scope-term").click();
        await expect(page.getByTestId("release-source-audience_student")).toHaveText("From the school default");
        await expect(page.getByTestId("period-note")).toContainText(TERM);
        await expect(student).toHaveAttribute("aria-checked", "true");
        await student.click();
        await expect(student).toHaveAttribute("aria-checked", "false");
        await expect(page.locator(".Toastify__toast").first()).toBeVisible();
        await expect(page.getByTestId("release-source-audience_student")).toHaveText("Own setting");
        expect(mock.calls.some((c) => c.method === "PUT" && c.path === "/report-cycles/release-settings" && (c.body as any).scope === "term" && (c.body as any).settings.audience_student === false)).toBe(true);
        await page.locator("#release").scrollIntoViewIfNeeded();
        await shot(page, "access-by-term", size, theme, false);
        await expectFlatAndBlue(page, '[data-testid="scope-bar"], #release');
        await expectRoundButtons(page, '[data-testid="scope-bar"], #release');
        if (size.name === "phone") await expectNoSidewaysScroll(page);

        // A class follows the term now.
        await page.getByTestId("scope-year").click();
        await expect(page.getByTestId("release-source-audience_student")).toHaveText("From the school default");
        await expect(student).toHaveAttribute("aria-checked", "true");

        // Reset: the term follows the level above again.
        await page.getByTestId("scope-term").click();
        await page.getByTestId("release-reset-audience_student").click();
        await expect(student).toHaveAttribute("aria-checked", "true");
        expect(mock.calls.some((c) => c.method === "PUT" && (c.body as any)?.scope === "term" && (c.body as any).settings.audience_student === null)).toBe(true);
      });

      test(`my report cards: the term's results, a term not released and a term not ready (${size.name}, ${theme})`, async ({ page }) => {
        await setup(page, { size, theme, as: "student" });
        await page.goto("/taskmentor/my-report-cards");
        const card = page.getByTestId("my-card");
        await expect(card).toBeVisible({ timeout: 20_000 });
        await expect(page.getByTestId("my-card-headline")).toContainText("Term 1");
        await expect(page.getByTestId("my-card-position")).toContainText("4th");
        await expect(page.getByTestId("my-card-passed")).toContainText("5/6");
        await expect(page.getByTestId("my-card-improve")).toContainText("Physics");
        await expect(page.getByTestId("my-card-download")).toBeVisible();
        await shot(page, "my-report-cards", size, theme);
        await expectFlatAndBlue(page, '[data-testid="my-report-cards"]');
        await expectRoundButtons(page, '[data-testid="my-report-cards"]');
        if (size.name === "phone") await expectNoSidewaysScroll(page);

        // Highest first puts the best subject on top.
        await page.getByTestId("my-card-sort-high").click();
        await expect(page.getByTestId("my-card-subjects").locator("li").first()).toContainText("Kinyarwanda");

        // A term the school has not released to students shows no mark, only why.
        await page.getByTestId("my-card-term-Term 2").click();
        await expect(page.getByTestId("my-card-closed")).toBeVisible();
        await expect(page.getByTestId("access-notice-AUDIENCE_OFF")).toBeVisible();
        await expect(page.getByTestId("my-card")).toHaveCount(0);
        await shot(page, "my-report-cards-not-released", size, theme, false);

        await page.getByTestId("my-card-term-Term 3").click();
        await expect(page.getByTestId("access-notice-NOT_PUBLISHED")).toBeVisible();
      });
    }
  });
}
