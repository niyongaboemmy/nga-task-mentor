import { PHASE6_CSS } from "./phase6Css";

/** Styles of the guided steps and panels, hoisted and de-duplicated by React 19 (safe to render many times). */
export default function Phase6Styles() {
  return (
    <style href="rc-studio-phase6" precedence="default">
      {PHASE6_CSS}
    </style>
  );
}
