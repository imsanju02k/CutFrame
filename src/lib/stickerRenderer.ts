import { StickerOverlay } from "../types/editor";
import { MediaElementCache } from "./canvasRenderer";

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
}

function drawBell(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  angle: number,
  color: string
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, -size * 0.55);
  ctx.bezierCurveTo(size * 0.45, -size * 0.5, size * 0.42, size * 0.12, size * 0.56, size * 0.34);
  ctx.lineTo(-size * 0.56, size * 0.34);
  ctx.bezierCurveTo(-size * 0.42, size * 0.12, -size * 0.45, -size * 0.5, 0, -size * 0.55);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, size * 0.42, size * 0.14, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawStarburst(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  points: number,
  color: string
) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = (i * Math.PI) / points - Math.PI / 2;
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

export function getStickerBaseSize(
  sticker: StickerOverlay,
  cache: MediaElementCache
): { w: number; h: number } {
  if (sticker.presetId === "custom" && sticker.assetId) {
    const img = cache.images.get(sticker.assetId);
    const vid = cache.videos.get(sticker.assetId);
    const el = vid && vid.readyState >= 2 ? vid : img && img.complete ? img : null;
    if (el) {
      const sw = el instanceof HTMLVideoElement ? el.videoWidth || 260 : el.naturalWidth || 260;
      const sh = el instanceof HTMLVideoElement ? el.videoHeight || 260 : el.naturalHeight || 260;
      const maxDim = 260;
      const ratio = sh > 0 ? sw / sh : 1;
      return {
        w: ratio >= 1 ? maxDim : maxDim * ratio,
        h: ratio >= 1 ? maxDim / ratio : maxDim,
      };
    }
    return { w: 260, h: 260 };
  }

  switch (sticker.presetId) {
    case "subscribe":
      return { w: 410, h: 98 };
    case "like-bell":
      return { w: 378, h: 98 };
    case "thanks":
      return { w: 568, h: 160 };
    case "follow":
      return { w: 428, h: 96 };
    case "link-bio":
      return { w: 348, h: 94 };
    case "comment":
      return { w: 418, h: 118 };
    case "mind-blown":
      return { w: 420, h: 420 };
    case "ship-it":
      return { w: 358, h: 108 };
    case "big-w":
      return { w: 310, h: 310 };
    case "wait-what":
      return { w: 398, h: 112 };
    case "plot-twist":
      return { w: 468, h: 104 };
    case "no-cap":
      return { w: 378, h: 100 };
    case "buffering":
      return { w: 358, h: 112 };
    case "error-404":
      return { w: 418, h: 120 };
    default:
      return { w: 280, h: 120 };
  }
}

export function getStickerPercentBox(
  sticker: StickerOverlay,
  canvasW: number,
  canvasH: number,
  cache: MediaElementCache
): { widthPct: number; heightPct: number } {
  const base = getStickerBaseSize(sticker, cache);
  const unit = (canvasH / 1080) * (sticker.scale || 1);
  return {
    widthPct: Math.max(4, ((base.w * unit) / canvasW) * 100),
    heightPct: Math.max(4, ((base.h * unit) / canvasH) * 100),
  };
}

