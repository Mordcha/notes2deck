"use client";
import { useEffect, useState } from "react";
import { N2D_JUMP_LABEL, pageOffset, showN2dJump } from "@/lib/n2d-jump";
import styles from "./n2d-jump.module.css";

export default function N2dJump() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const sync = () => {
      const viewport = window.innerHeight || document.documentElement.clientHeight;
      const offset = pageOffset(document.documentElement.scrollTop, window.pageYOffset, window.scrollY);
      setOn(showN2dJump(offset, viewport));
    };
    sync();
    const capture = { passive: true, capture: true } as const;
    window.addEventListener("scroll", sync, { passive: true });
    document.addEventListener("scroll", sync, capture);
    window.addEventListener("resize", sync);
    window.visualViewport?.addEventListener("scroll", sync, { passive: true });
    window.visualViewport?.addEventListener("resize", sync);
    return () => {
      window.removeEventListener("scroll", sync);
      document.removeEventListener("scroll", sync, capture);
      window.removeEventListener("resize", sync);
      window.visualViewport?.removeEventListener("scroll", sync);
      window.visualViewport?.removeEventListener("resize", sync);
    };
  }, []);
  return <button type="button" className={styles.n2dJump} hidden={!on} aria-hidden={!on} aria-label={N2D_JUMP_LABEL} onClick={() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const behavior = reduce ? "auto" : "smooth";
    (document.scrollingElement || document.documentElement).scrollTo({ top: 0, behavior });
    window.scrollTo({ top: 0, behavior });
  }}>Top</button>;
}
