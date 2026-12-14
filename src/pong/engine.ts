import { PongAudio } from './audio';
import {
  BALL_SIZE,
  COURT_HEIGHT,
  COURT_WIDTH,
  PADDLE_HEIGHT,
  PADDLE_WIDTH,
  WALL_THICKNESS,
} from './renderer';

export type DemoStatus = 'RUNNING' | 'EXITED';

export interface TrailPoint {
  x: number;
  y: number;
}

export interface PongSnapshot {
  status: DemoStatus;
  remainingMs: number;
  elapsedMs: number;
  durationMs: number;
  leftScore: number;
  rightScore: number;
  leftMatchWins: number;
  rightMatchWins: number;
  matchNumber: number;
  currentRally: number;
  longestRally: number;
  totalRallies: number;
  leftPaddleX: number;
  leftPaddleY: number;
  rightPaddleX: number;
  rightPaddleY: number;
  ballX: number;
  ballY: number;
  ballVisible: boolean;
  trail: TrailPoint[];
  matchWinner: 'LEFT' | 'RIGHT' | null;
}

interface PaddleAI {
  targetY: number;
  aimOffset: number;
  errorOffset: number;
  reactionTimer: number;
  idleCenterBias: number;
  trackedBallDirection: number;
}

export const DEMO_DURATION_MS = 120_000; // Exactly 2 minutes
const WINNING_SCORE = 11; // Classic 1972 Pong arcade setting
const LEFT_PADDLE_X = 38;
const RIGHT_PADDLE_X = COURT_WIDTH - 38 - PADDLE_WIDTH;
const PADDLE_MAX_SPEED = 425; // px/sec
const INITIAL_BALL_SPEED = 415; // px/sec
const BALL_SPEED_INCREMENT = 24; // px/sec per paddle hit
const MAX_BALL_SPEED = 780; // px/sec
const SERVE_PAUSE_SEC = 0.6;
const MATCH_PAUSE_SEC = 1.9;

// 1972 Atari Pong quantized 8-segment paddle reflection angles (radians)
const SEGMENT_ANGLES = [-0.92, -0.68, -0.44, -0.18, 0.18, 0.44, 0.68, 0.92];

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function predictBallImpactY(
  ballX: number,
  ballY: number,
  vx: number,
  vy: number,
  targetX: number
): number {
  if (vx === 0) return COURT_HEIGHT / 2;
  const timeToReach = (targetX - ballX) / vx;
  if (timeToReach <= 0) return COURT_HEIGHT / 2;

  const minY = WALL_THICKNESS + BALL_SIZE / 2;
  const maxY = COURT_HEIGHT - WALL_THICKNESS - BALL_SIZE / 2;
  const span = maxY - minY;

  let projected = ballY + vy * timeToReach - minY;
  const period = span * 2;
  projected = ((projected % period) + period) % period;
  if (projected > span) {
    projected = period - projected;
  }
  return minY + projected;
}

export class PongSimulation {
  private status: DemoStatus = 'RUNNING';
  private elapsedMs = 0;
  private leftScore = 0;
  private rightScore = 0;
  private leftMatchWins = 0;
  private rightMatchWins = 0;
  private matchNumber = 1;
  private currentRally = 0;
  private longestRally = 0;
  private totalRallies = 0;

  private leftPaddleY = (COURT_HEIGHT - PADDLE_HEIGHT) / 2;
  private rightPaddleY = (COURT_HEIGHT - PADDLE_HEIGHT) / 2;

  private ballX = COURT_WIDTH / 2;
  private ballY = COURT_HEIGHT / 2;
  private ballVx = 0;
  private ballVy = 0;
  private ballSpeed = INITIAL_BALL_SPEED;
  private trail: TrailPoint[] = [];

  private serveTimer = 0.4;
  private nextServeDir: 1 | -1 = 1;
  private matchPauseTimer = 0;
  private matchWinner: 'LEFT' | 'RIGHT' | null = null;

  private leftAI: PaddleAI;
  private rightAI: PaddleAI;
  private audio: PongAudio;

  constructor(audio: PongAudio) {
    this.audio = audio;
    this.leftAI = this.createAIState();
    this.rightAI = this.createAIState();
    this.reset();
  }

