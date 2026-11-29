/** User-facing strings of the cross-class "My comments" page (one module, for later translation). */
export const MY_COMMENTS_STRINGS = {
  title: "My comments",
  breadcrumb: "Report cards",
  description: "Every subject comment you write this term, one subject at a time across all your classes.",
  refresh: "Refresh",
  subjects: "Your subjects",
  across: (subject: string, n: number) => `${subject} in ${n} ${n === 1 ? "class" : "classes"}. J and K jump to the next and previous missing comment.`,
  noClasses: "You don't teach a class with a report cycle this term.",
  noSubjects: "No subject comments to write.",
  loadFailed: "Couldn't load your classes.",
  classFailed: (cls: string) => `Couldn't load ${cls}.`,
  retry: "Retry",
  off: "Template-driven comments are not turned on for this school.",
  backToCards: "Back to report cards",
  link: "My comments",
} as const;
