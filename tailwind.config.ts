import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: {
          bg: "#0e0f14",
          deep: "#07080b",
          plate: "#14161d",
          plate2: "#191c25",
          sunken: "#0b0c11",
          line: "rgba(255,255,255,0.10)",
          text: "#e8e4dc",
          dim: "#a8a4ae",
          faint: "#6f6b78",
        },
        rose: {
          DEFAULT: "#f2695e",
          deep: "#cf443b",
          soft: "#ffdad5",
        },
        amber: { DEFAULT: "#f0b26b", deep: "#c9884a" },
      },
      fontFamily: {
        sans: [
          "Pretendard Variable",
          "Pretendard",
          "-apple-system",
          "BlinkMacSystemFont",
          "system-ui",
          "Apple SD Gothic Neo",
          "Malgun Gothic",
          "sans-serif",
        ],
        serif: ["Noto Serif KR", "Hahmlet", "Georgia", "Times New Roman", "serif"],
        mono: ["JetBrains Mono", "ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
      },
      keyframes: {
        rise: {
          "0%": { opacity: "0", transform: "translateY(6px)" },
          "100%": { opacity: "1", transform: "none" },
        },
        fadein: {
          "0%": { opacity: "0", transform: "scale(1.02)" },
          "100%": { opacity: "1", transform: "none" },
        },
        flash: {
          "0%": { opacity: "0" },
          "7%": { opacity: "1" },
          "100%": { opacity: "0" },
        },
        pop: {
          "0%": { transform: "scale(0.94)" },
          "60%": { transform: "scale(1.04)" },
          "100%": { transform: "scale(1)" },
        },
        shake: {
          "0%, 100%": { transform: "translateX(0)" },
          "20%": { transform: "translateX(-5px)" },
          "40%": { transform: "translateX(5px)" },
          "60%": { transform: "translateX(-3px)" },
          "80%": { transform: "translateX(3px)" },
        },
        bounceDot: {
          "0%, 60%, 100%": { transform: "translateY(0)", opacity: "0.4" },
          "30%": { transform: "translateY(-3px)", opacity: "1" },
        },
      },
      animation: {
        rise: "rise 0.32s ease both",
        fadein: "fadein 0.5s ease both",
        flash: "flash 0.95s ease-out",
        pop: "pop 0.45s cubic-bezier(0.2,1.4,0.4,1)",
        shake: "shake 0.38s ease",
        dot: "bounceDot 1s infinite",
      },
    },
  },
  plugins: [],
};

export default config;
