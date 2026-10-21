"use client";
import { useEffect, useState } from "react";

export default function ScrollTop() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const sync = () => setOn(window.scrollY > window.innerHeight);
    sync();
    window.addEventListener("scroll", sync, { passive: true });
    window.addEventListener("resize", sync);
    return () => { window.removeEventListener("scroll", sync); window.removeEventListener("resize", sync); };
  }, []);
  if (!on) return null;
  return <button type="button" className="to-top" aria-label="Back to top" onClick={() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
  }}>Top</button>;
}
