/* ============================================================================
 * 《熱血社畜棒球》HiDPI《實況野球》平滑雙視角渲染引擎 (js/renderer.js)
 * 畫面：高解析 AI 平滑球場底圖 ＋ 60fps 實況野球二頭身同事角色 ＋ 光影刀光
 * 介面：100% 遵守 1983 FC《棒球》影片雙視角構圖與 HUD 位置配置
 * ========================================================================== */
(function (global) {
  'use strict';

  const D = global.BASEBALL_DATA;
  const LOGICAL_W = 960;
  const LOGICAL_H = 640;

  class BaseballRenderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.dpr = Math.min(2, window.devicePixelRatio || 1);
      this.usePhotoHeads = false; // Toggle between Power Pros smooth chibi face vs real portrait head
      this.customAvatars = {}; // side/charId -> Image
      this.images = {};
      this.portraits = {};
      this._resize();
      this._preloadAssets();
      window.addEventListener('resize', () => this._resize());
    }

    _resize() {
      this.dpr = Math.min(2, window.devicePixelRatio || 1);
      const cssW = this.canvas.clientWidth || LOGICAL_W;
      const cssH = this.canvas.clientHeight || LOGICAL_H;
      const targetW = Math.max(LOGICAL_W, Math.round(cssW * this.dpr));
      const targetH = Math.max(LOGICAL_H, Math.round(cssH * this.dpr));
      if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
        this.canvas.width = targetW;
        this.canvas.height = targetH;
      }
    }

    _preloadAssets() {
      const loadImg = (key, src, targetMap) => {
        const img = new Image();
        img.onload = () => { targetMap[key] = img; };
        img.src = src + '?v=1';
      };
      loadImg('infield', 'assets/stadium/stadium_infield.png', this.images);
      loadImg('outfield', 'assets/stadium/stadium_outfield.png', this.images);
      loadImg('title', 'assets/stadium/title_bg.png', this.images);
      for (const c of D.CHARACTERS) {
        loadImg(c.id, c.portrait, this.portraits);
      }
    }

    setCustomAvatar(key, dataUrl) {
      if (!dataUrl) {
        delete this.customAvatars[key];
        return;
      }
      const img = new Image();
      img.onload = () => { this.customAvatars[key] = img; };
      img.src = dataUrl;
    }

    // =========================================================================
    // Perspective Projections — Pixel-Aligned to stadium_infield.png & stadium_outfield.png
    // =========================================================================
    projectInfield(fx, fy, fz) {
      // Exact homography aligned to stadium_infield.png (960x640):
      // Home(0,0)->(480,502), 1B(19.4,19.4)->(890,248), 2B(0,38.8)->(480,114), 3B(-19.4,19.4)->(70,248)
      const K = 43.3;
      const zSafe = Math.max(-8, fz);
      const u = zSafe / (zSafe + K);
      const uMax = 38.8 / (38.8 + K);
      const pyGround = 502 - (u / uMax) * 388;
      const scale = 62.7 / (zSafe + K);
      const px = 480 + fx * 21.13 * scale;
      const py = pyGround - fy * 17.5 * scale;
      return { x: px, y: py, groundY: pyGround, scale: scale * 0.92 };
    }

    projectOutfield(fx, fy, fz) {
      // Exact homography aligned to stadium_outfield.png (960x640):
      // Home(0,0)->(480,573), Mound(0,18.4)->(480,456), 1B(19.4,19.4)->(675,450),
      // 2B(0,38.8)->(480,372), CF Wall(0,104)->(480,231), Foul Poles(±68,68)->(920/40,290)
      const K = 68.0;
      const zSafe = Math.max(-8, fz);
      const u = zSafe / (zSafe + K);
      const pyGround = 573 - 565 * u;
      const scale = 87.4 / (zSafe + K);
      const px = 480 + fx * 10.05 * scale;
      const py = pyGround - fy * 8.6 * scale;
      return { x: px, y: py, groundY: pyGround, scale: scale * 0.56 };
    }

    project(sim, fx, fy, fz) {
      return sim.cameraBlend > 0.5
        ? this.projectOutfield(fx, fy, fz)
        : this.projectInfield(fx, fy, fz);
    }

    // =========================================================================
    // Main Frame Render
    // =========================================================================
    render(sim) {
      this._resize();
      const ctx = this.ctx;
      ctx.save();
      ctx.scale(this.canvas.width / LOGICAL_W, this.canvas.height / LOGICAL_H);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';

      // Camera shake on heavy contact / HR
      if (sim.shake > 0.2) {
        const sx = (Math.random() - 0.5) * sim.shake;
        const sy = (Math.random() - 0.5) * sim.shake;
        ctx.translate(sx, sy);
      }

      const isOutfield = sim.cameraBlend > 0.5;

      // 1. Stadium Background
      if (isOutfield) {
        this._drawOutfieldBackground(ctx, sim);
      } else {
        this._drawInfieldBackground(ctx, sim);
      }

      // 1b. Power Pros Fly-Ball Landing Target Ring & Active Fielder Highlight!
      if (sim.phase === 'BALL_IN_PLAY' && sim.ball.kind === 'batted') {
        if (sim.ballLanding && sim.ballLanding.isFly) {
          const lp = this.project(sim, sim.ballLanding.x, 0, sim.ballLanding.z);
          const pulse = 1 + Math.sin(sim.tick * 0.25) * 0.14;
          const rX = (isOutfield ? 16 : 26) * pulse;
          const rY = rX * 0.45;
          ctx.save();
          ctx.strokeStyle = '#fde047';
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.ellipse(lp.x, lp.groundY, rX, rY, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.strokeStyle = 'rgba(255,255,255,0.85)';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(lp.x - rX * 0.55, lp.groundY); ctx.lineTo(lp.x + rX * 0.55, lp.groundY);
          ctx.moveTo(lp.x, lp.groundY - rY * 0.65); ctx.lineTo(lp.x, lp.groundY + rY * 0.65);
          ctx.stroke();
          ctx.restore();
        }
        if (sim.activeFielderIdx >= 0 && sim.fielders[sim.activeFielderIdx]) {
          const af = sim.fielders[sim.activeFielderIdx];
          const ap = this.project(sim, af.x, 0, af.z);
          ctx.save();
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.ellipse(ap.x, ap.groundY, 19 * ap.scale, 8 * ap.scale, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      }

      // 2. Collect & Y-sort all ground entities (fielders, runners, batter, coaches, umpire)
      const drawList = [];
      const bTeam = sim.getBattingSide() === 1 ? sim.homeTeam : sim.awayTeam;
      const fTeam = sim.getFieldingSide() === 1 ? sim.homeTeam : sim.awayTeam;

      // Umpire behind catcher
      const umpPos = this.project(sim, 0, 0, -5.0);
      drawList.push({
        y: umpPos.groundY,
        draw: () => this._drawUmpireOrCoach(ctx, umpPos.x, umpPos.groundY, umpPos.scale, 'umpire')
      });

      // 1B & 3B coaches in outfield panorama (classic 1983 FC detail!)
      if (isOutfield) {
        const c1 = this.projectOutfield(28, 0, 18);
        const c3 = this.projectOutfield(-28, 0, 18);
        drawList.push({ y: c1.groundY, draw: () => this._drawUmpireOrCoach(ctx, c1.x, c1.groundY, c1.scale, 'coach') });
        drawList.push({ y: c3.groundY, draw: () => this._drawUmpireOrCoach(ctx, c3.x, c3.groundY, c3.scale, 'coach') });
      }

      // 9 Fielders
      for (const f of sim.fielders) {
        // In infield camera, skip deep outfielders outside frame
        if (!isOutfield && (f.pos === 'LF' || f.pos === 'CF' || f.pos === 'RF')) continue;
        const p = this.project(sim, f.x, 0, f.z);
        if (p.x < -60 || p.x > LOGICAL_W + 60 || p.y < -60 || p.y > LOGICAL_H + 80) continue;
        const isPitcher = f.pos === 'P';
        const isCatcher = f.pos === 'C';
        const windup = isPitcher ? sim.pitcher.windupTimer : 0;
        const follow = isPitcher ? sim.pitcher.followTimer : 0;
        const pChar = isPitcher ? D.getChar(f.charId) : null;
        drawList.push({
          y: p.groundY,
          draw: () => this._drawChibiPlayer(ctx, {
            x: p.x, y: p.groundY, scale: p.scale,
            charId: f.charId,
            team: fTeam,
            role: isCatcher ? 'catcher' : (isPitcher ? 'pitcher' : 'fielder'),
            windup,
            windupMax: isPitcher ? (sim.pitcher.windupMax || 0.26) : 0.26,
            follow,
            delivery: pChar ? D.getDelivery(pChar).id : 'three_quarter',
            throws: pChar ? (pChar.throws || 'R') : 'R',
            hasBall: f.hasBall,
            diveTimer: f.diveTimer || 0,
            diveDirX: f.diveDirX || 0,
            animT: f.animT,
            sideKey: sim.getFieldingSide() === 1 ? 'home' : 'away'
          })
        });
      }

      // Batter (visible during pitch phases or before leaving home)
      if (sim.phase === 'PITCH_READY' || sim.phase === 'PITCH_FLIGHT' || sim.phase === 'INTRO') {
        const bp = this.project(sim, sim.batter.x, 0, sim.batter.z);
        drawList.push({
          y: bp.groundY + 1,
          draw: () => this._drawBatter(ctx, bp.x, bp.groundY, bp.scale, sim.batter, bTeam, sim.getBattingSide() === 1 ? 'home' : 'away')
        });
      }

      // Baserunners
      for (const r of sim.runners) {
        const rp = this.project(sim, r.x, 0, r.z);
        drawList.push({
          y: rp.groundY,
          draw: () => this._drawChibiPlayer(ctx, {
            x: rp.x, y: rp.groundY, scale: rp.scale,
            charId: r.charId,
            team: bTeam,
            role: 'runner',
            animT: sim.tick * 0.25,
            isRunning: r.targetBase !== r.fromBase,
            sideKey: sim.getBattingSide() === 1 ? 'home' : 'away'
          })
        });
      }

      drawList.sort((a, b) => a.y - b.y);
      for (const item of drawList) item.draw();

      // 3. Subtle Strike Zone Guide (infield view during pitch — brighter in Batting Practice!)
      if (!isOutfield && (sim.phase === 'PITCH_READY' || sim.phase === 'PITCH_FLIGHT')) {
        this._drawStrikeZoneGuide(ctx, sim);
      }

      // 4. Ball & Trail & Particles
      if (sim.ball.active || sim.ball.kind === 'batted' || sim.ball.kind === 'throw') {
        this._drawBall(ctx, sim);
      }
      this._drawParticles(ctx, sim);

      // 5. 1983 FC Faithful HUD Overlay (upgraded with Power Pros smooth polish!)
      this._drawFCHud(ctx, sim, isOutfield);

      // 5b. High-Tension Full Count + 2 Outs (2好3壞 2出局) Dramatic Edge Pulse!
      if (!isOutfield && sim.balls === 3 && sim.strikes === 2 && sim.outs === 2 &&
          (sim.phase === 'PITCH_READY' || sim.phase === 'PITCH_FLIGHT')) {
        const pulse = 0.45 + 0.55 * Math.sin(Date.now() * 0.011);
        ctx.save();
        const edgeGrad = ctx.createRadialGradient(480, 320, 220, 480, 320, 560);
        edgeGrad.addColorStop(0, 'rgba(0,0,0,0)');
        edgeGrad.addColorStop(1, `rgba(239, 68, 68, ${0.28 + pulse * 0.24})`);
        ctx.fillStyle = edgeGrad;
        ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

        // Gleaming Full-Count Clutch Banner!
        ctx.fillStyle = 'rgba(15, 23, 42, 0.90)';
        this._roundRect(ctx, 325, 44, 310, 30, 15);
        ctx.fill();
        ctx.strokeStyle = pulse > 0.5 ? '#fde047' : '#ef4444';
        ctx.lineWidth = 2.4;
        ctx.stroke();
        ctx.fillStyle = '#fde047';
        ctx.font = '900 14px "Microsoft JhengHei", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('⚡ 2好3壞 滿球數・2出局 決勝球！！', 480, 59.5);
        ctx.restore();
      }

      // 5c. Live Steal Alert Pill or Clutch Team Aura Pill!
      if (sim.stealAlertActive && (sim.phase === 'PITCH_FLIGHT' || sim.phase === 'BALL_IN_PLAY')) {
        ctx.save();
        ctx.fillStyle = 'rgba(234, 88, 12, 0.94)';
        this._roundRect(ctx, 395, 82, 170, 28, 14);
        ctx.fill();
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.font = '900 14px "Microsoft JhengHei", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('⚠️ 跑者盜壘！STEAL!', 480, 96.5);
        ctx.restore();
      } else if (!isOutfield && sim.phase === 'PITCH_READY' && sim.isClutchBoostActive && sim.isClutchBoostActive()) {
        ctx.save();
        ctx.fillStyle = 'rgba(5, 150, 105, 0.92)';
        this._roundRect(ctx, 370, 44, 220, 26, 13);
        ctx.fill();
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 1.8;
        ctx.stroke();
        ctx.fillStyle = '#fef08a';
        ctx.font = '900 13px "Microsoft JhengHei", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('⚡ 青燕關鍵爆發！打擊 +16%', 480, 57.5);
        ctx.restore();
      }

      // 6. Character Cut-in Banner (Super Pitch / HR / Strikeout / Big Catch)
      if (sim.cutin) {
        this._drawCutin(ctx, sim.cutin);
      }

      ctx.restore();
    }

    // =========================================================================
    // Backgrounds
    // =========================================================================
    _drawInfieldBackground(ctx, sim) {
      if (this.images.infield) {
        ctx.drawImage(this.images.infield, 0, 0, LOGICAL_W, LOGICAL_H);
      } else {
        // Fallback smooth striped Power Pros infield
        ctx.fillStyle = '#38a149';
        ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);
        for (let i = 0; i < 16; i += 2) {
          ctx.fillStyle = 'rgba(255,255,255,0.06)';
          ctx.fillRect(i * 60, 0, 60, LOGICAL_H);
        }
        ctx.fillStyle = '#b96b38';
        ctx.beginPath();
        ctx.ellipse(480, 248, 82, 34, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(480, 502, 130, 68, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      // Subtle sun vignette polish
      const grad = ctx.createLinearGradient(0, 0, 0, LOGICAL_H);
      grad.addColorStop(0, 'rgba(255,255,230,0.06)');
      grad.addColorStop(1, 'rgba(0,0,0,0.10)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);
    }

    _drawOutfieldBackground(ctx, sim) {
      if (this.images.outfield) {
        ctx.drawImage(this.images.outfield, 0, 0, LOGICAL_W, LOGICAL_H);
      } else {
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(0, 0, LOGICAL_W, 200);
        ctx.fillStyle = '#2ea043';
        ctx.fillRect(0, 200, LOGICAL_W, LOGICAL_H - 200);
      }

      // Center outfield wall golden lettering (homage to 1983 FC "NINTENDO" wall!)
      ctx.save();
      ctx.font = '900 17px "Segoe UI", "Microsoft JhengHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fde047';
      ctx.shadowColor = 'rgba(0,0,0,0.6)';
      ctx.shadowBlur = 4;
      ctx.fillText('O F F I C E   L E A G U E', 480, 217);
      ctx.restore();

      // Top 9-Inning + R Scoreboard right inside the stadium's dark-navy board! (x=358..602, y=42..129)
      this._drawStadiumScoreboard(ctx, sim);
    }

    _drawStadiumScoreboard(ctx, sim) {
      const bx = 356, by = 40, bw = 248, bh = 90;
      ctx.save();
      // Glossy LED scoreboard interior
      ctx.fillStyle = '#0b132b';
      this._roundRect(ctx, bx, by, bw, bh, 6);
      ctx.fill();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      const cols = Math.max(9, sim.inning);
      const dispCols = Math.min(9, cols);
      const startInning = cols > 9 ? cols - 8 : 1;

      const leftW = 30;
      const rW = 30;
      const cellW = (bw - leftW - rW - 8) / dispCols;
      const x0 = bx + 4;

      // Header row: 1..9 + R
      ctx.font = 'bold 12px "Consolas", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#94a3b8';
      for (let i = 0; i < dispCols; i++) {
        ctx.fillText(String(startInning + i), x0 + leftW + cellW * (i + 0.5), by + 16);
      }
      ctx.fillStyle = '#fde047';
      ctx.fillText('R', x0 + leftW + dispCols * cellW + rW * 0.5, by + 16);

      // Divider
      ctx.strokeStyle = 'rgba(148,163,184,0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(bx + 4, by + 27);
      ctx.lineTo(bx + bw - 4, by + 27);
      ctx.stroke();

      // Rows: Away (Top) & Home (Bottom)
      const teams = [sim.awayTeam, sim.homeTeam];
      for (let side = 0; side < 2; side++) {
        const ry = by + 44 + side * 26;
        // Team code badge
        ctx.fillStyle = teams[side].primary;
        this._roundRect(ctx, x0 + 2, ry - 10, 24, 20, 4);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.font = '900 13px "Consolas", sans-serif';
        ctx.fillText(teams[side].code, x0 + 14, ry + 1);

        // Per-inning runs
        ctx.font = 'bold 13px "Consolas", monospace';
        for (let i = 0; i < dispCols; i++) {
          const innNum = startInning + i;
          const idx = innNum - 1;
          const cx = x0 + leftW + cellW * (i + 0.5);
          const isCurrent = (innNum === sim.inning && side === sim.half && sim.phase !== 'GAME_OVER');
          if (isCurrent) {
            ctx.fillStyle = 'rgba(253,224,71,0.22)';
            ctx.fillRect(cx - cellW * 0.45, ry - 10, cellW * 0.9, 20);
          }
          const hasPlayed = idx < sim.scores[side].length && (innNum < sim.inning || (innNum === sim.inning && side <= sim.half));
          ctx.fillStyle = isCurrent ? '#fde047' : '#f8fafc';
          ctx.fillText(hasPlayed ? String(sim.scores[side][idx]) : '-', cx, ry + 1);
        }

        // Total R
        ctx.fillStyle = '#fde047';
        ctx.font = '900 15px "Consolas", monospace';
        ctx.fillText(String(sim.runs[side]), x0 + leftW + dispCols * cellW + rW * 0.5, ry + 1);
      }

      // PLAYBALL / TIEBREAKER / GAME SET status pill under scoreboard if active
      if (sim.phase === 'INTRO' || sim.phase === 'INNING_CHANGE' || sim.phase === 'GAME_OVER') {
        const isTB = sim.phase === 'INNING_CHANGE' && sim.isTiebreaker;
        const label = sim.phase === 'INTRO'
          ? 'PLAY BALL!'
          : (sim.phase === 'GAME_OVER'
            ? `FINAL  ${sim.awayTeam.code} ${sim.runs[0]} - ${sim.runs[1]} ${sim.homeTeam.code}`
            : (isTB
              ? `🔥 TIEBREAKER! 突破僵局 (${sim.inning}局${sim.half === 0 ? '上' : '下'}・1·2壘有人)`
              : `${sim.inning}回${sim.half === 0 ? 'オモテ' : 'ウラ'} (${sim.inning}局${sim.half === 0 ? '上' : '下'})`));
        const pillW = isTB ? 360 : 220;
        ctx.fillStyle = isTB ? 'rgba(154, 52, 18, 0.94)' : 'rgba(15,23,42,0.92)';
        this._roundRect(ctx, 480 - pillW / 2, 138, pillW, 30, 8);
        ctx.fill();
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = '#fde047';
        ctx.font = '900 14px "Microsoft JhengHei", sans-serif';
        ctx.fillText(label, 480, 154);
      }
      ctx.restore();
    }

    // =========================================================================
    // Power Pros (實況野球) Smooth Chibi Character Renderer!
    // =========================================================================
    _drawChibiPlayer(ctx, opts) {
      const ch = D.getChar(opts.charId);
      const s = opts.scale;
      const x = opts.x;
      const y = opts.y;
      const team = opts.team;
      const c = ch.chibi;

      ctx.save();
      ctx.translate(x, y);

      // Running bounce & Pitcher 4-Style Delivery Choreography (Overhand / 3/4 / Sidearm / Submarine)
      const isPitcher = opts.role === 'pitcher';
      const del = opts.delivery || 'three_quarter';
      const th = opts.throws === 'L' ? -1 : 1; // RHP throwing arm on viewer-left (-x); LHP mirrored (+x)
      const wMax = opts.windupMax || 0.26;
      const wp = (isPitcher && opts.windup > 0) ? Math.max(0, Math.min(1, 1 - opts.windup / wMax)) : 0;
      const fp = (isPitcher && opts.follow > 0) ? Math.max(0, Math.min(1, 1 - opts.follow / 0.38)) : 0;
      const wEase = wp > 0 ? Math.sin(wp * Math.PI * 0.85) : 0;
      const fEase = fp > 0 ? Math.sin(Math.min(1, fp * 1.45) * Math.PI * 0.5) * (1 - fp * 0.52) : 0;

      const bounce = opts.isRunning ? Math.abs(Math.sin(opts.animT * 1.4)) * 6 * s : 0;
      const stepPhase = opts.isRunning ? Math.sin(opts.animT * 1.4) : 0;

      let windupLift = 0;
      let pitcherDrop = 0;
      let pitcherLean = 0;
      if (isPitcher) {
        if (del === 'overhand') {
          windupLift = 11.5 * s * wEase;
          pitcherLean = (-0.07 * wEase + 0.14 * fEase) * th;
        } else if (del === 'sidearm') {
          windupLift = 4.5 * s * wEase;
          pitcherDrop = 2.5 * s * wEase;
          pitcherLean = (-0.25 * wEase + 0.20 * fEase) * th;
        } else if (del === 'submarine') {
          windupLift = 3.0 * s * wEase;
          pitcherDrop = (9.5 * wEase + 3.0 * fEase) * s;
          pitcherLean = (-0.36 * wEase + 0.12 * fEase) * th;
        } else {
          // three_quarter
          windupLift = 7.5 * s * wEase;
          pitcherLean = (-0.12 * wEase + 0.12 * fEase) * th;
        }
      }

      // 1. Soft elliptical ground shadow
      ctx.fillStyle = 'rgba(15, 23, 42, 0.30)';
      ctx.beginPath();
      ctx.ellipse(0, 0, 16 * s, 6.5 * s, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.translate(0, -bounce + pitcherDrop);
      // Diving Web-Gem horizontal lunge tilt!
      if (opts.diveTimer > 0) {
        const tilt = (opts.diveDirX >= 0 ? 1 : -1) * 1.15;
        ctx.translate(0, -10 * s);
        ctx.rotate(tilt);
        ctx.translate(0, 10 * s);
      }

      // 2. Floating Power Pros oval feet!
      const drawFoot = (fx, fy, rot) => {
        ctx.save();
        ctx.translate(fx, fy);
        ctx.rotate(rot);
        ctx.fillStyle = '#1e293b';
        ctx.beginPath();
        ctx.ellipse(0, 0, 6.2 * s, 3.8 * s, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = team.primary;
        ctx.beginPath();
        ctx.ellipse(0, -1 * s, 4.5 * s, 2.2 * s, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      };
      const isCatcher = opts.role === 'catcher';
      if (isCatcher) {
        drawFoot(-9 * s, -2 * s, -0.2);
        drawFoot(9 * s, -2 * s, 0.2);
      } else if (isPitcher) {
        // Lift lead leg opposite throwing arm during windup
        drawFoot(-6.5 * s, -2 * s - (th === -1 ? windupLift : 0) - pitcherDrop * 0.4, 0);
        drawFoot(6.5 * s, -2 * s - (th === 1 ? windupLift : 0) - pitcherDrop * 0.4, 0);
      } else {
        drawFoot(-6.5 * s, (-2 + stepPhase * 4) * s, stepPhase * 0.25);
        drawFoot(6.5 * s, (-2 - stepPhase * 4) * s, -stepPhase * 0.25);
      }

      // Apply pitcher torso lean around waist pivot for Sidearm / Submarine / Overhand expressiveness!
      if (isPitcher && Math.abs(pitcherLean) > 0.005) {
        ctx.translate(0, -10 * s);
        ctx.rotate(pitcherLean);
        ctx.translate(0, 10 * s);
      }

      // 3. Smooth Pear-Shaped Chibi Torso (No neck — iconic Power Pros!)
      const bodyY = isCatcher ? -16 * s : -19 * s;
      const bodyGrad = ctx.createRadialGradient(-4 * s, bodyY - 5 * s, 2 * s, 0, bodyY, 16 * s);
      if (c.isMecha) {
        bodyGrad.addColorStop(0, '#ef4444');
        bodyGrad.addColorStop(1, '#991b1b');
      } else if (isCatcher) {
        // Catcher armor (homage to 1983 FC dark catcher gear!)
        bodyGrad.addColorStop(0, '#475569');
        bodyGrad.addColorStop(1, '#1e293b');
      } else {
        bodyGrad.addColorStop(0, team.jersey);
        bodyGrad.addColorStop(1, '#cbd5e1');
      }
      ctx.fillStyle = bodyGrad;
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = Math.max(1.2, 2.0 * s);
      ctx.beginPath();
      ctx.ellipse(0, bodyY, 12.5 * s, 13 * s, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Jersey team stripe / Iron Man arc reactor / Catcher chest protector
      if (c.isMecha) {
        ctx.fillStyle = '#38bdf8';
        ctx.shadowColor = '#38bdf8';
        ctx.shadowBlur = 8 * s;
        ctx.beginPath();
        ctx.arc(0, bodyY - 2 * s, 3.8 * s, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
      } else if (isCatcher) {
        ctx.fillStyle = team.primary;
        this._roundRect(ctx, -7 * s, bodyY - 7 * s, 14 * s, 13 * s, 3 * s);
        ctx.fill();
      } else {
        // Colored sleeves/collar accent
        ctx.fillStyle = team.primary;
        ctx.beginPath();
        ctx.arc(0, bodyY - 9 * s, 6.5 * s, 0.2, Math.PI - 0.2);
        ctx.fill();
        // Vertical pinstripes
        ctx.strokeStyle = team.primary;
        ctx.lineWidth = Math.max(0.9, 1.3 * s);
        ctx.beginPath();
        ctx.moveTo(-4 * s, bodyY - 8 * s);
        ctx.lineTo(-4 * s, bodyY + 10 * s);
        ctx.moveTo(4 * s, bodyY - 8 * s);
        ctx.lineTo(4 * s, bodyY + 10 * s);
        ctx.stroke();
      }

      // 4. Floating Spherical Hands (Power Pros trademark + 4-Delivery Pitcher Arm Path!)
      let gloveX = 14.5 * th * s;
      let gloveY = bodyY + (isCatcher ? 1 : -1) * s;
      let handX = -14.5 * th * s;
      let handY = bodyY - 1 * s;

      if (isPitcher) {
        if (wEase > 0.01) {
          gloveX = (14.5 - 3 * wEase) * th * s;
          gloveY = bodyY + (-1 - 4 * wEase) * s;
          if (del === 'overhand') {
            handX = (-14.5 + 7.0 * wEase) * th * s;
            handY = bodyY - (1 + 35 * wEase) * s; // High above head!
          } else if (del === 'sidearm') {
            handX = (-14.5 - 11.5 * wEase) * th * s;
            handY = bodyY - (1 + 1.5 * wEase) * s; // Cocked wide horizontally!
          } else if (del === 'submarine') {
            handX = (-14.5 - 8.5 * wEase) * th * s;
            handY = bodyY + (-1 + 15.5 * wEase) * s; // Ultra-low near mound dirt!
          } else {
            // three_quarter
            handX = (-14.5 - 3.5 * wEase) * th * s;
            handY = bodyY - (1 + 21 * wEase) * s;
          }
        } else if (fEase > 0.01) {
          gloveX = (14.5 - 5 * fEase) * th * s;
          gloveY = bodyY + (-1 + 2 * fEase) * s;
          if (del === 'overhand') {
            handX = (-14.5 + 11 * fEase) * th * s;
            handY = bodyY + (-1 + 14 * fEase) * s; // Straight snap down!
          } else if (del === 'sidearm') {
            handX = (-14.5 + 26 * fEase) * th * s;
            handY = bodyY + (-1 + 4 * fEase) * s; // Wide horizontal cross-body whip!
          } else if (del === 'submarine') {
            handX = (-14.5 + 22 * fEase) * th * s;
            handY = bodyY + (-1 - 14 * fEase) * s; // Upward submarine scoop!
          } else {
            handX = (-14.5 + 20 * fEase) * th * s;
            handY = bodyY + (-1 + 10 * fEase) * s;
          }
        }
      }

      // 5. Large Round Smooth Chibi Head! (Drawn before overhand high-arm / cross-body follow-through)
      const headY = bodyY - 21 * s;
      const headR = 14.5 * s;
      this._drawChibiHead(ctx, 0, headY, headR, s, ch, team, isCatcher, opts.sideKey);

      // Subtle motion-whip trail behind pitcher's throwing arm during windup/follow-through
      if (isPitcher && (wEase > 0.15 || fEase > 0.15)) {
        ctx.save();
        ctx.strokeStyle = del === 'submarine' ? 'rgba(56, 189, 248, 0.55)'
          : (del === 'sidearm' ? 'rgba(52, 211, 153, 0.55)'
            : (del === 'overhand' ? 'rgba(251, 146, 60, 0.55)' : 'rgba(253, 224, 71, 0.45)'));
        ctx.lineWidth = Math.max(2, 4.2 * s);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-9 * th * s, bodyY - 4 * s);
        ctx.lineTo(handX, handY);
        ctx.stroke();
        ctx.restore();
      }

      // Glove hand
      ctx.fillStyle = '#92400e';
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = Math.max(1.0, 1.6 * s);
      ctx.beginPath();
      ctx.arc(gloveX, gloveY, 5.2 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Throwing hand
      ctx.fillStyle = c.isMecha ? '#eab308' : c.skin;
      ctx.beginPath();
      ctx.arc(handX, handY, 4.4 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Held baseball visible in hand
      if (opts.hasBall) {
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = Math.max(0.8, 1.0 * s);
        ctx.beginPath();
        ctx.arc(handX, handY - 2.2 * s, 3.3 * s, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      ctx.restore();
    }

    _drawMapleBat(ctx, s, batLen) {
      const len = batLen || 38;
      // Glossy maple wood barrel + dark grip tape on handle
      const batGrad = ctx.createLinearGradient(0, -4.6 * s, 0, 4.6 * s);
      batGrad.addColorStop(0, '#fef08a');
      batGrad.addColorStop(0.45, '#d97706');
      batGrad.addColorStop(1, '#78350f');
      ctx.fillStyle = batGrad;
      ctx.strokeStyle = '#451a03';
      ctx.lineWidth = Math.max(1.2, 1.6 * s);
      ctx.beginPath();
      ctx.moveTo(-4 * s, -2.1 * s);
      ctx.lineTo(len * s, -4.9 * s);
      ctx.arc(len * s, 0, 4.9 * s, -Math.PI / 2, Math.PI / 2);
      ctx.lineTo(-4 * s, 2.1 * s);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Dark bat grip tape + knob
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(-3.5 * s, -2.0 * s, 11 * s, 4.0 * s);
      ctx.beginPath();
      ctx.arc(-4.2 * s, 0, 2.7 * s, 0, Math.PI * 2);
      ctx.fill();
    }

    _drawBatter(ctx, x, y, s, batter, team, sideKey) {
      const ch = D.getChar(batter.charId);
      const c = ch.chibi;
      const bodyY = -21 * s;
      const isSwinging = batter.swingTimer > 0 && batter.swingType === 'normal';
      const isBunting = batter.swingTimer > 0 && batter.swingType === 'bunt';
      const prog = isSwinging ? Math.max(0, Math.min(1, batter.swingProg || (1 - batter.swingTimer / 0.26))) : 0;

      // Compute sweep progress (after brief 14% load drop into 6 o'clock)
      const sweepRaw = isSwinging ? Math.max(0, Math.min(1, (prog - 0.14) / 0.74)) : 0;
      const sweepT = sweepRaw < 0.5
        ? 2 * sweepRaw * sweepRaw
        : 1 - Math.pow(-2 * sweepRaw + 2, 2) / 2;

      // Slight athletic body twist during full-body swing
      const torsoShiftX = isSwinging ? batter.side * Math.sin(sweepT * Math.PI) * 3.5 * s : 0;

      ctx.save();
      ctx.translate(x, y);

      // Soft ground shadow
      ctx.fillStyle = 'rgba(15, 23, 42, 0.34)';
      ctx.beginPath();
      ctx.ellipse(0, 0, 19 * s, 7.5 * s, 0, 0, Math.PI * 2);
      ctx.fill();

      // Batter Power Burst Fiery Aura!
      if (batter.powerBurst) {
        ctx.save();
        const auraR = 26 * s * (1 + Math.sin(Date.now() * 0.016) * 0.10);
        const auraGrad = ctx.createRadialGradient(0, -24 * s, 4 * s, 0, -24 * s, auraR);
        auraGrad.addColorStop(0, 'rgba(253, 224, 71, 0.72)');
        auraGrad.addColorStop(0.55, 'rgba(249, 115, 22, 0.42)');
        auraGrad.addColorStop(1, 'rgba(239, 68, 68, 0)');
        ctx.fillStyle = auraGrad;
        ctx.beginPath();
        ctx.arc(0, -24 * s, auraR, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Full-Body-Pivot Swing Arc Glow!
      // Centered on PLAYER TORSO (0, bodyY), sweeping CCW from 6 o'clock (+PI/2) -> 3 o'clock (0) -> 11 o'clock (-2.094)!
      // (LHB mirrors CW: 6 o'clock -> 9 o'clock -> 1 o'clock)
      if (isSwinging && prog >= 0.14) {
        ctx.save();
        ctx.translate(0, bodyY);
        const startA = Math.PI / 2; // Exact 6 o'clock!
        const endA = batter.batAngle;
        const ccw = batter.side === 1;
        const fade = 1 - Math.max(0, (prog - 0.55) / 0.45) * 0.75;
        ctx.strokeStyle = batter.powerBurst
          ? `rgba(249, 115, 22, ${0.92 * fade})`
          : `rgba(254, 240, 138, ${0.84 * fade})`;
        ctx.lineWidth = (batter.powerBurst ? 22 : 15) * s;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(0, 0, 44 * s, startA, endA, ccw);
        ctx.stroke();

        ctx.strokeStyle = batter.powerBurst
          ? `rgba(253, 224, 71, ${0.88 * fade})`
          : `rgba(56, 189, 248, ${0.58 * fade})`;
        ctx.lineWidth = (batter.powerBurst ? 9 : 6) * s;
        ctx.beginPath();
        ctx.arc(0, 0, 50 * s, startA, endA, ccw);
        ctx.stroke();
        ctx.restore();
      }

      // Feet planted in batting stance
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.ellipse(-8 * s, -2 * s, 6.8 * s, 4 * s, 0, 0, Math.PI * 2);
      ctx.ellipse(8 * s, -2 * s, 6.8 * s, 4 * s, 0, 0, Math.PI * 2);
      ctx.fill();

      // Torso (shifts slightly into contact during full-body rotation)
      const bodyGrad = ctx.createRadialGradient(torsoShiftX - 4 * s, bodyY - 5 * s, 2 * s, torsoShiftX, bodyY, 17 * s);
      if (c.isMecha) {
        bodyGrad.addColorStop(0, '#ef4444');
        bodyGrad.addColorStop(1, '#991b1b');
      } else {
        bodyGrad.addColorStop(0, team.jersey);
        bodyGrad.addColorStop(1, '#cbd5e1');
      }
      ctx.fillStyle = bodyGrad;
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = Math.max(1.4, 2.2 * s);
      ctx.beginPath();
      ctx.ellipse(torsoShiftX, bodyY, 13.5 * s, 14 * s, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Team stripe
      ctx.fillStyle = team.primary;
      ctx.beginPath();
      ctx.arc(torsoShiftX, bodyY - 9.5 * s, 7 * s, 0.2, Math.PI - 0.2);
      ctx.fill();

      // Head + Batting Helmet
      const headY = bodyY - 22 * s;
      this._drawChibiHead(ctx, torsoShiftX * 0.65, headY, 15.2 * s, s, ch, team, false, sideKey, true);

      // Wooden Baseball Bat + Power Pros Floating Hands!
      ctx.save();
      if (!isSwinging && !isBunting) {
        // 1. STANDBY (Power Pros Upright Stance): barrel held UP high over back shoulder/helmet!
        const sway = Math.sin(Date.now() * 0.0055) * 0.045;
        const standbyAng = (batter.side === 1 ? -2.14 : -(Math.PI - 2.14)) + sway;
        const hx = batter.side * 4.5 * s;
        const hy = bodyY - 6 * s;
        ctx.translate(hx, hy);
        ctx.rotate(standbyAng);
        this._drawMapleBat(ctx, s, 42);
        // Two gripping Power Pros floating hands on handle
        ctx.fillStyle = c.isMecha ? '#eab308' : c.skin;
        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = Math.max(1.1, 1.6 * s);
        ctx.beginPath();
        ctx.arc(1.5 * s, 0, 4.3 * s, 0, Math.PI * 2);
        ctx.fill(); ctx.stroke();
        ctx.beginPath();
        ctx.arc(7.0 * s, 0, 4.1 * s, 0, Math.PI * 2);
        ctx.fill(); ctx.stroke();
      } else if (isBunting) {
        // 2. BUNT: square around toward plate, bat held flat in front
        const hx = batter.side * 14 * s;
        const hy = bodyY - 5 * s;
        ctx.translate(hx, hy);
        ctx.rotate(batter.batAngle);
        this._drawMapleBat(ctx, s, 36);
        ctx.fillStyle = c.isMecha ? '#eab308' : c.skin;
        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = Math.max(1.1, 1.6 * s);
        ctx.beginPath();
        ctx.arc(2 * s, 0, 4.2 * s, 0, Math.PI * 2);
        ctx.fill(); ctx.stroke();
        ctx.beginPath();
        ctx.arc(16 * s, 0, 4.0 * s, 0, Math.PI * 2);
        ctx.fill(); ctx.stroke();
      } else if (prog < 0.14) {
        // 3a. QUICK LOAD (0..14%): drop hands rapidly into 6 o'clock launch plane behind plate!
        const u = prog / 0.14;
        const standbyHx = batter.side * 4.5 * s;
        const standbyHy = bodyY - 6 * s;
        const launchHx = 0;
        const launchHy = bodyY + 10.5 * s;
        const hx = standbyHx + (launchHx - standbyHx) * u;
        const hy = standbyHy + (launchHy - standbyHy) * u;
        // Brief tuck-down into 6 o'clock (+PI/2)
        const ang = Math.PI / 2;
        ctx.translate(hx, hy);
        ctx.rotate(ang);
        this._drawMapleBat(ctx, s, 38);
        ctx.fillStyle = c.isMecha ? '#eab308' : c.skin;
        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = Math.max(1.1, 1.6 * s);
        ctx.beginPath();
        ctx.arc(2 * s, 0, 4.4 * s, 0, Math.PI * 2);
        ctx.fill(); ctx.stroke();
      } else {
        // 3b. FULL-BODY-PIVOT SWEEP (14..100%):
        // Hands orbit around torso center (0, bodyY) while bat extends radially from 6 -> 3 -> 11 o'clock!
        const ang = batter.batAngle;
        const armR = (11.5 + Math.sin(sweepT * Math.PI) * 5.2) * s;
        const hx = Math.cos(ang) * armR;
        const hy = bodyY + Math.sin(ang) * armR * 0.80;
        ctx.translate(hx, hy);
        ctx.rotate(ang);
        this._drawMapleBat(ctx, s, 39);
        // Gripping hands orbiting with the bat handle!
        ctx.fillStyle = c.isMecha ? '#eab308' : c.skin;
        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = Math.max(1.1, 1.6 * s);
        ctx.beginPath();
        ctx.arc(1.5 * s, 0, 4.4 * s, 0, Math.PI * 2);
        ctx.fill(); ctx.stroke();
        ctx.beginPath();
        ctx.arc(6.5 * s, 0, 4.0 * s, 0, Math.PI * 2);
        ctx.fill(); ctx.stroke();
      }
      ctx.restore();

      ctx.restore();
    }

    _drawChibiHead(ctx, hx, hy, r, s, ch, team, isCatcher, sideKey, isBatter) {
      const c = ch.chibi;

      // Tiger aura behind star shortstop
      if (c.hasTigerAura) {
        ctx.save();
        ctx.strokeStyle = 'rgba(251, 146, 60, 0.55)';
        ctx.lineWidth = 3 * s;
        ctx.beginPath();
        ctx.arc(hx, hy, r + 3.5 * s, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Base smooth sphere head
      const headGrad = ctx.createRadialGradient(hx - r * 0.3, hy - r * 0.3, r * 0.15, hx, hy, r);
      if (c.isMecha) {
        headGrad.addColorStop(0, '#ef4444');
        headGrad.addColorStop(1, '#991b1b');
      } else if (c.isCat) {
        headGrad.addColorStop(0, '#fbbf24');
        headGrad.addColorStop(1, '#d97706');
      } else {
        headGrad.addColorStop(0, '#ffe4cc');
        headGrad.addColorStop(0.65, c.skin);
        headGrad.addColorStop(1, '#d69e7a');
      }
      ctx.fillStyle = headGrad;
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = Math.max(1.2, 2.0 * s);
      ctx.beginPath();
      ctx.arc(hx, hy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Strictly honor the Q-Chibi vs Photo-Face toggle!
      // - usePhotoHeads === false (實況Q版): ALWAYS show Power Pros Q-Chibi face
      // - usePhotoHeads === true  (真人臉): show custom uploaded avatar if set, otherwise character portrait
      const uploadedImg = this.customAvatars[sideKey] || null;
      const faceImg = this.usePhotoHeads ? (uploadedImg || this.portraits[ch.id]) : null;
      if (faceImg) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(hx, hy + 1 * s, r * 0.88, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(faceImg, hx - r * 0.9, hy - r * 0.9, r * 1.8, r * 1.8);
        ctx.restore();
      } else {
        // Authentic Power Pros smooth expressive face!
        if (c.isMecha) {
          // Gold faceplate + glowing blue eyes
          ctx.fillStyle = '#facc15';
          this._roundRect(ctx, hx - r * 0.62, hy - r * 0.48, r * 1.24, r * 1.15, r * 0.35);
          ctx.fill();
          ctx.fillStyle = '#38bdf8';
          ctx.shadowColor = '#38bdf8';
          ctx.shadowBlur = 6 * s;
          ctx.fillRect(hx - r * 0.45, hy - r * 0.1, r * 0.32, r * 0.18);
          ctx.fillRect(hx + r * 0.13, hy - r * 0.1, r * 0.32, r * 0.18);
          ctx.shadowBlur = 0;
        } else {
          // Power Pros expressive eyes & thick eyebrows
          ctx.fillStyle = '#1e293b';
          ctx.beginPath();
          ctx.ellipse(hx - r * 0.32, hy + r * 0.08, r * 0.14, r * 0.22, 0, 0, Math.PI * 2);
          ctx.ellipse(hx + r * 0.32, hy + r * 0.08, r * 0.14, r * 0.22, 0, 0, Math.PI * 2);
          ctx.fill();
          // Eye specular glint
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(hx - r * 0.36, hy, r * 0.06, 0, Math.PI * 2);
          ctx.arc(hx + r * 0.28, hy, r * 0.06, 0, Math.PI * 2);
          ctx.fill();
          // Thick eyebrows
          ctx.strokeStyle = c.hair;
          ctx.lineWidth = Math.max(1.2, 2.2 * s);
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(hx - r * 0.52, hy - r * 0.22);
          ctx.lineTo(hx - r * 0.14, hy - r * 0.16);
          ctx.moveTo(hx + r * 0.52, hy - r * 0.22);
          ctx.lineTo(hx + r * 0.14, hy - r * 0.16);
          ctx.stroke();

          // Signature Grin / Cat nose
          if (c.grin) {
            ctx.fillStyle = '#ffffff';
            ctx.strokeStyle = '#1e293b';
            ctx.lineWidth = Math.max(0.8, 1.1 * s);
            ctx.beginPath();
            ctx.arc(hx, hy + r * 0.42, r * 0.28, 0.1, Math.PI - 0.1);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
          } else if (c.isCat) {
            ctx.fillStyle = '#f43f5e';
            ctx.beginPath();
            ctx.arc(hx, hy + r * 0.32, r * 0.12, 0, Math.PI * 2);
            ctx.fill();
          }

          // Glasses styling per character
          if (c.glasses && c.glasses !== 'none') {
            ctx.strokeStyle = c.glasses === 'red' ? '#dc2626' : (c.glasses === 'halfrim' ? '#94a3b8' : '#111827');
            ctx.lineWidth = Math.max(1.0, (c.glasses === 'thick' ? 2.1 : 1.4) * s);
            ctx.strokeRect(hx - r * 0.60, hy - r * 0.12, r * 0.48, r * 0.36);
            ctx.strokeRect(hx + r * 0.12, hy - r * 0.12, r * 0.48, r * 0.36);
            ctx.beginPath();
            ctx.moveTo(hx - r * 0.12, hy + r * 0.04);
            ctx.lineTo(hx + r * 0.12, hy + r * 0.04);
            ctx.stroke();
          }
        }
      }

      // Cap / Helmet / Cat Ears on top!
      if (c.isCat) {
        ctx.fillStyle = '#f59e0b';
        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = Math.max(1.1, 1.8 * s);
        ctx.beginPath();
        ctx.moveTo(hx - r * 0.78, hy - r * 0.45);
        ctx.lineTo(hx - r * 0.92, hy - r * 1.25);
        ctx.lineTo(hx - r * 0.22, hy - r * 0.85);
        ctx.closePath();
        ctx.fill(); ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(hx + r * 0.78, hy - r * 0.45);
        ctx.lineTo(hx + r * 0.92, hy - r * 1.25);
        ctx.lineTo(hx + r * 0.22, hy - r * 0.85);
        ctx.closePath();
        ctx.fill(); ctx.stroke();
      }

      if (!c.isMecha) {
        const capCol = isCatcher ? '#1e293b' : team.cap;
        ctx.fillStyle = capCol;
        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = Math.max(1.1, 1.8 * s);
        ctx.beginPath();
        ctx.arc(hx, hy - r * 0.16, r * 1.03, Math.PI * 1.06, Math.PI * 1.94);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Cap visor (supports backward cap style)
        ctx.fillStyle = team.secondary;
        ctx.beginPath();
        if (c.hairStyle === 'cap_back' && !isBatter) {
          ctx.ellipse(hx + r * 0.65, hy - r * 0.36, r * 0.55, r * 0.22, -0.2, 0, Math.PI * 2);
        } else {
          ctx.ellipse(hx, hy - r * 0.34, r * 0.86, r * 0.26, 0, 0, Math.PI * 2);
        }
        ctx.fill();
        ctx.stroke();

        // Team initial on cap!
        if (s > 0.52) {
          ctx.fillStyle = '#ffffff';
          ctx.font = `900 ${Math.round(8.5 * s)}px "Segoe UI", sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(team.code, hx, hy - r * 0.68);
        }
      }

      // Catcher mask grill
      if (isCatcher) {
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = Math.max(1.0, 1.5 * s);
        ctx.strokeRect(hx - r * 0.45, hy - r * 0.15, r * 0.9, r * 0.72);
      }
    }

    _drawUmpireOrCoach(ctx, x, y, s, type) {
      ctx.save();
      ctx.translate(x, y);
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.beginPath();
      ctx.ellipse(0, 0, 12 * s, 5 * s, 0, 0, Math.PI * 2);
      ctx.fill();

      // Classic black-suited umpire / 1B-3B base coach (exact 1983 FC Baseball touch!)
      ctx.fillStyle = '#18181b';
      ctx.strokeStyle = '#09090b';
      ctx.lineWidth = Math.max(1.0, 1.6 * s);
      ctx.beginPath();
      ctx.ellipse(0, -16 * s, 10 * s, 11 * s, 0, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();

      ctx.fillStyle = '#f2c4a2';
      ctx.beginPath();
      ctx.arc(0, -32 * s, 10.5 * s, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();

      ctx.fillStyle = '#18181b';
      ctx.beginPath();
      ctx.arc(0, -34 * s, 10.8 * s, Math.PI, Math.PI * 2);
      ctx.fill();
      if (type === 'umpire') {
        ctx.strokeStyle = '#94a3b8';
        ctx.strokeRect(-5 * s, -34 * s, 10 * s, 7 * s);
      }
      ctx.restore();
    }

    // =========================================================================
    // Strike Zone Guide, 3D Baseball & Particles
    // =========================================================================
    _drawStrikeZoneGuide(ctx, sim) {
      const pL = this.projectInfield(-1.25, 0.9, 0.3);
      const pR = this.projectInfield(1.25, 0.9, 0.3);
      const pTop = this.projectInfield(0, 1.7, 0.3);
      const pBot = this.projectInfield(0, 0.4, 0.3);
      ctx.save();
      ctx.strokeStyle = sim.isPractice ? 'rgba(253, 224, 71, 0.56)' : 'rgba(255, 255, 255, 0.28)';
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = sim.isPractice ? 2.0 : 1.5;
      ctx.strokeRect(pL.x, pTop.y, pR.x - pL.x, pBot.y - pTop.y);
      if (sim.isPractice) {
        // Subtle sweet-spot center crosshair so beginners learn to align bat & zone!
        const cx = (pL.x + pR.x) / 2;
        const cy = (pTop.y + pBot.y) / 2;
        ctx.setLineDash([]);
        ctx.strokeStyle = 'rgba(253, 224, 71, 0.35)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(cx - 8, cy); ctx.lineTo(cx + 8, cy);
        ctx.moveTo(cx, cy - 8); ctx.lineTo(cx, cy + 8);
        ctx.stroke();
      }
      ctx.restore();
    }

    _drawBall(ctx, sim) {
      const b = sim.ball;
      const p = this.project(sim, b.x, b.y, b.z);
      const isOut = sim.cameraBlend > 0.5;
      let baseR = isOut ? 5.0 : Math.max(4.5, 7.6 * p.scale);

      // Magic ball visual effects!
      let alpha = 1.0;
      if (b.superType === 'vanish' && b.z > 4.2 && b.z < 13.5) {
        alpha = 0.14;
      } else if (b.superType === 'giant_curve') {
        baseR *= 1.65;
      }

      ctx.save();
      // Dynamic ground shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
      const shR = Math.max(2.5, baseR * Math.max(0.45, 1 - b.y * 0.04));
      ctx.beginPath();
      ctx.ellipse(p.x, p.groundY, shR * 1.15, shR * 0.55, 0, 0, Math.PI * 2);
      ctx.fill();

      // Smooth Motion Trail
      if (b.trail && b.trail.length > 1) {
        for (let i = 0; i < b.trail.length; i++) {
          const tp = this.project(sim, b.trail[i].x, b.trail[i].y, b.trail[i].z);
          const frac = (i + 1) / b.trail.length;
          ctx.fillStyle = b.superType ? b.superColor : '#ffffff';
          ctx.globalAlpha = frac * 0.42 * alpha;
          ctx.beginPath();
          ctx.arc(tp.x, tp.y, baseR * frac * 0.9, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Split pitch ghostly decoys
      if (b.superType === 'split' && b.z < 9.5) {
        ctx.globalAlpha = 0.52;
        for (const off of [-22, 22]) {
          ctx.fillStyle = '#c4b5fd';
          ctx.beginPath();
          ctx.arc(p.x + off, p.y - 4, baseR * 0.95, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      ctx.globalAlpha = alpha;
      // Glow halo for super pitches or HR
      if (b.superType || b.isHomeRun) {
        ctx.shadowColor = b.superType ? b.superColor : '#fde047';
        ctx.shadowBlur = 14;
      }

      // Glossy 3D baseball
      const g = ctx.createRadialGradient(p.x - baseR * 0.3, p.y - baseR * 0.3, 1, p.x, p.y, baseR);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.75, '#f1f5f9');
      g.addColorStop(1, '#94a3b8');
      ctx.fillStyle = g;
      ctx.strokeStyle = b.superType ? b.superColor : '#334155';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(p.x, p.y, baseR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Red stitch curve
      if (baseR >= 5) {
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(p.x - baseR * 0.45, p.y, baseR * 0.65, -0.7, 0.7);
        ctx.stroke();
      }
      ctx.restore();
    }

    _drawParticles(ctx, sim) {
      if (!sim.particles.length) return;
      ctx.save();
      for (const pt of sim.particles) {
        const p = this.project(sim, pt.x, pt.y, pt.z);
        ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, pt.size * Math.max(0.5, p.scale), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // =========================================================================
    // 1983 FC Faithful HUD Layout (Smooth Power Pros Rendering)
    // =========================================================================
    _drawFCHud(ctx, sim, isOutfield) {
      ctx.save();

      // 1. BOTTOM-LEFT UPPER BOX: Half-Inning + Score (exact 1983 FC placement!)
      if (!isOutfield) {
        const bx = 18, by = 438, bw = 152, bh = 86;
        ctx.fillStyle = 'rgba(10, 15, 30, 0.88)';
        this._roundRect(ctx, bx, by, bw, bh, 10);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.28)';
        ctx.lineWidth = 2;
        ctx.stroke();

        // Half-inning label (honors Japanese FC style + Chinese clarity)
        const halfJp = sim.half === 0 ? 'オモテ' : 'ウラ';
        const halfZh = sim.half === 0 ? '上' : '下';
        ctx.fillStyle = '#fde047';
        ctx.font = '900 16px "Microsoft JhengHei", "Segoe UI", sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(`${sim.inning}回${halfJp}`, bx + 12, by + 10);
        ctx.fillStyle = '#94a3b8';
        ctx.font = 'bold 12px "Microsoft JhengHei", sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText(`${sim.inning}局${halfZh}`, bx + bw - 10, by + 13);

        // Team scores
        const drawScoreRow = (rowY, team, score, isBatting) => {
          ctx.fillStyle = team.primary;
          this._roundRect(ctx, bx + 12, rowY, 24, 20, 4);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.font = '900 13px "Consolas", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(team.code, bx + 24, rowY + 10.5);

          ctx.fillStyle = isBatting ? '#fde047' : '#e2e8f0';
          ctx.font = 'bold 13px "Microsoft JhengHei", sans-serif';
          ctx.textAlign = 'left';
          ctx.fillText(team.shortName, bx + 42, rowY + 10.5);

          ctx.font = '900 18px "Consolas", monospace';
          ctx.textAlign = 'right';
          ctx.fillText(String(score), bx + bw - 12, rowY + 10.5);
        };
        drawScoreRow(by + 36, sim.awayTeam, sim.runs[0], sim.half === 0);
        drawScoreRow(by + 60, sim.homeTeam, sim.runs[1], sim.half === 1);
      }

      // 2. BOTTOM-LEFT LOWER BOX: S / B / O Baseball Lights (EXACT 1983 FC order & spot!)
      {
        const sx = 18, sy = 532, sw = 152, sh = 90;
        ctx.fillStyle = 'rgba(10, 15, 30, 0.88)';
        this._roundRect(ctx, sx, sy, sw, sh, 10);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.28)';
        ctx.lineWidth = 2;
        ctx.stroke();

        const rows = [
          { label: 'S', count: sim.strikes, max: 2, color: '#fde047', glow: 'rgba(253,224,71,0.7)' },
          { label: 'B', count: sim.balls,   max: 3, color: '#38bdf8', glow: 'rgba(56,189,248,0.7)' },
          { label: 'O', count: sim.outs,    max: 2, color: '#ef4444', glow: 'rgba(239,68,68,0.7)' }
        ];
        rows.forEach((row, idx) => {
          const ry = sy + 20 + idx * 25;
          ctx.fillStyle = '#ffffff';
          ctx.font = '900 17px "Consolas", monospace';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(row.label, sx + 14, ry);

          for (let j = 0; j < row.max; j++) {
            const cx = sx + 48 + j * 28;
            const lit = j < row.count;
            ctx.save();
            if (lit) {
              ctx.shadowColor = row.glow;
              ctx.shadowBlur = 10;
              ctx.fillStyle = row.color;
            } else {
              ctx.fillStyle = 'rgba(148,163,184,0.22)';
            }
            ctx.beginPath();
            ctx.arc(cx, ry, 8.5, 0, Math.PI * 2);
            ctx.fill();
            if (lit) {
              // Subtle baseball seam inside lit icon
              ctx.strokeStyle = 'rgba(255,255,255,0.75)';
              ctx.lineWidth = 1.2;
              ctx.beginPath();
              ctx.arc(cx - 3, ry, 5, -0.7, 0.7);
              ctx.stroke();
            }
            ctx.restore();
          }
        });
      }

      // 3. MID-FIELD PITCH SPEED BADGE (exact 1983 FC "134Km/h" popup!)
      if (!isOutfield && sim.pitchSpeedTimer > 0 && sim.pitchSpeedText) {
        const bw = 136, bh = 34;
        const bx = 480 - bw / 2, by = 328;
        ctx.fillStyle = 'rgba(10, 15, 30, 0.88)';
        this._roundRect(ctx, bx, by, bw, bh, 8);
        ctx.fill();
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.font = '900 20px "Consolas", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(sim.pitchSpeedText, 480, by + bh / 2 + 1);
      }

      // 4. BOTTOM-RIGHT UMPIRE CALLOUT BOX (exact 1983 FC "SAFE" / "OUT" box!)
      if (sim.umpireCallTimer > 0 && sim.umpireCall) {
        const uw = 186, uh = 52;
        const ux = LOGICAL_W - uw - 18, uy = LOGICAL_H - uh - 18;
        ctx.fillStyle = 'rgba(10, 15, 30, 0.92)';
        this._roundRect(ctx, ux, uy, uw, uh, 10);
        ctx.fill();
        ctx.strokeStyle = sim.umpireCallColor || '#fde047';
        ctx.lineWidth = 2.5;
        ctx.stroke();

        ctx.fillStyle = sim.umpireCallColor || '#ffffff';
        ctx.font = '900 22px "Segoe UI", "Microsoft JhengHei", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(sim.umpireCall, ux + uw / 2, uy + uh / 2 + 1);
      }

      // 5. COMPACT TOP-LEFT / TOP-RIGHT MATCHUP CARDS (Colleague portraits + Magic Gauge!)
      this._drawMatchupCornerCards(ctx, sim, isOutfield);

      // 6. Base-Running / Fielding Quick Context Hint (or Batting Practice Live Stats & Timing Coach!)
      if (sim.isPractice) {
        const ps = sim.practiceStats || { pitches: 0, swings: 0, hits: 0, hrs: 0, streak: 0 };
        const avg = ps.swings > 0 ? (ps.hits / ps.swings).toFixed(3).replace(/^0/, '') : '.000';
        const spdLbl = sim.practiceSpeed === 'slow' ? '🐢慢速' : (sim.practiceSpeed === 'magic' ? '⚡魔球' : '⚾實戰');
        const statsTxt = `🎯 打擊練習 (${spdLbl})｜球數 ${ps.pitches} ｜ 安打 ${ps.hits} ｜ 全壘打 ${ps.hrs} ｜ 打擊率 ${avg} ｜ 連安 ${ps.streak}`;
        ctx.fillStyle = 'rgba(10, 15, 30, 0.86)';
        this._roundRect(ctx, 480 - 275, 10, 550, 28, 14);
        ctx.fill();
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.fillStyle = '#e0f2fe';
        ctx.font = '900 12.5px "Microsoft JhengHei", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(statsTxt, 480, 24.5);

        // Live Timing Coach Feedback Pill (Early / Late / Perfect / Position!)
        if (sim.practiceFeedback && sim.practiceFeedback.timer > 0 && sim.practiceFeedback.text) {
          const fb = sim.practiceFeedback;
          const fy = isOutfield ? 174 : 368;
          ctx.fillStyle = 'rgba(10, 15, 30, 0.92)';
          this._roundRect(ctx, 480 - 210, fy, 420, 34, 17);
          ctx.fill();
          ctx.strokeStyle = fb.color;
          ctx.lineWidth = 2.2;
          ctx.stroke();
          ctx.fillStyle = fb.color;
          ctx.font = '900 15px "Microsoft JhengHei", sans-serif';
          ctx.fillText(fb.text, 480, fy + 17.5);
        }
      } else {
        const bHuman = sim.isHumanSide(sim.getBattingSide());
        const fHuman = sim.isHumanSide(sim.getFieldingSide());
        let hint = '';
        if (!isOutfield && sim.phase === 'PITCH_READY') {
          const clk = Math.ceil(sim.pitchClock || 0);
          if (sim.pitcherReactLock > 0 && fHuman) {
            hint = `⚠️ 打者宣告必殺強振！請重新配球（${sim.pitcherReactLock.toFixed(1)}s 後可投球）`;
          } else if (fHuman && !bHuman) {
            const poHint = sim.runners.length > 0 ? ' ｜ K 牽制' : '';
            hint = sim.magicMode && sim.magicGauge[sim.getFieldingSide()] >= 100
              ? `⏱ ${clk}s｜方向選球種＋空白/J${poHint} ｜ 🔥按 Shift/L 放魔球！`
              : `⏱ ${clk}s｜←→移位 ｜ ↑慢 ↓速 ←→曲＋空白/J${poHint}`;
          } else if (bHuman && !fHuman) {
            if (sim.batter.powerBurst) {
              hint = '🔥 必殺強振發動中（僅限一次揮擊，揮空／界外皆消耗）！';
            } else if (sim.magicMode && sim.magicGauge[sim.getBattingSide()] >= 100) {
              hint = (sim.pitchClock >= 1.5 && sim.pitcher.windupTimer <= 0)
                ? `⏱ 投球預備 ${clk}s｜🔥 氣滿！投前按 Shift/L 開必殺強振（最後 1.5s 鎖定）`
                : `⏱ ${clk}s｜強振宣告已鎖定，準備打擊！`;
            } else {
              hint = sim.runners.length > 0
                ? '打擊：方向移位 ＋ 空白/J 揮棒 ｜ K/X 短打 ｜ R 盜壘'
                : '打擊：方向移位 ＋ 空白/J 揮棒 ｜ K/X 觸擊短打';
            }
          } else {
            hint = sim.batter.powerBurst
              ? `⏱ ${clk}s｜🔥 打者已開必殺強振（限定一擊）！投手請謹慎配球！`
              : `⏱ ${clk}s｜跨網對戰：強振限投前且剩餘≥1.5s發動｜←→移位＋空白/J 投打`;
          }
        } else if (sim.phase === 'BALL_IN_PLAY') {
          if (fHuman && !bHuman) hint = '守備：方向鍵微調接球 ｜ 接球後 方向(→1B ↑2B ←3B ↓本壘)＋空白/J 傳球！';
          else if (bHuman && !fHuman) hint = '跑壘：空白/J 推進一壘 ｜ ↓ / K / X / Shift 立刻折返回壘！';
        }
        if (hint) {
          const hy = isOutfield ? (LOGICAL_H - 34) : 10;
          const hw = isOutfield ? 500 : 480;
          ctx.fillStyle = 'rgba(10, 15, 30, 0.78)';
          this._roundRect(ctx, 480 - hw / 2, hy, hw, 26, 13);
          ctx.fill();
          ctx.fillStyle = '#fde047';
          ctx.font = 'bold 12px "Microsoft JhengHei", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(hint, 480, hy + 13.5);
        }
      }

      ctx.restore();
    }

    _drawMatchupCornerCards(ctx, sim, isOutfield) {
      if (isOutfield) return; // Keep outfield panorama super clean like the video!
      const bChar = D.getChar(sim.batter.charId);
      const pChar = D.getChar(sim.pitcher.charId);
      const bSide = sim.getBattingSide();
      const fSide = sim.getFieldingSide();
      const bTeam = bSide === 1 ? sim.homeTeam : sim.awayTeam;
      const fTeam = fSide === 1 ? sim.homeTeam : sim.awayTeam;

      const drawCard = (x, y, roleTag, ch, team, gauge, stamina, sideKey) => {
        const w = 216, h = 60;
        ctx.fillStyle = 'rgba(10, 15, 30, 0.84)';
        this._roundRect(ctx, x, y, w, h, 10);
        ctx.fill();
        ctx.strokeStyle = team.primary;
        ctx.lineWidth = 2;
        ctx.stroke();

        // Circular colleague/uploaded portrait
        const pr = 22;
        const px = x + 30, py = y + 30;
        ctx.save();
        ctx.beginPath();
        ctx.arc(px, py, pr, 0, Math.PI * 2);
        ctx.clip();
        const img = (this.usePhotoHeads ? this.customAvatars[sideKey] : null) || this.portraits[ch.id];
        if (img) {
          ctx.drawImage(img, px - pr, py - pr, pr * 2, pr * 2);
        } else {
          ctx.fillStyle = '#1e293b';
          ctx.fillRect(px - pr, py - pr, pr * 2, pr * 2);
          this._drawChibiHead(ctx, px, py + 4, pr * 0.72, 0.9, ch, team, false, 'away', false);
        }
        ctx.restore();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(px, py, pr, 0, Math.PI * 2);
        ctx.stroke();

        // Name & role
        ctx.fillStyle = '#fde047';
        ctx.font = 'bold 11px "Microsoft JhengHei", sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(`${roleTag}・${ch.title}`, x + 60, y + 7);

        ctx.fillStyle = '#ffffff';
        ctx.font = '900 15px "Microsoft JhengHei", sans-serif';
        ctx.fillText(ch.name, x + 60, y + 21);

        // Magic gauge or Stamina bar
        const barX = x + 60, barY = y + 43, barW = 144, barH = 8;
        ctx.fillStyle = 'rgba(255,255,255,0.14)';
        this._roundRect(ctx, barX, barY, barW, barH, 4);
        ctx.fill();
        if (sim.magicMode) {
          const pct = Math.min(1, gauge / 100);
          ctx.fillStyle = pct >= 1 ? '#fde047' : ch.chibi.accent;
          this._roundRect(ctx, barX, barY, barW * pct, barH, 4);
          ctx.fill();
        } else if (stamina !== null) {
          ctx.fillStyle = stamina > 40 ? '#22c55e' : '#ef4444';
          this._roundRect(ctx, barX, barY, barW * (stamina / 100), barH, 4);
          ctx.fill();
        }
      };

      const pDel = D.getDelivery(pChar);
      drawCard(14, 14, `打者 ${sim.batterIdx[bSide] + 1}棒`, bChar, bTeam, sim.magicGauge[bSide], null, bSide === 1 ? 'home' : 'away');
      drawCard(LOGICAL_W - 230, 14, `投手・${pDel.icon}${pDel.short}`, pChar, fTeam, sim.magicGauge[fSide], sim.pitcherStamina[fSide], fSide === 1 ? 'home' : 'away');
    }

    _drawCutin(ctx, cutin) {
      const ch = D.getChar(cutin.charId);
      const slide = Math.min(1, (2.1 - cutin.timer) * 6);
      const y = 86;
      const h = 88;
      const offsetX = (1 - slide) * -300;

      ctx.save();
      ctx.translate(offsetX, 0);

      // Dramatic angled slash banner
      const grad = ctx.createLinearGradient(0, y, LOGICAL_W, y);
      grad.addColorStop(0, 'rgba(15, 23, 42, 0.96)');
      grad.addColorStop(0.5, cutin.color);
      grad.addColorStop(1, 'rgba(15, 23, 42, 0.92)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, y, LOGICAL_W, h);

      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, y); ctx.lineTo(LOGICAL_W, y);
      ctx.moveTo(0, y + h); ctx.lineTo(LOGICAL_W, y + h);
      ctx.stroke();

      // Portrait frame
      const img = this.portraits[ch.id];
      if (img) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(82, y + h / 2, 38, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(img, 44, y + h / 2 - 38, 76, 76);
        ctx.restore();
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(82, y + h / 2, 38, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.fillStyle = '#fde047';
      ctx.font = '900 22px "Microsoft JhengHei", sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(`${ch.name}｜${cutin.subtitle}`, 138, y + 14);

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 18px "Microsoft JhengHei", sans-serif';
      ctx.fillText(`「${cutin.quote}」`, 138, y + 48);

      // Signature giant red stamp!
      if (cutin.stampText) {
        ctx.save();
        ctx.translate(LOGICAL_W - 150, y + h / 2);
        ctx.rotate(-0.18);
        ctx.fillStyle = 'rgba(225, 29, 72, 0.92)';
        this._roundRect(ctx, -105, -26, 210, 52, 8);
        ctx.fill();
        ctx.strokeStyle = '#ffe4e6';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.font = '900 22px "Microsoft JhengHei", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(cutin.stampText, 0, 1);
        ctx.restore();
      }

      ctx.restore();
    }

    _roundRect(ctx, x, y, w, h, r) {
      r = Math.min(r, w / 2, h / 2);
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    }
  }

  global.BaseballRenderer = BaseballRenderer;
})(window);
