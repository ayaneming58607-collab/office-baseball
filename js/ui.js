/* ============================================================================
 * 《熱血社畜棒球》UI 編排、鍵盤／觸控操控、照片換大頭與主迴圈 (js/ui.js)
 * ========================================================================== */
(function (global) {
  'use strict';

  const D = global.BASEBALL_DATA;
  const Audio = global.BaseballAudio;
  const Net = global.BaseballNet;

  const state = {
    homeTeam: 'C',
    awayTeam: 'D',
    homePitcherId: 'bossk',
    homeCloserId: 'catboss',
    innings: 3,
    magicMode: true,
    gameMode: '1p', // '1p' | 'online_host' | 'online_client' | 'practice'
    practiceSpeed: 'normal', // 'slow' | 'normal' | 'magic'
    usePhotoHeads: false,
    showCheer: true,
    showTouch: /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent),
    inMatch: false,
    myAvatarUrl: null,
    sim: null,
    renderer: null,
    rafId: 0,
    lastTime: 0,
    netSnapAcc: 0,
    epicTimer: null,
    epicRafId: 0,
    epicData: null,
    epicPaused: false,
    epicQueue: [],
    openingTimer: null,
    openingPendingOpts: null,
    cheerBurstTimer: null,
    cheerSpinTimer: null,
    trioShowTimer: null,
    trioDanceTimer: null,
    victoryDanceTimer: null,
    trioPaused: false,
    trioStartMs: 0,
    halftimeShown: false,
    promoActive: false,
    promoStage: 'none', // 'none' | 'video' | 'card'
    idlePromoTimer: null,
    showcaseTimer: null,
    showcaseTeamIdx: 0,
    cgImages: {},
    cgRecolorCache: {},
    keys: {},
    keyLatch: {},
    touchInp: { dx: 0, dz: 0, a: false, b: false, magic: false, steal: false },
    remoteInp: { dx: 0, dz: 0, a: false, b: false, magic: false, steal: false }
  };

  function $(id) { return document.getElementById(id); }

  function init() {
    state.sim = new global.BaseballSimulation();
    state.renderer = new global.BaseballRenderer($('game-canvas'));

    try {
      const savedAvatar = localStorage.getItem('osbb_custom_avatar');
      if (savedAvatar) {
        state.myAvatarUrl = savedAvatar;
        state.renderer.setCustomAvatar('home', savedAvatar);
      }
      const savedIdx = parseInt(localStorage.getItem('osbb_showcase_idx') || '0', 10);
      if (!isNaN(savedIdx) && savedIdx >= 0) {
        state.showcaseTeamIdx = savedIdx % D.TEAMS.length;
      }
    } catch (e) {}

    buildTeamSelectors();
    buildRosterGrid();
    preloadEpicCGs();
    bindTopBar();
    bindLobbyControls();
    bindKeyboard();
    bindTouchControls();
    bindNetworkEvents();
    bindPromoAttractMode();
    checkRoomUrlParam();
    updateAvatarUI();
    updateLobbyUI();
  }

  function updateAvatarUI() {
    const clearBtn = $('btn-avatar-clear');
    if (clearBtn) clearBtn.classList.toggle('hidden', !state.myAvatarUrl);
    const headBtn = $('btn-head-mode');
    if (headBtn) headBtn.textContent = state.usePhotoHeads ? '🙂 頭像：真人臉' : '🙂 頭像：實況Q版';
  }

  // =========================================================================
  // Lobby Team & 10-Colleague Roster Rendering
  // =========================================================================
  function buildTeamSelectors() {
    const homeWrap = $('home-team-strip');
    const awayWrap = $('away-team-strip');
    homeWrap.innerHTML = '';
    awayWrap.innerHTML = '';

    for (const t of D.TEAMS) {
      const mkBtn = (side) => {
        const btn = document.createElement('button');
        btn.className = 'team-btn';
        btn.dataset.code = t.code;
        btn.innerHTML = `<span class="code" style="background:${t.primary}">${t.code}</span><span class="tname">${t.shortName}</span><span class="ttag">${t.tag}</span>`;
        btn.addEventListener('click', () => {
          Audio.playUiClick();
          if (side === 'home') {
            state.homeTeam = t.code;
            // Sync team's signature starter & delivery style automatically (user can still override via dropdown!)
            state.homePitcherId = t.pitcherId;
            state.homeCloserId = t.closerId;
            const spSel = $('home-pitcher-select');
            if (spSel) spSel.value = state.homePitcherId;
            if (state.awayTeam === t.code) {
              state.awayTeam = D.TEAMS.find(x => x.code !== t.code).code;
            }
            if (Net.role === 'host') Net.updateLobby({ homeTeam: state.homeTeam, awayTeam: state.awayTeam });
          } else {
            state.awayTeam = t.code;
            if (state.homeTeam === t.code) {
              state.homeTeam = D.TEAMS.find(x => x.code !== t.code).code;
            }
            if (Net.role !== 'offline') Net.updateLobby({ awayTeam: state.awayTeam });
          }
          updateLobbyUI();
        });
        return btn;
      };
      homeWrap.appendChild(mkBtn('home'));
      awayWrap.appendChild(mkBtn('away'));
    }
  }

  function buildRosterGrid() {
    const grid = $('roster-grid');
    grid.innerHTML = '';
    for (const ch of D.CHARACTERS) {
      const card = document.createElement('div');
      card.className = 'char-mini';
      card.innerHTML = `
        <img src="${ch.portrait}?v=1" alt="${ch.name}" />
        <div class="cname">${ch.name}</div>
        <div class="cpos">${ch.posLabel} · ${ch.title}</div>
      `;
      card.addEventListener('click', () => {
        Audio.playUiClick();
        openCharModal(ch);
      });
      grid.appendChild(card);
    }
  }

  function updateLobbyUI() {
    document.querySelectorAll('#home-team-strip .team-btn').forEach(b => {
      b.classList.toggle('active-home', b.dataset.code === state.homeTeam);
    });
    document.querySelectorAll('#away-team-strip .team-btn').forEach(b => {
      b.classList.toggle('active-away', b.dataset.code === state.awayTeam);
    });
    const ht = D.getTeam(state.homeTeam);
    const at = D.getTeam(state.awayTeam);
    const mySp = D.getChar(state.homePitcherId);
    const foeSp = D.getChar(at.rivalPitcherId);
    const myDel = D.getDelivery(mySp);
    const foeDel = D.getDelivery(foeSp);
    const chip = (lbl, val) => `<span class="stat-chip ${val >= 5 ? 'hi' : (val <= 2 ? 'lo' : 'mid')}">${lbl}${val}</span>`;
    const mkScout = (cls, sideLbl, team, spName, del) => `
      <div class="scout-card ${cls}">
        <div class="scout-head">
          <span style="color:${cls === 'home' ? '#fde047' : '#38bdf8'}">${sideLbl} ${team.code} ${team.shortName}</span>
          <span style="font-size:11px;color:#cbd5e1;">先發:${spName} <strong style="color:#fde047;">[${del.icon}${del.short}]</strong></span>
        </div>
        <div class="scout-stats">
          ${chip('力', team.ratings.pwr)}${chip('速', team.ratings.spd)}${chip('守', team.ratings.fld)}${chip('投', team.ratings.pit)}
        </div>
        <div class="scout-aura">${team.tag}｜${team.auraSummary}</div>
      </div>
    `;
    const descBox = $('team-matchup-desc');
    descBox.className = 'scout-grid';
    descBox.innerHTML =
      mkScout('home', '[1P]', ht, mySp.name, myDel) +
      mkScout('away', Net.role !== 'offline' ? '[連線]' : '[CPU]', at, foeSp.name, foeDel);

    document.querySelectorAll('#inning-seg .seg-btn').forEach(b => {
      b.classList.toggle('active', Number(b.dataset.val) === state.innings);
    });
    document.querySelectorAll('#magic-seg .seg-btn').forEach(b => {
      b.classList.toggle('active', (b.dataset.val === '1') === state.magicMode);
    });
  }

  // =========================================================================
  // Top Bar, Lobby & Modal Bindings
  // =========================================================================
  function bindTopBar() {
    $('btn-bgm').addEventListener('click', () => {
      const on = Audio.toggleBgm();
      $('btn-bgm').textContent = on ? '🎵 BGM：開' : '🎵 BGM：關';
    });

    const cheerBtn = $('btn-cheer-toggle');
    if (cheerBtn) {
      cheerBtn.addEventListener('click', () => {
        Audio.playUiClick();
        state.showCheer = !state.showCheer;
        cheerBtn.textContent = state.showCheer ? '📣 啦啦隊：開' : '📣 啦啦隊：關';
        updateCheerVisibility();
      });
    }

    $('btn-head-mode').addEventListener('click', () => {
      Audio.playUiClick();
      state.usePhotoHeads = !state.usePhotoHeads;
      state.renderer.usePhotoHeads = state.usePhotoHeads;
      updateAvatarUI();
    });

    $('btn-touch-toggle').addEventListener('click', () => {
      Audio.playUiClick();
      state.showTouch = !state.showTouch;
      $('touch-controls').classList.toggle('show', state.showTouch && state.inMatch);
      $('stage-screen').classList.toggle('with-touch', state.showTouch);
    });

    const fsBtn = $('btn-fullscreen');
    if (fsBtn) {
      fsBtn.addEventListener('click', () => {
        Audio.playUiClick();
        if (!document.fullscreenElement) {
          document.documentElement.requestFullscreen && document.documentElement.requestFullscreen().catch(() => {});
        } else {
          document.exitFullscreen && document.exitFullscreen().catch(() => {});
        }
      });
    }

    const assetsBtn = $('btn-assets');
    if (assetsBtn) {
      assetsBtn.addEventListener('click', () => {
        Audio.playUiClick();
        openAssetModal();
      });
    }

    const promoBtn = $('btn-promo');
    if (promoBtn) {
      promoBtn.addEventListener('click', () => {
        Audio.playUiClick();
        showPromoVideo();
      });
    }

    const previewBtn = $('btn-preview-fx');
    if (previewBtn) {
      previewBtn.addEventListener('click', () => {
        Audio.unlock();
        Audio.playUiClick();
        openPreviewModal();
      });
    }

    $('btn-avatar-upload').addEventListener('click', () => {
      Audio.playUiClick();
      $('avatar-file-input').click();
    });

    const clearAvatarBtn = $('btn-avatar-clear');
    if (clearAvatarBtn) {
      clearAvatarBtn.addEventListener('click', () => {
        Audio.playUiClick();
        state.myAvatarUrl = null;
        state.renderer.setCustomAvatar(Net.role === 'client' ? 'away' : 'home', null);
        try { localStorage.removeItem('osbb_custom_avatar'); } catch (e) {}
        if ($('avatar-file-input')) $('avatar-file-input').value = '';
        if (Net.role !== 'offline') Net.sendAvatar(null);
        updateAvatarUI();
        alert('已清除自訂大頭照並恢復預設角色！');
      });
    }

    $('avatar-file-input').addEventListener('change', (ev) => {
      const file = ev.target.files && ev.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const c = document.createElement('canvas');
          c.width = 128; c.height = 128;
          const g = c.getContext('2d');
          const minS = Math.min(img.width, img.height);
          const sx = (img.width - minS) / 2;
          const sy = (img.height - minS) / 3;
          g.drawImage(img, sx, sy, minS, minS, 0, 0, 128, 128);
          const dataUrl = c.toDataURL('image/jpeg', 0.82);
          state.myAvatarUrl = dataUrl;
          state.renderer.setCustomAvatar(Net.role === 'client' ? 'away' : 'home', dataUrl);
          // Auto-switch to Photo-Face mode on upload so user sees it immediately, while still freely toggleable back to Q-Chibi!
          state.usePhotoHeads = true;
          state.renderer.usePhotoHeads = true;
          try { localStorage.setItem('osbb_custom_avatar', dataUrl); } catch (e) {}
          if (Net.role !== 'offline') Net.sendAvatar(dataUrl);
          ev.target.value = '';
          updateAvatarUI();
          alert('大頭照裁切完成！已自動切為「真人臉」套用（可隨時按「頭像」切回實況Q版，或按「清除照片」移除）。');
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function bindLobbyControls() {
    document.querySelectorAll('#inning-seg .seg-btn').forEach(b => {
      b.addEventListener('click', () => {
        Audio.playUiClick();
        state.innings = Number(b.dataset.val);
        if (Net.role === 'host') Net.updateLobby({ innings: state.innings });
        updateLobbyUI();
      });
    });

    document.querySelectorAll('#magic-seg .seg-btn').forEach(b => {
      b.addEventListener('click', () => {
        Audio.playUiClick();
        state.magicMode = b.dataset.val === '1';
        if (Net.role === 'host') Net.updateLobby({ magicMode: state.magicMode });
        updateLobbyUI();
      });
    });

    const spSel = $('home-pitcher-select');
    if (spSel) {
      spSel.value = state.homePitcherId;
      spSel.addEventListener('change', () => {
        Audio.playUiClick();
        state.homePitcherId = spSel.value;
        state.homeCloserId = state.homePitcherId === 'catboss' ? 'blaze' : 'catboss';
        updateLobbyUI();
      });
    }

    $('btn-start-game').addEventListener('click', () => {
      Audio.unlock();
      Audio.playUiClick();
      const baseOpts = {
        homeTeam: state.homeTeam,
        awayTeam: state.awayTeam,
        homePitcherId: state.homePitcherId,
        homeCloserId: state.homeCloserId,
        totalInnings: state.innings,
        magicMode: state.magicMode
      };
      if (Net.role === 'host') {
        const opts = { ...baseOpts, gameMode: 'online_host' };
        Net.sendStart(opts);
        startMatch(opts);
      } else if (Net.role === 'client') {
        alert('已連線！請等待房主點擊「PLAY BALL 開打」。');
      } else {
        startMatch({ ...baseOpts, gameMode: '1p' });
      }
    });

    const practiceBtn = $('btn-start-practice');
    if (practiceBtn) {
      practiceBtn.addEventListener('click', () => {
        Audio.unlock();
        Audio.playUiClick();
        hidePromoVideo();
        // Direct entry into Batting Practice: zero opening ceremony, zero CGs, zero cheerleaders!
        launchMatchNow({
          homeTeam: state.homeTeam,
          awayTeam: state.awayTeam,
          homePitcherId: state.homePitcherId,
          homeCloserId: state.homeCloserId,
          totalInnings: 9,
          magicMode: state.practiceSpeed === 'magic',
          gameMode: 'practice',
          practiceSpeed: state.practiceSpeed
        });
      });
    }

    const practiceSpdBtn = $('btn-practice-speed');
    if (practiceSpdBtn) {
      const order = ['slow', 'normal', 'magic'];
      const labels = { slow: '🎯 球速：慢速好打', normal: '🎯 球速：正常實戰', magic: '🎯 球速：魔球特訓' };
      practiceSpdBtn.addEventListener('click', () => {
        Audio.playUiClick();
        const nextIdx = (order.indexOf(state.practiceSpeed) + 1) % order.length;
        state.practiceSpeed = order[nextIdx];
        practiceSpdBtn.textContent = labels[state.practiceSpeed];
        if (state.sim && state.sim.isPractice) {
          state.sim.setPracticeSpeed(state.practiceSpeed);
        }
      });
    }

    // P2P room controls
    $('btn-create-room').addEventListener('click', () => {
      Audio.playUiClick();
      Net.createRoom({
        homeTeam: state.homeTeam,
        awayTeam: state.awayTeam,
        innings: state.innings,
        magicMode: state.magicMode,
        nick: $('p2p-nick').value || '房主'
      }, state.myAvatarUrl);
    });

    $('btn-join-room').addEventListener('click', () => {
      Audio.playUiClick();
      Net.joinRoom($('p2p-room-input').value, {
        awayTeam: state.awayTeam,
        nick: $('p2p-nick').value || '客隊同事'
      }, state.myAvatarUrl);
    });

    $('btn-copy-link').addEventListener('click', () => {
      if (!Net.roomCode) return;
      const url = `${location.origin}${location.pathname}?room=${Net.roomCode}`;
      if (navigator.clipboard) {
        navigator.clipboard.writeText(url).then(() => {
          $('p2p-status').textContent = `已複製邀請連結（房號 ${Net.roomCode}）！丟進 Line 即可開打。`;
        });
      }
    });

    // In-game toolbar
    $('btn-sub-pitcher').addEventListener('click', () => {
      if (!state.inMatch || Net.role === 'client') return;
      const mySide = 1;
      const ok = state.sim.substitutePitcher(mySide);
      if (!ok) {
        alert('僅能於「我方守備＋投球準備」時換上王牌終結者（胖虎部長／牛棚），或終結者已在場上！');
      }
    });

    $('btn-back-lobby').addEventListener('click', () => {
      Audio.playUiClick();
      exitMatch();
    });

    $('btn-rematch').addEventListener('click', () => {
      Audio.playUiClick();
      startMatch({
        homeTeam: state.homeTeam,
        awayTeam: state.awayTeam,
        homePitcherId: state.homePitcherId,
        homeCloserId: state.homeCloserId,
        totalInnings: state.innings,
        magicMode: state.magicMode,
        gameMode: Net.role === 'host' ? 'online_host' : state.gameMode
      });
    });

    $('btn-gameover-lobby').addEventListener('click', () => {
      Audio.playUiClick();
      exitMatch();
    });

    $('modal-close').addEventListener('click', () => {
      $('modal-backdrop').classList.add('hidden');
    });
    $('modal-backdrop').addEventListener('click', (e) => {
      if (e.target === $('modal-backdrop')) $('modal-backdrop').classList.add('hidden');
    });
    const epicClose = $('epic-close');
    if (epicClose) epicClose.addEventListener('click', () => hideEpicCinematic(false));

    const trioOv = $('trio-show-overlay');
    if (trioOv) trioOv.addEventListener('click', hideTrioShow);
    const trioSkip = $('btn-trio-skip');
    if (trioSkip) trioSkip.addEventListener('click', (e) => { e.stopPropagation(); hideTrioShow(); });
    const openingOv = $('opening-overlay');
    if (openingOv) openingOv.addEventListener('click', finishOpeningAndStart);
  }

  // =========================================================================
  // Opening Ceremony Cheerleader Splash + Sideline 360° Spin & Trio Stage Show!
  // =========================================================================
  const CHEER_SPRITES = {
    left: {
      idle: 'assets/cheer/cheer_left.png?v=15',
      celebrate: 'assets/cheer/cheer_left_celebrate.png?v=1',
      spin: [
        'assets/cheer/cheer_left_front.png?v=1',
        'assets/cheer/cheer_left_sideR.png?v=1',
        'assets/cheer/cheer_left_back.png?v=1',
        'assets/cheer/cheer_left_sideL.png?v=1'
      ]
    },
    right: {
      idle: 'assets/cheer/cheer_right.png?v=15',
      celebrate: 'assets/cheer/cheer_right_celebrate.png?v=1',
      spin: [
        'assets/cheer/cheer_right_front.png?v=1',
        'assets/cheer/cheer_right_sideL.png?v=1',
        'assets/cheer/cheer_right_back.png?v=1',
        'assets/cheer/cheer_right_sideR.png?v=1'
      ]
    },
    trio: 'assets/cheer/cheer_trio_show.png?v=1',
    trio2: 'assets/cheer/cheer_trio_show_2.png?v=1'
  };

  function preloadCheerSprites() {
    const urls = [
      CHEER_SPRITES.left.idle, CHEER_SPRITES.left.celebrate, ...CHEER_SPRITES.left.spin,
      CHEER_SPRITES.right.idle, CHEER_SPRITES.right.celebrate, ...CHEER_SPRITES.right.spin,
      CHEER_SPRITES.trio, CHEER_SPRITES.trio2
    ];
    for (const u of urls) { const im = new Image(); im.src = u; }
  }

  function resetSidelineSprites() {
    if (state.cheerSpinTimer) { clearInterval(state.cheerSpinTimer); state.cheerSpinTimer = null; }
    const imgL = $('cheer-img-left');
    const imgR = $('cheer-img-right');
    const cl = $('cheer-left');
    const cr = $('cheer-right');
    if (imgL) imgL.src = CHEER_SPRITES.left.idle;
    if (imgR) imgR.src = CHEER_SPRITES.right.idle;
    if (cl) cl.classList.remove('cheering', 'tense', 'spinning');
    if (cr) cr.classList.remove('cheering', 'tense', 'spinning');
  }

  function updateCheerVisibility() {
    const isPractice = !!(state.sim && state.sim.isPractice);
    const show = state.inMatch && state.showCheer && !isPractice;
    const cl = $('cheer-left');
    const cr = $('cheer-right');
    if (cl) cl.classList.toggle('hidden', !show);
    if (cr) cr.classList.toggle('hidden', !show);
  }

  // animStyle: 'spin' (360deg turnaround spin -> jumping/heart celebrate pose!), 'pose' (instant celebrate pose), or 'idle'
  function triggerSidelineCheer(mode, leftMsg, rightMsg, durMs, animStyle) {
    if (!state.inMatch || !state.showCheer || (state.sim && state.sim.isPractice)) return;
    const cl = $('cheer-left');
    const cr = $('cheer-right');
    const bl = $('cheer-bubble-left');
    const br = $('cheer-bubble-right');
    const imgL = $('cheer-img-left');
    const imgR = $('cheer-img-right');
    if (!cl || !cr) return;

    if (state.cheerBurstTimer) clearTimeout(state.cheerBurstTimer);
    if (state.cheerSpinTimer) { clearInterval(state.cheerSpinTimer); state.cheerSpinTimer = null; }
    cl.classList.remove('cheering', 'tense', 'spinning');
    cr.classList.remove('cheering', 'tense', 'spinning');

    if (bl && leftMsg) { bl.textContent = leftMsg; bl.classList.remove('hidden'); }
    if (br && rightMsg) { br.textContent = rightMsg; br.classList.remove('hidden'); }

    const style = animStyle || (mode === 'cheering' ? 'pose' : 'idle');
    if (style === 'spin' && imgL && imgR) {
      // 360-degree turnaround spin (Front -> Side -> Back -> Side -> Celebration Pose!)
      cl.classList.add('spinning');
      cr.classList.add('spinning');
      let step = 0;
      imgL.src = CHEER_SPRITES.left.spin[0];
      imgR.src = CHEER_SPRITES.right.spin[0];
      state.cheerSpinTimer = setInterval(() => {
        step++;
        if (step < 4) {
          imgL.src = CHEER_SPRITES.left.spin[step];
          imgR.src = CHEER_SPRITES.right.spin[step];
        } else {
          clearInterval(state.cheerSpinTimer);
          state.cheerSpinTimer = null;
          cl.classList.remove('spinning');
          cr.classList.remove('spinning');
          cl.classList.add('cheering');
          cr.classList.add('cheering');
          imgL.src = CHEER_SPRITES.left.celebrate;
          imgR.src = CHEER_SPRITES.right.celebrate;
        }
      }, 120);
    } else if (style === 'pose' && imgL && imgR) {
      if (mode) { cl.classList.add(mode); cr.classList.add(mode); }
      imgL.src = CHEER_SPRITES.left.celebrate;
      imgR.src = CHEER_SPRITES.right.celebrate;
    } else {
      if (mode) { cl.classList.add(mode); cr.classList.add(mode); }
      if (imgL) imgL.src = CHEER_SPRITES.left.idle;
      if (imgR) imgR.src = CHEER_SPRITES.right.idle;
    }

    state.cheerBurstTimer = setTimeout(() => {
      resetSidelineSprites();
      if (bl) bl.classList.add('hidden');
      if (br) br.classList.add('hidden');
      state.cheerBurstTimer = null;
    }, durMs || 2600);
  }

  function showTrioCheerShow(title, subtitle, pillText) {
    const ov = $('trio-show-overlay');
    const bar = $('trio-bar');
    if (!ov) return;
    if (state.trioShowTimer) clearTimeout(state.trioShowTimer);

    state.trioPaused = true;
    state.trioStartMs = performance.now();
    state.keys.Space = false;
    state.keyLatch = {};

    if ($('trio-show-pill')) $('trio-show-pill').textContent = pillText || '🌟 中場啦啦隊三人合體應援秀！';
    if ($('trio-show-title')) $('trio-show-title').textContent = title || '加油！加油！全壘打！！🔥';
    if ($('trio-show-sub')) $('trio-show-sub').textContent = subtitle || '決戰下半場即將開打！';

    ov.classList.remove('hidden');
    if (bar) {
      bar.classList.remove('running');
      void bar.offsetWidth;
      bar.classList.add('running');
    }

    Audio.playHomeRunFanfare();
    spawnEpicParticles(['#fde047', '#f472b6', '#38bdf8', '#ef4444', '#ffffff'], 42);

    // Rhythmic 2-frame formation dance swap every 650ms!
    if (state.trioDanceTimer) clearInterval(state.trioDanceTimer);
    const frameEl = $('trio-stage-frame');
    if (frameEl) {
      frameEl.classList.remove('frame-b');
      state.trioDanceTimer = setInterval(() => {
        frameEl.classList.toggle('frame-b');
      }, 650);
    }

    state.trioShowTimer = setTimeout(() => {
      hideTrioShow();
    }, 3800);
  }

  function hideTrioShow() {
    if (state.trioShowTimer) { clearTimeout(state.trioShowTimer); state.trioShowTimer = null; }
    if (state.trioDanceTimer) { clearInterval(state.trioDanceTimer); state.trioDanceTimer = null; }
    const frameEl = $('trio-stage-frame');
    if (frameEl) frameEl.classList.remove('frame-b');
    state.trioPaused = false;
    state.lastTime = performance.now();
    const ov = $('trio-show-overlay');
    if (ov) ov.classList.add('hidden');
  }

  function stopVictoryDance() {
    if (state.victoryDanceTimer) { clearInterval(state.victoryDanceTimer); state.victoryDanceTimer = null; }
    const trioWin = $('gameover-trio-wrap');
    if (trioWin) trioWin.classList.remove('frame-b');
  }

  function playOpeningCeremony(opts) {
    const ov = $('opening-overlay');
    const bar = $('opening-bar');
    if (!ov) {
      launchMatchNow(opts);
      return;
    }
    if (state.openingTimer) clearTimeout(state.openingTimer);
    state.openingPendingOpts = opts;

    const ht = D.getTeam(opts.homeTeam);
    const at = D.getTeam(opts.awayTeam);
    const mySp = D.getChar(opts.homePitcherId || 'bossk');
    const foeSp = D.getChar(at.rivalPitcherId);
    $('opening-matchup').innerHTML =
      `<span style="color:#38bdf8">${at.code} ${at.name}</span> <span style="color:#fde047;margin:0 8px;">VS</span> <span style="color:#fb7185">${ht.code} ${ht.name}</span>`;
    $('opening-pitchers').textContent =
      `先發投手對決：${foeSp.name} vs ${mySp.name} ｜ ${opts.totalInnings} 局賽制 ｜ ${opts.magicMode ? '社畜魔球模式' : '純 1983 經典模式'}`;

    ov.classList.remove('hidden');
    if (bar) {
      bar.classList.remove('running');
      void bar.offsetWidth;
      bar.classList.add('running');
    }

    Audio.playPlayBall();
    spawnEpicParticles(['#fde047', '#ef4444', '#38bdf8', '#f472b6', '#ffffff'], 36);

    state.openingTimer = setTimeout(() => {
      finishOpeningAndStart();
    }, 3300);
  }

  function finishOpeningAndStart() {
    if (state.openingTimer) { clearTimeout(state.openingTimer); state.openingTimer = null; }
    const ov = $('opening-overlay');
    if (ov) ov.classList.add('hidden');
    const opts = state.openingPendingOpts;
    state.openingPendingOpts = null;
    if (opts) launchMatchNow(opts);
  }

  // =========================================================================
  // Dragon-King-Tier 8-Scene 6-Second Epic Cinematic + Scheme B HSL Recolor!
  // =========================================================================
  function preloadEpicCGs() {
    preloadCheerSprites();
    if (!D.EPIC_SCENES) return;
    for (const sc of Object.values(D.EPIC_SCENES)) {
      const img = new Image();
      img.onload = () => { state.cgImages[sc.id] = img; };
      img.src = sc.src + '?v=34';
    }
  }

  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h = 0, s = 0;
    const l = (max + min) / 2;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
    }
    return [h, s, l];
  }

  function hslToRgb(h, s, l) {
    h = ((h % 360) + 360) % 360;
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = l - c / 2;
    let r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; }
    else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; }
    else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; }
    else { r = c; b = x; }
    return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
  }

  function getRecoloredCG(sceneId, teamCode) {
    const sc = D.EPIC_SCENES && D.EPIC_SCENES[sceneId];
    const img = state.cgImages[sceneId];
    if (!img) return null;
    if (!sc || !sc.recolorBlue || !teamCode || teamCode === 'D') return img;

    const cacheKey = `${sceneId}_${teamCode}`;
    if (state.cgRecolorCache[cacheKey]) return state.cgRecolorCache[cacheKey];

    const cfg = (D.TEAM_RECOLOR && D.TEAM_RECOLOR[teamCode]) || null;
    if (!cfg) return img;

    const off = document.createElement('canvas');
    off.width = img.naturalWidth || img.width;
    off.height = img.naturalHeight || img.height;
    const octx = off.getContext('2d');
    octx.drawImage(img, 0, 0);
    try {
      const imgData = octx.getImageData(0, 0, off.width, off.height);
      const d = imgData.data;
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i], g = d[i + 1], b = d[i + 2];
        if (b < r + 18 || b < g + 8) continue;
        const [h, s, l] = rgbToHsl(r, g, b);
        if (h >= 198 && h <= 248 && s >= 0.28 && l >= 0.14 && l <= 0.80) {
          const newH = cfg.targetHue + (h - 222) * 0.35;
          const newS = Math.min(1, s * cfg.satMul);
          const newL = Math.max(0.08, Math.min(0.92, l * cfg.lightMul));
          const [nr, ng, nb] = hslToRgb(newH, newS, newL);
          d[i] = nr; d[i + 1] = ng; d[i + 2] = nb;
        }
      }
      octx.putImageData(imgData, 0, 0);
      state.cgRecolorCache[cacheKey] = off;
      return off;
    } catch (e) {
      return img;
    }
  }

  function spawnEpicParticles(colors, count) {
    for (let i = 0; i < count; i++) {
      const el = document.createElement('div');
      el.className = 'fx-particle';
      const col = colors[i % colors.length];
      el.style.backgroundColor = col;
      el.style.color = col;
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
      const dist = 160 + Math.random() * 380;
      el.style.setProperty('--dx', `${Math.round(Math.cos(ang) * dist)}px`);
      el.style.setProperty('--dy', `${Math.round(Math.sin(ang) * dist)}px`);
      el.style.width = `${7 + Math.random() * 9}px`;
      el.style.height = el.style.width;
      document.body.appendChild(el);
      setTimeout(() => el.remove(), 1000);
    }
  }

  function enqueueEpicCinematic(data) {
    if (state.epicPaused && state.epicData) {
      // Queue sequential showdown card (e.g., Power Swing -> Magic Pitch back-to-back!)
      if (state.epicQueue.length < 2) {
        state.epicQueue.push(data);
      }
      return;
    }
    showEpicCinematic(data);
  }

  function showEpicCinematic(data) {
    const popup = $('epic-popup');
    const vig = $('epic-vignette');
    const card = $('epic-card');
    const bar = $('epic-timer-bar');
    if (!popup || !card) return;

    if (state.epicTimer) { clearTimeout(state.epicTimer); state.epicTimer = null; }
    if (state.epicRafId) { cancelAnimationFrame(state.epicRafId); state.epicRafId = 0; }

    const sc = (D.EPIC_SCENES && D.EPIC_SCENES[data.kind]) || D.EPIC_SCENES.homerun;
    const ch = D.getChar(data.charId);
    const team = D.getTeam(data.teamCode || state.homeTeam);
    const theme = `theme-${sc.theme || 'gold'}`;
    const durMs = data.durationMs || sc.durationMs || 6000;

    state.epicData = { ...data, sceneId: sc.id, teamCode: team.code, durMs, startMs: performance.now() };
    state.epicPaused = true;
    // Clear Space / buffered keys immediately so baserunning taps never dismiss the CG on frame 1!
    state.keys.Space = false;
    state.keyLatch = {};

    vig.className = `epic-vignette ${theme}`;
    card.className = `epic-card ${theme}`;
    $('epic-badge').textContent = data.badge || sc.badge;
    $('epic-actor-name').textContent = data.title || `${ch.name}（${ch.title}）`;
    $('epic-stamp').textContent = data.stampText || sc.stamp;
    $('epic-quote').textContent = `「${data.quote || ''}」`;
    $('epic-sub').textContent = data.subtitle || '';
    const durHint = $('epic-dur-hint');
    if (durHint) durHint.textContent = `⏱ ${(durMs / 1000).toFixed(durMs % 1000 === 0 ? 0 : 1)} 秒自動關閉（比賽已暫停）`;

    const tag = $('epic-team-tag');
    tag.textContent = `${team.code} ${team.name}`;
    tag.style.background = team.primary;

    const av = $('epic-avatar');
    if (ch.portrait) {
      av.src = ch.portrait + '?v=1';
      av.style.display = 'block';
    } else {
      av.style.display = 'none';
    }

    popup.classList.remove('hidden');
    vig.classList.remove('hidden');

    bar.classList.remove('running');
    bar.style.animationDuration = `${(durMs / 1000).toFixed(2)}s`;
    void bar.offsetWidth;
    bar.classList.add('running');

    const shell = document.querySelector('.game-shell');
    if (shell) {
      shell.classList.remove('shake-epic');
      void shell.offsetWidth;
      shell.classList.add('shake-epic');
    }
    spawnEpicParticles(sc.particles || ['#fde047', '#f97316', '#ffffff'], 50);

    if (sc.id === 'grandslam' || sc.id === 'homerun') Audio.playEpicHomeRun();
    else Audio.playClutchStrikeout();

    const drawLoop = (now) => {
      if (!state.epicData) return;
      renderEpicCGCanvas(state.epicData, (now - state.epicData.startMs) / 1000);
      state.epicRafId = requestAnimationFrame(drawLoop);
    };
    state.epicRafId = requestAnimationFrame(drawLoop);

    state.epicTimer = setTimeout(() => {
      hideEpicCinematic(false);
    }, durMs);
  }

  function hideEpicCinematic(clearQueue) {
    if (state.epicTimer) { clearTimeout(state.epicTimer); state.epicTimer = null; }
    if (state.epicRafId) { cancelAnimationFrame(state.epicRafId); state.epicRafId = 0; }
    if (clearQueue) state.epicQueue = [];

    // If a counter-showdown CG is queued (e.g., Magic Pitch vs Power Swing!), play it immediately next!
    if (!clearQueue && state.epicQueue.length > 0) {
      const nextCard = state.epicQueue.shift();
      showEpicCinematic(nextCard);
      return;
    }

    state.epicData = null;
    state.epicPaused = false;
    state.lastTime = performance.now();
    const popup = $('epic-popup');
    const vig = $('epic-vignette');
    if (popup) popup.classList.add('hidden');
    if (vig) vig.classList.add('hidden');
  }

  function renderEpicCGCanvas(data, t) {
    const canvas = $('epic-cg-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const cg = getRecoloredCG(data.sceneId, data.teamCode);

    if (cg) {
      const iw = cg.naturalWidth || cg.width;
      const ih = cg.naturalHeight || cg.height;
      const targetH = 540;
      const targetW = Math.round((iw / ih) * targetH);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(cg, 0, 0, canvas.width, canvas.height);

      const sweep = ((t * 0.75) % 1.8) - 0.4;
      if (sweep >= 0 && sweep <= 1.2) {
        const grad = ctx.createLinearGradient(
          canvas.width * (sweep - 0.25), 0,
          canvas.width * (sweep + 0.15), canvas.height * 0.6
        );
        grad.addColorStop(0, 'rgba(255,255,255,0)');
        grad.addColorStop(0.5, 'rgba(254, 240, 138, 0.22)');
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      return;
    }

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#fde047';
    ctx.font = '900 26px "Microsoft JhengHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('載入名場面 CG 中…', canvas.width / 2, canvas.height / 2);
  }

  function openCharModal(ch) {
    $('modal-title').textContent = `${ch.name}（${ch.title}）— ${ch.posLabel}`;
    $('modal-body').innerHTML = `
      <div style="display:flex;gap:14px;align-items:center;margin-bottom:12px;">
        <img src="${ch.portrait}?v=1" style="width:90px;height:90px;border-radius:14px;object-fit:cover;object-position:top center;border:2px solid #fde047;" />
        <div style="font-size:13px;line-height:1.6;">
          <div><strong>定位：</strong>${ch.role}（${ch.bats === 'L' ? '左打' : '右打'}）</div>
          <div><strong>專屬魔球：</strong><span style="color:${ch.superPitch.color};font-weight:800;">${ch.superPitch.name}</span>（${ch.superPitch.speedKmh} Km/h）</div>
          <div style="color:#cbd5e1;font-style:italic;">「${ch.superPitch.quote}」</div>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;font-size:12px;text-align:center;">
        <div class="panel-box">力量 POW<br><strong style="font-size:16px;color:#fde047">${ch.stats.pow}</strong></div>
        <div class="panel-box">巧打 TEC<br><strong style="font-size:16px;color:#38bdf8">${ch.stats.tec}</strong></div>
        <div class="panel-box">控球 CTL<br><strong style="font-size:16px;color:#a78bfa">${ch.stats.ctl}</strong></div>
        <div class="panel-box">速度 SPD<br><strong style="font-size:16px;color:#4ade80">${ch.stats.spd}</strong></div>
        <div class="panel-box">守備 CAT<br><strong style="font-size:16px;color:#fb923c">${ch.stats.cat}</strong></div>
        <div class="panel-box">體力 HP/DEF<br><strong style="font-size:16px;color:#f43f5e">${ch.stats.hp}/${ch.stats.def}</strong></div>
      </div>
    `;
    $('modal-backdrop').classList.remove('hidden');
  }

  function triggerPreviewEpic(kind, charId, teamCode) {
    Audio.unlock();
    const sc = (D.EPIC_SCENES && D.EPIC_SCENES[kind]) || D.EPIC_SCENES.homerun;
    const defaultChars = {
      grandslam: 'bossk',
      homerun: 'blaze',
      clutch_k: 'bossk',
      dive_outfield: 'wind',
      dive_infield: 'tiger',
      home_tag: 'rock',
      caught_stealing: 'rock',
      double_play: 'brain',
      power_swing: 'blaze',
      magic_pitch: 'bossk'
    };
    const pickedId = charId || defaultChars[sc.id] || 'blaze';
    const ch = D.getChar(pickedId);
    const tc = teamCode || state.homeTeam;
    const sampleQuotes = {
      grandslam: '滿貫全壘打！！全場歡呼、啦啦隊衝出來獻吻啦！',
      homerun: (ch.quotes && ch.quotes.homerun && ch.quotes.homerun[0]) || '直飛看台的特大號全壘打！',
      clutch_k: (ch.quotes && ch.quotes.strikeout && ch.quotes.strikeout[0]) || '2出局關鍵三振！直接抓下第 3 出局安全下莊！',
      dive_outfield: '外野超人飛撲美技接殺！這球休想落地！',
      dive_infield: '內野極限滑接攔截！強襲球照樣沒收！',
      home_tag: '本壘大門緊閉！極限觸殺擋下關鍵得分！',
      caught_stealing: '別想盜壘！捕手雷射肩狙殺出局！',
      double_play: '1出局完美策動雙殺打！直接3出局交換守備！',
      power_swing: '必殺強振發動！這球我要直接送出外野大牆！！',
      magic_pitch: (ch.superPitch && ch.superPitch.quote) || '接下我這記秘傳魔球吧！！'
    };
    showEpicCinematic({
      kind: sc.id,
      charId: ch.id,
      teamCode: tc,
      badge: sc.badge,
      title: `${ch.name}（${ch.title}）`,
      subtitle: sc.recolorBlue ? `已依隊伍 [${tc}] 自動動態換色（方案 B）` : sc.label,
      quote: sampleQuotes[sc.id],
      stampText: (sc.id === 'clutch_k' && ch.superPitch && ch.superPitch.stampText) || sc.stamp
    });
  }

  function openPreviewModal() {
    $('modal-title').textContent = '🎬 八大名場面 6 秒 CG 演出鑑賞（支援 6 色自動換衣）';
    const charOpts = D.CHARACTERS.map(c => `<option value="${c.id}">${c.name}（${c.title}）</option>`).join('');
    const teamOpts = D.TEAMS.map(t => `<option value="${t.code}">${t.code} ${t.name}</option>`).join('');
    const sceneBtns = Object.values(D.EPIC_SCENES).map(sc => `
      <button class="btn ${sc.recolorBlue ? 'btn-sky' : ''}" data-scene="${sc.id}" style="text-align:left;padding:9px 10px;">
        <div style="font-weight:900;">${sc.label}</div>
        <div style="font-size:11px;opacity:0.8;">${sc.recolorBlue ? '🎨 支援 6 色球衣動態換色' : '✨ 全 6 隊通用百搭'}</div>
      </button>
    `).join('');

    $('modal-body').innerHTML = `
      <p style="margin:0 0 10px;font-size:12px;color:#cbd5e1;line-height:1.6;">
        每張名場面演出展示 <strong>6 秒</strong>（期間暫停比賽），隨時按 <code>空白鍵</code> 或點 <code>✕</code> 取消；比賽中亦可按 <code>F8</code>/<code>F9</code> 快速預覽。
      </p>
      <div style="display:flex;gap:10px;margin-bottom:12px;flex-wrap:wrap;align-items:center;">
        <label style="font-size:12px;">角色：<select id="preview-char-sel" class="text-input" style="width:165px;">${charOpts}</select></label>
        <label style="font-size:12px;">隊色：<select id="preview-team-sel" class="text-input" style="width:140px;">${teamOpts}</select></label>
      </div>
      <div class="preview-grid">${sceneBtns}</div>
      <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap;">
        <button id="btn-prev-trio" class="btn btn-gold btn-sm" style="flex:1;">🌟 預覽三人合體舞台秀</button>
        <button id="btn-prev-spin" class="btn btn-primary btn-sm" style="flex:1;">💃 測試場邊轉圈＋愛心跳躍應援</button>
      </div>
    `;
    $('preview-char-sel').value = 'bossk';
    $('preview-team-sel').value = state.homeTeam;
    $('modal-body').querySelectorAll('[data-scene]').forEach(btn => {
      btn.addEventListener('click', () => {
        const cid = $('preview-char-sel').value;
        const tc = $('preview-team-sel').value;
        $('modal-backdrop').classList.add('hidden');
        triggerPreviewEpic(btn.dataset.scene, cid, tc);
      });
    });
    const prevTrio = $('btn-prev-trio');
    if (prevTrio) {
      prevTrio.addEventListener('click', () => {
        $('modal-backdrop').classList.add('hidden');
        showTrioCheerShow('🌟 三位啦啦隊合體應援秀！！', '粉藍愛心 × 黑金跳躍 × 紅衣82號 — 全場熱血沸騰！🔥', '✨ 特別舞台秀預覽');
      });
    }
    const prevSpin = $('btn-prev-spin');
    if (prevSpin) {
      prevSpin.addEventListener('click', () => {
        $('modal-backdrop').classList.add('hidden');
        if (!state.inMatch) {
          alert('開賽進入球場後，打安打／得分／全壘打就會看到左右兩側啦啦隊原地 360° 轉圈＋換跳躍／愛心慶祝動作喔！');
        } else {
          triggerSidelineCheer('cheering', '轉圈跳躍應援！！🔥', '送你大愛心！！💖', 3200, 'spin');
        }
      });
    }
    $('modal-backdrop').classList.remove('hidden');
  }

  function openAssetModal() {
    $('modal-title').textContent = '🖼️ 圖資與球場素材清單';
    const wrap = document.createElement('div');
    wrap.className = 'asset-list';
    for (const item of D.ASSET_MANIFEST) {
      const row = document.createElement('div');
      row.className = 'asset-row';
      row.innerHTML = `<span>${item.label}</span><span class="badge-miss">檢查中…</span>`;
      const probe = new Image();
      probe.onload = () => { row.lastChild.className = 'badge-ok'; row.lastChild.textContent = '✓ 已載入'; };
      probe.onerror = () => { row.lastChild.className = 'badge-miss'; row.lastChild.textContent = '✗ 缺檔'; };
      probe.src = item.src + '?v=1';
      wrap.appendChild(row);
    }
    $('modal-body').innerHTML = '';
    $('modal-body').appendChild(wrap);
    $('modal-backdrop').classList.remove('hidden');
  }

  // =========================================================================
  // Match Lifecycle & 60Hz Simulation Loop
  // =========================================================================
  // =========================================================================
  // Silent Arcade Attract-Mode: Promo Video -> Resumable 10s Team Showcase!
  // =========================================================================
  function bindPromoAttractMode() {
    const ov = $('promo-overlay');
    const vid = $('promo-video');
    const scCard = $('showcase-card');
    const nextBtn = $('btn-sc-next');
    const closeBtn = $('btn-sc-close');

    if (ov) {
      ov.addEventListener('click', (e) => {
        if (e.target === ov || e.target === vid || (e.target.closest && e.target.closest('#promo-video-wrap'))) {
          hidePromoVideo();
        }
      });
    }
    if (scCard) {
      scCard.addEventListener('click', (e) => {
        if (e.target === nextBtn || e.target === closeBtn) return;
        e.stopPropagation();
        hidePromoVideo();
      });
    }
    if (nextBtn) {
      nextBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        Audio.playUiClick();
        showNextTeamShowcaseCard();
      });
    }
    if (closeBtn) {
      closeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        hidePromoVideo();
      });
    }
    if (vid) {
      vid.addEventListener('ended', () => {
        if (state.promoActive && state.promoStage === 'video') {
          showNextTeamShowcaseCard();
        }
      });
    }

    const resetIdle = () => {
      if (state.promoActive) return;
      scheduleIdlePromo();
    };
    ['pointerdown', 'pointermove', 'keydown', 'touchstart'].forEach(ev => {
      window.addEventListener(ev, resetIdle, { passive: true });
    });
    scheduleIdlePromo();
  }

  function scheduleIdlePromo() {
    if (state.idlePromoTimer) clearTimeout(state.idlePromoTimer);
    state.idlePromoTimer = setTimeout(() => {
      const modalOpen = !$('modal-backdrop').classList.contains('hidden');
      if (!state.inMatch && !state.openingPendingOpts && !state.epicPaused && !modalOpen && !state.promoActive) {
        showPromoVideo();
      }
    }, 6500);
  }

  function showPromoVideo() {
    const ov = $('promo-overlay');
    const vidWrap = $('promo-video-wrap');
    const vid = $('promo-video');
    const scCard = $('showcase-card');
    if (!ov || !vid) return;
    if (state.idlePromoTimer) { clearTimeout(state.idlePromoTimer); state.idlePromoTimer = null; }
    if (state.showcaseTimer) { clearTimeout(state.showcaseTimer); state.showcaseTimer = null; }

    state.promoActive = true;
    state.promoStage = 'video';
    state.showcaseCardsShownInCycle = 0;
    vid.muted = true;
    vid.volume = 0;
    vid.loop = false;
    vid.currentTime = 0;

    if (scCard) scCard.classList.add('hidden');
    if (vidWrap) vidWrap.classList.remove('hidden');
    ov.classList.remove('hidden');

    const p = vid.play();
    if (p && typeof p.catch === 'function') {
      p.catch(() => {
        // Fallback straight to team showcase if video cannot play
        showNextTeamShowcaseCard();
      });
    }
  }

  function showNextTeamShowcaseCard() {
    if (!state.promoActive) return;
    if (state.showcaseTimer) { clearTimeout(state.showcaseTimer); state.showcaseTimer = null; }

    // After showing all 4 teams in one continuous idle cycle, loop back to the silent promo video!
    if ((state.showcaseCardsShownInCycle || 0) >= D.TEAMS.length) {
      showPromoVideo();
      return;
    }

    const idx = state.showcaseTeamIdx % D.TEAMS.length;
    const team = D.TEAMS[idx];
    const ace = D.getChar(team.aceCharId || team.pitcherId);

    // Advance & persist index IMMEDIATELY so next idle resumes cleanly from the NEXT team!
    state.showcaseTeamIdx = (idx + 1) % D.TEAMS.length;
    state.showcaseCardsShownInCycle = (state.showcaseCardsShownInCycle || 0) + 1;
    try { localStorage.setItem('osbb_showcase_idx', String(state.showcaseTeamIdx)); } catch (e) {}

    state.promoStage = 'card';
    const vid = $('promo-video');
    if (vid) { try { vid.pause(); } catch (e) {} }
    $('promo-video-wrap').classList.add('hidden');

    const scCard = $('showcase-card');
    scCard.style.borderColor = team.primary;
    $('sc-index-pill').textContent = `⚾ 球團王牌巡禮 ${idx + 1} / ${D.TEAMS.length}（停留 10 秒）`;
    const emb = $('sc-emblem');
    emb.textContent = team.code;
    emb.style.background = team.primary;
    const aceDel = D.getDelivery(ace);
    $('sc-ace-img').src = (ace.portrait || 'assets/portraits/char_bossk.png') + '?v=1';
    $('sc-ace-label').textContent = `代表王牌・${ace.name}（${aceDel.icon}${aceDel.label}）`;

    const badge = $('sc-style-badge');
    badge.textContent = team.styleTitle;
    badge.style.background = team.primary;
    $('sc-team-name').textContent = `${team.code} ${team.name}`;

    const mkBar = (label, val, col) => `
      <div class="sc-bar-row">
        <span style="width:36px;color:#e2e8f0;">${label}</span>
        <div class="sc-bar-track"><div class="sc-bar-fill" style="width:${val * 20}%;background:${col};"></div></div>
        <span style="width:16px;text-align:right;color:${val >= 5 ? '#fde047' : '#cbd5e1'};">${val}</span>
      </div>
    `;
    $('sc-bars').innerHTML =
      mkBar('力量', team.ratings.pwr, '#f97316') +
      mkBar('速度', team.ratings.spd, '#4ade80') +
      mkBar('守備', team.ratings.fld, '#38bdf8') +
      mkBar('投球', team.ratings.pit, '#a855f7');

    $('sc-aura-box').textContent = `✨ 球團光環：${team.auraSummary}｜投法：${aceDel.icon}${aceDel.label}（${aceDel.desc}）`;
    $('sc-desc').textContent = team.desc;
    $('sc-ace-quote').textContent = `王牌招牌技「${ace.superPitch.name}」—「${ace.superPitch.quote}」`;

    scCard.classList.remove('hidden');
    const bar = $('sc-timer-bar');
    if (bar) {
      bar.classList.remove('running');
      void bar.offsetWidth;
      bar.classList.add('running');
    }

    state.showcaseTimer = setTimeout(() => {
      showNextTeamShowcaseCard();
    }, 10000);
  }

  function hidePromoVideo() {
    if (state.showcaseTimer) { clearTimeout(state.showcaseTimer); state.showcaseTimer = null; }
    const ov = $('promo-overlay');
    const vid = $('promo-video');
    const scCard = $('showcase-card');
    state.promoActive = false;
    state.promoStage = 'none';
    if (vid) {
      try { vid.pause(); } catch (e) {}
    }
    if (scCard) scCard.classList.add('hidden');
    if (ov) ov.classList.add('hidden');
    scheduleIdlePromo();
  }

  function startMatch(opts) {
    hidePromoVideo();
    // Show Opening Cheerleader Ceremony first, then seamlessly enter the stadium!
    playOpeningCeremony(opts);
  }

  function launchMatchNow(opts) {
    state.inMatch = true;
    document.body.classList.add('in-match');
    state.sim.reset(opts);
    $('lobby-screen').classList.add('hidden');
    $('stage-screen').classList.remove('hidden');
    $('gameover-overlay').classList.add('hidden');
    $('touch-controls').classList.toggle('show', state.showTouch);
    $('stage-screen').classList.toggle('with-touch', state.showTouch);
    state.halftimeShown = false;
    hideTrioShow();
    stopVictoryDance();
    resetSidelineSprites();
    const trioWin = $('gameover-trio-wrap');
    if (trioWin) trioWin.classList.add('hidden');
    updateCheerVisibility();
    const isPractice = !!state.sim.isPractice;
    const subBtn = $('btn-sub-pitcher');
    const spdBtn = $('btn-practice-speed');
    if (subBtn) subBtn.classList.toggle('hidden', isPractice);
    if (spdBtn) {
      spdBtn.classList.toggle('hidden', !isPractice);
      const labels = { slow: '🎯 球速：慢速好打', normal: '🎯 球速：正常實戰', magic: '🎯 球速：魔球特訓' };
      spdBtn.textContent = labels[state.practiceSpeed] || '🎯 球速：正常實戰';
    }
    if (!isPractice) {
      triggerSidelineCheer('cheering', '比賽開打囉！', '大家加油！！💖', 2800, 'spin');
    }

    const ht = D.getTeam(opts.homeTeam);
    const at = D.getTeam(opts.awayTeam);
    $('stage-matchup-label').textContent = isPractice
      ? `🎯 打擊練習模式｜${ht.code} ${ht.shortName}（純練手感・無圖卡與啦啦隊）`
      : `${at.code}${at.tag} ${at.shortName} vs ${ht.code}${ht.tag} ${ht.shortName}｜${opts.totalInnings}局｜${opts.magicMode ? '魔球' : '經典'}`;

    state.lastTime = performance.now();
    if (state.rafId) cancelAnimationFrame(state.rafId);
    state.rafId = requestAnimationFrame(gameLoop);
  }

  function exitMatch() {
    hideEpicCinematic(true);
    hideTrioShow();
    stopVictoryDance();
    resetSidelineSprites();
    if (state.openingTimer) { clearTimeout(state.openingTimer); state.openingTimer = null; }
    state.openingPendingOpts = null;
    const ov = $('opening-overlay');
    if (ov) ov.classList.add('hidden');
    state.inMatch = false;
    document.body.classList.remove('in-match');
    updateCheerVisibility();
    if (state.rafId) cancelAnimationFrame(state.rafId);
    state.rafId = 0;
    $('stage-screen').classList.add('hidden');
    $('lobby-screen').classList.remove('hidden');
    $('touch-controls').classList.remove('show');
  }

  function readLocalInputP1() {
    const k = state.keys;
    const l = state.keyLatch;
    const t = state.touchInp;
    let dx = t.dx;
    let dz = t.dz;
    if (k.ArrowLeft || k.KeyA) dx -= 1;
    if (k.ArrowRight || k.KeyD) dx += 1;
    if (k.ArrowUp || k.KeyW) dz -= 1;
    if (k.ArrowDown || k.KeyS) dz += 1;
    const out = {
      dx: Math.max(-1, Math.min(1, dx)),
      dz: Math.max(-1, Math.min(1, dz)),
      a: !!(k.Space || k.KeyJ || k.KeyZ || l.Space || l.KeyJ || l.KeyZ || t.a),
      b: !!(k.KeyK || k.KeyX || l.KeyK || l.KeyX || t.b),
      magic: !!(k.ShiftLeft || k.ShiftRight || k.KeyL || l.ShiftLeft || l.ShiftRight || l.KeyL || t.magic),
      steal: !!(k.KeyR || l.KeyR || t.steal)
    };
    state.keyLatch = {};
    return out;
  }

  function readLocalInputP2() {
    const k = state.keys;
    let dx = 0, dz = 0;
    if (k.ArrowLeft) dx -= 1;
    if (k.ArrowRight) dx += 1;
    if (k.ArrowUp) dz -= 1;
    if (k.ArrowDown) dz += 1;
    return {
      dx, dz,
      a: !!(k.KeyN || k.Enter),
      b: !!(k.KeyM || k.Slash),
      magic: !!(k.Period),
      steal: !!(k.Comma)
    };
  }

  function handleSimEvents(events) {
    for (const ev of events) {
      if (ev.type === 'playball') Audio.playPlayBall();
      else if (ev.type === 'pitch') Audio.playPitch(ev.isSuper);
      else if (ev.type === 'swing') Audio.playSwing();
      else if (ev.type === 'bat_crack') {
        Audio.playBatCrack(ev.quality);
      }
      else if (ev.type === 'mitt') Audio.playMitt();
      else if (ev.type === 'throw') Audio.playThrow();
      else if (ev.type === 'bounce') Audio.playBounce();
      else if (ev.type === 'umpire') {
        Audio.playUmpire(ev.call);
        const r = ev.reason || '';
        const mine = !!ev.forHome;
        if (ev.call === 'strikeout') {
          if (mine) triggerSidelineCheer('cheering', '三振帥爆！！⚡', 'NICE PITCH!! 💖', 2600, 'spin');
          else triggerSidelineCheer('tense', '沒關係再來！', '下一棒轟回來！🔥', 1800, 'idle');
        } else if (ev.call === 'out') {
          if (r === 'flyout' || r === 'dive_catch') {
            if (mine) triggerSidelineCheer('cheering', '漂亮接殺！！🧤', '守備太神啦！', 2400, 'pose');
            else triggerSidelineCheer('tense', '哎呀被接殺了！', '下一棒打爆它！💪', 1800, 'idle');
          } else if (r === 'caught_stealing' || r === 'pickoff' || r === 'home_tag') {
            if (mine) triggerSidelineCheer('cheering', '阻殺成功！！🎯', '休想越雷池一步！', 2600, 'spin');
            else triggerSidelineCheer('tense', '差一點就安全了！', '穩住再攻！💪', 1800, 'idle');
          } else {
            if (mine) triggerSidelineCheer('cheering', '漂亮封殺出局！', '好球好守備！✨', 2200, 'pose');
            else triggerSidelineCheer('tense', '可惜出局了！', '下一棒加油！💪', 1700, 'idle');
          }
        } else if (ev.call === 'safe') {
          if (r === 'run_scored') {
            if (mine) triggerSidelineCheer('cheering', '得分啦！！🎉', '再搶下一分！！💖', 3200, 'spin');
            else triggerSidelineCheer('tense', '穩住守下來！', '馬上追回來！💪', 2000, 'idle');
          } else if (r === 'hit_base' || r === 'steal_safe') {
            if (mine) triggerSidelineCheer('cheering', r === 'steal_safe' ? '盜壘成功！！💨' : '漂亮安打上壘！', '繼續串聯攻勢！💖', 2400, 'pose');
            else triggerSidelineCheer('tense', '對手跑者上壘！', '雙殺解決他！💪', 1800, 'idle');
          } else if (r === 'walk') {
            if (mine) triggerSidelineCheer('cheering', '好選球保送！✨', '免費上壘囉！', 2100, 'pose');
            else triggerSidelineCheer('tense', '控球穩住喔！', '下一棒三振他！', 1800, 'idle');
          }
          // Note: r === 'return' (retreating/pickoff safe back to base) does NOT yell "上壘"!
        }
      }
      else if (ev.type === 'homerun') {
        Audio.playHomeRunFanfare();
        if (ev.forHome) triggerSidelineCheer('cheering', '全壘打！！🏆', '愛心送給你！！💖', 4200, 'spin');
        else triggerSidelineCheer('tense', '哇被轟出去了！', '馬上轟回來！！🔥', 2800, 'idle');
      }
      else if (ev.type === 'inning_change') {
        Audio.playInningChange();
        // Trigger Mid-Game Trio Cheerleader Stage Show once at the decisive stretch inning!
        const sim = state.sim;
        const stretchInning = sim.totalInnings <= 3 ? 3 : (sim.totalInnings <= 5 ? 4 : 7);
        if (!state.halftimeShown && sim.half === 0 && sim.inning === stretchInning && !state.epicPaused) {
          state.halftimeShown = true;
          setTimeout(() => {
            if (state.inMatch && !state.epicPaused && state.sim.phase !== 'GAME_OVER') {
              showTrioCheerShow(
                `🌟 第 ${sim.inning} 局中場應援秀！加油加油！！`,
                `目前戰況：${sim.awayTeam.code} ${sim.runs[0]} - ${sim.runs[1]} ${sim.homeTeam.code}｜決戰後半段全體應援！🔥`,
                `✨ 第 ${sim.inning} 局・啦啦隊三人合體舞台秀`
              );
            }
          }, 550);
        }
      }
      else if (ev.type === 'stamp') Audio.playStamp();
      else if (ev.type === 'victory') {
        Audio.playVictory();
        triggerSidelineCheer('cheering', '勝利！！🏆', '我們贏啦！！💖', 5500, 'spin');
      }
      else if (ev.type === 'defeat') Audio.playDefeat();
      else if (ev.type === 'full_count_tension') {
        Audio.playFullCountTension();
        triggerSidelineCheer('tense', '滿球數決勝球！', '穩住撐下去！⚡', 3500);
      }
      else if (ev.type === 'epic_cinematic') enqueueEpicCinematic(ev);
      else if (ev.type === 'ui') Audio.playUiClick();
    }
  }

  function gameLoop(now) {
    const dt = Math.min(0.05, (now - state.lastTime) / 1000);
    state.lastTime = now;

    // Pause live simulation cleanly while 6-second Epic CG or Mid-Game Trio Show is displayed!
    if (state.epicPaused || state.trioPaused) {
      state.renderer.render(state.sim);
      if (state.inMatch) state.rafId = requestAnimationFrame(gameLoop);
      return;
    }

    if (Net.role === 'client') {
      // Online client sends input to host & renders received snapshot
      Net.sendInput(readLocalInputP1());
    } else {
      if (state.sim.gameMode === '2p_local') {
        // P1 (WASD + J/K) = Home (side 1), P2 (Arrows + N/M) = Away (side 0)
        const k = state.keys;
        state.sim.setSideInput(1, {
          dx: (k.KeyD ? 1 : 0) - (k.KeyA ? 1 : 0),
          dz: (k.KeyS ? 1 : 0) - (k.KeyW ? 1 : 0),
          a: !!(k.KeyJ || k.Space),
          b: !!k.KeyK,
          magic: !!k.ShiftLeft,
          steal: !!k.KeyR
        });
        state.sim.setSideInput(0, readLocalInputP2());
      } else if (Net.role === 'host') {
        state.sim.setSideInput(1, readLocalInputP1());
        state.sim.setSideInput(0, state.remoteInp);
      } else {
        state.sim.setSideInput(1, readLocalInputP1());
      }

      state.sim.step(dt);
      const evs = state.sim.consumeEvents();
      if (evs.length) {
        handleSimEvents(evs);
        if (Net.role === 'host') Net.sendEvents(evs);
      }

      if (Net.role === 'host') {
        state.netSnapAcc += dt;
        if (state.netSnapAcc >= 0.04) {
          state.netSnapAcc = 0;
          Net.sendSnapshot(state.sim.getSnapshot());
        }
      }
    }

    state.renderer.render(state.sim);

    // Show Game Over modal once GAME_OVER reached
    if (state.sim.phase === 'GAME_OVER' && $('gameover-overlay').classList.contains('hidden')) {
      const sim = state.sim;
      const trioWin = $('gameover-trio-wrap');
      if (sim.runs[1] === sim.runs[0]) {
        $('gameover-title').textContent = '🤝 延長激戰和局 (DRAW)！';
        if (trioWin) trioWin.classList.add('hidden');
      } else {
        const homeWon = sim.runs[1] > sim.runs[0];
        $('gameover-title').textContent = homeWon ? `🏆 ${sim.homeTeam.name} 勝利！` : `⚾ ${sim.awayTeam.name} 獲勝！`;
        if (trioWin) trioWin.classList.toggle('hidden', !homeWon);
        stopVictoryDance();
        if (homeWon) {
          spawnEpicParticles(['#fde047', '#f472b6', '#38bdf8', '#22c55e', '#ffffff'], 48);
          if (trioWin) {
            state.victoryDanceTimer = setInterval(() => {
              trioWin.classList.toggle('frame-b');
            }, 650);
          }
        }
      }
      $('gameover-score').textContent = `${sim.awayTeam.code} ${sim.runs[0]}  :  ${sim.runs[1]} ${sim.homeTeam.code}`;
      $('gameover-sub').textContent = `總局數：${sim.inning} 局 ｜ 安打數：${sim.awayTeam.code} ${sim.hits[0]} 支 vs ${sim.homeTeam.code} ${sim.hits[1]} 支`;
      $('gameover-overlay').classList.remove('hidden');
    }

    if (state.inMatch) {
      state.rafId = requestAnimationFrame(gameLoop);
    }
  }

  // =========================================================================
  // Keyboard & Touch Virtual Controls
  // =========================================================================
  function bindKeyboard() {
    window.addEventListener('keydown', (e) => {
      if (state.promoActive) {
        e.preventDefault();
        hidePromoVideo();
        return;
      }
      if (state.openingPendingOpts && (e.code === 'Space' || e.code === 'Enter' || e.code === 'Escape')) {
        e.preventDefault();
        finishOpeningAndStart();
        state.keys.Space = false;
        state.keyLatch = {};
        return;
      }
      if (state.trioPaused && (e.code === 'Space' || e.code === 'Escape')) {
        e.preventDefault();
        if (!e.repeat && (performance.now() - state.trioStartMs) >= 450) {
          hideTrioShow();
        }
        state.keys.Space = false;
        state.keyLatch = {};
        return;
      }
      if (state.epicPaused && (e.code === 'Space' || e.code === 'Escape')) {
        e.preventDefault();
        // Anti-accidental-skip guard: ignore key-repeat & brief grace window after CG appears!
        const elapsed = state.epicData ? (performance.now() - state.epicData.startMs) : 9999;
        const isShort = state.epicData && state.epicData.durMs && state.epicData.durMs < 4000;
        const minWait = e.code === 'Escape' ? 250 : (isShort ? 450 : 750);
        if (!e.repeat && elapsed >= minWait) {
          hideEpicCinematic(false);
        }
        state.keys.Space = false;
        state.keyLatch = {};
        return;
      }
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code) && state.inMatch) {
        e.preventDefault();
      }
      if (!e.repeat) state.keyLatch[e.code] = true;
      state.keys[e.code] = true;
    });
    window.addEventListener('keyup', (e) => {
      state.keys[e.code] = false;
    });
    window.addEventListener('blur', () => {
      state.keys = {};
    });
  }

  function bindTouchControls() {
    const bindHold = (id, onDown, onUp) => {
      const el = $(id);
      if (!el) return;
      const down = (e) => { e.preventDefault(); el.classList.add('pressed'); onDown(); };
      const up = (e) => { e.preventDefault(); el.classList.remove('pressed'); onUp(); };
      el.addEventListener('pointerdown', down);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
      el.addEventListener('pointerleave', up);
    };
    bindHold('pad-up',    () => { state.touchInp.dz = -1; }, () => { state.touchInp.dz = 0; });
    bindHold('pad-down',  () => { state.touchInp.dz = 1;  }, () => { state.touchInp.dz = 0; });
    bindHold('pad-left',  () => { state.touchInp.dx = -1; }, () => { state.touchInp.dx = 0; });
    bindHold('pad-right', () => { state.touchInp.dx = 1;  }, () => { state.touchInp.dx = 0; });
    bindHold('pad-a',     () => { state.touchInp.a = true; }, () => { state.touchInp.a = false; });
    bindHold('pad-b',     () => { state.touchInp.b = true; }, () => { state.touchInp.b = false; });
    bindHold('pad-magic', () => { state.touchInp.magic = true; }, () => { state.touchInp.magic = false; });
  }

  // =========================================================================
  // WebRTC P2P Events
  // =========================================================================
  function bindNetworkEvents() {
    Net.on('status', (msg) => { $('p2p-status').textContent = msg; });
    Net.on('error', (msg) => { $('p2p-status').textContent = '⚠️ ' + msg; });
    Net.on('room_ready', ({ code, isHost }) => {
      $('p2p-status').textContent = isHost
        ? `✅ 房間 ${code} 已開啟！複製連結給同事即可 1v1 開打。`
        : `✅ 已加入房間 ${code}，等待房主開始比賽…`;
      $('btn-copy-link').classList.toggle('hidden', !isHost);
      // Ensure pre-uploaded avatar sits on the correct side (Host=home, Guest=away)!
      if (state.myAvatarUrl) {
        if (isHost) {
          state.renderer.setCustomAvatar('home', state.myAvatarUrl);
        } else {
          state.renderer.setCustomAvatar('home', null);
          state.renderer.setCustomAvatar('away', state.myAvatarUrl);
        }
      }
    });
    Net.on('lobby_update', (lobby) => {
      state.homeTeam = lobby.homeTeam;
      state.awayTeam = lobby.awayTeam;
      state.innings = lobby.innings;
      state.magicMode = lobby.magicMode;
      updateLobbyUI();
      if (lobby.guestConnected) {
        $('p2p-status').textContent = `🔥 對手「${lobby.guestNick || '同事'}」已進房！房主可按下 PLAY BALL 開戰！`;
      }
    });
    Net.on('ping_update', (ms) => {
      $('p2p-ping').textContent = `Ping: ${ms}ms`;
    });
    Net.on('avatar_sync', ({ side, dataUrl }) => {
      state.renderer.setCustomAvatar(side, dataUrl);
    });
    Net.on('remote_input', (inp) => { state.remoteInp = inp; });
    Net.on('match_start_remote', (opts) => { startMatch(opts); });
    Net.on('snapshot', (snap) => { state.sim.applySnapshot(snap); });
    Net.on('remote_events', (list) => { handleSimEvents(list); });
  }

  function checkRoomUrlParam() {
    const params = new URLSearchParams(location.search);
    const room = params.get('room');
    if (room) {
      $('p2p-room-input').value = room;
      $('p2p-status').textContent = `偵測到邀請房號 ${room}，點「加入房間」即可連線！`;
    }
  }

  window.addEventListener('DOMContentLoaded', init);
})(window);
