import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import VerificationBlock from "../components/ReportCard/blocks/VerificationBlock";

/** The QR block of a Studio card: a saved card always shows its QR; before approval it says so. */
const draw = (verify: Record<string, unknown>) =>
  render(<VerificationBlock {...({ block: { id: "v1", type: "verification" }, ctx: { verify } } as any)} />).container;
const URL = "https://tm.example/verify/report-card/11111111-0000-4000-8000-000000000001?v=1";

describe("VerificationBlock", () => {
  it("shows the QR of a card that is not approved yet, marked as a preview and with no code", () => {
    const c = draw({ code: "", version: 1, url: URL, pending: true });
    expect(c.querySelector("svg, img, canvas")).not.toBeNull();
    expect(c.textContent).toContain("Preview: not approved yet");
    expect(c.textContent).not.toContain("Scan with a phone camera");
  });

  it("shows the code of an approved card", () => {
    const c = draw({ code: "7KQ2-M9TX", version: 2, url: URL });
    expect(c.textContent).toContain("7KQ2-M9TX");
    expect(c.textContent).not.toContain("Preview: not approved yet");
  });
});
