/* ============================================================================
 * 《熱血社畜棒球》60Hz 棒球物理與完整規則模擬引擎 (js/sim.js)
 * 忠實還原 1983 FC《棒球》投打／自動追球＋手動傳球／跑壘／雙視角切換節奏
 * 並整合《熱血社畜躲避球》10 位角色屬性與可切換魔球必殺系統
 * ========================================================================== */
(function (global) {
  'use strict';

  const D = global.BASEBALL_DATA;
  const BASES = D.BASES;
  const POS_KEYS = ['P', 'C', '1B', '2B', 'SS', '3B', 'LF', 'CF', 'RF'];
  const GRAVITY = 21.0;

  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  function dist2D(ax, az, bx, bz) {
    return Math.hypot(ax - bx, az - bz);
  }

  function pickQuote(arr, fallback) {
    if (!arr || !arr.length) return fallback || '';
    return arr[Math.floor(Math.random() * arr.length)];
  }

  class BaseballSimulation {
    constructor() {
      this.reset({
        homeTeam: 'C',
        awayTeam: 'D',
        totalInnings: 3,
        magicMode: true,
        gameMode: '1p' // '1p' | '2p_local' | 'online_host'
      });
    }

    reset(opts) {
      opts = opts || {};
      this.homeCode = opts.homeTeam || 'C';
      this.awayCode = opts.awayTeam || 'D';
      this.homeTeam = D.getTeam(this.homeCode);
      this.awayTeam = D.getTeam(this.awayCode);
      this.totalInnings = opts.totalInnings || 3;
      this.magicMode = opts.magicMode !== false;
      this.gameMode = opts.gameMode || '1p'; // '1p' | 'online_host' | 'practice'
      this.isPractice = (this.gameMode === 'practice');
      this.practiceSpeed = opts.practiceSpeed || 'normal'; // 'slow' | 'normal' | 'magic'
      this.practiceStats = { pitches: 0, swings: 0, hits: 0, hrs: 0, streak: 0, bestStreak: 0 };
      this.practiceFeedback = { text: '', color: '#fde047', timer: 0 };
      this.autoFieldAssist = opts.autoFieldAssist !== false;

      // Scoreboard: innings[side][inningIdx], side 0 = Away (top/オモテ), side 1 = Home (bottom/ウラ)
      this.inning = 1;
      this.half = this.isPractice ? 1 : 0; // In practice mode, player (Home) ALWAYS bats!
      this.scores = [[0], [0]];
      this.runs = [0, 0];
      this.hits = [0, 0];
      this.errors = [0, 0];

      // Lineups & pitchers:
      // Home (side 1, 1P) ALWAYS fields our 10 original workplace baseball heroes!
      // Away (side 0, CPU/Rival) ALWAYS fields that team's dedicated rival roster!
      const myStarter = opts.homePitcherId || 'bossk';
      const myCloser = opts.homeCloserId || (myStarter === 'catboss' ? 'blaze' : 'catboss');
      const baseHome = this.homeTeam.defaultLineup.slice();
      if (!baseHome.includes(myStarter)) {
        baseHome[5] = myStarter;
      }
      this.lineups = [
        this.awayTeam.rivalLineup.slice(),
        baseHome
      ];
      this.batterIdx = [0, 0];
      this.pitcherIds = [this.awayTeam.rivalPitcherId, myStarter];
      this.closerIds = [this.awayTeam.rivalCloserId, myCloser];
      this.pitcherStamina = [100, 100];
      this.magicGauge = [50, 50]; // 0..100, charges per pitch/at-bat

      // Count & Outs
      this.strikes = 0;
      this.balls = 0;
      this.outs = 0;

      // Phase & Camera
      this.phase = this.isPractice ? 'PITCH_READY' : 'INTRO'; // INTRO | PITCH_READY | PITCH_FLIGHT | BALL_IN_PLAY | HOMERUN_TROT | INNING_CHANGE | GAME_OVER
      this.phaseTimer = this.isPractice ? 0 : 1.85;
      this.camera = this.isPractice ? 'infield' : 'outfield'; // 'infield' | 'outfield'
      this.cameraBlend = this.isPractice ? 0.0 : 1.0; // 0 = infield, 1 = outfield
      this.hitstop = 0;
      this.shake = 0;
      this.tick = 0;

      // Banner / Callout (mirrors 1983 FC bottom-right box + center speed + Cut-in)
      this.umpireCall = 'PLAYBALL';
      this.umpireCallTimer = 1.8;
      this.umpireCallColor = '#fde047';
      this.pitchSpeedText = '';
      this.pitchSpeedTimer = 0;
      this.cutin = null; // { charId, title, quote, color, stampText, timer }
      this.floats = []; // { x, z, y, text, color, timer }
      this.particles = [];
      this.events = []; // outgoing events for audio/net

      // Actors
      this.batter = {
        charId: this.lineups[0][0],
        x: -1.65,
        z: 0.25,
        side: 1, // -1 left-handed (stands right box), +1 right-handed (stands left box)
        swingTimer: 0,
        swingType: 'normal', // 'normal' | 'bunt'
        swingChecked: false,
        batAngle: 2.15,
        powerBurst: false,
        burstUsedOnSwing: false
      };
      this.pitcher = {
        charId: this.pitcherIds[1],
        x: 0,
        z: 18.4,
        windupTimer: 0,
        followTimer: 0,
        stealAlert: false
      };

      // Runners: base 1, 2, 3 (index 0 unused for batter until hit; we store active runners array!)
      // Each runner: { id, charId, fromBase, targetBase, progress (0..1), x, z, speed, isSafe, out, mustTag, retreating, stealing }
      this.runners = [];
      this.stealQueued = false;

      // 9 Fielders
      this.fielders = [];
      this._setupFielders();

      // Ball
      this.ball = {
        x: 0, y: 1.5, z: 18.4,
        vx: 0, vy: 0, vz: 0,
        active: false,
        kind: 'idle', // 'idle' | 'pitch' | 'batted' | 'throw' | 'held'
        pitchType: 'fast',
        superType: null,
        superColor: '#ffffff',
        curveAcc: 0,
        flightTime: 0,
        hasBounced: false,
        bounces: 0,
        isFair: true,
        isFoul: false,
        isHomeRun: false,
        holderIdx: -1,
        throwTargetBase: -1,
        throwFromIdx: -1,
        trail: [],
        lastCrossedPlate: false,
        passedPlateStrike: false,
        isBunt: false
      };

      // AI timers
      this.aiPitchDelay = 0.95;
      this.aiSwingPlan = null;
      this.pitcherReactLock = 0;
      this.aiBurstDelay = -1;
      this.aiThrowDelay = 0;
      this.playSettleTimer = 0;
      this.playResolved = false;

      // Current inputs per side (0 = away, 1 = home)
      this.inputs = [this._emptyInput(), this._emptyInput()];
      this.prevInputs = [this._emptyInput(), this._emptyInput()];

      this._syncBatterAndPitcher();
      if (this.isPractice) {
        this._enterPitchReady();
      } else {
        this._emit('playball');
      }
    }

    setPracticeSpeed(mode) {
      this.practiceSpeed = mode || 'normal';
      this.magicMode = (this.practiceSpeed === 'magic');
      const labels = { slow: '🐢 慢速好打模式', normal: '⚾ 正常實戰球速', magic: '⚡ 魔球特訓模式' };
      this._setPracticeFeedback(labels[this.practiceSpeed] || '⚾ 正常實戰球速', '#38bdf8', 1.6);
    }

    _setPracticeFeedback(text, color, dur) {
      this.practiceFeedback = { text: text || '', color: color || '#fde047', timer: dur || 1.75 };
    }

    _emptyInput() {
      return { dx: 0, dz: 0, a: false, b: false, magic: false, steal: false };
    }

    setSideInput(side, inp) {
      if (!inp) return;
      this.inputs[side] = {
        dx: clamp(inp.dx || 0, -1, 1),
        dz: clamp(inp.dz || 0, -1, 1),
        a: !!inp.a,
        b: !!inp.b,
        magic: !!inp.magic,
        steal: !!inp.steal
      };
    }

    _justPressed(side, key) {
      return !!this.inputs[side][key] && !this.prevInputs[side][key];
    }

    isHumanSide(side) {
      if (this.gameMode === '1p' || this.isPractice) return side === 1; // Player is Home ('C'), CPU is Away ('D')
      return true; // online_host
    }

    getBattingSide() {
      return this.half; // 0 = Away (Top), 1 = Home (Bottom)
    }

    getFieldingSide() {
      return 1 - this.half;
    }

    getSideAura(side) {
      const team = side === 1 ? this.homeTeam : this.awayTeam;
      return (team && team.aura) || {
        chargeMul: 1, exitVelMul: 1, runSpeedMul: 1, fieldSpeedMul: 1,
        catchBonus: 0, curveMul: 1, staminaMul: 1, clutchMul: 1
      };
    }

    isClutchBoostActive() {
      const bAura = this.getSideAura(this.getBattingSide());
      if (bAura.clutchMul <= 1.01) return false;
      const hasRisp = this.runners.some(r => !r.out && (r.fromBase === 2 || r.fromBase === 3));
      return hasRisp || this.outs === 2;
    }

    _emit(type, payload) {
      this.events.push({ type, ...(payload || {}) });
    }

    _proposeEpic(kind, payload) {
      if (this.isPractice) return; // Zero CG interruptions in Batting Practice!
      const def = D.EPIC_SCENES && D.EPIC_SCENES[kind];
      if (!def || this.playEpicEmitted) return;
      if (!this.playEpicCandidate || def.priority > this.playEpicCandidate.priority) {
        this.playEpicCandidate = {
          kind,
          priority: def.priority,
          badge: payload.badge || def.badge,
          stampText: payload.stampText || def.stamp,
          ...payload
        };
      }
    }

    _flushEpic() {
      if (this.isPractice) return false;
      if (this.playEpicEmitted || !this.playEpicCandidate) return false;
      const cand = this.playEpicCandidate;
      this.playEpicEmitted = true;
      this.playEpicCandidate = null;
      this.shake = Math.max(this.shake, 16);
      this._emit('epic_cinematic', cand);
      return true;
    }

    consumeEvents() {
      const out = this.events;
      this.events = [];
      return out;
    }

    _setUmpire(text, color, dur) {
      this.umpireCall = text;
      this.umpireCallColor = color || '#ffffff';
      this.umpireCallTimer = dur || 1.35;
    }

    _triggerCutin(charId, subtitle, quote, color, stampText) {
      if (this.isPractice) return; // Keep Batting Practice super clean!
      this.cutin = {
        charId,
        subtitle,
        quote,
        color: color || '#ef4444',
        stampText: stampText || null,
        timer: 2.1
      };
    }

    _spawnParticles(x, y, z, color, count, speed) {
      for (let i = 0; i < count; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = (0.4 + Math.random() * 0.9) * (speed || 8);
        this.particles.push({
          x, y, z,
          vx: Math.cos(ang) * spd,
          vy: 2 + Math.random() * (speed || 8) * 0.8,
          vz: Math.sin(ang) * spd,
          color,
          size: 3 + Math.random() * 4,
          life: 0.35 + Math.random() * 0.45,
          maxLife: 0.8
        });
      }
    }

    _setupFielders() {
      const fSide = this.getFieldingSide();
      const lineup = this.lineups[fSide];
      const pitcherId = this.pitcherIds[fSide];
      // Assign 9 positions: P gets pitcherId, remaining 8 positions pull from lineup excluding pitcherId
      const others = lineup.filter(id => id !== pitcherId);
      while (others.length < 8) others.push(D.CHARACTERS[others.length % D.CHARACTERS.length].id);
      const posAssign = { P: pitcherId };
      let oi = 0;
      for (const k of POS_KEYS) {
        if (k === 'P') continue;
        posAssign[k] = others[oi++];
      }
      const fAura = this.getSideAura(fSide);
      this.fielders = POS_KEYS.map((posKey, idx) => {
        const home = D.FIELD_POSITIONS[posKey];
        const ch = D.getChar(posAssign[posKey]);
        return {
          idx,
          pos: posKey,
          charId: ch.id,
          homeX: home.x,
          homeZ: home.z,
          x: home.x,
          z: home.z,
          facing: 0,
          speed: (9.2 + ch.stats.spd * 0.36) * fAura.fieldSpeedMul,
          catchSkill: ch.stats.cat,
          catchBonus: fAura.catchBonus || 0,
          hasBall: false,
          diveTimer: 0,
          throwAnim: 0,
          animT: Math.random() * 10
        };
      });
    }

    _resetFieldersToHome() {
      for (const f of this.fielders) {
        f.x = f.homeX;
        f.z = f.homeZ;
        f.hasBall = false;
        f.diveTimer = 0;
        f.throwAnim = 0;
      }
    }

    _syncBatterAndPitcher() {
      const bSide = this.getBattingSide();
      const fSide = this.getFieldingSide();
      const bCharId = this.lineups[bSide][this.batterIdx[bSide] % 9];
      const bChar = D.getChar(bCharId);
      this.batter.charId = bCharId;
      this.batter.side = bChar.bats === 'L' ? -1 : 1; // RHB stands on left box (-x), LHB stands on right box (+x)
      this.batter.x = this.batter.side === 1 ? -1.65 : 1.65;
      this.batter.z = 0.25;
      this.batter.swingTimer = 0;
      this.batter.swingProg = 0;
      this.batter.swingChecked = false;
      this.batter.swungThisPitch = false;
      this.batter.swingStartBallZ = null;
      this.batter.batAngle = this.batter.side === 1 ? -2.18 : -0.96;

      this.pitcher.charId = this.pitcherIds[fSide];
      this.pitcher.x = 0;
      this.pitcher.z = 18.4;
      this.pitcher.windupTimer = 0;
      this.pitcher.windupMax = 0.26;
      this.pitcher.followTimer = 0;

      // Sync pitcher fielder slot
      if (this.fielders[0]) {
        this.fielders[0].charId = this.pitcherIds[fSide];
      }
    }

    substitutePitcher(side, newCharId) {
      if (this.phase !== 'PITCH_READY') return false;
      if (side !== this.getFieldingSide()) return false;
      const targetId = newCharId || this.closerIds[side];
      if (this.pitcherIds[side] === targetId) return false;
      this.pitcherIds[side] = targetId;
      this.pitcherStamina[side] = 100;
      this.magicGauge[side] = Math.min(100, this.magicGauge[side] + 45);
      this._setupFielders();
      this._syncBatterAndPitcher();
      const ch = D.getChar(targetId);
      this._triggerCutin(ch.id, '登板救援！', ch.superPitch.quote, ch.superPitch.color);
      this._emit('ui');
      return true;
    }

    _enterPitchReady() {
      this.phase = 'PITCH_READY';
      this.camera = 'infield';
      this._resetFieldersToHome();
      this.ball.active = false;
      this.ball.kind = 'idle';
      this.ball.holderIdx = 0;
      this.ball.x = this.pitcher.x;
      this.ball.y = 1.6;
      this.ball.z = this.pitcher.z;
      this.ball.trail = [];
      this.ball.hasBounced = false;
      this.ball.bounces = 0;
      this.ball.isHomeRun = false;
      this.ball.isFoul = false;
      this.ball.superType = null;
      this.stealQueued = false;
      const bSide = this.getBattingSide();
      const fSide = this.getFieldingSide();
      this.pitchClock = 6.0;
      const batterCanBurst = this.magicMode && this.magicGauge[bSide] >= 100 && !this.batter.powerBurst;
      // In Batting Practice: steady brisk feeding cage tempo, always clean bases & zero outs!
      if (this.isPractice) {
        this.outs = 0;
        this.strikes = 0;
        this.balls = 0;
        this.runners = [];
        this.pitcherStamina[0] = 100;
        this.aiPitchDelay = 0.85;
      } else if (!this.isHumanSide(fSide) && this.isHumanSide(bSide) && batterCanBurst) {
        this.aiPitchDelay = 5.8;
      } else {
        this.aiPitchDelay = 1.05 + Math.random() * 0.55;
      }
      this.aiSwingPlan = null;
      this.pitcherReactLock = 0;
      // NPC batter decides ONCE at the start of the pre-pitch window (never ambushes mid-throw!)
      if (!this.isHumanSide(bSide) && batterCanBurst && (this.runners.length > 0 || Math.random() < 0.55)) {
        this.aiBurstDelay = 0.25;
      } else {
        this.aiBurstDelay = -1;
      }
      this.playResolved = false;
      this.playSettleTimer = 0;
      this.activeFielderIdx = -1;
      this.ballLanding = null;
      this.playEpicCandidate = null;
      this.playEpicEmitted = false;
      this.outsAtPlayStart = this.outs;
      this.outsThisPlay = 0;
      this.runsScoredThisPlay = 0;
      this.diveStopInfo = null;
      this.stealAlertActive = false;
      this.stealThrowActive = false;
      this.stealOnlyPlay = false;
      this.stealStrikeoutPending = false;
      this.pickoffAnim = null; // { targetBase, x, z, fromX, fromZ, progress, runner }

      // Snap safe runners cleanly onto their bases
      this.runners = this.runners.filter(r => !r.out && r.targetBase >= 1 && r.targetBase <= 3);
      for (const r of this.runners) {
        r.fromBase = r.targetBase;
        r.progress = 0;
        r.retreating = false;
        r.stealing = false;
        r.mustTag = false;
        const b = BASES[r.fromBase];
        r.x = b.x;
        r.z = b.z;
      }
      this._syncBatterAndPitcher();
      if (this.balls === 3 && this.strikes === 2 && this.outs === 2) {
        this._emit('full_count_tension');
      }
    }

    _nextBatter() {
      const bSide = this.getBattingSide();
      this.batterIdx[bSide] = (this.batterIdx[bSide] + 1) % 9;
      this.strikes = 0;
      this.balls = 0;
      this.pickoffsThisAtBat = 0;
      this.batter.powerBurst = false;
      this.batter.burstUsedOnSwing = false;
    }

    _addRun(side, count) {
      count = count || 1;
      const idx = this.inning - 1;
      while (this.scores[side].length <= idx) this.scores[side].push(0);
      this.scores[side][idx] += count;
      this.runs[side] += count;
    }

    _checkWalkOff() {
      // Bottom of final inning (or extra innings), home team takes the lead -> instant walk-off win!
      if (this.half === 1 && this.inning >= this.totalInnings && this.runs[1] > this.runs[0]) {
        this._finishGame();
        return true;
      }
      return false;
    }

    _setupTiebreakerRunners() {
      // WBSC International Tiebreaker: 0 outs, runners placed on 1B (prev batter) & 2B (2 batters back)!
      const bSide = this.getBattingSide();
      const lineup = this.lineups[bSide];
      const cur = this.batterIdx[bSide];
      const r1Id = lineup[(cur - 1 + 9) % 9];
      const r2Id = lineup[(cur - 2 + 9) % 9];
      const c1 = D.getChar(r1Id);
      const c2 = D.getChar(r2Id);
      this.runners = [
        {
          id: 'tb2_' + this.tick,
          charId: c2.id,
          fromBase: 2,
          targetBase: 2,
          progress: 0,
          x: BASES[2].x,
          z: BASES[2].z,
          speed: 9.6 + c2.stats.spd * 0.36,
          out: false,
          mustTag: false,
          retreating: false,
          stealing: false
        },
        {
          id: 'tb1_' + this.tick,
          charId: c1.id,
          fromBase: 1,
          targetBase: 1,
          progress: 0,
          x: BASES[1].x,
          z: BASES[1].z,
          speed: 9.6 + c1.stats.spd * 0.36,
          out: false,
          mustTag: false,
          retreating: false,
          stealing: false
        }
      ];
    }

    _advanceHalfInning(customCall) {
      const wasDP = this.outsThisPlay >= 2;
      this.outs = 0;
      this.strikes = 0;
      this.balls = 0;
      this.pickoffsThisAtBat = 0;
      this.runners = [];
      this.batter.powerBurst = false;
      this.batter.burstUsedOnSwing = false;

      // Check end of game after top of final/extra inning if Home already leads
      if (this.half === 0 && this.inning >= this.totalInnings && this.runs[1] > this.runs[0]) {
        this._finishGame();
        return;
      }
      // Check end of game after bottom of final/extra inning if not tied
      if (this.half === 1 && this.inning >= this.totalInnings && this.runs[0] !== this.runs[1]) {
        this._finishGame();
        return;
      }
      // Max extra innings cap: after 3 tiebreaker innings (e.g. Inning 6 in a 3-inning game), declare DRAW!
      if (this.half === 1 && this.inning >= this.totalInnings + 3 && this.runs[0] === this.runs[1]) {
        this._finishGame();
        return;
      }

      if (this.half === 0) {
        this.half = 1;
        while (this.scores[1].length < this.inning) this.scores[1].push(0);
      } else {
        this.half = 0;
        this.inning++;
        while (this.scores[0].length < this.inning) this.scores[0].push(0);
        while (this.scores[1].length < this.inning) this.scores[1].push(0);
      }

      this.isTiebreaker = this.inning > this.totalInnings;
      if (this.isTiebreaker) {
        this._setupTiebreakerRunners();
      }

      this._setupFielders();
      this._syncBatterAndPitcher();
      this.phase = 'INNING_CHANGE';
      this.phaseTimer = this.isTiebreaker ? 2.75 : 2.35;
      this.camera = 'outfield';
      if (this.isTiebreaker) {
        this._setUmpire('3 OUT! 進入突破僵局', '#f97316', 2.6);
      } else if (customCall) {
        this._setUmpire(customCall, '#38bdf8', 2.2);
      } else if (wasDP) {
        this._setUmpire('DOUBLE PLAY! 3 OUT 換邊', '#38bdf8', 2.25);
      } else {
        this._setUmpire('3 OUT! CHANGE!', '#38bdf8', 2.1);
      }
      this._emit('inning_change');
    }

    _finishGame() {
      this.phase = 'GAME_OVER';
      this.camera = 'outfield';
      this.phaseTimer = 999;
      if (this.runs[1] === this.runs[0]) {
        this._setUmpire('DRAW GAME!', '#38bdf8', 10);
        this._emit('inning_change');
      } else {
        const homeWon = this.runs[1] > this.runs[0];
        this._setUmpire('GAME SET!', '#fde047', 10);
        this._emit(homeWon ? 'victory' : 'defeat');
      }
    }

    _awardWalk() {
      const bSide = this.getBattingSide();
      const bChar = D.getChar(this.batter.charId);
      // Force-advance runners only if forced
      const has1 = this.runners.find(r => r.fromBase === 1);
      const has2 = this.runners.find(r => r.fromBase === 2);
      const has3 = this.runners.find(r => r.fromBase === 3);
      if (has1 && has2 && has3) {
        has3.out = true; // scored!
        this._addRun(bSide, 1);
        this._setUmpire('FORCE RUN!', '#22c55e', 1.6);
      }
      if (has1 && has2) { has2.fromBase = 3; has2.targetBase = 3; }
      if (has1) { has1.fromBase = 2; has1.targetBase = 2; }
      this.runners.push({
        id: 'r_' + this.tick,
        charId: bChar.id,
        fromBase: 1,
        targetBase: 1,
        progress: 0,
        x: BASES[1].x,
        z: BASES[1].z,
        speed: 9.5 + bChar.stats.spd * 0.35,
        out: false,
        mustTag: false,
        retreating: false,
        stealing: false
      });
      this._setUmpire('BALL FOUR!', '#38bdf8', 1.45);
      this._emit('umpire', { call: 'safe', reason: 'walk', forHome: bSide === 1 });
      this._nextBatter();
      if (this._checkWalkOff()) return;
      this.phase = 'PITCH_READY';
      this.phaseTimer = 0.7;
      this._enterPitchReady();
    }

    _recordStrikeout(isSwinging, wasSuper) {
      const wasTwoOutK = (this.outs === 2);
      const wasFullCount = (this.balls === 3);
      this.outs++;
      const fSide = this.getFieldingSide();
      const pChar = D.getChar(this.pitcher.charId);
      this.magicGauge[fSide] = Math.min(100, this.magicGauge[fSide] + 22);
      this._setUmpire(wasTwoOutK ? 'STRIKEOUT! 3 OUT!!' : 'STRIKE OUT!', '#ef4444', 1.8);
      this._emit('umpire', { call: 'strikeout', reason: 'strikeout', forHome: fSide === 1 });

      if (wasTwoOutK) {
        // Trigger Pitcher Strikeout CG whenever the 3rd out (after 2 outs) is a strikeout!
        const badgeTxt = wasFullCount
          ? '⚡ 滿球數・2出局 絕命三振下莊！！'
          : '⚡ 2出局・關鍵三振結束半局！！';
        const subTxt = isSwinging
          ? (wasFullCount ? '揮棒落空！頂住滿球數壓力的神級三振！' : '霸氣揮棒落空三振！直接抓下第 3 出局安全下莊！')
          : (wasFullCount ? '站著不動遭凍結！滿球數絕命三振！' : '精準凍結打者！第 3 出局三振漂亮下莊！');
        this.playEpicEmitted = false;
        this.playEpicCandidate = null;
        this._proposeEpic('clutch_k', {
          charId: pChar.id,
          teamCode: (fSide === 1 ? this.homeTeam : this.awayTeam).code,
          badge: badgeTxt,
          title: `${pChar.name}（${pChar.title}）`,
          subtitle: subTxt,
          quote: pickQuote(pChar.quotes.strikeout, '關鍵時刻霸氣三振，安全下莊！'),
          accent: pChar.chibi.accent || '#38bdf8',
          stampText: pChar.superPitch.stampText || '三振出局!!'
        });
        this._flushEpic();
      } else if (wasSuper && pChar.superPitch.stampText) {
        this._triggerCutin(pChar.id, pChar.superPitch.name, pickQuote(pChar.quotes.strikeout), pChar.superPitch.color, pChar.superPitch.stampText);
        this._emit('stamp');
      } else if (wasSuper || Math.random() < 0.35) {
        this._triggerCutin(pChar.id, '三振出局！', pickQuote(pChar.quotes.strikeout), pChar.chibi.accent);
      }
      this._nextBatter();
      if (this.outs >= 3) {
        this._advanceHalfInning();
        if (wasTwoOutK && this.phase === 'INNING_CHANGE') {
          this.phaseTimer = Math.max(this.phaseTimer, 3.8);
        }
      } else {
        this._enterPitchReady();
      }
    }

    step(dt) {
      dt = Math.min(dt, 0.05);
      this.tick++;

      // Smooth camera transition
      const targetBlend = this.camera === 'outfield' ? 1.0 : 0.0;
      this.cameraBlend += (targetBlend - this.cameraBlend) * Math.min(1, dt * 8.5);

      if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 28);
      if (this.umpireCallTimer > 0) this.umpireCallTimer = Math.max(0, this.umpireCallTimer - dt);
      if (this.pitchSpeedTimer > 0) this.pitchSpeedTimer = Math.max(0, this.pitchSpeedTimer - dt);
      if (this.practiceFeedback && this.practiceFeedback.timer > 0) {
        this.practiceFeedback.timer = Math.max(0, this.practiceFeedback.timer - dt);
      }
      if (this.cutin) {
        this.cutin.timer -= dt;
        if (this.cutin.timer <= 0) this.cutin = null;
      }

      this._updateParticles(dt);
      this._updateFloats(dt);

      if (this.hitstop > 0) {
        this.hitstop -= dt;
        this._copyPrevInputs();
        return;
      }

      if (this.phase === 'INTRO') {
        this.phaseTimer -= dt;
        if (this.phaseTimer <= 0) {
          this._enterPitchReady();
        }
      } else if (this.phase === 'INNING_CHANGE') {
        this.phaseTimer -= dt;
        if (this.phaseTimer <= 0) {
          this._enterPitchReady();
        }
      } else if (this.phase === 'HOMERUN_TROT') {
        this._stepHomeRunTrot(dt);
      } else if (this.phase === 'PITCH_READY') {
        this._stepPitchReady(dt);
      } else if (this.phase === 'PITCH_FLIGHT') {
        this._stepPitchFlight(dt);
      } else if (this.phase === 'BALL_IN_PLAY') {
        this._stepBallInPlay(dt);
      }

      this._copyPrevInputs();
    }

    _copyPrevInputs() {
      this.prevInputs[0] = { ...this.inputs[0] };
      this.prevInputs[1] = { ...this.inputs[1] };
    }

    _updateParticles(dt) {
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.vy -= 14 * dt;
        if (p.y < 0) { p.y = 0; p.vy *= -0.35; }
        p.life -= dt;
        if (p.life <= 0) this.particles.splice(i, 1);
      }
    }

    _updateFloats(dt) {
      for (let i = this.floats.length - 1; i >= 0; i--) {
        const f = this.floats[i];
        f.y += 4.5 * dt;
        f.timer -= dt;
        if (f.timer <= 0) this.floats.splice(i, 1);
      }
    }

    _canBatterDeclareBurst(bSide, isMagicClash) {
      // Unified strict pre-pitch lock for ALL batters (1P / Online P2P / NPC):
      // Normal case: PITCH_READY, pitcher not winding up, not picking off, and >= 1.5s left on pitchClock.
      // Clash exception: when pitcher initiates a Magic Pitch (same-frame or pre-release magic windup),
      // batter with 100% gauge may counter-activate so BOTH sides trigger a back-to-back Showdown CG!
      if (this.phase !== 'PITCH_READY' || this.pickoffAnim) return false;
      if (!this.magicMode || this.magicGauge[bSide] < 100 || this.batter.powerBurst) return false;
      if (isMagicClash) return true;
      if (this.pitcher.windupTimer > 0) return false;
      if (this.pitchClock < 1.5) return false;
      return true;
    }

    _activateBatterPowerBurst(bSide, isMagicClash) {
      if (!this._canBatterDeclareBurst(bSide, isMagicClash)) return false;
      this.magicGauge[bSide] = 0;
      this.batter.powerBurst = true;
      this.batter.burstUsedOnSwing = false;
      // Only reset clock / add reaction lock when batter declares BEFORE pitcher commits to a magic pitch!
      if (!isMagicClash) {
        if (!this.isHumanSide(this.getFieldingSide())) {
          this.aiPitchDelay = Math.min(this.aiPitchDelay, 1.15);
        } else {
          this.pitchClock = 6.0;
          this.pitcherReactLock = 0.85;
        }
      }
      const bChar = D.getChar(this.batter.charId);
      const bTeam = bSide === 1 ? this.homeTeam : this.awayTeam;
      this._spawnParticles(this.batter.x, 1.4, this.batter.z, '#fde047', 18, 10);
      this._spawnParticles(this.batter.x, 1.4, this.batter.z, '#f97316', 14, 8);
      this._setUmpire(isMagicClash ? 'CLASH!! POWER SWING!' : 'POWER SWING! (1球勝負)', '#f97316', 1.5);
      // Direct 2.4s activation CG (queues sequentially in UI if Magic Pitch CG is also firing; skipped in Practice!)
      if (!this.isPractice) {
        this._emit('epic_cinematic', {
          kind: 'power_swing',
          durationMs: 2400,
          charId: bChar.id,
          teamCode: bTeam.code,
          badge: isMagicClash
            ? '🔥⚡ 強強對決！！必殺強振正面迎擊！！'
            : '🔥 打者覺醒・必殺強振！！ POWER SWING!!',
          title: `${bChar.name}（${bChar.title}）`,
          subtitle: isMagicClash
            ? '魔球 vs 必殺強振！雙方大絕正面硬碰硬（限定一擊）！'
            : '全力一擊宣告！擊球初速與甜蜜點大幅解放（僅限一揮）！',
          quote: pickQuote(bChar.quotes.homerun, '這球我要直接轟出球場外！'),
          stampText: isMagicClash ? '強強對決!!' : '必殺強振!!'
        });
      }
      this._emit('pitch', { isSuper: true });
      return true;
    }

    _stepPitchReady(dt) {
      const bSide = this.getBattingSide();
      const fSide = this.getFieldingSide();
      const bInp = this.inputs[bSide];
      const fInp = this.inputs[fSide];

      // 0. Fast on-field pickoff throw animation (~0.32s, zero popup CG!)
      if (this.pickoffAnim) {
        const pa = this.pickoffAnim;
        pa.progress += dt / 0.30;
        const dest = BASES[pa.targetBase];
        const t = Math.min(1, pa.progress);
        this.ball.active = true;
        this.ball.kind = 'throw';
        this.ball.x = pa.fromX + (dest.x - pa.fromX) * t;
        this.ball.z = pa.fromZ + (dest.z - pa.fromZ) * t;
        this.ball.y = 1.4 + Math.sin(t * Math.PI) * 0.9;
        this.ball.trail.push({ x: this.ball.x, y: this.ball.y, z: this.ball.z });
        if (this.ball.trail.length > 7) this.ball.trail.shift();

        // Runner dives back toward base bag during pickoff
        if (pa.runner) {
          pa.runner.x += (dest.x - pa.runner.x) * Math.min(1, dt * 10);
          pa.runner.z += (dest.z - pa.runner.z) * Math.min(1, dt * 10);
        }

        if (pa.progress >= 1) {
          this._emit('mitt');
          this.ball.active = false;
          this.ball.kind = 'idle';
          this.ball.trail = [];
          const r = pa.runner;
          this.pickoffAnim = null;
          // Higher pickoff out chance if opponent queued steal or pitcher has high CTL!
          const pChar = D.getChar(this.pitcher.charId);
          const outChance = this.stealQueued
            ? clamp(0.42 + (pChar.stats.ctl - 10) * 0.04, 0.30, 0.72)
            : clamp(0.08 + (pChar.stats.ctl - 12) * 0.02, 0.05, 0.16);
          if (r && Math.random() < outChance) {
            r.out = true;
            this.runners = this.runners.filter(x => !x.out);
            this.outs++;
            this._setUmpire('PICKED OFF!', '#ef4444', 1.3);
            this._emit('umpire', { call: 'out', reason: 'pickoff', forHome: fSide === 1 });
            if (this.outs >= 3) {
              this._advanceHalfInning();
              return;
            }
          } else {
            if (r) { r.x = dest.x; r.z = dest.z; }
            this._setUmpire('SAFE!', '#38bdf8', 0.85);
            this._emit('umpire', { call: 'safe', reason: 'return', forHome: bSide === 1 });
          }
          this.stealQueued = false;
          this.pitchClock = 6.0;
        }
        return;
      }

      // Subtle runner lead-off visual (larger lead if steal is queued so sharp pitchers can read & pickoff!)
      for (const r of this.runners) {
        if (r.fromBase >= 1 && r.fromBase <= 3) {
          const a = BASES[r.fromBase];
          const b = BASES[(r.fromBase + 1) % 4];
          const lead = this.stealQueued ? 0.14 : 0.06;
          r.x = a.x + (b.x - a.x) * lead;
          r.z = a.z + (b.z - a.z) * lead;
        }
      }

      // 6-second pre-pitch clock (gives batter pre-pitch window to declare Power Burst!)
      if (this.pitcher.windupTimer <= 0 && this.pitchClock > 0) {
        this.pitchClock = Math.max(0, this.pitchClock - dt);
      }
      if (this.pitcherReactLock > 0) {
        this.pitcherReactLock = Math.max(0, this.pitcherReactLock - dt);
      }

      // Distinguish Magic Pitch initiation vs Normal Pitch initiation so simultaneous Magic vs Power Swing triggers a Clash Showdown!
      const humanMagicThisFrame = this.isHumanSide(fSide)
        && this.pitcher.windupTimer <= 0
        && this.pitcherReactLock <= 0
        && this.magicMode && this.magicGauge[fSide] >= 100 && this._justPressed(fSide, 'magic');
      const humanNormalPitchThisFrame = this.isHumanSide(fSide)
        && this.pitcher.windupTimer <= 0
        && this.pitcherReactLock <= 0
        && !humanMagicThisFrame
        && (this._justPressed(fSide, 'a') || this.pitchClock <= 0);
      const inMagicWindup = this.pitcher.windupTimer > 0 && this._pendingPitch && this._pendingPitch.kind === 'magic';

      // 1. Batter positioning inside batter's box + Pre-Pitch Power Burst (with Magic Pitch Clash Showdown!)
      if (this.isHumanSide(bSide)) {
        const boxCenterX = this.batter.side === 1 ? -1.65 : 1.65;
        this.batter.x = clamp(this.batter.x + bInp.dx * 3.8 * dt, boxCenterX - 0.85, boxCenterX + 0.85);
        this.batter.z = clamp(this.batter.z - bInp.dz * 3.0 * dt, -0.55, 1.15);
        if (this._justPressed(bSide, 'magic')) {
          if (humanMagicThisFrame || inMagicWindup) {
            // Scenario 1 (same-frame) & Scenario 3 (counter during pre-release magic windup):
            // NEVER cancel either side — activate BOTH & queue both CGs back-to-back!
            this._activateBatterPowerBurst(bSide, true);
          } else if (!humanNormalPitchThisFrame && this._canBatterDeclareBurst(bSide, false)) {
            this._activateBatterPowerBurst(bSide, false);
            if (this.isHumanSide(fSide)) return; // Scenario 2: batter declared first -> pause pitcher cleanly!
          }
        }
        // If waiting during the 6s prep window and player decides not to burst, tapping Space/J signals ready immediately!
        if (!this.isHumanSide(fSide) && this.aiPitchDelay > 0.35 && this._justPressed(bSide, 'a')) {
          this.aiPitchDelay = 0.2;
        }
        if ((this._justPressed(bSide, 'steal') || (bInp.dz < -0.5 && this._justPressed(bSide, 'b'))) && this.runners.length > 0) {
          this.stealQueued = !this.stealQueued;
          this._setUmpire(this.stealQueued ? 'STEAL ON!' : 'HOLD', '#fde047', 0.8);
          this._emit('ui');
        }
      } else {
        // AI batter settles gently inside box; ONLY declares Power Burst cleanly at start of pre-pitch window (or clashes against Magic Pitch!)
        const boxCenterX = this.batter.side === 1 ? -1.65 : 1.65;
        this.batter.x += (boxCenterX - this.batter.x) * dt * 4;
        this.batter.z += (0.25 - this.batter.z) * dt * 4;
        if (this.aiBurstDelay > 0 && !humanNormalPitchThisFrame && !humanMagicThisFrame && this._canBatterDeclareBurst(bSide, false)) {
          this.aiBurstDelay -= dt;
          if (this.aiBurstDelay <= 0) {
            this.aiBurstDelay = -1;
            if (this._activateBatterPowerBurst(bSide, false)) {
              return; // Let human pitcher see the declaration clearly before throwing!
            }
          }
        } else if (humanNormalPitchThisFrame || this.pitcher.windupTimer > 0 || this.pitchClock < 1.5) {
          // Normal pitch started or final 1.5s lock reached -> lock out NPC Power Burst completely!
          this.aiBurstDelay = -1;
        }
      }

      // 2. Pitcher movement & pitch initiation
      if (this.pitcher.windupTimer > 0) {
        this.pitcher.windupTimer -= dt;
        if (this.pitcher.windupTimer <= 0) {
          this._releasePitch(this._pendingPitch);
        }
        return;
      }

      if (this.isHumanSide(fSide)) {
        const prevPx = this.pitcher.x;
        this.pitcher.x = clamp(this.pitcher.x + fInp.dx * 4.4 * dt, -1.65, 1.65);
        if (this.fielders[0]) {
          this.fielders[0].x = this.pitcher.x;
          this.fielders[0].z = this.pitcher.z;
          if (Math.abs(this.pitcher.x - prevPx) > 0.001) {
            this.fielders[0].animT += dt * 10;
          }
        }
        // Pickoff throw unlocked in BOTH Magic & Classic modes! (Direction + K/X, max 2 per at-bat!)
        if (this._justPressed(fSide, 'b') && this.runners.length > 0) {
          this._attemptPickoff(fInp.dx, fInp.dz);
          return;
        }
        const wantsMagic = this.magicMode && this.magicGauge[fSide] >= 100 && this._justPressed(fSide, 'magic');
        if (this.pitcherReactLock <= 0 && (this._justPressed(fSide, 'a') || wantsMagic || this.pitchClock <= 0)) {
          this.aiBurstDelay = -1;
          this._beginWindup(fInp.dx, fInp.dz, wantsMagic);
        }
      } else {
        // AI pitching logic (AI also subtly shifts across the pitching rubber!)
        this.aiPitchDelay -= dt;
        if (this.fielders[0]) {
          this.fielders[0].x += (this.pitcher.x - this.fielders[0].x) * Math.min(1, dt * 8);
          this.fielders[0].z = this.pitcher.z;
        }
        if (this.aiPitchDelay <= 0) {
          if (this.isPractice) {
            // Practice pitching machine: steady strikes tailored to selected speed!
            let dx = 0, dz = 0;
            let useMagic = false;
            const r = Math.random();
            if (this.practiceSpeed === 'slow') {
              dz = r < 0.7 ? -1 : 0; // mostly slow / medium straight balls
              this.pitcher.x = (Math.random() - 0.5) * 0.6;
            } else if (this.practiceSpeed === 'magic') {
              this.magicGauge[0] = 100;
              if (r < 0.55) { useMagic = true; }
              else if (r < 0.75) dz = 1;
              else if (r < 0.88) dx = -1;
              else dx = 1;
              this.pitcher.x = (Math.random() - 0.5) * 1.1;
            } else {
              // normal realistic strike mix
              if (r < 0.35) dz = 1;
              else if (r < 0.62) dz = 0;
              else if (r < 0.78) dz = -1;
              else if (r < 0.89) dx = -1;
              else dx = 1;
              this.pitcher.x = (Math.random() - 0.5) * 0.9;
            }
            if (this.fielders[0]) this.fielders[0].x = this.pitcher.x;
            this._beginWindup(dx, dz, useMagic);
          } else {
            const canMagic = this.magicMode && this.magicGauge[fSide] >= 100 && Math.random() < 0.65;
            const r = Math.random();
            let dx = 0, dz = 0;
            if (r < 0.38) dz = 1;       // Fastball (Down)
            else if (r < 0.62) dz = -1; // Slowball (Up)
            else if (r < 0.81) dx = -1; // Curve left
            else dx = 1;                // Curve right
            this.pitcher.x = (Math.random() - 0.5) * 2.2;
            if (this.fielders[0]) this.fielders[0].x = this.pitcher.x;
            this._beginWindup(dx, dz, canMagic);
          }
        }
      }
    }

    _attemptPickoff(dx, dz) {
      if ((this.pickoffsThisAtBat || 0) >= 2) {
        this._setUmpire('牽制上限(2次)', '#f59e0b', 0.9);
        this._emit('ui');
        return;
      }
      let targetBase = -1;
      if (dx > 0.35) targetBase = 1;
      else if (dz < -0.35) targetBase = 2;
      else if (dx < -0.35) targetBase = 3;

      let runner = targetBase > 0 ? this.runners.find(r => r.fromBase === targetBase) : null;
      // If no direction held (or empty base pointed), auto-pick occupied runner cleanly!
      if (!runner) {
        runner = this.runners.slice().sort((a, b) => b.fromBase - a.fromBase)[0];
      }
      if (!runner) return;

      this.pickoffsThisAtBat = (this.pickoffsThisAtBat || 0) + 1;
      this.ball.trail = [];
      this.pickoffAnim = {
        targetBase: runner.fromBase,
        fromX: this.pitcher.x,
        fromZ: this.pitcher.z,
        progress: 0,
        runner
      };
      this._emit('throw');
    }

    _beginWindup(dx, dz, useMagic) {
      const fSide = this.getFieldingSide();
      const pChar = D.getChar(this.pitcher.charId);
      let kind = 'normal';
      if (useMagic && this.magicMode && this.magicGauge[fSide] >= 100) {
        kind = 'magic';
      } else if (dz > 0.35) {
        kind = 'fast';
      } else if (dz < -0.35) {
        kind = 'slow';
      } else if (dx < -0.35) {
        kind = 'curveL';
      } else if (dx > 0.35) {
        kind = 'curveR';
      }
      this._pendingPitch = { kind, dx, dz };
      this.pitcher.windupMax = kind === 'magic' ? 0.38 : 0.26;
      this.pitcher.windupTimer = this.pitcher.windupMax;

      if (kind === 'magic') {
        this.magicGauge[fSide] = 0;
        const fTeam = fSide === 1 ? this.homeTeam : this.awayTeam;
        const bSide = this.getBattingSide();
        const del = D.getDelivery(pChar);
        const isClash = !!this.batter.powerBurst;
        // Direct 2.4s Magic Pitch activation CG (skipped in Batting Practice for non-stop rhythm!)
        if (!this.isPractice) {
          this._emit('epic_cinematic', {
            kind: 'magic_pitch',
            durationMs: 2400,
            charId: pChar.id,
            teamCode: fTeam.code,
            badge: isClash
              ? `⚡🔥 強強對決！！秘傳魔球迎戰強振！！`
              : `⚡ 秘傳魔球解禁！！ ${pChar.superPitch.name}`,
            title: `${pChar.name}（${del.icon}${del.label}）`,
            subtitle: isClash
              ? `招牌魔球「${pChar.superPitch.name}」正面迎戰必殺強振（${pChar.superPitch.speedKmh} Km/h）！`
              : `招牌魔球「${pChar.superPitch.name}」・預計球速 ${pChar.superPitch.speedKmh} Km/h！`,
            quote: pChar.superPitch.quote || '接下我這記必殺魔球吧！',
            stampText: isClash ? '強強對決!!' : (pChar.superPitch.stampText || '魔球解禁!!')
          });
        }
        // In 1P vs CPU: if NPC batter also has 100% gauge when player fires a Magic Pitch,
        // give NPC a 55% chance to counter-activate Power Swing so both CGs play back-to-back!
        if (!isClash && !this.isHumanSide(bSide) && this.magicMode && this.magicGauge[bSide] >= 100 && Math.random() < 0.55) {
          this.aiBurstDelay = -1;
          this._activateBatterPowerBurst(bSide, true);
        }
      }
    }

    _releasePitch(spec) {
      const fSide = this.getFieldingSide();
      const bSide = this.getBattingSide();
      const fAura = this.getSideAura(fSide);
      const bAura = this.getSideAura(bSide);
      const pChar = D.getChar(this.pitcher.charId);
      const del = D.getDelivery(pChar);
      const handSign = pChar.throws === 'L' ? -1 : 1;
      const staminaMul = 0.88 + 0.12 * (this.pitcherStamina[fSide] / 100);
      this.pitcherStamina[fSide] = Math.max(15, this.pitcherStamina[fSide] - 1.8 * fAura.staminaMul);

      // Base speed in Km/h -> world z-velocity (m/s scaled for crisp arcade feel: 18.4m in ~0.52s-0.95s)
      let kmh = 132 + (pChar.stats.pow - 10) * 2.4 + (del.fastBonusKmh || 0);
      let curveAcc = 0;
      let superType = null;
      let superColor = '#ffffff';
      // Pitcher's lateral position on the rubber directly controls inside/outside corner targeting!
      let targetX = this.pitcher.x * 0.78 + (Math.random() - 0.5) * 0.25;

      if (spec.kind === 'fast') {
        kmh = (146 + (pChar.stats.pow - 10) * 2.8 + (del.fastBonusKmh || 0)) * staminaMul;
      } else if (spec.kind === 'slow') {
        kmh = (102 + (Math.random() * 8 - 4)) * (del.slowMul || 1.0);
      } else if (spec.kind === 'curveL') {
        kmh = 124 * staminaMul;
        curveAcc = -(4.4 + pChar.stats.ctl * 0.28) * fAura.curveMul * (del.curveMul || 1.0);
        targetX += 0.65;
      } else if (spec.kind === 'curveR') {
        kmh = 124 * staminaMul;
        curveAcc = (4.4 + pChar.stats.ctl * 0.28) * fAura.curveMul * (del.curveMul || 1.0);
        targetX -= 0.65;
      } else if (spec.kind === 'magic') {
        const sp = pChar.superPitch;
        kmh = sp.speedKmh;
        superType = sp.breakType;
        superColor = sp.color;
        if (superType === 'sharp_cut' || superType === 'giant_curve') {
          curveAcc = (Math.random() < 0.5 ? -1 : 1) * 7.8 * fAura.curveMul * (del.curveMul || 1.0);
        }
      }

      kmh = Math.round(kmh + (Math.random() * 4 - 2));
      if (this.isPractice) {
        this.practiceStats.pitches++;
        // Keep practice pitches cleanly inside the hittable strike zone!
        targetX = clamp(targetX, -0.88, 0.88);
        if (this.practiceSpeed === 'slow') {
          kmh = Math.round(98 + Math.random() * 14);
          curveAcc *= 0.45;
        }
      }
      // Map kmh to arcade flight velocity: 140 km/h -> 27.5 units/s (~0.67s to plate), 82 km/h -> 15.8 units/s (~1.16s!)
      const vz = -(kmh * 0.196);
      const relX = this.pitcher.x + (del.releaseX || -0.44) * handSign;
      const relY = del.releaseY || 1.72;
      const relZ = 17.9;
      const flightEst = relZ / Math.abs(vz);
      const vx = (targetX - relX) / flightEst - 0.5 * curveAcc * flightEst;
      const targetPlateY = 1.06;
      const riseVy = del.riseVy || 0;

      this.ball.active = true;
      this.ball.kind = 'pitch';
      this.ball.x = relX;
      this.ball.y = relY;
      this.ball.z = relZ;
      this.ball.vx = vx;
      // Overhand planes downward from high release; submarine hops gently upward early then settles into zone!
      this.ball.vy = (targetPlateY - relY) / flightEst + riseVy * 0.5;
      this.ball.gravityPitch = riseVy > 0 ? (riseVy / flightEst) : 0;
      this.ball.vz = vz;
      this.ball.delivery = del.id;
      this.ball.pitchType = spec.kind;
      this.ball.superType = superType;
      this.ball.superColor = superColor;
      this.ball.curveAcc = curveAcc;
      this.ball.flightTime = 0;
      this.ball.trail = [];
      this.ball.holderIdx = -1;
      this.ball.lastCrossedPlate = false;
      this.ball.passedPlateStrike = false;
      this.ball.isBunt = false;

      this.pitcher.followTimer = 0.38;
      this.pitchSpeedText = `${del.short} ${kmh}Km/h`;
      this.pitchSpeedTimer = 1.45;
      this.phase = 'PITCH_FLIGHT';
      this.batter.swingTimer = 0;
      this.batter.swingProg = 0;
      this.batter.swingChecked = false;
      this.batter.swungThisPitch = false;
      this.batter.swingStartBallZ = null;

      // Charge magic gauges slightly each pitch (boosted by C-team's +30% Hot-Blooded Aura!)
      this.magicGauge[fSide] = Math.min(100, this.magicGauge[fSide] + 18 * fAura.chargeMul);
      this.magicGauge[bSide] = Math.min(100, this.magicGauge[bSide] + 14 * bAura.chargeMul);

      // Launch queued steal!
      if (this.stealQueued) {
        let anyStole = false;
        for (const r of this.runners) {
          if (r.fromBase < 3 && !this.runners.some(o => o.fromBase === r.fromBase + 1)) {
            r.targetBase = r.fromBase + 1;
            r.stealing = true;
            anyStole = true;
          }
        }
        if (anyStole) {
          this.stealAlertActive = true;
          this._setUmpire('⚠️ 盜壘起跑！', '#f97316', 1.1);
        }
        this.stealQueued = false;
      }

      // Prepare AI batter decision if batting side is AI
      if (!this.isHumanSide(bSide)) {
        const bChar = D.getChar(this.batter.charId);
        const willBeStrike = Math.abs(targetX) <= 1.30;
        let swingChance = willBeStrike ? 0.78 : 0.24;
        if (this.strikes === 2) swingChance = willBeStrike ? 0.90 : 0.36;
        if (superType) swingChance *= 0.80;
        const shouldSwing = Math.random() < swingChance;
        // Realistic human-like timing spread + horizontal tracking offset (prevents AI aimbot HR streaks!)
        const isBreaking = (spec.kind === 'curveL' || spec.kind === 'curveR' || spec.kind === 'slow');
        const errStd = superType ? 1.95 : (isBreaking ? 1.62 : (1.42 - bChar.stats.tec * 0.032));
        const aimSpreadX = superType ? 1.65 : (isBreaking ? 1.25 : (1.05 - bChar.stats.tec * 0.022));
        const aimErrX = (Math.random() - 0.5) * 2.0 * Math.max(0.35, aimSpreadX);
        const leadZ = Math.abs(vz) * 0.072;
        const swingZ = 0.48 + leadZ + (Math.random() - 0.5) * 2.35 * Math.max(0.45, errStd);
        this.aiSwingPlan = { shouldSwing, swingZ, aimErrX, done: false, rechecked: false };
      }

      this._emit('pitch', { isSuper: !!superType });
    }

    _stepPitchFlight(dt) {
      const bSide = this.getBattingSide();
      const fSide = this.getFieldingSide();
      const bInp = this.inputs[bSide];
      const fInp = this.inputs[fSide];

      if (this.pitcher.followTimer > 0) this.pitcher.followTimer -= dt;

      // Pitcher mid-flight curve steering (authentic 1983 FC Baseball!)
      if (this.isHumanSide(fSide) && this.ball.z > 5.0) {
        const pChar = D.getChar(this.pitcher.charId);
        const steer = (3.4 + pChar.stats.ctl * 0.24) * fInp.dx;
        this.ball.vx += steer * dt;
      }

      // Batter box micro-adjust while pitch incoming (Power Burst CANNOT be activated mid-flight!)
      if (this.isHumanSide(bSide) && this.batter.swingTimer <= 0) {
        const boxCenterX = this.batter.side === 1 ? -1.65 : 1.65;
        this.batter.x = clamp(this.batter.x + bInp.dx * 3.4 * dt, boxCenterX - 0.85, boxCenterX + 0.85);
        this.batter.z = clamp(this.batter.z - bInp.dz * 2.6 * dt, -0.55, 1.15);

        if (this._justPressed(bSide, 'a')) {
          this._startSwing('normal');
        } else if (this._justPressed(bSide, 'b')) {
          this._startSwing('bunt');
        }
      } else if (!this.isHumanSide(bSide) && this.aiSwingPlan && !this.aiSwingPlan.done) {
        // Re-evaluate pitch trajectory near z <= 6.2 so mid-flight steered strikes / edge-rubber pitches NEVER freeze AI!
        if (!this.aiSwingPlan.rechecked && this.ball.z <= 6.2 && this.ball.vz < -1) {
          this.aiSwingPlan.rechecked = true;
          const tRem = Math.max(0, (this.ball.z - 0.3) / Math.abs(this.ball.vz));
          const predX = this.ball.x + this.ball.vx * tRem + 0.5 * this.ball.curveAcc * tRem * tRem;
          const actualStrike = Math.abs(predX) <= 1.32;
          if (actualStrike && !this.aiSwingPlan.shouldSwing) {
            const chaseRate = this.strikes === 2 ? 0.92 : 0.80;
            if (Math.random() < chaseRate) this.aiSwingPlan.shouldSwing = true;
          } else if (!actualStrike && Math.abs(predX) > 2.2 && this.strikes < 2) {
            if (Math.random() < 0.70) this.aiSwingPlan.shouldSwing = false;
          }
        }
        // AI batter tracks lateral position with realistic aim imperfection (no aimbot!)
        const idealX = this.ball.x + (this.batter.side === 1 ? -1.45 : 1.45) + (this.aiSwingPlan.aimErrX || 0);
        const boxCenterX = this.batter.side === 1 ? -1.65 : 1.65;
        this.batter.x += clamp(idealX - this.batter.x, -2.8 * dt, 2.8 * dt);
        this.batter.x = clamp(this.batter.x, boxCenterX - 0.85, boxCenterX + 0.85);
        if (this.aiSwingPlan.shouldSwing && this.ball.z <= this.aiSwingPlan.swingZ) {
          this.aiSwingPlan.done = true;
          this._startSwing('normal');
        }
      }

      // Advance ball physics with magic pitch break patterns
      const prevZ = this.ball.z;
      this.ball.flightTime += dt;
      let extraVx = 0;
      let extraVy = 0;
      const st = this.ball.superType;
      if (st === 'wobble_slow') {
        extraVx = Math.sin(this.ball.flightTime * 15) * 4.2;
        extraVy = Math.cos(this.ball.flightTime * 12) * 0.7;
      } else if (st === 'snake') {
        extraVx = Math.sin(this.ball.flightTime * 19) * 8.5;
      } else if (st === 'spiral') {
        extraVy = Math.sin(this.ball.flightTime * 32) * 2.2;
      } else if (st === 'heavy_sink' && this.ball.z < 7.5) {
        extraVy = -3.8;
      } else if (st === 'split' && this.ball.z < 6.5) {
        extraVx = (this.tick % 2 === 0 ? 1 : -1) * 0.4;
        extraVy = -3.2;
      }

      this.ball.vx += this.ball.curveAcc * dt;
      if (this.ball.gravityPitch) {
        this.ball.vy -= this.ball.gravityPitch * dt;
      }
      this.ball.x += (this.ball.vx + extraVx) * dt;
      this.ball.y = Math.max(0.45, this.ball.y + (this.ball.vy + extraVy) * dt);
      this.ball.z += this.ball.vz * dt;

      this.ball.trail.push({ x: this.ball.x, y: this.ball.y, z: this.ball.z });
      if (this.ball.trail.length > 14) this.ball.trail.shift();

      // Advance any stealing runners during pitch
      this._stepStealingRunners(dt);

      // Update swing & check bat-ball contact
      // Authentic body-pivot baseball swing:
      // Standby holds barrel UP above helmet; swing loads down to 6 o'clock (+PI/2)
      // and sweeps CCW around torso axis through 3 o'clock (home plate) -> 11 o'clock (-2.094 rad)!
      // (LHB mirrors CW: 6 o'clock -> 9 o'clock -> 1 o'clock)
      if (this.batter.swingTimer > 0) {
        this.batter.swingTimer -= dt;
        const dur = 0.26;
        const prog = clamp(1 - Math.max(0, this.batter.swingTimer) / dur, 0, 1);
        this.batter.swingProg = prog;
        if (this.batter.swingType === 'bunt') {
          this.batter.batAngle = this.batter.side === 1 ? -0.18 : (Math.PI + 0.18);
        } else {
          // Sweep progress after quick 14% drop-to-6-o'clock load, reaching 11 o'clock by 88%
          const sweepRaw = clamp((prog - 0.14) / 0.74, 0, 1);
          // Smooth whip curve: accelerates fast through 3 o'clock contact zone!
          const t = sweepRaw < 0.5
            ? 2 * sweepRaw * sweepRaw
            : 1 - Math.pow(-2 * sweepRaw + 2, 2) / 2;
          const totalSweep = Math.PI / 2 + 2.094; // 6 o'clock (90deg) -> 11 o'clock (-120deg) = 210 deg
          this.batter.batAngle = this.batter.side === 1
            ? (Math.PI / 2 - t * totalSweep)
            : (Math.PI / 2 + t * totalSweep);
        }
        if (!this.batter.swingChecked && prog >= 0.20 && prog <= 0.78) {
          if (this._checkBatContact()) {
            return; // Ball is now in play!
          }
        }
        if (this.batter.swingTimer <= 0) {
          this.batter.swingProg = 0;
          this.batter.batAngle = this.batter.side === 1 ? -2.18 : -0.96;
          // One-swing rule: if batter swung and missed during Power Burst, it is spent!
          if (this.batter.burstUsedOnSwing) {
            this.batter.powerBurst = false;
            this.batter.burstUsedOnSwing = false;
          }
        }
      }

      // Check plate crossing for strike zone
      if (!this.ball.lastCrossedPlate && prevZ >= 0.3 && this.ball.z < 0.3) {
        this.ball.lastCrossedPlate = true;
        this.ball.passedPlateStrike = Math.abs(this.ball.x) <= 1.28;
      }

      // Catcher catches pitch
      if (this.ball.z <= -2.1) {
        this._emit('mitt');
        const swung = this.batter.swingTimer > 0 || this.batter.swingChecked || !!this.batter.swungThisPitch;
        const wasSuper = !!this.ball.superType;
        if (this.batter.burstUsedOnSwing) {
          this.batter.powerBurst = false;
          this.batter.burstUsedOnSwing = false;
        }

        // Batting Practice fast feedback loop (never accumulates outs or switches sides!)
        if (this.isPractice) {
          if (swung) {
            this.practiceStats.swings++;
            this.practiceStats.streak = 0;
            const idealSwingZ = 0.60 + Math.abs(this.ball.vz) * 0.068;
            const sz = this.batter.swingStartBallZ;
            if (typeof sz === 'number' && sz > idealSwingZ + 1.45) {
              this._setPracticeFeedback('⏪ 揮太早了！(EARLY) 等球飛近一點再按', '#38bdf8', 1.85);
            } else if (typeof sz === 'number' && sz < idealSwingZ - 1.15) {
              this._setPracticeFeedback('⏩ 揮太慢了！(LATE) 球出手後提早一點揮', '#fb923c', 1.85);
            } else {
              this._setPracticeFeedback('↔️ 站位偏掉了！用 ←→ 移動身體對準球路', '#c084fc', 1.85);
            }
            this._setUmpire('MISS!', '#94a3b8', 0.9);
          } else {
            this._setPracticeFeedback('👀 目送進手套 — 抓好節奏按下空白/J 揮棒！', '#94a3b8', 1.5);
            this._setUmpire(this.ball.passedPlateStrike ? 'STRIKE!' : 'BALL!', '#fde047', 0.85);
          }
          this._enterPitchReady();
          return;
        }

        const isStrike = swung || this.ball.passedPlateStrike;
        const stealer = this.runners.find(r => r.stealing);

        if (isStrike) {
          this.strikes++;
          if (this.strikes >= 3) {
            // If 3rd out via strikeout -> inning ends immediately (no steal throw!)
            if (this.outs + 1 >= 3 || !stealer) {
              this._recordStrikeout(swung, wasSuper);
              return;
            }
            // Strikeout with < 2 outs AND runner stealing -> Strike-'em-out, Throw-'em-out Double Play chance!
            this.outs++;
            this.outsThisPlay++;
            this._nextBatter();
            this._setUmpire('STRIKE OUT!', '#ef4444', 1.0);
            this._emit('umpire', { call: 'strikeout' });
            this._launchCatcherStealThrow(stealer, true);
            return;
          }
          this._setUmpire('STRIKE!', '#fde047', 1.0);
          this._emit('umpire', { call: 'strike' });
        } else {
          this.balls++;
          if (this.balls >= 4) {
            this._awardWalk();
            return;
          }
          this._setUmpire('BALL!', '#38bdf8', 0.95);
          this._emit('umpire', { call: 'ball' });
        }

        // Scheme A: Catcher automatically fires a REAL laser throw to 2B/3B to race the stealing runner!
        if (stealer) {
          this._launchCatcherStealThrow(stealer, false);
          return;
        }

        if (this.outs >= 3) {
          this._advanceHalfInning();
        } else {
          this._enterPitchReady();
        }
      }
    }

    _stepStealingRunners(dt) {
      for (const r of this.runners) {
        if (!r.stealing) continue;
        const a = BASES[r.fromBase];
        const b = BASES[r.targetBase];
        const segLen = dist2D(a.x, a.z, b.x, b.z);
        r.progress = Math.min(0.92, r.progress + (r.speed * 0.92 / segLen) * dt);
        r.x = a.x + (b.x - a.x) * r.progress;
        r.z = a.z + (b.z - a.z) * r.progress;
      }
    }

    _launchCatcherStealThrow(stealer, batterAlreadyOut) {
      const catcher = this.fielders[1];
      const cChar = D.getChar(catcher.charId);
      catcher.x = 0;
      catcher.z = -1.2;
      this.ball.x = 0;
      this.ball.y = 1.5;
      this.ball.z = -1.0;

      // Convert stealer into live baserunner racing to targetBase!
      for (const r of this.runners) {
        if (r.stealing) r.stealing = false;
      }
      this.stealThrowActive = true;
      this.stealOnlyPlay = !batterAlreadyOut;
      this.phase = 'BALL_IN_PLAY';
      this.camera = 'infield';
      this.playSettleTimer = 0;
      this.ballInPlayTimer = 0;

      // Catcher laser throw speed scales with Catcher DEF (high-DEF iron catcher -> blazing laser!)
      const throwSpd = 46 + cChar.stats.def * 1.15;
      this._throwToBase(catcher, stealer.targetBase, throwSpd);
    }

    _startSwing(type) {
      this.batter.swingTimer = 0.26;
      this.batter.swingProg = 0;
      this.batter.swingType = type;
      this.batter.swingChecked = false;
      this.batter.swungThisPitch = true;
      this.batter.swingStartBallZ = this.ball.z;
      // One-swing gamble: swinging consumes Power Burst regardless of hit, foul, or whiff!
      if (this.batter.powerBurst) {
        this.batter.burstUsedOnSwing = true;
      }
      this._emit('swing');
    }

    _checkBatContact() {
      const bSide = this.getBattingSide();
      const bAura = this.getSideAura(bSide);
      const clutchOn = this.isClutchBoostActive();
      const bChar = D.getChar(this.batter.charId);
      const isBurst = !!this.batter.powerBurst;
      const burstWindowMul = (isBurst ? 1.35 : 1.0) * (clutchOn ? 1.12 : 1.0);
      const sweetZ = this.batter.z + 0.35;
      const dz = this.ball.z - sweetZ; // >0 early (pull), <0 late (opposite)
      const zWindow = this.batter.swingType === 'bunt' ? 2.25 : ((1.68 + bChar.stats.tec * 0.036) * burstWindowMul);
      if (Math.abs(dz) > zWindow) return false;

      // Sweet spot x relative to batter body
      const idealBallX = this.batter.x + (this.batter.side === 1 ? 1.55 : -1.55);
      const dx = this.ball.x - idealBallX;
      const xWindow = this.batter.swingType === 'bunt' ? 1.65 : ((1.45 + bChar.stats.tec * 0.028) * burstWindowMul);
      if (Math.abs(dx) > xWindow) return false;

      // CONTACT!!
      this.batter.swingChecked = true;
      // Consume Power Burst immediately on contact (fair or foul — strictly one swing!)
      if (isBurst) {
        this.batter.powerBurst = false;
        this.batter.burstUsedOnSwing = false;
      }
      const timingNorm = clamp(dz / zWindow, -1, 1); // +1 early, -1 late
      let centerQuality = 1 - Math.min(1, Math.hypot(dz / zWindow, dx / xWindow));

      // Instant Batting Practice Timing Coach diagnosis!
      if (this.isPractice) {
        this.practiceStats.swings++;
        if (centerQuality >= 0.62) {
          this._setPracticeFeedback('✨ PERFECT!! 正中甜蜜點！超強擊球！', '#fde047', 2.0);
        } else if (Math.abs(dx / xWindow) > Math.abs(dz / zWindow) && Math.abs(dx) > 0.65) {
          this._setPracticeFeedback('↔️ 有打到但站位稍偏！←→ 微調會更炸裂', '#c084fc', 1.85);
        } else if (dz > 0.38) {
          this._setPracticeFeedback('⏪ 揮稍早了 (EARLY) — 慢半拍再按更正中！', '#38bdf8', 1.85);
        } else if (dz < -0.38) {
          this._setPracticeFeedback('⏩ 揮稍慢了 (LATE) — 再提早一點點揮！', '#fb923c', 1.85);
        } else {
          this._setPracticeFeedback('👍 NICE CONTACT！紮實咬中球心！', '#4ade80', 1.85);
        }
      }

      // Prevent NPC batters from turning into unfair HR machines (keep human batter power 100% intact!)
      const isNpcBatter = !this.isHumanSide(bSide);
      if (isNpcBatter && !isBurst) {
        const pitchPenalty = this.ball.superType ? 0.68
          : ((this.ball.pitchType === 'curveL' || this.ball.pitchType === 'curveR' || this.ball.pitchType === 'slow') ? 0.78 : 0.84);
        centerQuality *= pitchPenalty;
      }

      // Spray angle: 0 = straight CF, -45deg = 3B line, +45deg = 1B line
      // RHB (side=1): early (+timing) pulls LEFT (-angle); LHB (side=-1): early pulls RIGHT (+angle)
      let angleDeg = -this.batter.side * timingNorm * 52 + (dx / xWindow) * 14 * this.batter.side;
      angleDeg += (Math.random() - 0.5) * 6;

      let exitSpeed, launchDeg, qualityTag;
      if (this.batter.swingType === 'bunt') {
        exitSpeed = 11.5 + Math.random() * 5.5;
        launchDeg = 8 + Math.random() * 12;
        qualityTag = 'bunt';
        this.ball.isBunt = true;
      } else {
        const powBonus = (bChar.stats.pow - 10) * 1.55;
        const burstMul = (isBurst ? 1.28 : 1.0) * bAura.exitVelMul * (clutchOn ? bAura.clutchMul : 1.0);

        exitSpeed = (25.5 + centerQuality * 22.5 + powBonus) * burstMul;
        const hrThresh = isNpcBatter ? 0.68 : 0.62;
        const allowNpcHr = !isNpcBatter || isBurst || Math.random() < 0.42;
        // Varied realistic trajectories: grounders, scorching line drives, deep flies, moonshot HRs
        if (allowNpcHr && (centerQuality > hrThresh || (isBurst && centerQuality > 0.42)) && Math.abs(angleDeg) < 42) {
          launchDeg = 23 + Math.random() * 12; // Sweet spot HR/gapper launch!
          qualityTag = exitSpeed > 43 ? 'homerun' : 'solid';
        } else if (centerQuality > 0.36 || isBurst) {
          launchDeg = 12 + Math.random() * 20;
          qualityTag = 'solid';
        } else {
          launchDeg = Math.random() < 0.55 ? (3 + Math.random() * 10) : (36 + Math.random() * 22);
          qualityTag = 'weak';
        }
      }

      const radAz = (angleDeg * Math.PI) / 180;
      const radEl = (launchDeg * Math.PI) / 180;
      const horiz = exitSpeed * Math.cos(radEl);

      this.ball.kind = 'batted';
      this.ball.battedType = launchDeg > 20 ? 'fly' : (launchDeg > 9 && exitSpeed >= 24 ? 'liner' : 'grounder');
      this.ball.vx = Math.sin(radAz) * horiz;
      this.ball.vz = Math.cos(radAz) * horiz;
      this.ball.vy = exitSpeed * Math.sin(radEl);
      this.ball.hasBounced = false;
      this.ball.bounces = 0;
      this.ball.isFoul = false;
      this.ball.isFair = true;
      this.ball.isHomeRun = false;
      this.ball.holderIdx = -1;
      this.ball.throwTargetBase = -1;
      this.ball.trail = [];
      this.ball.superType = null;

      // Hitstop & sparks for juicy Power Pros impact!
      if (qualityTag === 'homerun') {
        this.hitstop = 0.085;
        this.shake = 12;
        this._spawnParticles(this.ball.x, this.ball.y, this.ball.z, '#fde047', 24, 14);
        this._spawnParticles(this.ball.x, this.ball.y, this.ball.z, '#f97316', 14, 10);
      } else if (qualityTag === 'solid') {
        this.hitstop = 0.045;
        this.shake = 5;
        this._spawnParticles(this.ball.x, this.ball.y, this.ball.z, '#fef08a', 12, 9);
      } else {
        this._spawnParticles(this.ball.x, this.ball.y, this.ball.z, '#ffffff', 6, 5);
      }
      this._emit('bat_crack', { quality: qualityTag });

      // Launch batter as runner to 1B & start forced runners!
      this._launchRunnersOnContact(launchDeg > 20 && exitSpeed > 22);

      // Estimate landing distance to decide camera switch (1983 FC dual-camera magic!)
      const estFlight = (2 * this.ball.vy) / GRAVITY;
      const estDist = horiz * estFlight;
      if (estDist > 36 || Math.abs(angleDeg) < 42 && horiz > 26) {
        this.camera = 'outfield';
      } else {
        this.camera = 'infield';
      }

      this.phase = 'BALL_IN_PLAY';
      this.playSettleTimer = 0;
      this.ballInPlayTimer = 0;
      this.advanceCooldown = 0;
      this.aiThrowDelay = 0.28;
      return true;
    }

    _launchRunnersOnContact(isFlyBall) {
      const bChar = D.getChar(this.batter.charId);
      // Determine forced runners
      const has1 = this.runners.some(r => r.fromBase === 1);
      const has2 = this.runners.some(r => r.fromBase === 2);

      for (const r of this.runners) {
        r.stealing = false;
        r.retreating = false;
        const forced = (r.fromBase === 1) || (r.fromBase === 2 && has1) || (r.fromBase === 3 && has1 && has2);
        if (this.outs === 2) {
          // 2 outs: everybody runs on contact (authentic 1983 FC Baseball rule!)
          r.targetBase = r.fromBase + 1;
        } else if (isFlyBall) {
          // Hold/tag-up on fly balls
          r.targetBase = r.fromBase;
          r.mustTag = true;
        } else if (forced) {
          r.targetBase = r.fromBase + 1;
        }
      }

      // Add batter running from Home (0) to 1B (1) (scaled by team's runSpeedMul Aura!)
      const bAura = this.getSideAura(this.getBattingSide());
      this.runners.push({
        id: 'bat_' + this.tick,
        charId: bChar.id,
        fromBase: 0,
        targetBase: 1,
        progress: 0.02,
        x: 0,
        z: 0.5,
        speed: (9.6 + bChar.stats.spd * 0.36) * bAura.runSpeedMul,
        out: false,
        mustTag: false,
        retreating: false,
        stealing: false,
        isBatterRunner: true
      });
    }

    _stepBallInPlay(dt) {
      const bSide = this.getBattingSide();
      const fSide = this.getFieldingSide();
      const bInp = this.inputs[bSide];
      const fInp = this.inputs[fSide];

      // 1. Update ball motion
      if (this.ball.kind === 'batted') {
        this.ball.x += this.ball.vx * dt;
        this.ball.z += this.ball.vz * dt;
        this.ball.vy -= GRAVITY * dt;
        this.ball.y += this.ball.vy * dt;

        this.ball.trail.push({ x: this.ball.x, y: this.ball.y, z: this.ball.z });
        if (this.ball.trail.length > 16) this.ball.trail.shift();

        // Switch to outfield camera once ball leaves inner diamond
        if (this.camera === 'infield' && (this.ball.z > 34 || Math.abs(this.ball.x) > 23)) {
          this.camera = 'outfield';
        }

        // Check foul ball on bounce or deep foul territory
        const isOutsideFoul = Math.abs(this.ball.x) > (this.ball.z + 1.0) || this.ball.z < -0.5;

        // Check outfield fence (radius ≈ 98 from home plate)
        const distHome = Math.hypot(this.ball.x, this.ball.z);
        if (distHome >= 98) {
          if (isOutsideFoul) {
            this._callFoulBall();
            return;
          }
          if (!this.ball.hasBounced && this.ball.y >= 1.1) {
            // HOME RUN!!
            this._triggerHomeRun();
            return;
          } else {
            // Off the outfield wall! Bounce back into warning track
            const nx = this.ball.x / distHome;
            const nz = this.ball.z / distHome;
            this.ball.x = nx * 97;
            this.ball.z = nz * 97;
            this.ball.vx = -this.ball.vx * 0.42;
            this.ball.vz = -this.ball.vz * 0.42;
            this.ball.vy = Math.abs(this.ball.vy) * 0.3;
            this.ball.hasBounced = true;
            this._emit('bounce');
          }
        }

        // Ground bounce
        if (this.ball.y <= 0.15) {
          this.ball.y = 0.15;
          if (!this.ball.hasBounced) {
            this.ball.hasBounced = true;
            // First bounce in foul territory before passing 1B/3B = FOUL!
            if (isOutsideFoul && this.ball.z < 24) {
              this._callFoulBall();
              return;
            }
            // Release fly-ball runners who were holding!
            for (const r of this.runners) {
              if (r.mustTag) {
                r.mustTag = false;
                if (r.fromBase < 4 && r.targetBase === r.fromBase) {
                  r.targetBase = r.fromBase + 1;
                }
              }
            }
          }
          this.ball.bounces++;
          if (Math.abs(this.ball.vy) > 2.2) {
            this.ball.vy = -this.ball.vy * 0.48;
            this._emit('bounce');
          } else {
            this.ball.vy = 0;
          }
          // Grass rolling friction
          const fric = Math.pow(0.32, dt);
          this.ball.vx *= fric;
          this.ball.vz *= fric;
        }
      } else if (this.ball.kind === 'throw') {
        const dest = BASES[this.ball.throwTargetBase] || { x: 0, z: 18.4 };
        const dx = dest.x - this.ball.x;
        const dz = dest.z - this.ball.z;
        const d = Math.hypot(dx, dz);
        const throwSpd = this.ball.throwSpeed || 46;
        if (d <= throwSpd * dt + 0.9) {
          this.ball.x = dest.x;
          this.ball.z = dest.z;
          this.ball.y = 1.3;
          this.ball.kind = 'held';
          // Find covering fielder at this base
          const covIdx = this._getBaseCoverFielderIdx(this.ball.throwTargetBase);
          this.ball.holderIdx = covIdx;
          if (this.fielders[covIdx]) {
            this.fielders[covIdx].x = dest.x;
            this.fielders[covIdx].z = dest.z;
            this.fielders[covIdx].hasBall = true;
          }
          this._emit('mitt');
          this._checkOutsAtBase(this.ball.throwTargetBase);
          this.aiThrowDelay = 0.25;
        } else {
          this.ball.x += (dx / d) * throwSpd * dt;
          this.ball.z += (dz / d) * throwSpd * dt;
          this.ball.y = 1.6 + Math.sin(Math.min(1, d / 35) * Math.PI) * 1.8;
          this.ball.trail.push({ x: this.ball.x, y: this.ball.y, z: this.ball.z });
          if (this.ball.trail.length > 8) this.ball.trail.shift();
        }
      } else if (this.ball.kind === 'held') {
        const holder = this.fielders[this.ball.holderIdx];
        if (holder) {
          this.ball.x = holder.x;
          this.ball.z = holder.z;
          this.ball.y = 1.4;
        }
      }

      // 2. Step Fielders (Auto-chase + base coverage + manual throw!)
      this._stepFieldersInPlay(dt, fSide, fInp);

      // 3. Step Baserunners (Auto + manual Advance/Retreat!)
      this._stepRunnersInPlay(dt, bSide, bInp);

      // Check 3 outs mid-play (disabled in Practice Mode — instant quick reset instead!)
      if (this.isPractice && (this.outs >= 1 || this.ball.kind === 'held')) {
        this.playSettleTimer += dt;
        const settledWait = this.outs >= 1 ? 0.55 : 0.75;
        if (this.playSettleTimer >= settledWait) {
          const batterSafe = this.outs === 0 && this.runners.some(r => r.isBatterRunner && !r.out);
          if (batterSafe) {
            this.practiceStats.hits++;
            this.practiceStats.streak++;
            this.practiceStats.bestStreak = Math.max(this.practiceStats.bestStreak, this.practiceStats.streak);
          } else {
            this.practiceStats.streak = 0;
          }
          this._nextBatter();
          this._enterPitchReady();
        }
        return;
      }
      if (this.outs >= 3) {
        this._flushEpic();
        if (!this.stealOnlyPlay) this._nextBatter();
        this._advanceHalfInning();
        return;
      }
      if (this._checkWalkOff()) return;

      // 4. Check if play has settled (fielder holds ball & all runners are settled on bases)
      const anyRunning = this.runners.some(r => !r.out && (r.targetBase !== r.fromBase || r.retreating));
      if (this.ball.kind === 'held' && !anyRunning) {
        this.playSettleTimer += dt;
        if (this.playSettleTimer >= 0.65) {
          this._flushEpic();
          if (!this.stealOnlyPlay) {
            const batterSafe = this.runners.some(r => r.isBatterRunner && !r.out);
            if (batterSafe) {
              this.hits[bSide]++;
              for (const r of this.runners) r.isBatterRunner = false;
            }
            this._nextBatter();
          }
          this._enterPitchReady();
        }
      } else {
        this.playSettleTimer = 0;
      }
    }

    _callFoulBall() {
      if (this.isPractice) {
        this._setUmpire('FOUL!', '#f59e0b', 0.95);
        this._setPracticeFeedback('⚠️ 界外球！揮棒時機再微調一點就進場內！', '#f59e0b', 1.6);
        this._emit('umpire', { call: 'foul' });
        this._enterPitchReady();
        return;
      }
      // Two-strike bunt foul = automatic strikeout (1983 FC Baseball authentic rule!)
      if (this.ball.isBunt && this.strikes === 2) {
        this._setUmpire('BUNT FOUL OUT!', '#ef4444', 1.4);
        this._recordStrikeout(true, false);
        return;
      }
      if (this.strikes < 2) this.strikes++;
      // Return runners to pre-pitch bases and remove batter-runner
      this.runners = this.runners.filter(r => !r.isBatterRunner);
      for (const r of this.runners) {
        r.targetBase = r.fromBase;
        r.progress = 0;
        r.x = BASES[r.fromBase].x;
        r.z = BASES[r.fromBase].z;
      }
      this._setUmpire('FOUL!', '#f59e0b', 1.15);
      this._emit('umpire', { call: 'foul' });
      this._enterPitchReady();
    }

    _triggerHomeRun() {
      const bSide = this.getBattingSide();
      const bChar = D.getChar(this.batter.charId);
      const runsScored = this.runners.filter(r => !r.out).length; // includes batter-runner!
      const wasFullCountClutch = (this.balls === 3 && this.strikes === 2 && this.outs === 2);
      this.hits[bSide]++;
      this._addRun(bSide, runsScored);

      const isWalkOff = (this.half === 1 && this.inning >= this.totalInnings && this.runs[1] > this.runs[0]);
      const estMeters = Math.round(118 + Math.random() * 28 + (bChar.stats.pow - 10) * 2.2);

      this.ball.isHomeRun = true;
      this.camera = 'outfield';
      this.phase = 'HOMERUN_TROT';
      this.phaseTimer = this.isPractice ? 1.85 : 3.9;
      this.shake = 16;
      if (this.isPractice) {
        this.practiceStats.hits++;
        this.practiceStats.hrs++;
        this.practiceStats.streak++;
        this.practiceStats.bestStreak = Math.max(this.practiceStats.bestStreak, this.practiceStats.streak);
        this._setPracticeFeedback(`🔥 轟出大牆！飛行距離 ${estMeters}m（全壘打 #${this.practiceStats.hrs}）！`, '#fde047', 2.2);
      }

      const hrLabel = isWalkOff
        ? 'WALK-OFF HR!!'
        : (runsScored === 4 ? 'GRAND SLAM!!' : (runsScored > 1 ? `${runsScored}-RUN HR!!` : 'HOME RUN!!'));
      this._setUmpire(hrLabel, '#fde047', 3.6);
      this._emit('homerun', { forHome: bSide === 1 });

      // Epic Dragon-King-tier Home Run Golden Cinematic!
      const epicBadge = isWalkOff
        ? '👑 再見全壘打！！ WALK-OFF HOME RUN!!'
        : (runsScored === 4
          ? '🐉 驚天滿貫砲！！ GRAND SLAM!!'
          : (wasFullCountClutch
            ? '🔥 滿球數 2 出局逆天全壘打！！'
            : (runsScored > 1 ? `🔥 ${runsScored} 分全壘打！！ HOME RUN!!` : '🔥 特大號全壘打！！ HOME RUN!!')));

      // Guarantee Home Run CG always fires with top priority (never blocked by prior candidate!)
      this.playEpicEmitted = false;
      this.playEpicCandidate = null;
      const epicKind = runsScored === 4 ? 'grandslam' : 'homerun';
      this._proposeEpic(epicKind, {
        charId: bChar.id,
        teamCode: (bSide === 1 ? this.homeTeam : this.awayTeam).code,
        badge: epicBadge,
        title: `${bChar.name}（${bChar.title}）`,
        subtitle: `推定飛行距離 ${estMeters} 公尺！直擊外野看台！`,
        quote: pickQuote(bChar.quotes.homerun, '特大號全壘打！這球回不來了！'),
        accent: '#fde047',
        stampText: runsScored === 4 ? '滿貫砲!!' : '全壘打!!'
      });
      this._flushEpic();

      // Fireworks particles along outfield wall
      for (let k = 0; k < 5; k++) {
        this._spawnParticles((k - 2) * 25, 14 + (k % 2) * 6, 92, ['#fde047', '#38bdf8', '#f43f5e', '#22c55e', '#fb923c'][k], 16, 15);
      }

      // Make all runners jog smoothly around the bases
      for (const r of this.runners) {
        r.targetBase = 4;
        r.retreating = false;
      }
    }

    _stepHomeRunTrot(dt) {
      this.phaseTimer -= dt;
      // Keep ball sailing over the stands
      this.ball.x += this.ball.vx * dt * 0.4;
      this.ball.z += this.ball.vz * dt * 0.4;
      this.ball.y = Math.max(4, this.ball.y + this.ball.vy * dt * 0.25);

      for (const r of this.runners) {
        if (r.out) continue;
        const nextB = Math.min(4, r.fromBase + 1);
        const a = BASES[r.fromBase];
        const b = BASES[nextB % 4];
        const seg = dist2D(a.x, a.z, b.x, b.z);
        r.progress += (13.5 / seg) * dt;
        if (r.progress >= 1) {
          r.progress = 0;
          r.fromBase++;
          if (r.fromBase >= 4) {
            r.out = true; // Finished HR trot home!
            continue;
          }
        }
        const ca = BASES[r.fromBase];
        const cb = BASES[(r.fromBase + 1) % 4];
        r.x = ca.x + (cb.x - ca.x) * r.progress;
        r.z = ca.z + (cb.z - ca.z) * r.progress;
      }

      if (this.phaseTimer <= 0) {
        this.runners = [];
        this._nextBatter();
        if (this._checkWalkOff()) return;
        this._enterPitchReady();
      }
    }

    _getBaseCoverFielderIdx(baseNum) {
      if (baseNum === 1) return 2; // 1B
      if (baseNum === 2) return 3; // 2B (or SS)
      if (baseNum === 3) return 5; // 3B
      if (baseNum === 0) return 1; // C
      return 0; // P
    }

    _predictBallLanding() {
      const b = this.ball;
      if (b.kind !== 'batted') return null;
      if (!b.hasBounced && b.y > 0.4) {
        // Ballistic landing point at catch height (y ≈ 1.2)
        const disc = b.vy * b.vy + 2 * GRAVITY * Math.max(0, b.y - 1.2);
        const tLand = clamp((b.vy + Math.sqrt(Math.max(0, disc))) / GRAVITY, 0, 4.5);
        let lx = b.x + b.vx * tLand;
        let lz = b.z + b.vz * tLand;
        const d = Math.hypot(lx, lz);
        if (d > 96) {
          lx = (lx / d) * 96;
          lz = (lz / d) * 96;
        }
        return { x: lx, z: lz, tLand, isFly: true };
      }
      // Grounder: project ~0.55s ahead along turf velocity
      const lx = b.x + b.vx * 0.55;
      const lz = b.z + b.vz * 0.55;
      return { x: lx, z: lz, tLand: 0.55, isFly: false };
    }

    _stepFieldersInPlay(dt, fSide, fInp) {
      // Predict where the batted ball is actually going so outfielders immediately cover outfield fly balls!
      let chaserIdx = -1;
      const landing = this._predictBallLanding();
      this.ballLanding = landing;

      if (this.ball.kind === 'batted' && landing) {
        const landDist = Math.hypot(landing.x, landing.z);
        const isOutfieldBall = landing.z > 43 || landDist > 47;
        const isShallowBunt = landing.z < 12 && Math.abs(landing.x) < 10;

        let bestScore = Infinity;
        for (const f of this.fielders) {
          const isOF = f.pos === 'LF' || f.pos === 'CF' || f.pos === 'RF';
          if (f.pos === 'C' && !isShallowBunt) continue;
          // Outfield fly/deep ball -> ONLY select among the 3 outfielders (LF, CF, RF)!
          if (isOutfieldBall && !isOF) continue;
          // Routine infield grounder/popup -> keep outfielders in outfield unless ball already passed infield
          if (!isOutfieldBall && isOF && this.ball.z < 36) continue;

          const d = dist2D(f.x, f.z, landing.x, landing.z);
          if (d < bestScore) {
            bestScore = d;
            chaserIdx = f.idx;
          }
        }
        // Fallback safety
        if (chaserIdx < 0) chaserIdx = 7; // CF
      }
      this.activeFielderIdx = chaserIdx;

      for (const f of this.fielders) {
        f.animT += dt * 8;
        if (f.throwAnim > 0) f.throwAnim -= dt;
        if (f.diveTimer > 0) {
          f.diveTimer = Math.max(0, f.diveTimer - dt);
          f.x += (f.diveDirX || 0) * f.speed * 1.15 * dt;
          f.z += (f.diveDirZ || 0) * f.speed * 1.15 * dt;
        }

        if (this.ball.kind === 'batted' && f.idx === chaserIdx && landing) {
          // Aim for the true landing spot for fly balls (or lead ground ball cleanly)
          const tx = landing.isFly ? landing.x : (this.ball.x + this.ball.vx * 0.18);
          const tz = landing.isFly ? landing.z : (this.ball.z + this.ball.vz * 0.18);
          const dx = tx - f.x;
          const dz = tz - f.z;
          const d = Math.hypot(dx, dz);
          const playerMoving = this.isHumanSide(fSide) && (Math.abs(fInp.dx) > 0.1 || Math.abs(fInp.dz) > 0.1);

          if (f.diveTimer <= 0) {
            if (playerMoving) {
              const ax = d > 0.4 ? (dx / d) * 0.28 : 0;
              const az = d > 0.4 ? (dz / d) * 0.28 : 0;
              const mx = fInp.dx + ax;
              const mz = -fInp.dz + az;
              const ml = Math.hypot(mx, mz) || 1;
              f.x += (mx / ml) * f.speed * 1.08 * dt;
              f.z += (mz / ml) * f.speed * 1.08 * dt;
            } else if (d > 0.35) {
              f.x += (dx / d) * f.speed * dt;
              f.z += (dz / d) * f.speed * dt;
            }
          }

          // Catch & Auto-Diving Web Gem check (ONLY on non-fly sharp liners / grounders!)
          const catchDist = dist2D(f.x, f.z, this.ball.x, this.ball.z);
          const catchRadius = 1.9 + (f.catchSkill - 10) * 0.08 + (f.catchBonus || 0);
          const isNonFlySharp = this.ball.battedType !== 'fly';
          const isOF = f.pos === 'LF' || f.pos === 'CF' || f.pos === 'RF';
          const canAutoDive = isNonFlySharp && f.diveTimer <= 0 && catchDist > catchRadius && catchDist <= catchRadius + 1.95 && this.ball.y <= 2.45;

          if (canAutoDive) {
            f.diveTimer = 0.44;
            f.diveDirX = (this.ball.x - f.x) / (catchDist || 1);
            f.diveDirZ = (this.ball.z - f.z) / (catchDist || 1);
            this._spawnParticles(f.x, 0.3, f.z, isOF ? '#4ade80' : '#d97706', 12, 7);
          }

          const effectiveR = f.diveTimer > 0 ? (catchRadius + 1.25) : catchRadius;
          if (catchDist <= effectiveR && this.ball.y <= 3.1) {
            const wasAir = !this.ball.hasBounced;
            const wasDiving = f.diveTimer > 0 && isNonFlySharp;
            this.ball.kind = 'held';
            this.ball.holderIdx = f.idx;
            f.hasBall = true;
            this._emit('mitt');
            const fTeam = fSide === 1 ? this.homeTeam : this.awayTeam;
            const fChar = D.getChar(f.charId);

            if (wasAir) {
              this.outs++;
              this.outsThisPlay++;
              this.aiThrowDelay = 0.38; // Pause briefly so player sees the air catch clearly
              for (const r of this.runners) {
                if (r.isBatterRunner) {
                  r.out = true;
                } else if (r.targetBase > r.fromBase) {
                  // Auto-retreat baserunners who broke early on a caught line drive (prevents unfair instant DP/TP!)
                  r.targetBase = r.fromBase;
                  r.retreating = true;
                  r.mustTag = false;
                }
              }
              this.runners = this.runners.filter(r => !r.out);
              this._setUmpire(wasDiving ? 'SUPER DIVE OUT!!' : 'FLY OUT!', '#ef4444', 1.45);
              this._emit('umpire', { call: 'out', reason: wasDiving ? 'dive_catch' : 'flyout', forHome: fSide === 1 });

              // 2-Out Non-Fly Diving Catch (3rd out!) -> Trigger Outfield or Infield Dive CG!
              if (wasDiving && this.outs >= 3) {
                const diveKind = isOF ? 'dive_outfield' : 'dive_infield';
                this._proposeEpic(diveKind, {
                  charId: fChar.id,
                  teamCode: fTeam.code,
                  title: `${fChar.name}（${fChar.title}）`,
                  subtitle: isOF ? '2出局外野平飛極限飛撲！直接終結對手攻勢！' : '2出局內野強襲球飛撲美技接殺！',
                  quote: pickQuote(fChar.quotes.field, '這球別想落地！飛撲美技接殺！')
                });
              } else if (f.catchSkill >= 15 || this.ball.z > 55) {
                this._triggerCutin(fChar.id, '美技接殺！', pickQuote(fChar.quotes.field, '漂亮的飛球接殺！'), fChar.chibi.accent);
              }

              if (this.outs < 3 && this.ball.z > 48) {
                const r3 = this.runners.find(r => r.fromBase === 3 && r.mustTag);
                if (r3) { r3.mustTag = false; r3.targetBase = 4; }
              }
            } else {
              // Ground ball fielded! Record diving stop for potential 2-out infield dive CG!
              if (wasDiving && !isOF) {
                this.diveStopInfo = { isOutfield: false, charId: fChar.id, teamCode: fTeam.code };
              }
              this.aiThrowDelay = 0.24;
            }
          }
        } else if (!f.hasBall) {
          // Base coverage for 1B, 2B, 3B, C
          let gx = f.homeX;
          let gz = f.homeZ;
          if (f.pos === '1B') { gx = BASES[1].x; gz = BASES[1].z; }
          else if (f.pos === '2B') { gx = BASES[2].x; gz = BASES[2].z; }
          else if (f.pos === '3B') { gx = BASES[3].x; gz = BASES[3].z; }
          else if (f.pos === 'C') { gx = BASES[0].x; gz = BASES[0].z; }
          const dx = gx - f.x;
          const dz = gz - f.z;
          const d = Math.hypot(dx, dz);
          if (d > 0.4) {
            f.x += (dx / d) * f.speed * 0.85 * dt;
            f.z += (dz / d) * f.speed * 0.85 * dt;
          }
        }
      }

      // Throwing logic when a fielder holds the ball!
      if (this.ball.kind === 'held' && this.ball.holderIdx >= 0) {
        const holder = this.fielders[this.ball.holderIdx];
        const anyRunning = this.runners.some(r => !r.out && (r.targetBase !== r.fromBase || r.retreating));
        if (this.isHumanSide(fSide)) {
          // Manual base selection (1983 FC signature!): Direction + A/B throws immediately!
          if (this._justPressed(fSide, 'a') || this._justPressed(fSide, 'b')) {
            let targetBase = -1;
            if (fInp.dx > 0.35) targetBase = 1;       // Right -> 1B
            else if (fInp.dz < -0.35) targetBase = 2; // Up -> 2B
            else if (fInp.dx < -0.35) targetBase = 3; // Left -> 3B
            else if (fInp.dz > 0.35) targetBase = 0;  // Down -> Home
            else {
              // Smart default if player just taps Throw with no direction!
              targetBase = this._pickSmartThrowBase();
            }
            if (targetBase >= 0) {
              this._throwToBase(holder, targetBase);
              return;
            }
          }
          // Gentle assist if player holds ball in outfield while runners keep circling
          if (anyRunning && holder.z > 44) {
            this.aiThrowDelay -= dt;
            if (this.aiThrowDelay <= -0.9) {
              this._throwToBase(holder, this._pickSmartThrowBase());
            }
          }
        } else {
          // AI throwing decision
          if (anyRunning) {
            this.aiThrowDelay -= dt;
            if (this.aiThrowDelay <= 0) {
              const target = this._pickSmartThrowBase();
              if (target >= 0) this._throwToBase(holder, target);
            }
          }
        }
      }
    }

    _pickSmartThrowBase() {
      // Prefer lead forced runner or runner heading home
      let bestBase = -1;
      let bestPriority = -1;
      for (const r of this.runners) {
        if (r.out || r.targetBase === r.fromBase) continue;
        const tb = r.targetBase % 4; // 4 -> 0 (Home)
        const prio = r.targetBase === 4 ? 100 : (r.targetBase * 10 + (1 - r.progress) * 5);
        if (prio > bestPriority) {
          bestPriority = prio;
          bestBase = tb;
        }
      }
      return bestBase >= 0 ? bestBase : 1;
    }

    _throwToBase(holder, baseNum, speedOverride) {
      if (!holder) return;
      holder.hasBall = false;
      holder.throwAnim = 0.28;
      this.ball.kind = 'throw';
      this.ball.holderIdx = -1;
      this.ball.throwTargetBase = baseNum;
      this.ball.throwFromIdx = holder.idx;
      this.ball.throwSpeed = speedOverride || 46;
      this.ball.trail = [];
      this._emit('throw');
    }

    _checkOutsAtBase(baseNum) {
      const targetMatch = baseNum === 0 ? 4 : baseNum;
      const fSide = this.getFieldingSide();
      const fTeam = fSide === 1 ? this.homeTeam : this.awayTeam;
      let gotOut = false;
      for (const r of this.runners) {
        if (r.out) continue;
        // 1. Runner advancing toward this base hasn't arrived yet -> OUT!
        const outAdvancing = (r.targetBase === targetMatch && r.fromBase !== targetMatch && r.progress < 0.96);
        // 2. Runner retreating back to this base (e.g. caught flyball or rundown) hasn't made it back yet -> OUT!
        const outRetreating = (r.retreating && r.fromBase === baseNum && r.progress > 0.08);
        if (outAdvancing || outRetreating) {
          r.out = true;
          this.outs++;
          this.outsThisPlay++;
          gotOut = true;
          const callTxt = this.stealThrowActive ? 'CAUGHT STEALING!' : (baseNum === 0 ? 'OUT AT HOME!!' : (this.outs === 2 ? 'OUT! (2 OUT)' : 'OUT!'));
          this._setUmpire(callTxt, '#ef4444', 1.35);
          this._emit('umpire', {
            call: 'out',
            reason: this.stealThrowActive ? 'caught_stealing' : (baseNum === 0 ? 'home_tag' : 'base_out'),
            forHome: fSide === 1
          });

          // Propose matching Epic CGs (highest priority wins automatically; zero clash!)
          if (baseNum === 0) {
            const cChar = D.getChar(this.fielders[1].charId);
            this._proposeEpic('home_tag', {
              charId: cChar.id,
              teamCode: fTeam.code,
              title: `${cChar.name}（${cChar.title}）`,
              subtitle: '本壘大門緊閉！極限觸殺擋下關鍵得分！',
              quote: pickQuote(cChar.quotes.field, '想踩本壘板？先過鐵捕這關！')
            });
          }
          if (this.stealThrowActive && this.outs >= 3) {
            const cChar = D.getChar(this.fielders[1].charId);
            this._proposeEpic('caught_stealing', {
              charId: cChar.id,
              teamCode: fTeam.code,
              title: `${cChar.name}（${cChar.title}）`,
              subtitle: '2出局捕手雷射肩狙殺盜壘！直接結束半局！',
              quote: pickQuote(cChar.quotes.field, '別想偷跑！鐵捕狙殺出局！')
            });
          }
          if (this.outsAtPlayStart === 1 && this.outsThisPlay >= 2 && this.outs >= 3) {
            const ssChar = D.getChar(this.fielders[4].charId);
            const b2Char = D.getChar(this.fielders[3].charId);
            this._proposeEpic('double_play', {
              charId: ssChar.id,
              teamCode: fTeam.code,
              title: `${ssChar.name} × ${b2Char.name}`,
              subtitle: '1出局完美策動雙殺打！直接 3 出局交換守備！',
              quote: '黃金二游行雲流水雙殺打！直接下莊換邊攻守！'
            });
          }
          if (this.outs >= 3 && this.diveStopInfo && !this.diveStopInfo.isOutfield) {
            const dChar = D.getChar(this.diveStopInfo.charId);
            this._proposeEpic('dive_infield', {
              charId: dChar.id,
              teamCode: this.diveStopInfo.teamCode,
              title: `${dChar.name}（${dChar.title}）`,
              subtitle: '2出局內野極限飛撲攔截傳壘刺殺！守住半局！',
              quote: pickQuote(dChar.quotes.field, '強襲球照樣飛撲攔下來！')
            });
          }
          break;
        }
      }
      this.runners = this.runners.filter(r => !r.out);
      if (gotOut && this.outs < 3) {
        this.aiThrowDelay = 0.22;
      }
    }

    _stepRunnersInPlay(dt, bSide, bInp) {
      this.ballInPlayTimer = (this.ballInPlayTimer || 0) + dt;
      if (this.advanceCooldown > 0) this.advanceCooldown -= dt;

      // Manual baserunning commands (1983 FC Baseball: A/Advance +1 base, B/Shift/Down = Instant Retreat!)
      if (this.isHumanSide(bSide)) {
        const wantsRetreat = this._justPressed(bSide, 'b')
          || this._justPressed(bSide, 'magic')
          || (bInp.dz > 0.5 && !(this.prevInputs[bSide] && this.prevInputs[bSide].dz > 0.5));

        if (wantsRetreat) {
          let retreatedBase = -1;
          for (const r of this.runners) {
            if (r.out || (r.isBatterRunner && r.fromBase === 0)) continue;
            if (r.targetBase > r.fromBase || r.progress > 0.02) {
              r.targetBase = r.fromBase;
              r.retreating = true;
              r.mustTag = false;
              retreatedBase = r.fromBase;
            }
          }
          if (retreatedBase >= 1) {
            const bNames = { 1: '1B', 2: '2B', 3: '3B' };
            this._setUmpire(`BACK → ${bNames[retreatedBase] || 'BASE'}`, '#38bdf8', 0.95);
            this._emit('ui');
          }
        } else if (this.ballInPlayTimer > 0.32 && this._justPressed(bSide, 'a') && this.advanceCooldown <= 0) {
          let advancedTo = 0;
          for (const r of this.runners) {
            if (r.out || r.mustTag) continue;
            let desired = r.targetBase;
            if (r.retreating) {
              // Cancel retreat and resume running forward to next base!
              desired = Math.min(4, r.fromBase + 1);
            } else if (r.targetBase === r.fromBase) {
              desired = Math.min(4, r.fromBase + 1);
            } else if (r.targetBase === r.fromBase + 1 && r.progress >= 0.55) {
              desired = Math.min(4, r.fromBase + 2);
            }
            if (desired > r.targetBase || r.retreating) {
              const blocked = desired < 4 && this.runners.some(o => o !== r && !o.out && o.targetBase === desired);
              if (!blocked) {
                r.targetBase = desired;
                r.retreating = false;
                advancedTo = Math.max(advancedTo, desired);
              }
            }
          }
          if (advancedTo > 0) {
            this.advanceCooldown = 0.28;
            const bNames = { 1: '1B', 2: '2B', 3: '3B', 4: 'HOME!' };
            this._setUmpire(`GO → ${bNames[advancedTo]}`, '#fde047', 0.85);
            this._emit('ui');
          }
        }
      } else if (!this.isHumanSide(bSide)) {
        // AI baserunning: take extra base when ball is deep in outfield!
        if (this.ball.z > 55 && this.ball.hasBounced) {
          for (const r of this.runners) {
            if (!r.out && r.targetBase === r.fromBase && r.fromBase > 0 && r.fromBase < 4) {
              const next = r.fromBase + 1;
              if (!this.runners.some(o => o !== r && !o.out && o.targetBase === next && next < 4)) {
                r.targetBase = next;
              }
            }
          }
        }
      }

      for (const r of this.runners) {
        if (r.out) continue;
        if (r.targetBase === r.fromBase && !r.retreating) continue;

        if (r.retreating) {
          const a = BASES[r.fromBase];
          const b = BASES[(r.fromBase + 1) % 4];
          const seg = dist2D(a.x, a.z, b.x, b.z);
          r.progress -= (r.speed * 1.12 / seg) * dt;
          if (r.progress <= 0) {
            r.progress = 0;
            r.retreating = false;
            r.x = a.x;
            r.z = a.z;
            this._setUmpire('SAFE!', '#38bdf8', 0.9);
            this._emit('umpire', { call: 'safe', reason: 'return', forHome: bSide === 1 });
          } else {
            r.x = a.x + (b.x - a.x) * r.progress;
            r.z = a.z + (b.z - a.z) * r.progress;
          }
          continue;
        }

        const nextStep = Math.min(4, r.fromBase + 1);
        const a = BASES[r.fromBase];
        const b = BASES[nextStep % 4];
        const seg = dist2D(a.x, a.z, b.x, b.z);
        r.progress += (r.speed / seg) * dt;
        if (r.progress >= 1) {
          r.progress = 0;
          r.fromBase = nextStep;
          if (r.fromBase >= 4) {
            // SCORED A RUN!!
            r.out = true;
            this.runsScoredThisPlay = (this.runsScoredThisPlay || 0) + 1;
            this._addRun(bSide, 1);
            if (r.isBatterRunner) {
              // Inside-the-Park Home Run (場內全壘打) also triggers the iconic HR / Grand Slam CG!
              const bChar = D.getChar(r.charId);
              const totalR = this.runsScoredThisPlay;
              const itpKind = totalR >= 4 ? 'grandslam' : 'homerun';
              const itpBadge = totalR >= 4
                ? '🏆 驚天場內滿貫砲！！ INSIDE-THE-PARK GRAND SLAM!!'
                : (totalR > 1 ? `🔥 ${totalR}分場內全壘打！！ INSIDE-THE-PARK HR!!` : '🔥 陽春場內全壘打！！ INSIDE-THE-PARK HR!!');
              this._setUmpire(totalR >= 4 ? 'GRAND SLAM!!' : 'INSIDE-THE-PARK HR!!', '#fde047', 2.4);
              this._emit('homerun', { forHome: bSide === 1 });
              this.playEpicEmitted = false;
              this.playEpicCandidate = null;
              this._proposeEpic(itpKind, {
                charId: bChar.id,
                teamCode: (bSide === 1 ? this.homeTeam : this.awayTeam).code,
                badge: itpBadge,
                title: `${bChar.name}（${bChar.title}）`,
                subtitle: '連闖四個壘包衝回本壘！熱血場內全壘打！',
                quote: pickQuote(bChar.quotes.homerun, '全速衝刺繞場回本壘！場內全壘打！！'),
                accent: '#fde047',
                stampText: totalR >= 4 ? '滿貫砲!!' : '全壘打!!'
              });
              this._flushEpic();
            } else {
              this._setUmpire('RUN SCORED!', '#22c55e', 1.4);
              this._emit('umpire', { call: 'safe', reason: 'run_scored', forHome: bSide === 1 });
            }
            this._spawnParticles(0, 1.5, 0, '#22c55e', 14, 9);
            continue;
          }
          r.x = BASES[r.fromBase].x;
          r.z = BASES[r.fromBase].z;
          if (r.fromBase === r.targetBase) {
            this._setUmpire(this.stealThrowActive ? 'STEAL SAFE!' : 'SAFE!', '#38bdf8', 1.0);
            this._emit('umpire', { call: 'safe', reason: this.stealThrowActive ? 'steal_safe' : 'hit_base', forHome: bSide === 1 });
          }
        } else {
          r.x = a.x + (b.x - a.x) * r.progress;
          r.z = a.z + (b.z - a.z) * r.progress;
        }
      }
      this.runners = this.runners.filter(r => !r.out);
    }

    getSnapshot() {
      return {
        inning: this.inning,
        half: this.half,
        totalInnings: this.totalInnings,
        isTiebreaker: !!this.isTiebreaker,
        pitchClock: this.pitchClock,
        pitcherReactLock: this.pitcherReactLock || 0,
        scores: this.scores,
        runs: this.runs,
        hits: this.hits,
        strikes: this.strikes,
        balls: this.balls,
        outs: this.outs,
        phase: this.phase,
        camera: this.camera,
        cameraBlend: this.cameraBlend,
        umpireCall: this.umpireCall,
        umpireCallTimer: this.umpireCallTimer,
        umpireCallColor: this.umpireCallColor,
        pitchSpeedText: this.pitchSpeedText,
        pitchSpeedTimer: this.pitchSpeedTimer,
        cutin: this.cutin,
        magicGauge: this.magicGauge,
        pitcherStamina: this.pitcherStamina,
        pitcherIds: this.pitcherIds,
        batter: { ...this.batter },
        pitcher: { ...this.pitcher },
        ball: { ...this.ball, trail: this.ball.trail.slice(-10) },
        runners: this.runners.map(r => ({ charId: r.charId, x: r.x, z: r.z, fromBase: r.fromBase, targetBase: r.targetBase })),
        fielders: this.fielders.map(f => ({ idx: f.idx, pos: f.pos, charId: f.charId, x: f.x, z: f.z, hasBall: f.hasBall, throwAnim: f.throwAnim, diveTimer: f.diveTimer || 0, diveDirX: f.diveDirX || 0, animT: f.animT })),
        activeFielderIdx: this.activeFielderIdx,
        ballLanding: this.ballLanding,
        stealAlertActive: !!this.stealAlertActive
      };
    }

    applySnapshot(s) {
      if (!s) return;
      Object.assign(this, {
        inning: s.inning,
        half: s.half,
        totalInnings: s.totalInnings,
        isTiebreaker: !!s.isTiebreaker,
        pitchClock: s.pitchClock,
        scores: s.scores,
        runs: s.runs,
        hits: s.hits,
        strikes: s.strikes,
        balls: s.balls,
        outs: s.outs,
        phase: s.phase,
        camera: s.camera,
        cameraBlend: s.cameraBlend,
        umpireCall: s.umpireCall,
        umpireCallTimer: s.umpireCallTimer,
        umpireCallColor: s.umpireCallColor,
        pitchSpeedText: s.pitchSpeedText,
        pitchSpeedTimer: s.pitchSpeedTimer,
        cutin: s.cutin,
        magicGauge: s.magicGauge,
        pitcherStamina: s.pitcherStamina,
        pitcherIds: s.pitcherIds,
        activeFielderIdx: s.activeFielderIdx,
        ballLanding: s.ballLanding,
        stealAlertActive: !!s.stealAlertActive
      });
      this.batter = s.batter;
      this.pitcher = s.pitcher;
      this.ball = s.ball;
      this.runners = s.runners;
      this.fielders = s.fielders;
    }
  }

  global.BaseballSimulation = BaseballSimulation;
})(window);
