import { GUIDE_CSS } from "./guideCss";

/** The guide stylesheet, hoisted and de-duplicated by React 19. */
export default function GuideStyles() {
  return (
    <style href="rc-studio-guide-styles" precedence="default">
      {GUIDE_CSS}
    </style>
  );
}
