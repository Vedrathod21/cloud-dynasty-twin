import React, { useEffect, useState } from "react";

export function CloudDynastyEmblem({
  size = 28,
  animated = true,
  className = "",
}: {
  size?: number;
  animated?: boolean;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      {/* Celestial Orbital Arc */}
      <g className={animated ? "cd-orbit-ring" : undefined}>
        <circle
          cx="24"
          cy="24"
          r="20.5"
          stroke="currentColor"
          strokeOpacity="0.32"
          strokeWidth="1"
          strokeDasharray="18 6 4 6"
        />
      </g>

      {/* Inner Sovereign Ring */}
      <circle
        cx="24"
        cy="24"
        r="15.5"
        stroke="currentColor"
        strokeOpacity="0.22"
        strokeWidth="0.9"
      />

      {/* Sovereign Horizon Cloud Arch */}
      <path
        d="M11 29.5C14.8 25.5 19.1 24 24 24C28.9 24 33.2 25.5 37 29.5"
        stroke="currentColor"
        strokeOpacity="0.82"
        strokeWidth="1.25"
        strokeLinecap="round"
      />

      {/* Twin Architectural Monoliths */}
      <path
        d="M19 31.5V18.5L22 15.5V31.5"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M29 31.5V18.5L26 15.5V31.5"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Celestial Star Apex in Dynasty Gold */}
      <path
        d="M24 8.5L25.25 11.75L28.5 13L25.25 14.25L24 17.5L22.75 14.25L19.5 13L22.75 11.75L24 8.5Z"
        fill="#C8A96B"
      />
    </svg>
  );
}

export function CelestialScrollProgress() {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    const update = () => {
      const doc = document.documentElement;
      const max = doc.scrollHeight - window.innerHeight;
      setProgress(max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0);
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update, { passive: true });
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  return (
    <div
      aria-hidden="true"
      className="fixed top-0 left-0 right-0 z-50 h-[2px] pointer-events-none bg-transparent"
    >
      <div
        className="h-full origin-left bg-gradient-to-r from-[#315D91] via-[#AAB7C8] to-[#C8A96B] transition-transform duration-150 ease-out"
        style={{ transform: `scaleX(${progress})` }}
      />
    </div>
  );
}

export function DynastyImage({
  src,
  alt,
  className = "",
  fallbackTitle,
  variant = "dark",
}: {
  src: string;
  alt: string;
  className?: string;
  fallbackTitle?: string;
  variant?: "dark" | "light";
}) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`flex flex-col items-center justify-center p-6 text-center ${
          variant === "light"
            ? "bg-gradient-to-br from-[#F4F3EF] via-[#E8E4DA] to-[#D9E0E8] text-[#080F1D]"
            : "bg-gradient-to-br from-[#030509] via-[#080F1D] to-[#101827] text-[#F4F3EF]"
        } ${className}`}
      >
        <CloudDynastyEmblem size={40} animated={false} />
        {fallbackTitle && (
          <span className="mt-3 font-dynasty text-lg tracking-wide">
            {fallbackTitle}
          </span>
        )}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
