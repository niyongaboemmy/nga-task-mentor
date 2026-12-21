/**
 * Every user-facing string the Studio PDF prints that does not come from the
 * template itself (plan section 20, decision 7: one strings module per
 * feature so it can be translated later). Block names, field and role
 * labels live in the engine registry (BLOCKS, FIELD_LABELS, ROLE_LABELS).
 */

export const PDF_STRINGS = {
  term: (t: number) => `Term ${t}`,
  termResult: "Term",
  annual: "Annual",
  notEnrolled: "Not enrolled",
  notInAverage: "(not in the average)",
  otherSubjects: "Other subjects",
  rankingOff: "ranking off",

  tel: "Tel",
  website: "Website",
  email: "Email",
  district: "DISTRICT",
  emailUpper: "EMAIL",
  telUpper: "TEL",
  accreditationPlaceholder: "Accreditation logo",

  qualificationTitle: "QUALIFICATION TITLE",
  trade: "TRADE",
  rqfLevel: "RQF LEVEL",
  sector: "SECTOR",
  noQualification: "This class has no qualification details.",

  decision: "DECISION",
  notDecided: "Not yet decided",
  decisionOff: "No decision on this card (decision is off).",
  decisionAnnualOnly: "The decision appears on the annual card.",

  deliberationHeading: "DELIBERATION CONDITIONS",
  deliberationEach: "Each module is deliberated on its own.",
  deliberationPassLine: (group: string, v: number) => `The pass line for ${group} modules is ${v}%.`,
  deliberationPassMark: (v: number) => `The pass mark is ${v}%.`,

  gradingScale: "Grading Scale",
  result: "Result",
  competent: "C · Competent",
  notYetCompetent: "NYC · Not yet competent",
  passLine: "Pass line",

  key: "KEY",
  keyCompetence: "C / NYC",
  keyCompetenceMeaning: "Competent / Not Yet Competent",
  keyGrade: "Grade",
  keyTotal: "Total",
  keyClassAverage: "Class Average",
  keyWeight: "Module weight",
  keyPercentage: "Percentage",
  keyAnnualTotal: "Annual total",

  signatureOf: (role: string) => `Signature of ${role}:`,
  signatureLine: ".....................",
  commentOf: (role: string) => `${role}'s comment`,

  verifyHeading: "Verify this card",
  verifyScan: "Scan with a phone camera. Code ",
  verifyVersion: (v: number) => ` · version ${v}`,
  verifyPending: "The QR code is added when the card is approved.",
  verifyPreview: "Preview: not approved yet. The code confirms this card once it is approved.",

  schoolContacts: "School contacts",

  attendanceHeading: "ATTENDANCE",
  attendance: { present: "Present", absent: "Absent", excused: "Excused", late: "Late", sick: "Sick", total: "School days" },
  attendanceNone: "No attendance recorded.",
  attributesHeading: "LEARNER ATTRIBUTES",
  attributesNone: "No attributes rated.",
  nextTerm: "Next term begins",
  yes: "Yes",
  no: "No",
  empty: "—",

  provisional: "PROVISIONAL",
  unknownBlock: (t: string) => `Unknown block ${t}`,

  /** Preview-only sample comments (the prototype's), never printed on a real card. */
  sampleClassTeacher: (name: string, pct: number, annual: boolean) =>
    pct >= 80 ? `${name} has had an excellent ${annual ? "year" : "term"}.` : pct >= 60 ? `${name} is working well; keep up the effort.` : `${name} needs more support and regular practice.`,
  sampleHeadTeacher: "Promoted to the next class with encouragement.",

  docTitle: (name: string, period: string) => `Report Card - ${name} - ${period}`,
  docSubject: "Student report card",
  packTitle: (cls: string, period: string) => `Report Cards - ${cls} - ${period}`,
} as const;
