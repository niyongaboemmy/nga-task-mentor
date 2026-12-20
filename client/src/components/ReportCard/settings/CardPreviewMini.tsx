/**
 * A small sample card that follows the "what the card shows" switches as they
 * are flipped, so a setting is seen before it is saved. The names and marks
 * are invented.
 */
interface Props {
  builder: "normal" | "tvet";
  passMark: number;
  thresholds: { specific: number; general: number };
  bands: Array<{ min: number; letter: string }>;
  showPosition: boolean;
  showClassAverage: boolean;
  showTeacher: boolean;
  showSubjectRank: boolean;
  showCompetence: boolean;
  attributes: string[];
  headTitle: string;
  twoSigners: boolean;
}

const ROWS: Array<{ name: string; teacher: string; mark: number; rank: string; kind: "specific" | "general" }> = [
  { name: "Web User Interface", teacher: "N. Okafor", mark: 78, rank: "4/32", kind: "specific" },
  { name: "Database Development", teacher: "L. Haddad", mark: 64, rank: "12/32", kind: "specific" },
  { name: "Applied Mathematics", teacher: "P. Lindqvist", mark: 71, rank: "7/32", kind: "general" },
  { name: "English", teacher: "M. Tanaka", mark: 55, rank: "15/32", kind: "general" },
];

const letterOf = (mark: number, bands: Props["bands"]) => {
  const list = bands.filter((b) => Number.isFinite(b.min) && b.letter).sort((a, b) => b.min - a.min);
  return list.find((b) => mark >= b.min)?.letter ?? "–";
};

export default function CardPreviewMini(p: Props) {
  const tvet = p.builder === "tvet";
  const showResult = tvet ? p.showCompetence : true;
  const stats = [{ label: "Average", value: "67" }, ...(p.showClassAverage ? [{ label: "Class average", value: "61" }] : []), ...(p.showPosition ? [{ label: "Position", value: "5 of 32" }] : [])];
  const ratings = p.attributes.filter(Boolean).slice(0, 6);
  return (
    <div data-testid="card-preview" aria-label="Sample card preview" role="img" className="select-none rounded-2xl border border-gray-200 bg-white p-4 text-gray-900 dark:border-white/10 dark:bg-gray-50">
      <div className="flex items-center gap-2.5 border-b-2 border-gray-900 pb-2.5">
        <span className="h-8 w-8 flex-none rounded-lg bg-blue-600" />
        <span className="min-w-0">
          <span className="block text-sm font-bold">Student report card</span>
          <span className="block text-[11px] text-gray-600">Year 1 A · Term 1</span>
        </span>
      </div>
      <div className="mt-2 flex gap-2 text-[10px] font-bold uppercase tracking-wide text-gray-600">
        <span className="flex-1">{tvet ? "Module" : "Subject"}</span>
        <span className="w-9 text-right">Mark</span>
        {showResult ? <span className="w-12 text-center">{tvet ? "Result" : "Grade"}</span> : null}
        {p.showSubjectRank ? <span className="w-11 text-right">Rank</span> : null}
      </div>
      {ROWS.map((r) => {
        const ok = tvet ? r.mark >= p.thresholds[r.kind] : r.mark >= p.passMark;
        return (
          <div key={r.name} className="flex min-h-9 items-center gap-2 border-t border-gray-200">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-semibold">{r.name}</span>
              {p.showTeacher ? <span className="block text-[11px] text-gray-600">{r.teacher}</span> : null}
            </span>
            <span className="w-9 text-right text-[13px] font-bold tabular-nums">{r.mark}</span>
            {showResult ? (
              <span className="w-12 text-center">
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${ok ? "bg-blue-100 text-blue-900" : "bg-amber-100 text-amber-900"}`}>{tvet ? (ok ? "C" : "NYC") : letterOf(r.mark, p.bands)}</span>
              </span>
            ) : null}
            {p.showSubjectRank ? <span className="w-11 text-right text-xs font-semibold tabular-nums text-gray-600">{r.rank}</span> : null}
          </div>
        );
      })}
      <div className="mt-1 flex flex-wrap gap-2 border-t-2 border-gray-900 pt-2.5">
        {stats.map((x) => (
          <span key={x.label} className="min-w-[5.5rem] flex-1 rounded-xl bg-gray-100 px-2.5 py-1.5">
            <span className="block text-[10px] font-bold uppercase tracking-wide text-gray-600">{x.label}</span>
            <span className="block text-base font-bold tabular-nums">{x.value}</span>
          </span>
        ))}
      </div>
      {ratings.length ? (
        <div className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-1">
          {ratings.map((name) => (
            <span key={name} className="flex items-center gap-2 text-xs font-semibold">
              <span className="min-w-0 flex-1 truncate">{name}</span>
              <span className="flex gap-0.5">
                {[0, 1, 2, 3].map((i) => (
                  <span key={i} className={`h-2 w-2 rounded-full ${i < 3 ? "bg-blue-600" : "bg-gray-300"}`} />
                ))}
              </span>
            </span>
          ))}
        </div>
      ) : null}
      <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-gray-200 pt-2 text-[11px] font-semibold text-gray-600">
        {(p.twoSigners ? ["Reviewed", "Approved"] : ["Reviewed and approved"]).map((role, i) => (
          <span key={role} className="inline-flex items-center gap-1.5">
            <span className="grid h-6 w-6 place-items-center rounded-full bg-blue-600 text-[10px] font-bold text-white">{p.twoSigners && i === 0 ? "RA" : "AS"}</span>
            {role}
          </span>
        ))}
        <span className="ml-auto truncate">{p.headTitle || "Principal"}</span>
      </div>
    </div>
  );
}