  private createAIState(): PaddleAI {
    return {
      targetY: COURT_HEIGHT / 2,
      aimOffset: 0,
      errorOffset: 0,
      reactionTimer: 0,
      idleCenterBias: 0,
      trackedBallDirection: 0,
    };
  }

  public reset(): void {
    this.status = 'RUNNING';
    this.elapsedMs = 0;
    this.leftScore = 0;
    this.rightScore = 0;
    this.leftMatchWins = 0;
    this.rightMatchWins = 0;
    this.matchNumber = 1;
    this.currentRally = 0;
    this.longestRally = 0;
    this.totalRallies = 0;
    this.matchWinner = null;
    this.matchPauseTimer = 0;
    this.leftPaddleY = (COURT_HEIGHT - PADDLE_HEIGHT) / 2;
    this.rightPaddleY = (COURT_HEIGHT - PADDLE_HEIGHT) / 2;
    this.nextServeDir = Math.random() < 0.5 ? 1 : -1;
    this.leftAI = this.createAIState();
    this.rightAI = this.createAIState();
    this.prepareServe(this.nextServeDir);
  }

  private prepareServe(direction: 1 | -1): void {
    this.ballX = COURT_WIDTH / 2;
    this.ballY =
      WALL_THICKNESS +
      90 +
      Math.random() * (COURT_HEIGHT - WALL_THICKNESS * 2 - 180);
    this.ballSpeed = INITIAL_BALL_SPEED;
    const angle = (Math.random() * 0.72 - 0.36); // ~ -21 deg to +21 deg
    this.ballVx = Math.cos(angle) * this.ballSpeed * direction;
    this.ballVy = Math.sin(angle) * this.ballSpeed;
    this.trail = [];
    this.currentRally = 0;
    this.serveTimer = SERVE_PAUSE_SEC;
    this.leftAI.trackedBallDirection = 0;
    this.rightAI.trackedBallDirection = 0;
  }

  public step(dtMs: number): PongSnapshot {
    if (this.status === 'EXITED') {
      return this.getSnapshot();
    }

    const clampedDtMs = Math.min(dtMs, 50);
    this.elapsedMs += clampedDtMs;

    if (this.elapsedMs >= DEMO_DURATION_MS) {
      this.elapsedMs = DEMO_DURATION_MS;
      this.status = 'EXITED';
      this.audio.playExitChime();
      return this.getSnapshot();
    }

    const dt = clampedDtMs / 1000;

    // Inter-match pause when a player reaches 11
    if (this.matchPauseTimer > 0) {
      this.matchPauseTimer -= dt;
      this.driftPaddleToCenter('LEFT', dt);
      this.driftPaddleToCenter('RIGHT', dt);
      if (this.matchPauseTimer <= 0) {
        this.matchWinner = null;
        this.leftScore = 0;
        this.rightScore = 0;
        this.matchNumber += 1;
        this.prepareServe(this.nextServeDir);
      }
      return this.getSnapshot();
    }

    // Update both autonomous AI paddles
    this.updateAI(
      this.leftAI,
      'LEFT',
      LEFT_PADDLE_X + PADDLE_WIDTH + BALL_SIZE / 2,
      -1,
      dt
    );
    this.updateAI(
      this.rightAI,
      'RIGHT',
      RIGHT_PADDLE_X - BALL_SIZE / 2,
      1,
      dt
    );

    // Brief serve pause before releasing the ball
    if (this.serveTimer > 0) {
      this.serveTimer -= dt;
      return this.getSnapshot();
    }

    // Record phosphor trail point
    this.trail.push({ x: this.ballX, y: this.ballY });
    if (this.trail.length > 5) {
      this.trail.shift();
    }

    // Move ball
    const prevX = this.ballX;
    this.ballX += this.ballVx * dt;
    this.ballY += this.ballVy * dt;

    // Top & bottom wall collisions
    const minY = WALL_THICKNESS + BALL_SIZE / 2;
    const maxY = COURT_HEIGHT - WALL_THICKNESS - BALL_SIZE / 2;
    if (this.ballY <= minY) {
      this.ballY = minY + (minY - this.ballY);
      this.ballVy = Math.abs(this.ballVy);
      this.audio.playWallBounce();
    } else if (this.ballY >= maxY) {
      this.ballY = maxY - (this.ballY - maxY);
      this.ballVy = -Math.abs(this.ballVy);
      this.audio.playWallBounce();
    }

    // Left paddle collision
    const leftFaceX = LEFT_PADDLE_X + PADDLE_WIDTH + BALL_SIZE / 2;
    if (
      this.ballVx < 0 &&
      prevX >= leftFaceX - 4 &&
      this.ballX <= leftFaceX &&
      this.ballX >= LEFT_PADDLE_X - BALL_SIZE / 2
    ) {
      if (
        this.ballY + BALL_SIZE / 2 >= this.leftPaddleY &&
        this.ballY - BALL_SIZE / 2 <= this.leftPaddleY + PADDLE_HEIGHT
      ) {
        this.ballX = leftFaceX;
        this.reflectOffPaddle(this.leftPaddleY, 1);
      }
    }

    // Right paddle collision
    const rightFaceX = RIGHT_PADDLE_X - BALL_SIZE / 2;
    if (
      this.ballVx > 0 &&
      prevX <= rightFaceX + 4 &&
      this.ballX >= rightFaceX &&
      this.ballX <= RIGHT_PADDLE_X + PADDLE_WIDTH + BALL_SIZE / 2
    ) {
      if (
        this.ballY + BALL_SIZE / 2 >= this.rightPaddleY &&
        this.ballY - BALL_SIZE / 2 <= this.rightPaddleY + PADDLE_HEIGHT
      ) {
        this.ballX = rightFaceX;
        this.reflectOffPaddle(this.rightPaddleY, -1);
      }
    }

    // Scoring checks
    if (this.ballX < -BALL_SIZE) {
      this.handleScore('RIGHT');
    } else if (this.ballX > COURT_WIDTH + BALL_SIZE) {
      this.handleScore('LEFT');
    }

    return this.getSnapshot();
  }

