"use client";

import React, { useEffect, useRef } from "react";
import type { SeasonId } from "@/types/seasona";

export function SeasonalBackdrop({
  season,
  reducedMotion,
}: {
  season: SeasonId;
  reducedMotion: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const prefersReduced =
      reducedMotion ||
      (typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches);

    if (prefersReduced) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    let animId = 0;
    let stopped = false;
    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();
    window.addEventListener("resize", resize);

    const count =
      typeof window !== "undefined" && window.innerWidth < 640
        ? season === "monsoon"
          ? 18
          : season === "winter"
            ? 15
            : 9
        : season === "monsoon"
          ? 28
          : season === "winter"
            ? 24
            : 14;
    const particles = Array.from({ length: count }, (_, idx) => ({
      x: (idx / count) * window.innerWidth + Math.random() * 60,
      y: Math.random() * window.innerHeight,
      size: season === "winter" ? 2 + Math.random() * 2.5 : 3 + Math.random() * 3,
      speedY:
        season === "monsoon"
          ? 2.4 + Math.random() * 1.8
          : season === "winter"
            ? 0.45 + Math.random() * 0.5
            : 0.3 + Math.random() * 0.35,
      speedX: season === "monsoon" ? -0.35 : (Math.random() - 0.5) * 0.4,
      opacity: season === "monsoon" ? 0.14 : 0.22,
      angle: Math.random() * Math.PI * 2,
    }));

    let lastFrame = 0;
    const render = (now: number) => {
      if (stopped || document.hidden) {
        animId = 0;
        return;
      }
      if (now - lastFrame < 33) {
        animId = requestAnimationFrame(render);
        return;
      }
      lastFrame = now;
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      if (season === "summer") {
        // Soft sunlit corner glow
        const grad = ctx.createRadialGradient(
          canvas.width * 0.88,
          canvas.height * 0.08,
          10,
          canvas.width * 0.88,
          canvas.height * 0.08,
          360,
        );
        grad.addColorStop(0, "rgba(255, 196, 102, 0.18)");
        grad.addColorStop(1, "rgba(255, 196, 102, 0)");
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }

      for (const p of particles) {
        p.y += p.speedY;
        p.x += p.speedX;
        p.angle += 0.012;

        if (p.y > canvas.height + 16) {
          p.y = -12;
          p.x = Math.random() * canvas.width;
        }
        if (p.x < -16) p.x = canvas.width + 12;
        if (p.x > canvas.width + 16) p.x = -12;

        ctx.save();
        ctx.globalAlpha = p.opacity;

        if (season === "monsoon") {
          ctx.strokeStyle = "#3E8994";
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - 2, p.y + 11);
          ctx.stroke();
        } else if (season === "winter") {
          ctx.fillStyle = "#8DA8E8";
          ctx.beginPath();
          ctx.arc(p.x + Math.sin(p.angle) * 4, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
        } else if (season === "spring") {
          ctx.translate(p.x + Math.sin(p.angle) * 6, p.y);
          ctx.rotate(p.angle);
          ctx.fillStyle = "#E598B2";
          ctx.beginPath();
          ctx.ellipse(0, 0, p.size * 1.1, p.size * 0.6, 0, 0, Math.PI * 2);
          ctx.fill();
        } else {
          // summer warm motes
          ctx.fillStyle = "#E5923E";
          ctx.beginPath();
          ctx.arc(p.x + Math.cos(p.angle) * 3, p.y, p.size * 0.65, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      animId = requestAnimationFrame(render);
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        if (animId) {
          cancelAnimationFrame(animId);
          animId = 0;
        }
      } else if (!animId && !stopped) {
        animId = requestAnimationFrame(render);
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    if (!document.hidden) {
      animId = requestAnimationFrame(render);
    }
    return () => {
      stopped = true;
      if (animId) cancelAnimationFrame(animId);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [season, reducedMotion]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[1]"
    />
  );
}