export function drawStickerOverlay(
  ctx: CanvasRenderingContext2D,
  sticker: StickerOverlay,
  localTime: number,
  canvasW: number,
  canvasH: number,
  cache: MediaElementCache
): void {
  const dur = Math.max(0.4, sticker.duration);
  const progress = Math.max(0, Math.min(1, localTime / dur));
  const enterT = Math.min(1, localTime / 0.28);
  const exitT = Math.min(1, (dur - localTime) / 0.25);
  const easeOutBack = 1 + 2.2 * Math.pow(enterT - 1, 3) + 1.2 * Math.pow(enterT - 1, 2);

  const unit = (canvasH / 1080) * (sticker.scale || 1);
  const cx = (sticker.x / 100) * canvasW;
  const cy = (sticker.y / 100) * canvasH;

  const alpha = Math.max(0, Math.min(1, sticker.opacity * Math.min(enterT * 1.4, exitT * 1.5)));

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(cx, cy);
  ctx.rotate(((sticker.rotation || 0) * Math.PI) / 180);

  // Subtle meme micro-shake for dramatic stickers
  if (sticker.presetId === "wait-what" || sticker.presetId === "mind-blown") {
    const decay = Math.max(0, 1 - localTime * 0.9);
    const sx = Math.sin(localTime * 48) * 10 * unit * decay;
    const sy = Math.cos(localTime * 42) * 5 * unit * decay;
    ctx.translate(sx, sy);
  }

  const popScale = Math.max(0.05, enterT < 1 ? easeOutBack : 1);
  ctx.scale(popScale * unit, popScale * unit);

  const labelText = (sticker.customText || "").trim();

  // Custom uploaded GIF / WebP / PNG sticker
  if (sticker.presetId === "custom" && sticker.assetId) {
    const img = cache.images.get(sticker.assetId);
    const vid = cache.videos.get(sticker.assetId);
    const el = vid && vid.readyState >= 2 ? vid : img && img.complete ? img : null;
    if (el) {
      const sw = el instanceof HTMLVideoElement ? el.videoWidth || 260 : el.naturalWidth || 260;
      const sh = el instanceof HTMLVideoElement ? el.videoHeight || 260 : el.naturalHeight || 260;
      const maxDim = 260;
      const ratio = sw / sh;
      const dw = ratio >= 1 ? maxDim : maxDim * ratio;
      const dh = ratio >= 1 ? maxDim / ratio : maxDim;
      ctx.drawImage(el, -dw / 2, -dh / 2, dw, dh);
    }
    ctx.restore();
    return;
  }

  switch (sticker.presetId) {
    case "subscribe": {
      const clicked = progress > 0.34;
      const clickBounce =
        progress > 0.31 && progress < 0.42
          ? 0.91 + Math.sin(((progress - 0.31) / 0.11) * Math.PI) * 0.09
          : 1;
      ctx.save();
      ctx.scale(clickBounce, clickBounce);

      // Pill container
      const w = clicked ? 410 : 352;
      const h = 92;
      ctx.shadowColor = "rgba(0,0,0,0.48)";
      ctx.shadowBlur = 24;
      ctx.shadowOffsetY = 8;
      ctx.fillStyle = clicked ? "#1F2430" : "#DC2626";
      drawRoundedRect(ctx, -w / 2, -h / 2, w, h, h / 2);
      ctx.fill();

      ctx.shadowBlur = 0;
      ctx.lineWidth = 3;
      ctx.strokeStyle = clicked ? "#38BDF8" : "#FCA5A5";
      ctx.stroke();

      // Play badge or check icon
      ctx.fillStyle = clicked ? "#10B981" : "#FFFFFF";
      ctx.beginPath();
      ctx.arc(-w / 2 + 48, 0, 24, 0, Math.PI * 2);
      ctx.fill();

      if (clicked) {
        ctx.strokeStyle = "#FFFFFF";
        ctx.lineWidth = 5;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.beginPath();
        ctx.moveTo(-w / 2 + 37, 1);
        ctx.lineTo(-w / 2 + 45, 9);
        ctx.lineTo(-w / 2 + 60, -8);
        ctx.stroke();
      } else {
        ctx.fillStyle = "#DC2626";
        ctx.beginPath();
        ctx.moveTo(-w / 2 + 42, -10);
        ctx.lineTo(-w / 2 + 59, 0);
        ctx.lineTo(-w / 2 + 42, 10);
        ctx.closePath();
        ctx.fill();
      }

      // Label text
      ctx.fillStyle = "#FFFFFF";
      ctx.font = '800 33px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      const txt = clicked ? "SUBSCRIBED" : labelText || "SUBSCRIBE";
      ctx.fillText(txt, -w / 2 + 88, 1);

      // Ringing bell icon on right after click
      if (clicked) {
        const ringAngle = Math.sin((localTime - dur * 0.34) * 28) * 0.32 * Math.max(0, 1 - (progress - 0.34) * 2.2);
        drawBell(ctx, w / 2 - 48, 2, 34, ringAngle, "#FBBF24");

        // Radiating sparkles
        ctx.strokeStyle = "#FDE047";
        ctx.lineWidth = 4;
        for (let i = 0; i < 6; i++) {
          const a = (i * Math.PI) / 3 + progress * 2.5;
          const r1 = 26 + ((localTime * 40) % 14);
          const r2 = r1 + 11;
          ctx.beginPath();
          ctx.moveTo(w / 2 - 48 + Math.cos(a) * r1, Math.sin(a) * r1);
          ctx.lineTo(w / 2 - 48 + Math.cos(a) * r2, Math.sin(a) * r2);
          ctx.stroke();
        }
      }

      // Animated pointer cursor flying in to click
      if (progress < 0.56) {
        const curT = Math.min(1, progress / 0.32);
        const curEase = 1 - Math.pow(1 - curT, 3);
        const curX = 190 - curEase * 140 + (progress > 0.38 ? (progress - 0.38) * 220 : 0);
        const curY = 120 - curEase * 92 + (progress > 0.38 ? (progress - 0.38) * 140 : 0);
        ctx.save();
        ctx.translate(curX, curY);
        ctx.fillStyle = "#FFFFFF";
        ctx.strokeStyle = "#0F172A";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, 36);
        ctx.lineTo(10, 26);
        ctx.lineTo(19, 41);
        ctx.lineTo(26, 37);
        ctx.lineTo(17, 22);
        ctx.lineTo(29, 21);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
      break;
    }

    case "like-bell": {
      const bounce = Math.sin(localTime * 8) * 4;
      ctx.save();
      ctx.translate(0, bounce);
      ctx.shadowColor = "rgba(0,0,0,0.45)";
      ctx.shadowBlur = 22;
      ctx.fillStyle = "#111827";
      drawRoundedRect(ctx, -185, -46, 370, 92, 46);
      ctx.fill();
      ctx.strokeStyle = "#F59E0B";
      ctx.lineWidth = 3.5;
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Thumbs-up circle
      ctx.fillStyle = "#14B8A6";
      ctx.beginPath();
      ctx.arc(-132, 0, 28, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#041412";
      ctx.font = '800 30px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("▲", -132, -2);

      ctx.fillStyle = "#FFFFFF";
      ctx.font = '800 31px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = "left";
      ctx.fillText(labelText || "LIKE & BELL", -88, 1);

      drawBell(ctx, 134, 2, 34, Math.sin(localTime * 16) * 0.28, "#FBBF24");
      ctx.restore();
      break;
    }

    case "thanks": {
      // Expanding teal halo pulse
      const ringR = 135 + ((localTime * 55) % 90);
      const ringA = Math.max(0, 0.35 - ((localTime * 55) % 90) / 260);
      ctx.save();
      ctx.strokeStyle = `rgba(20,184,166,${ringA.toFixed(2)})`;
      ctx.lineWidth = 4;
      drawRoundedRect(ctx, -ringR * 2.2, -ringR * 0.55, ringR * 4.4, ringR * 1.1, 32);
      ctx.stroke();

      ctx.shadowColor = "rgba(0,0,0,0.55)";
      ctx.shadowBlur = 30;
      ctx.fillStyle = "#0B1117";
      drawRoundedRect(ctx, -280, -76, 560, 152, 28);
      ctx.fill();
      ctx.strokeStyle = "#14B8A6";
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.shadowBlur = 0;

      ctx.fillStyle = "#14B8A6";
      ctx.font = '700 20px "JetBrains Mono", monospace';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("SEE YOU IN THE NEXT ONE", 0, -28);

      ctx.fillStyle = "#FFFFFF";
      ctx.font = '800 40px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(labelText || "THANKS FOR WATCHING", 0, 20);
      ctx.restore();
      break;
    }

    case "follow": {
      const nudge = Math.sin(localTime * 10) * 6;
      ctx.shadowColor = "rgba(0,0,0,0.45)";
      ctx.shadowBlur = 22;
      ctx.fillStyle = "#0F172A";
      drawRoundedRect(ctx, -210, -44, 420, 88, 20);
      ctx.fill();
      ctx.strokeStyle = "#06B6D4";
      ctx.lineWidth = 3.5;
      ctx.stroke();
      ctx.shadowBlur = 0;

      ctx.fillStyle = "#22D3EE";
      ctx.font = '800 32px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(labelText || "FOLLOW FOR MORE", -18, 1);

      ctx.fillStyle = "#FFFFFF";
      ctx.font = '800 36px "Plus Jakarta Sans", sans-serif';
      ctx.fillText("→", 168 + nudge, 1);
      break;
    }

    case "link-bio": {
      const bob = Math.sin(localTime * 12) * 8;
      ctx.shadowColor = "rgba(0,0,0,0.45)";
      ctx.shadowBlur = 20;
      ctx.fillStyle = "#161224";
      drawRoundedRect(ctx, -170, -42, 340, 84, 42);
      ctx.fill();
      ctx.strokeStyle = "#8B5CF6";
      ctx.lineWidth = 3.5;
      ctx.stroke();
      ctx.shadowBlur = 0;

      ctx.fillStyle = "#F5F3FF";
      ctx.font = '800 30px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(labelText || "LINK IN BIO", -14, 1);

      ctx.fillStyle = "#C4B5FD";
      ctx.font = '800 34px "Plus Jakarta Sans", sans-serif';
      ctx.fillText("↓", 118, bob + 2);
      break;
    }

    case "comment": {
      ctx.shadowColor = "rgba(0,0,0,0.45)";
      ctx.shadowBlur = 22;
      ctx.fillStyle = "#0F172A";
      drawRoundedRect(ctx, -205, -46, 410, 86, 22);
      ctx.fill();
      ctx.strokeStyle = "#38BDF8";
      ctx.lineWidth = 3.5;
      ctx.stroke();
      // Speech tail
      ctx.beginPath();
      ctx.moveTo(-26, 40);
      ctx.lineTo(0, 66);
      ctx.lineTo(18, 40);
      ctx.closePath();
      ctx.fill();
      ctx.shadowBlur = 0;

      ctx.fillStyle = "#E0F2FE";
      ctx.font = '800 28px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(labelText || "COMMENT BELOW", -24, -2);

      // Typing dots animation
      for (let i = 0; i < 3; i++) {
        const dotBob = Math.sin(localTime * 11 - i * 0.9) * 5;
        ctx.fillStyle = "#38BDF8";
        ctx.beginPath();
        ctx.arc(136 + i * 16, -2 + dotBob, 5, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case "mind-blown": {
      const pulse = 1 + Math.sin(localTime * 18) * 0.04;
      ctx.scale(pulse, pulse);
      drawStarburst(ctx, 0, 0, 210, 148, 12, "#F97316");
      drawStarburst(ctx, 0, 0, 182, 126, 12, "#FACC15");

      ctx.fillStyle = "#180A04";
      ctx.font = '900 44px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const words = (labelText || "MIND BLOWN").split(" ");
      if (words.length >= 2) {
        ctx.fillText(words[0], 0, -22);
        ctx.fillText(words.slice(1).join(" "), 0, 26);
      } else {
        ctx.fillText(labelText || "MIND BLOWN", 0, 0);
      }
      break;
    }

    case "ship-it": {
      const lift = Math.sin(localTime * 12) * 5;
      ctx.translate(0, lift);
      ctx.fillStyle = "#062019";
      drawRoundedRect(ctx, -175, -50, 350, 100, 18);
      ctx.fill();
      ctx.strokeStyle = "#10B981";
      ctx.lineWidth = 4;
      ctx.stroke();

      // Dynamic speed lines
      ctx.strokeStyle = "#34D399";
      ctx.lineWidth = 4;
      for (let i = 0; i < 3; i++) {
        const lx = -148 + ((localTime * 80 + i * 18) % 24);
        ctx.beginPath();
        ctx.moveTo(lx, -18 + i * 18);
        ctx.lineTo(lx + 24, -18 + i * 18);
        ctx.stroke();
      }

      ctx.fillStyle = "#ECFDF5";
      ctx.font = '900 46px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(labelText || "SHIP IT!", 22, 2);
      break;
    }

    case "big-w": {
      const tilt = Math.sin(localTime * 8) * 0.05;
      ctx.rotate(tilt);
      drawStarburst(ctx, 0, 0, 152, 118, 10, "#FACC15");
      ctx.fillStyle = "#1C1909";
      ctx.beginPath();
      ctx.arc(0, 0, 98, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#FEF08A";
      ctx.lineWidth = 4;
      ctx.stroke();

      ctx.fillStyle = "#FACC15";
      ctx.font = '900 58px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(labelText || "BIG W", 0, 4);
      break;
    }

    case "wait-what": {
      ctx.rotate(-0.06);
      ctx.shadowColor = "rgba(244,63,94,0.5)";
      ctx.shadowBlur = 24;
      ctx.fillStyle = "#F43F5E";
      drawRoundedRect(ctx, -195, -52, 390, 104, 14);
      ctx.fill();
      ctx.shadowBlur = 0;

      ctx.fillStyle = "#FFFFFF";
      ctx.strokeStyle = "#0F0A10";
      ctx.lineWidth = 6;
      ctx.font = '900 46px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const wt = labelText || "WAIT WHAT?!";
      ctx.strokeText(wt, 0, 2);
      ctx.fillText(wt, 0, 2);
      break;
    }

    case "plot-twist": {
      ctx.fillStyle = "#180B24";
      drawRoundedRect(ctx, -230, -48, 460, 96, 8);
      ctx.fill();
      ctx.strokeStyle = "#A855F7";
      ctx.lineWidth = 5;
      ctx.stroke();

      ctx.fillStyle = "#F3E8FF";
      ctx.font = '900 46px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(labelText || "PLOT TWIST", 0, 2);
      break;
    }

    case "no-cap": {
      ctx.rotate(0.05);
      ctx.fillStyle = "#0A1D12";
      drawRoundedRect(ctx, -185, -46, 370, 92, 12);
      ctx.fill();
      ctx.strokeStyle = "#22C55E";
      ctx.lineWidth = 4.5;
      ctx.stroke();

      ctx.fillStyle = "#4ADE80";
      ctx.font = '900 38px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(labelText || "NO CAP · 100%", 0, 2);
      break;
    }

    case "buffering": {
      ctx.fillStyle = "rgba(11,22,34,0.92)";
      drawRoundedRect(ctx, -175, -52, 350, 104, 22);
      ctx.fill();
      ctx.strokeStyle = "#38BDF8";
      ctx.lineWidth = 3;
      ctx.stroke();

      // Spinning ring
      ctx.save();
      ctx.translate(-112, 0);
      ctx.rotate(localTime * 5.2);
      ctx.strokeStyle = "#38BDF8";
      ctx.lineWidth = 6;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(0, 0, 26, 0, Math.PI * 1.45);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = "#E0F2FE";
      ctx.font = '700 32px "JetBrains Mono", monospace';
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(labelText || "LOADING...", -66, 2);
      break;
    }

    case "error-404": {
      const blink = Math.floor(localTime * 3) % 2 === 0 ? "_" : " ";
      ctx.fillStyle = "#0D0E12";
      drawRoundedRect(ctx, -205, -56, 410, 112, 14);
      ctx.fill();
      ctx.strokeStyle = "#FB7185";
      ctx.lineWidth = 3.5;
      ctx.stroke();

      ctx.fillStyle = "#FB7185";
      ctx.font = '700 18px "JetBrains Mono", monospace';
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText("> BRAIN.EXE STOPPED", -174, -22);

      ctx.fillStyle = "#FFFFFF";
      ctx.font = '700 38px "JetBrains Mono", monospace';
      ctx.fillText(`${labelText || "ERROR 404"}${blink}`, -174, 20);
      break;
    }

    default:
      break;
  }

  ctx.restore();
}
