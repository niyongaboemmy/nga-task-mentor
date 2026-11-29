import type { BlockRendererProps } from "./types";
import { SignatureCells } from "./parts";

export default function SignaturesBlock({ block: b, ctx }: BlockRendererProps) {
  return (
    <div className="sigs">
      <SignatureCells roles={b.signatures || []} ctx={ctx} />
    </div>
  );
}
