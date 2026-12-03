// Gera app/theme-dark.css: traduz para o modo noturno as classes de cor claras usadas no app
// (bg-white/80, bg-rose-50, text-emerald-700, border-[#C9D9EA]...).
// Rodar de novo depois de usar uma cor clara nova:  node scripts/gerar-tema-escuro.mjs
import { readdirSync, readFileSync, writeFileSync, statSync } from "node:fs";
import { join } from "node:path";

const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (/\.tsx?$/.test(name)) files.push(path);
  }
})("app");

// Tons do Tailwind usados no escuro: 400 para fundos e bordas, 300 para texto.
const hue400 = { sky: "56 189 248", rose: "251 113 133", emerald: "52 211 153", amber: "251 191 36", blue: "96 165 250", violet: "167 139 250", teal: "45 212 191", orange: "251 146 60", indigo: "129 140 248", slate: "148 163 184", red: "248 113 113", green: "74 222 128" };
const hue300 = { sky: "125 211 252", rose: "253 164 175", emerald: "110 231 183", amber: "252 211 77", blue: "147 197 253", violet: "196 181 253", teal: "94 234 212", orange: "253 186 116", indigo: "165 180 252", slate: "203 213 225", red: "252 165 165", green: "134 239 172" };
const PANEL = "27 34 46";

const hexToRgb = (hex) => { const h = hex.length === 3 ? [...hex].map((c) => c + c).join("") : hex; return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); };
const luminance = ([r, g, b]) => (0.299 * r + 0.587 * g + 0.114 * b) / 255;
/** Clareia mantendo o matiz: um cinza-azulado escuro vira um cinza-azulado claro, com luminosidade espelhada. */
const flip = (rgb) => { const l = luminance(rgb); const t = (1 - l * 0.85 - l) / (1 - l); return rgb.map((c) => Math.round(c + (255 - c) * t)).join(" "); };

function translate(prop, color, alpha) {
  const a = alpha === undefined ? 1 : Number(alpha) / 100;
  let m;
  if (prop === "bg") {
    if (color === "white") return a >= 0.9 ? `rgb(${PANEL} / .97)` : `rgb(255 255 255 / ${(0.03 + a * 0.07).toFixed(3)})`;
    if ((m = color.match(/^(\w+)-(\d+)$/)) && hue400[m[1]]) {
      const shade = Number(m[2]);
      if (m[1] === "slate" && shade <= 200) return `rgb(255 255 255 / .08)`;
      if (shade <= 200) return `rgb(${hue400[m[1]]} / .14)`;
      if (shade === 300) return `rgb(${hue400[m[1]]} / .26)`;
      return null;
    }
    if ((m = color.match(/^\[#([0-9a-fA-F]{3,6})\]$/))) return luminance(hexToRgb(m[1])) > 0.8 ? `rgb(${PANEL} / .98)` : null;
    if ((m = color.match(/^\[rgba\((\d+),(\d+),(\d+),([\d.]+)\)\]$/))) {
      const rgb = [m[1], m[2], m[3]].map(Number);
      if (luminance(rgb) > 0.8) return `rgb(${PANEL} / ${m[4]})`;
      if (rgb.join() === "28,42,66") return `rgb(255 255 255 / ${m[4]})`;
      return `rgb(0 0 0 / ${Math.min(0.7, Number(m[4]) + 0.25)})`;
    }
    return null;
  }
  if (prop === "text") {
    if ((m = color.match(/^(\w+)-(\d+)$/)) && hue300[m[1]] && Number(m[2]) >= 500) return `rgb(${hue300[m[1]]})`;
    if ((m = color.match(/^\[#([0-9a-fA-F]{3,6})\]$/))) { const rgb = hexToRgb(m[1]); return luminance(rgb) < 0.6 ? `rgb(${flip(rgb)})` : null; }
    return null;
  }
  if (prop === "border" || prop === "ring") {
    if (color === "white") return `rgb(255 255 255 / ${(0.04 + a * 0.06).toFixed(3)})`;
    if ((m = color.match(/^(\w+)-(\d+)$/)) && hue400[m[1]]) {
      if (m[1] === "slate") return `rgb(255 255 255 / .12)`;
      return Number(m[2]) <= 300 ? `rgb(${hue400[m[1]]} / .32)` : null;
    }
    if ((m = color.match(/^\[#([0-9a-fA-F]{3,6})\]$/))) return luminance(hexToRgb(m[1])) > 0.6 ? `rgb(255 255 255 / .14)` : null;
    return null;
  }
  return null;
}

const tokens = new Set();
for (const file of files) for (const match of readFileSync(file, "utf8").matchAll(/(?<![\w-])!?(?:(?:hover|focus|focus-within):)?(?:bg|text|border|ring)-(?:white|[a-z]+-\d+|\[#[0-9a-fA-F]{3,6}\]|\[rgba\([\d.,]+\)\])(?:\/\d+)?/g)) tokens.add(match[0]);

const cssEscape = (token) => token.replace(/([^\w-])/g, "\\$1");
const rules = [];
for (const token of [...tokens].sort()) {
  const m = token.match(/^(!)?(?:(hover|focus|focus-within):)?(bg|text|border|ring)-(.+?)(?:\/(\d+))?$/);
  if (!m) continue;
  const [, important, variant, prop, color, alpha] = m;
  const value = translate(prop, color, alpha);
  if (!value) continue;
  const css = prop === "bg" ? "background-color" : prop === "text" ? "color" : prop === "border" ? "border-color" : "--tw-ring-color";
  const pseudo = variant === "hover" ? ":hover" : variant === "focus" ? ":focus" : variant === "focus-within" ? ":focus-within" : "";
  rules.push(`:root[data-theme="dark"] .${cssEscape(token)}${pseudo} { ${css}: ${value}${important ? " !important" : ""}; }`);
}

writeFileSync("app/theme-dark.css", `/* Gerado por scripts/gerar-tema-escuro.mjs. Não editar à mão. */\n${rules.join("\n")}\n`);
console.log(rules.length + " regras");
