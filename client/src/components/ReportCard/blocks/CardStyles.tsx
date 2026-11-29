import { CARD_CSS } from "./cardCss";

/** The card stylesheet, hoisted and de-duplicated by React 19 (one copy however many cards render). */
export default function CardStyles() {
  return (
    <style href="rc-card-styles" precedence="default">
      {CARD_CSS}
    </style>
  );
}
