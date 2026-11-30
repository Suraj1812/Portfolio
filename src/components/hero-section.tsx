"use client";

import { useEffect, useState, useSyncExternalStore, type CSSProperties } from "react";
import { motion, useReducedMotion, useScroll, useTransform } from "framer-motion";

import { HeroAvatar } from "@/components/hero-avatar-3d";
import { MagneticButton } from "@/components/magnetic-button";
import { AnimatedButton } from "@/components/animated-button";
import "./hero-section.css";

const subscribeToHydration = () => () => {};
const clientSnapshot = () => true;
const serverSnapshot = () => false;

const buildWords = [
  { text: "AI products", color: "--cyan" },
  { text: "full-stack apps", color: "--mint" },
  { text: "LLM integrations", color: "--lime" },
  { text: "automation workflows", color: "--orange" },
  { text: "interactive web", color: "--yellow" },
];

/** Cycles through what Suraj builds; stays on the first word for reduced motion. */
function RotatingWord({ enabled }: { enabled: boolean }) {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    const id = window.setInterval(() => {
      setIndex((current) => (current + 1) % buildWords.length);
    }, 2400);
    return () => window.clearInterval(id);
  }, [enabled]);

  const word = buildWords[enabled ? index : 0];
  return (
    <span className="hero-rotator" aria-live="off">
      <span
        key={word.text}
        className="hero-rotator-word"
        style={{ "--word-color": `var(${word.color})` } as CSSProperties}
      >
        {word.text}
      </span>
    </span>
  );
}

function SplitWord({ word, offset = 0 }: { word: string; offset?: number }) {
  return (
    <span className="hero-name-line" aria-hidden="true">
      {word.split("").map((letter, index) => (
        <span
          key={`${letter}-${index}`}
          className="hero-name-letter"
          style={{ "--i": index + offset } as CSSProperties}
        >
          {letter}
        </span>
      ))}
    </span>
  );
}

export function HeroSection() {
  const hydrated = useSyncExternalStore(subscribeToHydration, clientSnapshot, serverSnapshot);
  const reduced = useReducedMotion();
  const motionEnabled = hydrated && !reduced;
  const [greetingReady, setGreetingReady] = useState(false);

  useEffect(() => {
    const reveal = () => setGreetingReady(true);
    window.addEventListener("portfolio:entered", reveal);
    const frame = requestAnimationFrame(() => {
      if (!document.querySelector(".welcome-screen[open]")) reveal();
    });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("portfolio:entered", reveal);
    };
  }, []);


  // The hero starts at the document top, so window scroll gives a stable parallax range.
  const { scrollY } = useScroll();
  const copyY = useTransform(scrollY, [0, 900], [0, -40]);
  const stageY = useTransform(scrollY, [0, 900], [0, 60]);

  return (
    <section id="top" className="hero neo-grid-bg" aria-labelledby="hero-title">
      <div className="hero-inner">
        <motion.div className="hero-copy" style={{ y: motionEnabled ? copyY : 0 }}>
          <p className="hero-hello">Hey, I’m <span aria-hidden="true">✳</span></p>
          <h1 id="hero-title" className="hero-name">
            <span className="sr-only">Suraj Singh</span>
            <SplitWord word="SURAJ" />
            <span className="hero-name-row">
              <SplitWord word="SINGH" offset={5} />
              <span className="hero-name-dot" aria-hidden="true">
                .
              </span>
            </span>
          </h1>

          <div className="hero-role hero-intro" style={{ "--d": "520ms" } as CSSProperties}>
            AI Developer <span aria-hidden="true">×</span> Full-Stack Engineer
          </div>

          <p className="hero-lede hero-intro" style={{ "--d": "640ms" } as CSSProperties}>
            I build <RotatingWord enabled={motionEnabled} />
          </p>

          <div className="hero-actions hero-intro" style={{ "--d": "760ms" } as CSSProperties}>
            <MagneticButton href="#work">Explore projects</MagneticButton>
            <AnimatedButton href="/resume" variant="secondary">
              My resume
            </AnimatedButton>
          </div>
        </motion.div>

        <motion.div className="hero-stage" style={{ y: motionEnabled ? stageY : 0 }}>
          <a className="hero-desk-note" href="#work" aria-label="Turning ideas into real products. Explore my projects.">
            <span className="hero-desk-tape" aria-hidden="true" />
            <span className="hero-desk-label">FROM MY DESK</span>
            <strong>Turning ideas into<br />real products<span>.</span></strong>
            <span className="hero-desk-description">AI, full-stack & a little curiosity.</span>
            <span className="hero-desk-footer"><span>BUILT WITH CURIOSITY</span><span aria-hidden="true">&lt;/&gt;</span></span>
          </a>
          <div className={`hero-robot-note${greetingReady ? " is-ready" : ""}`} aria-hidden="true">
            <span className="hero-typewriter">
              {["A little personality.", "Click to say hello!"].map((line, lineIndex) => (
                <span className="hero-typewriter-line" key={line}>
                  {Array.from(line).map((char, index) => <span key={index} style={{ "--char": index + lineIndex * 21 } as CSSProperties}>{char}</span>)}
                </span>
              ))}
            </span>
            <svg viewBox="0 0 115 56"><path pathLength="1" d="M5 8c8 23 30 31 49 20S48 4 42 19s27 31 62 18m-13-9 15 10-17 7" /></svg>
          </div>
          <HeroAvatar />
        </motion.div>
      </div>
    </section>
  );
}
