/**
 * "On the card": how large the logo prints, shown on the top of a card while
 * it is changed. An extra tool of the Image Studio, used by the report card
 * settings and the Report Card Studio.
 */
import { THEME_RANGES, logoSizePatch } from "../../vendor/report-card-engine";
import { Group, Pill, Slider } from "../imageStudio/controls";

const [MIN, MAX, STANDARD] = THEME_RANGES.logo_height;
const SIZES = [
  { label: "Small", value: 44 },
  { label: "Standard", value: STANDARD },
  { label: "Large", value: 96 },
  { label: "Extra large", value: 136 },
];

export interface LogoSize {
  logo_height: number;
  logo_max_width: number;
}

/** The head of a card at the printed proportions (794 px wide paper), scaled to its container. */
export function LogoOnCard({ src, size, schoolName, className = "" }: { src: string | null; size: LogoSize; schoolName?: string | null; className?: string }) {
  return (
    <div className={`overflow-hidden rounded-2xl border border-gray-200 bg-white dark:border-white/10 ${className}`} style={{ containerType: "inline-size" }}>
      <div className="flex items-start justify-between gap-[2cqw] p-[4cqw]" data-testid="logo-on-card">
        <div className="min-w-0 flex-1 space-y-[1.3cqw] pt-[0.4cqw]">
          <p className="truncate text-[2.4cqw] font-bold uppercase leading-none text-slate-900" style={{ fontSize: "max(8px, 2.2cqw)" }}>
            {schoolName || "School name"}
          </p>
          {[34, 46, 40].map((w) => (
            <span key={w} className="block h-[1cqw] min-h-[3px] rounded-full bg-slate-200" style={{ width: `${w}%` }} />
          ))}
        </div>
        {src ? (
          <img
            src={src}
            alt="The logo on the card"
            className="flex-none object-contain object-right-top"
            style={{ height: `${(size.logo_height / 794) * 100}cqw`, maxWidth: `${(size.logo_max_width / 794) * 100}cqw` }}
          />
        ) : (
          <span className="block animate-pulse rounded-lg bg-slate-100" style={{ height: `${(size.logo_height / 794) * 100}cqw`, width: "18cqw" }} />
        )}
      </div>
      <div className="mx-[4cqw] mb-[3cqw] h-[0.5cqw] min-h-[2px] bg-blue-600" />
    </div>
  );
}

export default function CardLogoSizePanel({ preview, size, onChange, schoolName }: { preview: string | null; size: LogoSize; onChange: (s: LogoSize) => void; schoolName?: string | null }) {
  const set = (h: number) => onChange(logoSizePatch(h));
  return (
    <div className="space-y-6">
      <Group title="Size on the card" hint="How large the logo prints at the top of the card. The picture itself is not changed.">
        <LogoOnCard src={preview} size={size} schoolName={schoolName} />
        <Slider label="Logo size" value={size.logo_height} min={MIN} max={MAX} step={2} neutral={STANDARD} unit=" px" onChange={set} />
        <div className="flex flex-wrap gap-1.5">
          {SIZES.map((s) => (
            <Pill key={s.label} on={size.logo_height === s.value} onClick={() => set(s.value)}>
              {s.label}
            </Pill>
          ))}
        </div>
      </Group>
      <p className="text-xs leading-relaxed text-gray-500 dark:text-gray-400">Still small? The file may have empty space around the logo. Open Crop and choose Trim the edges.</p>
    </div>
  );
}
