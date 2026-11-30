"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Code2 } from "lucide-react";
import "./welcome-screen.css";

export function WelcomeScreen() {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [opening, setOpening] = useState(false);

  useEffect(() => {
    // Show the welcome on every homepage load; preserve direct section links.
    if (window.location.hash && window.location.hash !== "#top") return;

    const dialog = dialogRef.current;
    if (!dialog) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog.showModal();
    return () => {
      document.body.style.overflow = previousOverflow;
      dialog.close();
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const enter = useCallback((skip = false) => {
    if (timerRef.current) return;
    const finish = () => {
      dialogRef.current?.close();
      window.dispatchEvent(new Event("portfolio:entered"));
      document.body.style.overflow = "";
      document.getElementById("main-content")?.focus({ preventScroll: true });
    };
    if (skip || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      finish();
      return;
    }
    setOpening(true);
    timerRef.current = setTimeout(finish, 850);
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className={`welcome-screen${opening ? " is-opening" : ""}`}
      aria-labelledby="welcome-title"
      aria-describedby="welcome-description"
      onCancel={(event) => { event.preventDefault(); enter(true); }}
      data-lenis-prevent
    >
      <div className="welcome-sky" aria-hidden="true">
        <span className="welcome-cloud welcome-cloud-one" />
        <span className="welcome-cloud welcome-cloud-two" />
        <span className="welcome-cloud welcome-cloud-three" />
        {[0, 1, 2].map((bird) => (
          <span key={bird} className={`welcome-bird welcome-bird-${bird}`}>
            <svg viewBox="0 0 100 60">
              <g className="bird-wings">
                <path d="M49 31C38 21 21 12 2 13c13 6 22 16 35 22l12 1Z" />
                <path d="M47 31C57 19 69 6 88 2 77 14 69 29 54 35Z" />
              </g>
              <path d="m34 34 17-6 9 3 10 2-11 3-10 3-13 13 3-13-15 5Z" />
            </svg>
          </span>
        ))}
      </div>
      <div className="welcome-scene">
        <div className="welcome-greeting">
          <span className="welcome-label">A NOTE FOR YOU</span>
          <h2 id="welcome-title"><span>Dear visitor,</span></h2>

        </div>

        <div className="welcome-letter-wrap">
          <div className="welcome-stamp-shadow"
            onPointerMove={(event) => {
              if (event.pointerType === "touch" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
              const bounds = event.currentTarget.getBoundingClientRect();
              event.currentTarget.style.setProperty("--tilt-x", `${-(event.clientY - bounds.top - bounds.height / 2) / 55}deg`);
              event.currentTarget.style.setProperty("--tilt-y", `${(event.clientX - bounds.left - bounds.width / 2) / 55}deg`);
            }}
            onPointerLeave={(event) => {
              event.currentTarget.style.setProperty("--tilt-x", "0deg");
              event.currentTarget.style.setProperty("--tilt-y", "0deg");
            }}
          >
            <button className="welcome-letter" onClick={() => enter()} aria-label="Open Suraj’s portfolio" autoFocus>
              <span className="welcome-stamp-inner">
                
                <span className="welcome-postmark" aria-hidden="true"><span>SURAJ SINGH<br />PERSONAL POST</span><Code2 size={24} /></span>
                <span className="welcome-letter-middle">Building thoughtful things<br />with AI, code & curiosity.</span>
                <span className="welcome-letter-bottom">
                  <span className="welcome-name">Suraj<br />Singh<span>.</span></span>
                  <span className="welcome-letter-role">AI DEVELOPER<br />& FULL-STACK ENGINEER</span>
                </span>
                
              </span>
            </button>
          </div>
          <button className="welcome-open" onClick={() => enter()}>
            CLICK <span className="welcome-open-rule" /> <span className="welcome-open-note">to open</span>
          </button>
        </div>

        <div className="welcome-signoff">
          <p><span>welcome in.</span></p>
          <span className="welcome-label">FROM THE DEVELOPER’S DESK</span>
        </div>
      </div>

      <div className="welcome-bottomline">
        <p id="welcome-description">AI developer & full-stack engineer</p>
        <button className="welcome-skip" onClick={() => enter(true)}>Skip intro</button>
      </div>
    </dialog>
  );
}