  private reflectOffPaddle(paddleY: number, outgoingDir: 1 | -1): void {
    const relative = clamp(
      (this.ballY - paddleY) / PADDLE_HEIGHT,
      0,
      0.999
    );
    const segmentIndex = Math.floor(relative * SEGMENT_ANGLES.length);
    const baseAngle = SEGMENT_ANGLES[segmentIndex];
    // Tiny organic angle variation so two AIs never lock into an identical loop
    const angle = baseAngle + (Math.random() - 0.5) * 0.06;

    this.ballSpeed = Math.min(
      MAX_BALL_SPEED,
      this.ballSpeed + BALL_SPEED_INCREMENT
    );
    this.ballVx = Math.cos(angle) * this.ballSpeed * outgoingDir;
    this.ballVy = Math.sin(angle) * this.ballSpeed;

    this.currentRally += 1;
    this.totalRallies += 1;
    if (this.currentRally > this.longestRally) {
      this.longestRally = this.currentRally;
    }

    this.audio.playPaddleHit();
  }

  private handleScore(scorer: 'LEFT' | 'RIGHT'): void {
    this.audio.playScore();

    if (scorer === 'LEFT') {
      this.leftScore += 1;
      this.nextServeDir = 1;
    } else {
      this.rightScore += 1;
      this.nextServeDir = -1;
    }

    if (this.leftScore >= WINNING_SCORE) {
      this.leftMatchWins += 1;
      this.matchWinner = 'LEFT';
      this.matchPauseTimer = MATCH_PAUSE_SEC;
      this.trail = [];
    } else if (this.rightScore >= WINNING_SCORE) {
      this.rightMatchWins += 1;
      this.matchWinner = 'RIGHT';
      this.matchPauseTimer = MATCH_PAUSE_SEC;
      this.trail = [];
    } else {
      this.prepareServe(this.nextServeDir);
    }
  }

  private driftPaddleToCenter(side: 'LEFT' | 'RIGHT', dt: number): void {
    const centerTop = (COURT_HEIGHT - PADDLE_HEIGHT) / 2;
    const currentY = side === 'LEFT' ? this.leftPaddleY : this.rightPaddleY;
    const delta = centerTop - currentY;
    const maxStep = PADDLE_MAX_SPEED * 0.45 * dt;
    const nextY = currentY + clamp(delta, -maxStep, maxStep);
    if (side === 'LEFT') {
      this.leftPaddleY = nextY;
    } else {
      this.rightPaddleY = nextY;
    }
  }

