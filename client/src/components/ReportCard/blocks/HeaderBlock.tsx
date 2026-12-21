import { CREST_LOGO_MAX_WIDTH, FIELD_LABELS, framedHeaderParts, headerRuleWidth } from "../../../vendor/report-card-engine";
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
    return (
      <div className="hd oft" data-lines="box">
        <div className="oft-top">
          <div className="oft-l">
            <div>{sc.country_line}</div>
            <div>{sc.ministry_line}</div>
            <div>
              {S.gov.district}: {sc.district}
            </div>
            <div data-edit="school.name">{sc.name.toUpperCase()}</div>
            <div>
              {S.gov.email}: {sc.email}
            </div>
            <div>
              {S.gov.tel}: {sc.phone}
            </div>
          </div>
          <Logo theme={t} size={58} />
          <div className="oft-r">
            {(idn?.fields || []).map((f) => (
              <div key={f}>
                <span data-edit={`block:${idn!.id}:field_labels.${f}`}>{(labels[f] || f).toUpperCase()}</span>: {val[f] ?? ""}
              </div>
            ))}
          </div>
        </div>
        {ttl ? (
          <div className="oft-ttl">
            <span data-edit={`block:${ttl.id}:${annual ? "annual" : "termly"}`}>{annual ? ttl.annual : ttl.termly}</span>
          </div>
        ) : null}
        {parts?.qualification ? (
          <div className="oft-q">
            <div>
              {S.qualification.title}: {q.title}
            </div>
            <div>
              {S.qualification.trade}: {q.trade}
            </div>
            <div>
              {S.qualification.rqf}: {q.rqf}
            </div>
            <div>
              {S.qualification.sector}: {q.sector}
            </div>
          </div>
        ) : null}
      </div>
    );
  } else if (b.variant === "government") {
    inner = (
      <div className="hd gov">
        <div className="gov-l">
          <div>{sc.country_line}</div>
          <div>{sc.ministry_line}</div>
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
