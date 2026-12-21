import { CREST_LOGO_MAX_WIDTH, FIELD_LABELS, NATIONAL_LINES, framedHeaderParts, headerRuleWidth } from "../../../vendor/report-card-engine";
import { identityValues } from "./IdentityBlock";
import type { BlockRendererProps } from "./types";
import { Logo, Rule } from "./parts";
import { CARD_STRINGS as S } from "./strings";

/** School header in three variants, then the (clickable) line under it. */
export default function HeaderBlock({ block: b, ctx }: BlockRendererProps) {
  const t = ctx.theme;
  const sc = ctx.school;
  let inner;
  if (b.variant === "official_table") {
    // One bordered table: school lines · logo · learner details, the title, then the qualification cells.
    const parts = framedHeaderParts(ctx.def.layout.blocks);
    const idn = parts?.identity;
    const ttl = parts?.title;
    const val = identityValues(ctx);
    const labels: Record<string, string> = { ...FIELD_LABELS, ...(idn?.field_labels || {}) };
    const annual = ctx.R.annual;
    const q = ctx.data.qualification ?? {};
    type Line = [string, string | null | undefined, string?];
    const sections: Line[][] = [
      (idn?.fields || []).map((f) => [(labels[f] || f).toUpperCase(), val[f], `block:${idn!.id}:field_labels.${f}`] as Line),
      parts?.qualification
        ? ([
            [S.qualification.title, q.title],
            [S.qualification.trade, q.trade],
            [S.qualification.rqf, q.rqf],
            [S.qualification.sector, q.sector],
          ] as Line[])
        : [],
    ].filter((g) => g.length);
    return (
      <div className="hd oft" data-lines="box">
        <div className="oft-top">
          <div className="oft-l">
            <div>{sc.country_line || NATIONAL_LINES.country}</div>
            <div>{sc.ministry_line || NATIONAL_LINES.ministry}</div>
            <div>
              {S.gov.district}: {sc.district}
            </div>
            <div>
              <b data-edit="school.name">{sc.name.toUpperCase()}</b>
            </div>
            <div>
              {S.gov.email}: {sc.email}
            </div>
            <div>
              {S.gov.tel}: {sc.phone}
            </div>
          </div>
          <Logo theme={t} size={58} />
        </div>
        {ttl ? (
          <div className="oft-ttl">
            <span data-edit={`block:${ttl.id}:${annual ? "annual" : "termly"}`}>{annual ? ttl.annual : ttl.termly}</span>
          </div>
        ) : null}
        {sections.map((g, n) => (
          // Pairs come left, right, left, right: even ones in the left cell, odd ones in the right.
          <div className="oft-q" key={n}>
            {[0, 1].map((side) => (
              <div key={side}>
                {g
                  .filter((_, k) => k % 2 === side)
                  .map(([l, v, edit]) => (
                    <div key={l}>
                      {edit ? <span data-edit={edit}>{l}</span> : l}: {v ?? ""}
                    </div>
                  ))}
              </div>
            ))}
          </div>
        ))}
      </div>
    );
  } else if (b.variant === "government") {
    inner = (
      <div className="hd gov">
        <div className="gov-l">
          <div>{sc.country_line || NATIONAL_LINES.country}</div>
          <div>{sc.ministry_line || NATIONAL_LINES.ministry}</div>
          <div>
            {S.gov.district}: {sc.district}
          </div>
          <div>
            <b data-edit="school.name">{sc.name.toUpperCase()}</b>
          </div>
          <div>
            {S.gov.email}: {sc.email}
          </div>
          <div>
            {S.gov.tel}: {sc.phone}
          </div>
        </div>
        <Logo theme={t} size={58} />
      </div>
    );
  } else if (b.variant === "centered") {
    inner = (
      <div className="hd ctr">
        <Logo theme={t} size={56} />
        <div className="ctr-name" data-edit="school.name">
          {sc.name}
        </div>
        {b.show_tagline ? (
          <div className="tag" data-edit="school.tagline">
            {sc.tagline}
          </div>
        ) : null}
        <div className="ctr-contacts">{[sc.phone, sc.email, sc.website].filter(Boolean).join(" · ")}</div>
      </div>
    );
  } else {
    const accreditation = !b.accreditation ? (
      <div />
    ) : t.accreditation_logo ? (
      <img className="acc-img" data-asset="accreditation_logo" src={t.accreditation_logo} alt={S.accreditationLogo} />
    ) : (
      <div className="acc" data-asset="accreditation_logo">
        {S.accreditationSlot}
        {ctx.editing ? (
          <>
            <br />
            <small>{S.clickToUpload}</small>
          </>
        ) : null}
      </div>
    );
    inner = (
      <div className="hd cca">
        <div className="cca-l">
          <Logo theme={t} size={64} maxWidth={CREST_LOGO_MAX_WIDTH} />
          <div>
            <div className="cca-name" data-edit="school.name">
              {sc.name}
            </div>
            {b.show_tagline ? (
              <div className="tag" data-edit="school.tagline">
                {(sc.tagline || "").toUpperCase()}
              </div>
            ) : null}
          </div>
        </div>
        <div className="cca-c">
          <div>
            {S.contacts.tel}: {sc.phone}
          </div>
          <div>
            {S.contacts.website}: {sc.website}
          </div>
          <div>
            {S.contacts.email}: {sc.email}
          </div>
        </div>
        {accreditation}
      </div>
    );
  }
  return (
    <>
      {inner}
      <Rule lineKey="header_rule" width={headerRuleWidth(b, t)} style={t.header_rule_style} color={t.header_rule_color} selection={ctx.selection} />
    </>
  );
}
