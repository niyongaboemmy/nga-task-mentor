import { motion } from "framer-motion";
import { useMotionSafe } from "../../ui/motion";

/**
 * Upload progress ring (blue on the Studio tokens). With `spin` it turns
 * slowly to show the server is still checking the image; reduced motion
 * shows a still, full ring instead.
 */
export default function ProgressRing({ pct, spin, size = 30, label }: { pct: number; spin?: boolean; size?: number; label: string }) {
  const m = useMotionSafe();
  const r = (size - 4) / 2;
  const c = 2 * Math.PI * r;
  const shown = spin ? 0.3 : Math.max(0.02, Math.min(1, pct / 100));
  return (
    <span role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={spin ? undefined : Math.round(pct)} className="inline-grid place-items-center">
      <motion.svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        animate={spin && !m.reduce ? { rotate: 360 } : { rotate: 0 }}
        transition={spin && !m.reduce ? { repeat: Infinity, duration: 1, ease: "linear" } : { duration: 0 }}
      >
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#DBEAFE" strokeWidth={3} />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="#2563EB"
          strokeWidth={3}
          strokeLinecap="round"
          strokeDasharray={c}
          animate={{ strokeDashoffset: c * (1 - (spin && m.reduce ? 1 : shown)) }}
          transition={m.t(0.2)}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </motion.svg>
    </span>
  );
}
