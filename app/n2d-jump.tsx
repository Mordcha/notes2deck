"use client";
import { useEffect, useRef, useState } from "react";
import {
  JUMP_HOLD_SETTLE_MS,
  N2D_JUMP_LABEL,
  hasPageHash,
  holdN2dJump,
  jumpReachedTop,
  jumpScrollBehavior,
  locationWithoutHash,
  nextJumpHold,
  pageOffset,
  showN2dJumpDuring,
} from "@/lib/n2d-jump";
import styles from "./n2d-jump.module.css";

function readOffset() {
  return pageOffset(document.documentElement.scrollTop, window.pageYOffset, window.scrollY);
}

function readViewport() {
  return window.innerHeight || document.documentElement.clientHeight;
}

export default function N2dJump() {
  const [on, setOn] = useState(false);
  const hold = useRef(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const settle = useRef(0);

  useEffect(() => {
    // Hide only after the jump reaches the top, or after scroll events pause.
    // Clearing the hold at the show threshold would hide a focused control mid-flight.
    const publish = (settled = false) => {
      const offset = readOffset();
      const keep = nextJumpHold(hold.current, offset, settled);
      window.clearTimeout(settle.current);
      settle.current = keep ? window.setTimeout(() => publish(true), JUMP_HOLD_SETTLE_MS) : 0;
      hold.current = keep;
      const visible = showN2dJumpDuring(offset, readViewport(), keep);
      if (!visible) buttonRef.current?.blur();
      setOn(visible);
    };
    // An older gesture can emit scrollend just as this jump starts. Only an end
    // event that is actually at the top releases the hold. A pause in scroll
    // events covers a jump the reader interrupted above the top.
    const onEnd = () => {
      if (hold.current && jumpReachedTop(readOffset())) publish(true);
    };
    const onScroll = () => publish();
    publish();
    const capture = { passive: true, capture: true } as const;
    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("scroll", onScroll, capture);
    window.addEventListener("resize", onScroll);
    window.visualViewport?.addEventListener("scroll", onScroll, { passive: true });
    window.visualViewport?.addEventListener("resize", onScroll);
    window.addEventListener("scrollend", onEnd);
    document.addEventListener("scrollend", onEnd);
    return () => {
      window.clearTimeout(settle.current);
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("scroll", onScroll, capture);
      window.removeEventListener("resize", onScroll);
      window.visualViewport?.removeEventListener("scroll", onScroll);
      window.visualViewport?.removeEventListener("resize", onScroll);
      window.removeEventListener("scrollend", onEnd);
      document.removeEventListener("scrollend", onEnd);
    };
  }, []);

  return (
    <button
      ref={buttonRef}
      type="button"
      className={styles.n2dJump}
      hidden={!on}
      aria-hidden={!on}
      aria-label={N2D_JUMP_LABEL}
      onClick={(event) => {
        // Blur first. Hiding this control while it is focused moves focus to the
        // header (Try free, or a nav hash link) and the browser stops the scroll.
        event.currentTarget.blur();
        if (hasPageHash(window.location.hash)) {
          history.replaceState(history.state, "", locationWithoutHash(window.location.pathname, window.location.search));
        }
        const behavior = jumpScrollBehavior(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
        hold.current = holdN2dJump(behavior, readOffset());
        const target = { top: 0, behavior } as const;
        (document.scrollingElement || document.documentElement).scrollTo(target);
        window.scrollTo(target);
        // Instant jump (reduced motion): the page is already at the top. A smooth
        // jump keeps the hold, and the scroll listener hides the pill when it arrives.
        if (!hold.current) setOn(false);
      }}
    >
      Top
    </button>
  );
}