  private updateAI(
    ai: PaddleAI,
    side: 'LEFT' | 'RIGHT',
    impactX: number,
    incomingVxSign: 1 | -1,
    dt: number
  ): void {
    const isIncoming = Math.sign(this.ballVx) === incomingVxSign;
    const ballDir = Math.sign(this.ballVx);

    if (ballDir !== ai.trackedBallDirection) {
      ai.trackedBallDirection = ballDir;
      if (isIncoming) {
        // Human-like reaction delay and intentional paddle-segment aim offset
        ai.reactionTimer = 0.07 + Math.random() * 0.08;
        ai.aimOffset = (Math.random() - 0.5) * (PADDLE_HEIGHT * 0.62);

        // Realistic occasional misread on high-speed rallies so scoring happens naturally
        const speedRatio = clamp(
          (this.ballSpeed - INITIAL_BALL_SPEED) /
            (MAX_BALL_SPEED - INITIAL_BALL_SPEED),
          0,
          1
        );
        const missChance = 0.08 + speedRatio * 0.22;
        if (Math.random() < missChance) {
          const missSign = Math.random() < 0.5 ? -1 : 1;
          ai.errorOffset = missSign * (PADDLE_HEIGHT * (0.68 + Math.random() * 0.55));
        } else {
          ai.errorOffset = (Math.random() - 0.5) * (12 + speedRatio * 22);
        }
      } else {
        ai.idleCenterBias = (Math.random() - 0.5) * 90;
      }
    }

    if (ai.reactionTimer > 0) {
      ai.reactionTimer -= dt;
      return;
    }

    let desiredCenterY: number;
    if (isIncoming) {
      const predictedY = predictBallImpactY(
        this.ballX,
        this.ballY,
        this.ballVx,
        this.ballVy,
        impactX
      );
      desiredCenterY = predictedY + ai.aimOffset + ai.errorOffset;
    } else {
      desiredCenterY = COURT_HEIGHT / 2 + ai.idleCenterBias;
    }

    ai.targetY = desiredCenterY;

    const currentY = side === 'LEFT' ? this.leftPaddleY : this.rightPaddleY;
    const currentCenter = currentY + PADDLE_HEIGHT / 2;
    const diff = ai.targetY - currentCenter;
    const speedFactor = isIncoming ? 1 : 0.42;
    const maxStep = PADDLE_MAX_SPEED * speedFactor * dt;

    let nextY = currentY;
    if (Math.abs(diff) > 3) {
      nextY += clamp(diff, -maxStep, maxStep);
    }

    const minPaddleY = WALL_THICKNESS + 4;
    const maxPaddleY = COURT_HEIGHT - WALL_THICKNESS - PADDLE_HEIGHT - 4;
    nextY = clamp(nextY, minPaddleY, maxPaddleY);

    if (side === 'LEFT') {
      this.leftPaddleY = nextY;
    } else {
      this.rightPaddleY = nextY;
    }
  }

  public getSnapshot(): PongSnapshot {
    return {
      status: this.status,
      remainingMs: Math.max(0, DEMO_DURATION_MS - this.elapsedMs),
      elapsedMs: this.elapsedMs,
      durationMs: DEMO_DURATION_MS,
      leftScore: this.leftScore,
      rightScore: this.rightScore,
      leftMatchWins: this.leftMatchWins,
      rightMatchWins: this.rightMatchWins,
      matchNumber: this.matchNumber,
      currentRally: this.currentRally,
      longestRally: this.longestRally,
      totalRallies: this.totalRallies,
      leftPaddleX: LEFT_PADDLE_X,
      leftPaddleY: this.leftPaddleY,
      rightPaddleX: RIGHT_PADDLE_X,
      rightPaddleY: this.rightPaddleY,
      ballX: this.ballX,
      ballY: this.ballY,
      ballVisible: this.matchWinner === null,
      trail: this.trail,
      matchWinner: this.matchWinner,
    };
  }
}
