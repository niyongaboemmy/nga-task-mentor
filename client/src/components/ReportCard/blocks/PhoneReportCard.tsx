import { useMemo, type CSSProperties, type ReactNode } from "react";
import { fmt } from "../../../vendor/report-card-engine";
import { buildContext, type BuildContextInput } from "./context";
import { cellOf, subjectComment } from "./cells";
import { QrCode } from "./parts";
import CardStyles from "./CardStyles";
import { CARD_STRINGS as S } from "./strings";

export interface PhoneReportCardProps extends BuildContextInput {
  /** Follow the phone's dark mode (the printed card is always light). */
  dark?: boolean;
  className?: string;
  empty?: ReactNode;
  /** Real cards not approved yet have no verification code: leave the QR out. */
  hideVerification?: boolean;
}

/**
 * The same template as a phone card for learners and parents: summary first,
 * one card per subject, then the QR verification. What the printed card
 * shows, hides and renames follows here.
 */
export default function PhoneReportCard(props: PhoneReportCardProps) {
  const { dark, className = "", empty, hideVerification } = props;
  const ctx = useMemo(
    () => buildContext(props),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [props.def, props.result, props.studentId, props.school, props.brand, props.resolveAsset, props.theme, props.version, props.verification, props.extras],
  );
  if (!ctx) return <>{empty ?? null}</>;
  const { def, R, s, school, theme: th, verify } = ctx;
  const T = def.layout.table;
  const L = def.layout.labels;
  const f = T.formats || {};
  const k = R.annual ? "annual" : R.periods[0];
  const sm = s.summary[k];
  const P = R.positions[k];
  const place = P?.ranks[String(s.st.id)];
  const titleB = def.layout.blocks.find((b) => b.type === "title");
  const conductMax = def.structure.conduct_max || 40;
  const chips: ReactNode[] = [];
  if (T.summary.includes("position") && P && place != null)
    chips.push(
      <span className="mchip2" key="pos">
        {S.phone.position(place, P.of)}
      </span>,
    );
  if (s.decision?.value)
    chips.push(
      <span className="mchip2 strong" key="dec">
        {s.decision.value}
      </span>,
    );
  const conduct = s.behaviour?.[k];
  if (T.summary.includes("conduct") && conduct != null)
    chips.push(
      <span className="mchip2" key="con">
        {S.phone.conduct(conduct, conductMax)}
      </span>,
    );

  const list: ReactNode[] = [];
  for (const g of def.structure.subject_groups) {
    const subs = R.data.subjects.filter((z) => z.group === g.key);
    if (!subs.length) continue;
    list.push(
      <div className="mgrp" key={`g-${g.key}`}>
        {g.label}
      </div>,
    );
    for (const subj of subs) {
      const c = cellOf(s, subj.code, k);
      const ok = c?.status === "ok";
      const ca = T.period.includes("class_avg") ? R.classAvg[subj.code]?.[k] : null;
      list.push(
        <div className="msub" key={subj.code}>
          <div className="mrow">
            <div>
              <div className="mname">{subj.name}</div>
              {T.trailing.includes("teacher") && subj.teacher ? <span className="mteach">{subj.teacher}</span> : null}
            </div>
            <div className="mval">
              {c && c.status === "ok" ? (
                <>
                  {fmt(c.total, f.total || "auto1")}
                  <small>/{fmt(c.max, "auto2")}</small>
                </>
              ) : (
                <small>{c?.status === "not_enrolled" ? S.phone.notEnrolled : S.phone.notAssessed}</small>
              )}
              {ok && c.status === "ok" && c.grade ? <span className={`mgrade${c.grade.ok ? "" : " low"}`}>{c.grade.label}</span> : null}
            </div>
          </div>
          {R.annual ? (
            <div className="mterms">
              {R.periods.map((t) => {
                const tc = s.cells[subj.code]?.[t];
                return (
                  <span key={t}>
                    T{t} <b>{tc?.status === "ok" ? fmt(tc.total, f.total || "auto1") : "–"}</b>
                  </span>
                );
              })}
            </div>
          ) : null}
          <div className="mfoot">{ca ? <span className="mca">{S.phone.classAvg(fmt(ca.value, "fixed1"))}</span> : null}</div>
          {T.trailing.includes("comment") ? <p className="mcm">{subjectComment(R, s, subj).text}</p> : null}
        </div>,
      );
    }
  }

  return (
    <div className={`rc-mcard${dark ? " pdark" : ""} ${className}`} style={{ "--navy": th.accent } as CSSProperties}>
      <CardStyles />
      <div className="mtop">
        {th.logo ? <img className="mlogo" src={th.logo} alt="" /> : null}
        <div className="mschool">{school.name}</div>
        <div className="mttl">{titleB ? (R.annual ? titleB.annual : titleB.termly) : S.phone.report}</div>
      </div>
      <div className="mhero">
        <div className="mlearner">{s.st.name}</div>
        <div className="mmeta">
          {R.data.class_name} · {R.data.year} · {R.annual ? S.year : S.term(k)}
        </div>
        <div className="mbig">
          {sm ? fmt(sm.pct, f.overall || "fixed2") : "–"}
          <small>%</small>
        </div>
        <div className="mbigl">{L.overall || S.phone.overall}</div>
        <div className="mchips">{chips}</div>
      </div>
      <div className="mlist">{list}</div>
      {hideVerification ? null : (
        <div className="mver">
          <QrCode text={verify.url} px={76} />
          <div>
            <b>{S.verifyHeading}</b>
            <span>{verify.code ? S.verifyCode(verify.code, verify.version) : S.verifyVersion(verify.version)}</span>
            <span>{S.verifyAnyone}</span>
          </div>
        </div>
      )}
      <div className="mfoot2">{S.phone.issuedBy(school.name)}</div>
    </div>
  );
}
