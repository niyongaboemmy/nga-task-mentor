import { STUDIO_CSS } from "./studioCss";

/** The Studio stylesheet, hoisted and de-duplicated by React 19. */
export default function StudioStyles() {
  return (
    <style href="rc-studio-styles" precedence="default">
      {STUDIO_CSS}
    </style>
  );
}
