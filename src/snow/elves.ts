/**
 * Santa's helpers: small elves that run in after the sleigh is knocked down
 * and carry the team away. Drawn in code: green tunic with a belt, red-and-
 * white striped stockings, curly shoes, pointy ears, and a floppy hat with a
 * bell. `y` is the ground under their feet; `k` the monitor scale.
 */
type G = CanvasRenderingContext2D;

export type ElfPose = "run" | "carry" | "stand";

const SKIN = "#f6cfb0";
const TUNIC = ["#2f9e55", "#2a8a7c", "#3aa64a"];
const HAT = ["#d6283a", "#2f9e55", "#d6283a"];

export function drawElf(ctx: G, x: number, y: number, k: number, t: number, pose: ElfPose, dir: 1 | -1, look: number): void {
  const step = pose === "stand" ? 0 : Math.sin(t * (pose === "run" ? 14 : 9));
  const bob = pose === "stand" ? 0 : Math.abs(step) * 2.2;
  ctx.save();
  ctx.translate(x, y - bob * k);
  ctx.scale(k * dir, k);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = "#3b2a2a";

  // legs: striped stockings + curly shoes
  for (const [side, s] of [[-1, step], [1, -step]] as const) {
    const lx = side * 3.5 + s * 5;
    const lift = Math.max(0, s) * 4;
    ctx.save();
    ctx.translate(lx, -14 - lift);
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = i % 2 ? "#ffffff" : "#d6283a";
      ctx.fillRect(-2, i * 3, 4, 3);
    }
    ctx.strokeRect(-2, 0, 4, 12);
    ctx.fillStyle = "#6b3e1f";
    ctx.beginPath();
    ctx.moveTo(-3, 11);
    ctx.quadraticCurveTo(6, 10, 8, 13);
    ctx.quadraticCurveTo(10, 9, 8, 8); // curled toe
    ctx.lineTo(9, 15);
    ctx.lineTo(-3, 15);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // tunic with a zig-zag hem
  const col = TUNIC[look % TUNIC.length];
  ctx.fillStyle = col;
  ctx.beginPath();
  ctx.moveTo(-8, -32);
  ctx.lineTo(8, -32);
  ctx.lineTo(10, -16);
  for (let i = 0; i <= 5; i++) ctx.lineTo(10 - i * 4, i % 2 ? -13 : -16);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // belt + gold buckle
  ctx.fillStyle = "#2b1a12";
  ctx.fillRect(-9, -22, 18, 3.2);
  ctx.fillStyle = "#f2c14e";
  ctx.fillRect(-2, -22.6, 4, 4.4);

  // arms: swinging while running, raised while carrying
  ctx.strokeStyle = col;
  ctx.lineWidth = 3.4;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * 7, -29);
    if (pose === "carry") ctx.lineTo(side * 5, -44);
    else ctx.lineTo(side * 9 + (side * step * 4), -20);
    ctx.stroke();
    ctx.fillStyle = SKIN;
    ctx.beginPath();
    const hx = pose === "carry" ? side * 5 : side * 9 + side * step * 4;
    const hy = pose === "carry" ? -45 : -19;
    ctx.arc(hx, hy, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = "#3b2a2a";

  // head, pointy ears, face
  ctx.fillStyle = SKIN;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * 6, -40);
    ctx.lineTo(side * 12, -45);
    ctx.lineTo(side * 6.5, -36);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(0, -39, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#2b2230";
  ctx.beginPath(); ctx.arc(2.6, -40, 1.1, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(-1.4, -40, 1.1, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "rgba(240, 110, 120, 0.6)";
  ctx.beginPath(); ctx.arc(4.4, -37.4, 1.6, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "#7a3b3b";
  ctx.lineWidth = 1;
  ctx.beginPath();
  if (pose === "carry") ctx.arc(1.6, -35.6, 1.6, 0, Math.PI); // puffing
  else ctx.arc(1.6, -36.4, 2.2, 0.15 * Math.PI, 0.85 * Math.PI); // grin
  ctx.stroke();
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = "#3b2a2a";

  // floppy hat with a bell, swaying behind
  const sway = Math.sin(t * 6 + look) * 3 - (pose === "run" ? 4 : 0);
  ctx.fillStyle = HAT[look % HAT.length];
  ctx.beginPath();
  ctx.moveTo(-8, -43);
  ctx.quadraticCurveTo(-2, -62, -10 + sway, -66);
  ctx.quadraticCurveTo(4, -58, 8, -43);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(-8.5, -45, 17, 3.6);
  ctx.strokeRect(-8.5, -45, 17, 3.6);
  ctx.fillStyle = "#f2c14e";
  ctx.beginPath();
  ctx.arc(-10 + sway, -66, 2.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.restore();
}
