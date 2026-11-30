/** A picked or stored reference example: image thumbnail or a PDF badge, the file name, a note and actions. */
import { useState, type ReactNode } from "react";
import { FileText } from "lucide-react";

export interface ReferenceFileTileProps {
  url: string | null;
  name: string;
  pdf: boolean;
  note?: ReactNode;
  pdfLabel: string;
  children?: ReactNode;
}

export default function ReferenceFileTile({ url, name, pdf, note, pdfLabel, children }: ReferenceFileTileProps) {
  const [broken, setBroken] = useState(false);
  return (
    <div className="rcs-reffile">
      <span className="pv" aria-hidden="true">
        {!pdf && url && !broken ? (
          <img src={url} alt="" onError={() => setBroken(true)} />
        ) : (
          <span className="grid justify-items-center gap-1">
            <FileText size={18} />
            {pdf ? <span>{pdfLabel}</span> : null}
          </span>
        )}
      </span>
      <span className="meta">
        <b title={name}>{name}</b>
        {note ? <span>{note}</span> : null}
      </span>
      {children}
    </div>
  );
}
