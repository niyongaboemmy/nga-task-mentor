/**
 * The welcome's 6-second muted loop of on-card editing: a pointer moves to
 * the title, clicks, and the title changes. Drawn with framer-motion (no
 * video asset); with reduced motion it shows the edited state, still.
 */
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { useMotionSafe } from "../../ui/motion";
import { GUIDE_STRINGS as G } from "../strings";

const LOOP_MS = 6000;

export default function EditingLoop() {
  const m = useMotionSafe();
  const [phase, setPhase] = useState<0 | 1 | 2>(m.reduce ? 2 : 0);

  useEffect(() => {
    if (m.reduce) {
      setPhase(2);
      return;
    }
    let timers: ReturnType<typeof setTimeout>[] = [];
    const run = () => {
      setPhase(0);
      timers = [setTimeout(() => setPhase(1), 1800), setTimeout(() => setPhase(2), 3000), setTimeout(run, LOOP_MS)];
    };
    run();
    return () => timers.forEach(clearTimeout);
  }, [m.reduce]);

  const cursor = phase === 0 ? { x: 210, y: 120 } : { x: 150, y: 46 };
  return (
    <figure className="rcg-loop m-0" aria-hidden="true">
      <div className="rcg-paper">
        <div className="hdr">
          <span className="crest" />
          <div className="grid flex-1 gap-1">
            <span className="bar" style={{ width: "70%" }} />
            <span className="bar" style={{ width: "45%" }} />
          </div>
        </div>
        <motion.div className={`ttl${phase === 1 ? " on" : ""}`} animate={{ scale: phase === 1 && !m.reduce ? 1.02 : 1 }} transition={{ duration: 0.15 }}>
          {phase === 2 ? G.welcome.loopTitleTo : G.welcome.loopTitleFrom}
        </motion.div>
        <div className="rows">
          {[92, 80, 86, 74, 88].map((w, i) => (
            <i key={i} style={{ width: `${w}%` }} />
          ))}
        </div>
        {m.reduce ? null : (
          <motion.svg className="rcg-cursor" viewBox="0 0 24 24" initial={false} animate={{ x: cursor.x, y: cursor.y, scale: phase === 1 ? 0.85 : 1 }} transition={{ duration: phase === 0 ? 0.01 : 0.9, ease: "easeInOut" }} style={{ left: 0, top: 0 }}>
            <path d="M4 2l15 10-7 1.5L9 21z" fill="currentColor" stroke="#fff" strokeWidth="1.5" strokeLinejoin="round" />
          </motion.svg>
        )}
      </div>
      <figcaption className="rcg-loop-cap">{G.welcome.loopCaption}</figcaption>
    </figure>
  );
}
