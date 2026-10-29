"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { hashElementId, needsHashScroll } from "@/lib/hash-scroll";

// Scroll to #pricing, #how, #faq, #contact, and any other in-page id after a full load
// (including a magic-link redirect) and when the path changes. Retries cover the
// framework resetting scroll to the top after hydration. A target already on screen,
// or one the reader has scrolled past, is left alone.
export default function HashScroll() {
  const pathname = usePathname();
  useEffect(() => {
    const align = () => {
      const id = hashElementId(window.location.hash);
      if (!id) return;
      const el = document.getElementById(id);
      if (!el || !needsHashScroll(el.getBoundingClientRect().top)) return;
      el.scrollIntoView({ block: "start", behavior: "auto" });
    };
    align();
    const raf = requestAnimationFrame(align);
    const timers = [50, 300].map((ms) => window.setTimeout(align, ms));
    window.addEventListener("hashchange", align);
    return () => {
      cancelAnimationFrame(raf);
      timers.forEach((t) => window.clearTimeout(t));
      window.removeEventListener("hashchange", align);
    };
  }, [pathname]);
  return null;
}
