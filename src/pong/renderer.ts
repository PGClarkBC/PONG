import type { PongSnapshot } from './engine';

export const COURT_WIDTH = 800;
export const COURT_HEIGHT = 600;
export const WALL_THICKNESS = 12;
export const PADDLE_WIDTH = 12;
export const PADDLE_HEIGHT = 76;
export const BALL_SIZE = 12;

/**
 * Classic 1972 Atari Pong 4x5 blocky bitmap digits (TTL counter style).
 */
const BITMAP_DIGITS: Record<string, string[]> = {
  '0': ['1111', '1001', '1001', '1001', '1111'],
  '1': ['0010', '0010', '0010', '0010', '0010'],
  '2': ['1111', '0001', '1111', '1000', '1111'],
  '3': ['1111', '0001', '1111', '0001', '1111'],
  '4': ['1001', '1001', '1111', '0001', '0001'],
  '5': ['1111', '1000', '1111', '0001', '1111'],
  '6': ['1111', '1000', '1111', '1001', '1111'],
  '7': ['1111', '0001', '0001', '0001', '0001'],
  '8': ['1111', '1001', '1111', '1001', '1111'],
  '9': ['1111', '1001', '1111', '0001', '1111'],
};

function drawBitmapNumber(
  ctx: CanvasRenderingContext2D,
  value: number,
  centerX: number,
  topY: number,
  pixelSize: number
): void {
  const str = String(Math.max(0, Math.floor(value)));
  const digitW = 4 * pixelSize;
  const gap = pixelSize * 1.4;
  const totalW = str.length * digitW + (str.length - 1) * gap;
  let startX = centerX - totalW / 2;

  for (let i = 0; i < str.length; i++) {
    const glyph = BITMAP_DIGITS[str[i]] ?? BITMAP_DIGITS['0'];
    for (let row = 0; row < glyph.length; row++) {
      for (let col = 0; col < glyph[row].length; col++) {
        if (glyph[row][col] === '1') {
          ctx.fillRect(
            Math.round(startX + col * pixelSize),
            Math.round(topY + row * pixelSize),
            pixelSize,
            pixelSize
          );
        }
      }
    }
    startX += digitW + gap;
  }
}

export function renderPongFrame(
  ctx: CanvasRenderingContext2D,
  state: PongSnapshot
): void {
  // Deep monochrome CRT phosphor black background
  ctx.fillStyle = '#060706';
  ctx.fillRect(0, 0, COURT_WIDTH, COURT_HEIGHT);

  // Subtle CRT center luminance falloff
  const vignette = ctx.createRadialGradient(
    COURT_WIDTH / 2,
    COURT_HEIGHT / 2,
    120,
    COURT_WIDTH / 2,
    COURT_HEIGHT / 2,
    470
  );
  vignette.addColorStop(0, 'rgba(255, 255, 255, 0.03)');
  vignette.addColorStop(1, 'rgba(0, 0, 0, 0.35)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, COURT_WIDTH, COURT_HEIGHT);

  // Phosphor white glow setup for court elements
  ctx.save();
  ctx.fillStyle = '#F4F5F0';
  ctx.shadowColor = 'rgba(244, 245, 240, 0.38)';
  ctx.shadowBlur = 7;

  // Top & bottom walls
  ctx.fillRect(0, 0, COURT_WIDTH, WALL_THICKNESS);
  ctx.fillRect(0, COURT_HEIGHT - WALL_THICKNESS, COURT_WIDTH, WALL_THICKNESS);

  // Center dashed net (classic 1972 rectangular segments)
  const netWidth = 6;
  const dashHeight = 14;
  const dashGap = 14;
  const netX = Math.round(COURT_WIDTH / 2 - netWidth / 2);
  ctx.globalAlpha = 0.72;
  for (
    let y = WALL_THICKNESS + 8;
    y < COURT_HEIGHT - WALL_THICKNESS - 6;
    y += dashHeight + dashGap
  ) {
    ctx.fillRect(netX, y, netWidth, dashHeight);
  }
  ctx.globalAlpha = 1;

  // Authentic 1972 blocky bitmap scores
  drawBitmapNumber(ctx, state.leftScore, COURT_WIDTH * 0.28, 38, 13);
  drawBitmapNumber(ctx, state.rightScore, COURT_WIDTH * 0.72, 38, 13);

  // Left & right paddles
  ctx.fillRect(
    Math.round(state.leftPaddleX),
    Math.round(state.leftPaddleY),
    PADDLE_WIDTH,
    PADDLE_HEIGHT
  );
  ctx.fillRect(
    Math.round(state.rightPaddleX),
    Math.round(state.rightPaddleY),
    PADDLE_WIDTH,
    PADDLE_HEIGHT
  );

  // Subtle phosphor trail behind the square ball
  for (let i = 0; i < state.trail.length; i++) {
    const pt = state.trail[i];
    const alpha = ((i + 1) / (state.trail.length + 1)) * 0.22;
    ctx.globalAlpha = alpha;
    ctx.fillRect(
      Math.round(pt.x - BALL_SIZE / 2),
      Math.round(pt.y - BALL_SIZE / 2),
      BALL_SIZE,
      BALL_SIZE
    );
  }
  ctx.globalAlpha = 1;

  // Square 1972 Pong ball (hidden briefly during inter-match banner)
  if (state.ballVisible) {
    ctx.shadowBlur = 10;
    ctx.fillRect(
      Math.round(state.ballX - BALL_SIZE / 2),
      Math.round(state.ballY - BALL_SIZE / 2),
      BALL_SIZE,
      BALL_SIZE
    );
  }

  ctx.restore();

  // Brief between-match banner (first to 11)
  if (state.matchWinner && state.status === 'RUNNING') {
    ctx.save();
    ctx.fillStyle = 'rgba(6, 7, 6, 0.84)';
    ctx.fillRect(COURT_WIDTH / 2 - 185, COURT_HEIGHT / 2 - 36, 370, 72);
    ctx.strokeStyle = 'rgba(244, 245, 240, 0.45)';
    ctx.lineWidth = 2;
    ctx.strokeRect(COURT_WIDTH / 2 - 185, COURT_HEIGHT / 2 - 36, 370, 72);

    ctx.fillStyle = '#F4F5F0';
    ctx.font = '600 18px "IBM Plex Mono", ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const label =
      state.matchWinner === 'LEFT'
        ? 'LEFT PLAYER WINS MATCH'
        : 'RIGHT PLAYER WINS MATCH';
    ctx.fillText(label, COURT_WIDTH / 2, COURT_HEIGHT / 2 - 8);

    ctx.fillStyle = '#A8A29E';
    ctx.font = '400 12px "IBM Plex Mono", ui-monospace, monospace';
    ctx.fillText('NEXT MATCH SERVING...', COURT_WIDTH / 2, COURT_HEIGHT / 2 + 16);
    ctx.restore();
  }
}
