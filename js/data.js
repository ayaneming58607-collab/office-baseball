/* ============================================================================
 * 《熱血社畜棒球》公開分享版・核心資料定義 (js/data.js)
 * 10 位 100% 原創職場熱血棒球員（無任何真人個資與照片）
 * 結合 1983 FC《棒球》6 隊選單 (C/D/G/S/T/W) 與《實況野球》二頭身視覺參數
 * ========================================================================== */
(function (global) {
  'use strict';

  // 投手四大投法（高壓 / 3/4 / 側投 / 下勾）——兼顧投手丘視覺動畫、出手點高低左右與球路物理特色！
  const DELIVERY_STYLES = {
    overhand: {
      id: 'overhand',
      label: '高壓投法',
      short: '高壓',
      icon: '⬆️',
      desc: '高舉垂直下壓・出手點最高，速球球威 +4Km/h',
      releaseX: -0.18,
      releaseY: 2.08,
      fastBonusKmh: 4,
      slowMul: 1.00,
      curveMul: 0.96,
      riseVy: 0.0
    },
    three_quarter: {
      id: 'three_quarter',
      label: '3/4 投法',
      short: '3/4',
      icon: '↗️',
      desc: '經典斜肩揮臂・速球與變化球最均衡穩定',
      releaseX: -0.44,
      releaseY: 1.72,
      fastBonusKmh: 1,
      slowMul: 1.00,
      curveMul: 1.04,
      riseVy: 0.0
    },
    sidearm: {
      id: 'sidearm',
      label: '側投',
      short: '側投',
      icon: '➡️',
      desc: '外側橫掃出手・滑球/曲球橫向位移 +24%',
      releaseX: -0.84,
      releaseY: 1.30,
      fastBonusKmh: 0,
      slowMul: 1.00,
      curveMul: 1.24,
      riseVy: 0.0
    },
    submarine: {
      id: 'submarine',
      label: '下勾投法',
      short: '下勾',
      icon: '🌊',
      desc: '貼地潛水艇上撈・極低出手帶上飄節奏差',
      releaseX: -0.72,
      releaseY: 0.72,
      fastBonusKmh: -4,
      slowMul: 0.93,
      curveMul: 1.18,
      riseVy: 1.35
    }
  };

  const CHARACTERS = [
    {
      id: 'wind',
      order: 1,
      pos: 'CF',
      posLabel: '中外野',
      name: '疾風阿翔',
      title: '南國快腿',
      role: '核彈頭開路先鋒',
      isNpc: false,
      portrait: 'assets/portraits/char_wind.png',
      bats: 'R',
      throws: 'R',
      delivery: 'sidearm',
      stats: { hp: 48, pow: 11, tec: 14, ctl: 13, spd: 16, cat: 13, def: 10 },
      superPitch: {
        id: 'teleport',
        name: '南國極速・瞬影海風球',
        speedKmh: 146,
        breakType: 'vanish',
        color: '#2dd4bf',
        glow: '#ccfbf1',
        quote: '疾風出手，連車尾燈都看不到！'
      },
      chibi: {
        skin: '#f2c39d', hair: '#232329', hairStyle: 'cap_back',
        glasses: 'square', accent: '#2dd4bf', sleeves: '#111827'
      },
      quotes: {
        homerun: ['海風順風開轟！球飛出球場外啦！', '這球連外野手車尾燈都看不到！'],
        hit: ['看清楚了，這就是極速跑壘！', '內野手追不到吧！'],
        strikeout: ['追得上南國海風再來揮棒！'],
        field: ['中外野全部交給疾風阿翔！']
      }
    },
    {
      id: 'brain',
      order: 2,
      pos: '2B',
      posLabel: '二壘手',
      name: '軍師小智',
      title: '戰術大腦',
      role: '戰術神算巧打者',
      isNpc: false,
      portrait: 'assets/portraits/char_brain.png',
      bats: 'L',
      throws: 'R',
      delivery: 'submarine',
      stats: { hp: 52, pow: 14, tec: 16, ctl: 14, spd: 12, cat: 13, def: 11 },
      superPitch: {
        id: 'split',
        name: '精算佈局・分裂指叉球',
        speedKmh: 138,
        breakType: 'split',
        color: '#8b5cf6',
        glow: '#ede9fe',
        quote: '一切都在我的計算之中！'
      },
      chibi: {
        skin: '#ecc09c', hair: '#18181b', hairStyle: 'short',
        glasses: 'halfrim', accent: '#8b5cf6', thinkPose: true
      },
      quotes: {
        homerun: ['仰角 28.4 度、初速完美——一切都在計算中！'],
        hit: ['這條穿越安打早算透了！', '選球眼無敵，精準推打！'],
        strikeout: ['你的揮棒軌道誤差 4.2 公分！'],
        field: ['黃金二游默契！行雲流水雙殺！']
      }
    },
    {
      id: 'tiger',
      order: 3,
      pos: 'SS',
      posLabel: '游擊手',
      name: '猛虎阿豪',
      title: '金手套王牌',
      role: '金手套中心強打',
      isNpc: false,
      portrait: 'assets/portraits/char_tiger.png',
      bats: 'R',
      throws: 'R',
      delivery: 'overhand',
      stats: { hp: 54, pow: 14, tec: 13, ctl: 13, spd: 12, cat: 16, def: 12 },
      superPitch: {
        id: 'homing',
        name: '霸氣虎嘯・猛虎卡特球',
        speedKmh: 148,
        breakType: 'sharp_cut',
        color: '#fb923c',
        glow: '#ffedd5',
        quote: '猛虎球路精準對接好球帶邊角！'
      },
      chibi: {
        skin: '#f0c29e', hair: '#18181b', hairStyle: 'slick',
        glasses: 'none', accent: '#fb923c', hasTigerAura: true
      },
      quotes: {
        homerun: ['猛虎出閘！這記特大號全壘打直飛外野！'],
        hit: ['什麼球路我都搞得定！', '清壘安打，打點進帳！'],
        strikeout: ['完美控球，三振出局！'],
        field: ['游擊防區固若金湯！金手套美技！']
      }
    },
    {
      id: 'blaze',
      order: 4,
      pos: '1B',
      posLabel: '一壘手',
      name: '赤焰隊長',
      title: '重裝機甲砲手',
      role: '不動四棒重砲隊長',
      isNpc: false,
      portrait: 'assets/portraits/char_blaze.png',
      bats: 'R',
      throws: 'R',
      delivery: 'overhand',
      stats: { hp: 58, pow: 16, tec: 14, ctl: 12, spd: 13, cat: 13, def: 14 },
      superPitch: {
        id: 'pierce',
        name: '核心超載・電漿推進火球',
        speedKmh: 165,
        breakType: 'fireball',
        color: '#38bdf8',
        glow: '#e0f2fe',
        quote: '推進核心全功率——165Km/h 全力開火！'
      },
      chibi: {
        skin: '#facc15', hair: '#b91c1c', hairStyle: 'helmet',
        glasses: 'none', accent: '#38bdf8', isMecha: true
      },
      quotes: {
        homerun: ['核心超載！特大號全壘打直衝大氣層！', '全力揮擊，這球飛出宇宙啦！'],
        hit: ['裝甲推進揮棒，強襲安打！'],
        strikeout: ['鎖定好球帶——電漿火球三振！'],
        field: ['裝甲吸能 100%，一壘穩穩封殺！']
      }
    },
    {
      id: 'rock',
      order: 5,
      pos: 'C',
      posLabel: '捕手',
      name: '鐵壁阿山',
      title: '現場硬漢',
      role: '鐵血主戰鐵捕',
      isNpc: false,
      portrait: 'assets/portraits/char_rock.png',
      bats: 'R',
      throws: 'R',
      delivery: 'submarine',
      stats: { hp: 64, pow: 13, tec: 11, ctl: 10, spd: 10, cat: 12, def: 16 },
      superPitch: {
        id: 'compress',
        name: '苦幹實幹・重壓伸卡球',
        speedKmh: 144,
        breakType: 'heavy_sink',
        color: '#f59e0b',
        glow: '#fef3c7',
        quote: '苦幹實幹！這球重到你揮不動！'
      },
      chibi: {
        skin: '#ebb992', hair: '#1c1917', hairStyle: 'spiky_up',
        glasses: 'thick', accent: '#f59e0b'
      },
      quotes: {
        homerun: ['腳踏實地！紮實一棒送球出大牆！'],
        hit: ['紮實咬中球心，安打！'],
        strikeout: ['現場熬出來的球威，沒在怕啦！'],
        field: ['本壘大門緊閉！鐵壁鐵捕阻殺成功！']
      }
    },
    {
      id: 'bossk',
      order: 6,
      pos: 'P',
      posLabel: '先發投手',
      name: '審核老K',
      title: '心機控球王',
      role: '狡猾控球王牌先發',
      isNpc: false,
      portrait: 'assets/portraits/char_bossk.png',
      bats: 'R',
      throws: 'R',
      delivery: 'three_quarter',
      stats: { hp: 52, pow: 11, tec: 15, ctl: 16, spd: 14, cat: 13, def: 11 },
      superPitch: {
        id: 'wobble',
        name: '嘴上核准・慢動作心機球',
        speedKmh: 82,
        breakType: 'wobble_slow',
        color: '#e11d48',
        glow: '#ffe4e6',
        stampText: '駁回！想得美！',
        quote: '笑著跟你說核准，背面蓋駁回！這球很慢喔～'
      },
      chibi: {
        skin: '#f4c7a4', hair: '#1e1e24', hairStyle: 'parted',
        glasses: 'halfrim', accent: '#e11d48', grin: true
      },
      quotes: {
        homerun: ['特大號全壘打——核准通過！'],
        hit: ['巧打落點剛剛好，想得美！'],
        strikeout: ['駁回！想得美！這顆 82Km 慢球你猜不透的！'],
        field: ['這記安打申請——駁回！']
      }
    },
    {
      id: 'meifeng',
      order: 7,
      pos: '3B',
      posLabel: '三壘手',
      name: '美鳳姐',
      title: '行政大姐',
      role: '三壘熱角秩序守門員',
      isNpc: true,
      portrait: 'assets/portraits/char_meifeng.png',
      bats: 'R',
      throws: 'R',
      delivery: 'sidearm',
      stats: { hp: 58, pow: 14, tec: 13, ctl: 14, spd: 11, cat: 15, def: 14 },
      superPitch: {
        id: 'snake',
        name: '茶水間・S型碎念蛇球',
        speedKmh: 132,
        breakType: 'snake',
        color: '#ec4899',
        glow: '#fce7f3',
        quote: '發票沒打統編？這球讓你打不到！'
      },
      chibi: {
        skin: '#f5ccb0', hair: '#2e1f1b', hairStyle: 'bob',
        glasses: 'red', accent: '#ec4899'
      },
      quotes: {
        homerun: ['全壘打簽核通過！下班！'],
        hit: ['茶水間剛拖完地不准攔我！'],
        strikeout: ['沒打統編，三振退件重跑！'],
        field: ['三壘強襲球沒收！退件出局！']
      }
    },
    {
      id: 'itnerd',
      order: 8,
      pos: 'RF',
      posLabel: '右外野',
      name: '機房阿宅',
      title: '機房夜神',
      role: '雷射肩外野狙擊手',
      isNpc: true,
      portrait: 'assets/portraits/char_itnerd.png',
      bats: 'L',
      throws: 'R',
      delivery: 'three_quarter',
      stats: { hp: 50, pow: 13, tec: 15, ctl: 15, spd: 12, cat: 12, def: 11 },
      superPitch: {
        id: 'expand',
        name: '流量爆表・膨脹封包球',
        speedKmh: 136,
        breakType: 'giant_curve',
        color: '#06b6d4',
        glow: '#cffafe',
        quote: '誰又動了機櫃跳線？！看我把你 Ping 爆！'
      },
      chibi: {
        skin: '#f0c8a8', hair: '#1e1b24', hairStyle: 'curly',
        glasses: 'thick', accent: '#06b6d4'
      },
      quotes: {
        homerun: ['封包送出外野牆！200 OK！'],
        hit: ['精準路由穿越防線！'],
        strikeout: ['Connection Timeout！三振斷線！'],
        field: ['防火牆已攔截！外野雷射肩回傳！']
      }
    },
    {
      id: 'kevin',
      order: 9,
      pos: 'LF',
      posLabel: '左外野',
      name: '凱文',
      title: '咖啡狂魔',
      role: '九棒超頻伏兵快腿',
      isNpc: true,
      portrait: 'assets/portraits/char_kevin.png',
      bats: 'L',
      throws: 'L',
      delivery: 'sidearm',
      stats: { hp: 46, pow: 13, tec: 15, ctl: 13, spd: 15, cat: 11, def: 9 },
      superPitch: {
        id: 'spiral',
        name: '三倍濃縮・高頻螺旋球',
        speedKmh: 150,
        breakType: 'spiral',
        color: '#eab308',
        glow: '#fef9c3',
        quote: '48 小時沒睡，球路抖到你看不清！'
      },
      chibi: {
        skin: '#f3c6a5', hair: '#5c3a21', hairStyle: 'spiky',
        glasses: 'none', accent: '#fde047'
      },
      quotes: {
        homerun: ['特濃冰美式超頻開轟！！'],
        hit: ['手在抖但照樣掃成安打！'],
        strikeout: ['咖啡因超載三振！'],
        field: ['左外野飛球超頻衝刺接殺！']
      }
    },
    {
      id: 'catboss',
      order: 10,
      pos: 'CL',
      posLabel: '王牌終結者',
      name: '胖虎部長',
      title: '鎮社橘貓',
      role: '反差萌守護神／代打核彈',
      isNpc: true,
      portrait: 'assets/portraits/char_catboss.png',
      bats: 'R',
      throws: 'R',
      delivery: 'overhand',
      stats: { hp: 62, pow: 15, tec: 12, ctl: 12, spd: 11, cat: 14, def: 15 },
      superPitch: {
        id: 'mega_cat',
        name: '罐罐降臨・巨焰毛球墜',
        speedKmh: 158,
        breakType: 'heavy_sink',
        color: '#f97316',
        glow: '#fef08a',
        quote: '喵——！（罐罐預算別想砍！）'
      },
      chibi: {
        skin: '#f59e0b', hair: '#d97706', hairStyle: 'cat',
        glasses: 'none', accent: '#f97316', isCat: true
      },
      quotes: {
        homerun: ['喵——！這顆全壘打換十箱罐罐！'],
        hit: ['肉球揮棒，輕鬆安打喵！'],
        strikeout: ['區區鏟屎官也想打本部長的球？'],
        field: ['本部長一掌拍下！']
      }
    }
  ];

  // 致敬 1983 FC《棒球》日職央聯 6 隊縮寫 (C, D, G, S, T, W)
  // 我方永遠由 10 位原創職場熱血棒球員披掛該隊戰袍；敵隊則使用各隊獨立「職場踢館勁旅」陣容，絕不撞角！
  const HOME_DEFAULT_LINEUP = ['wind', 'brain', 'tiger', 'blaze', 'rock', 'bossk', 'meifeng', 'itnerd', 'kevin'];

  const RIVAL_ROSTER_TEMPLATES = {
    C: {
      pitcher: { name: '林課長', title: '隔壁部門王牌', delivery: 'three_quarter', superName: '跨部推託曲球', speedKmh: 138, color: '#ef4444', quote: '這張單不歸我們部門管！' },
      closer:  { name: '工讀生阿宏', title: '下班倒數火球', delivery: 'overhand', superName: '打卡閃電直球', speedKmh: 152, color: '#f97316', quote: '五點半了別拖延比賽！' },
      batters: ['公關小陳', '行銷阿翔', '業務老劉', '採購阿明', '品管大偉', '林課長', '倉管阿國', '客服小美', '總務阿勇']
    },
    D: {
      pitcher: { name: '甲方張總監', title: '無限改需求王', delivery: 'submarine', superName: '規格大改曲球', speedKmh: 142, color: '#2563eb', quote: '這版很好，但我們改回第一版！' },
      closer:  { name: '催件王經理', title: '死線壓迫終結者', delivery: 'sidearm', superName: '急件壓哨火球', speedKmh: 156, color: '#38bdf8', quote: '這個明天早上九點前要喔！' },
      batters: ['窗口小琳', '稽核老蔡', '提案大衛', '驗收魔人', '顧問艾倫', '甲方張總監', '合約法務', '採購主任', '會議記錄員']
    },
    G: {
      pitcher: { name: '金董', title: '高層預算巨投', delivery: 'overhand', superName: '預算凍結慢球', speedKmh: 92, color: '#ea580c', quote: '明年度預算先砍三成再談！' },
      closer:  { name: '陳副總', title: 'KPI 審判守護神', delivery: 'three_quarter', superName: '績效紅字直球', speedKmh: 158, color: '#f59e0b', quote: '這季 KPI 達標了沒？！' },
      batters: ['特助米雪', '財務長', '人資總監', '法務長', '營運顧問', '金董', '董事秘書', '稽核組長', '總管阿誠']
    },
    S: {
      pitcher: { name: '暗影加班王', title: '週五 17:59 魔投', delivery: 'sidearm', superName: '臨時會議蛇球', speedKmh: 140, color: '#10b981', quote: '下班前開個五分鐘小會喔～' },
      closer:  { name: '爆肝外包王', title: '凌晨三點守護神', delivery: 'submarine', superName: '通宵爆改指叉', speedKmh: 150, color: '#34d399', quote: '半夜三點還在線上改 Code！' },
      batters: ['夜班阿哲', '排班組長', '輪班小宇', '熬夜工程師', '值班隊長', '暗影加班王', '外包小傑', '救火隊員', '咖啡外送員']
    },
    T: {
      pitcher: { name: '史密斯', title: '跨國時差洋投', delivery: 'overhand', superName: '跨洲時差滑球', speedKmh: 148, color: '#eab308', quote: '台灣凌晨兩點剛好我們上班！' },
      closer:  { name: '傑森', title: '全英文會議火球', delivery: 'three_quarter', superName: '全英簡報速球', speedKmh: 160, color: '#facc15', quote: 'Let us circle back on this!' },
      batters: ['湯姆', '艾蜜莉', '馬克', '凱特', '布萊恩', '史密斯', '大衛王', '露西', '班傑明']
    },
    W: {
      pitcher: { name: '斷線魔王', title: '核心路由魔投', delivery: 'submarine', superName: '封包遺失消失球', speedKmh: 144, color: '#0284c7', quote: '全區斷網 30 秒，你打得到嗎！' },
      closer:  { name: '藍屏終結者', title: 'BSOD 強制重開', delivery: 'sidearm', superName: '記憶體溢位墜球', speedKmh: 154, color: '#06b6d4', quote: '系統偵測到嚴重錯誤！' },
      batters: ['雜訊雜兵', '延遲小鬼', '跳線殺手', '防火牆巨漢', '超載機櫃', '斷線魔王', '憑證過期男', '備份失敗員', '硬碟壞軌仔']
    }
  };

  const RIVAL_CHARS = {};
  const RIVAL_SKINS = ['#f2c39d', '#eab892', '#f5ccb0', '#e5b18c', '#f0c4a0'];
  const RIVAL_HAIRS = ['#1e293b', '#3f2e21', '#475569', '#292524', '#5c3a21'];
  const RIVAL_GLASSES = ['none', 'square', 'none', 'thick', 'none', 'halfrim', 'none', 'none', 'square'];
  const POS_ORDER = ['CF', '2B', 'SS', '1B', 'C', 'P', '3B', 'RF', 'LF'];
  const POS_ZH = ['中外野', '二壘手', '游擊手', '一壘手', '捕手', '先發投手', '三壘手', '右外野', '左外野'];

  function buildRivalTeamData(code) {
    const tpl = RIVAL_ROSTER_TEMPLATES[code];
    const lineup = [];
    tpl.batters.forEach((bName, i) => {
      const id = `rival_${code}_${i}`;
      const isP = i === 5;
      RIVAL_CHARS[id] = {
        id,
        order: i + 1,
        pos: POS_ORDER[i],
        posLabel: POS_ZH[i],
        name: bName,
        title: isP ? tpl.pitcher.title : `${code}隊主力`,
        role: isP ? '敵隊王牌先發' : '敵隊先發球員',
        isNpc: true,
        isRival: true,
        portrait: null,
        bats: i % 3 === 1 ? 'L' : 'R',
        throws: 'R',
        delivery: isP ? (tpl.pitcher.delivery || 'three_quarter') : 'three_quarter',
        stats: {
          hp: 50 + (i % 3) * 4,
          pow: 11 + (i === 3 ? 4 : (i % 3)),
          tec: 12 + (i % 4),
          ctl: isP ? 14 : 11,
          spd: 11 + (i === 0 ? 4 : (i % 3)),
          cat: 12 + (i % 3),
          def: 11 + (i % 3)
        },
        superPitch: {
          id: 'sharp_cut',
          name: tpl.pitcher.superName,
          speedKmh: tpl.pitcher.speedKmh,
          breakType: code === 'G' ? 'wobble_slow' : (code === 'S' ? 'snake' : (code === 'W' ? 'vanish' : 'sharp_cut')),
          color: tpl.pitcher.color,
          glow: '#ffffff',
          quote: tpl.pitcher.quote
        },
        chibi: {
          skin: RIVAL_SKINS[i % RIVAL_SKINS.length],
          hair: RIVAL_HAIRS[i % RIVAL_HAIRS.length],
          hairStyle: 'short',
          glasses: RIVAL_GLASSES[i % RIVAL_GLASSES.length],
          accent: tpl.pitcher.color
        },
        quotes: {
          homerun: [`${bName} 轟出全壘打！`],
          hit: [`${bName} 敲出關鍵安打！`],
          strikeout: [tpl.pitcher.quote],
          field: [`${bName} 漂亮沒收這球！`]
        }
      };
      lineup.push(id);
    });

    const closerId = `rival_${code}_cl`;
    RIVAL_CHARS[closerId] = {
      id: closerId,
      order: 10,
      pos: 'CL',
      posLabel: '敵隊守護神',
      name: tpl.closer.name,
      title: tpl.closer.title,
      role: '敵隊終結者',
      isNpc: true,
      isRival: true,
      portrait: null,
      bats: 'R',
      throws: 'R',
      delivery: tpl.closer.delivery || 'overhand',
      stats: { hp: 58, pow: 15, tec: 14, ctl: 14, spd: 12, cat: 13, def: 13 },
      superPitch: {
        id: 'fireball',
        name: tpl.closer.superName,
        speedKmh: tpl.closer.speedKmh,
        breakType: 'fireball',
        color: tpl.closer.color,
        glow: '#ffffff',
        quote: tpl.closer.quote
      },
      chibi: {
        skin: '#ecc09c', hair: '#18181b', hairStyle: 'spiky',
        glasses: 'thick', accent: tpl.closer.color
      },
      quotes: {
        homerun: [`${tpl.closer.name} 驚天全壘打！`],
        hit: [`${tpl.closer.name} 強打上壘！`],
        strikeout: [tpl.closer.quote],
        field: [`${tpl.closer.name} 穩穩接住！`]
      }
    };
    return { rivalLineup: lineup, rivalPitcherId: lineup[5], rivalCloserId: closerId };
  }

  const TEAMS = [
    {
      code: 'C',
      name: '社畜紅鯉隊',
      shortName: '社畜紅鯉',
      tag: '🔥 集氣',
      styleTitle: '🔥 熱血集氣均衡型',
      auraSummary: '魔球＆必殺強振集氣 +30%，大絕開不停',
      aceCharId: 'bossk',
      difficulty: 3,
      ratings: { pwr: 4, spd: 4, fld: 4, pit: 4 },
      aura: { chargeMul: 1.30, exitVelMul: 1.00, runSpeedMul: 1.00, fieldSpeedMul: 1.00, catchBonus: 0, curveMul: 1.00, staminaMul: 1.00, clutchMul: 1.00 },
      jersey: '#ffffff',
      primary: '#dc2626',
      secondary: '#991b1b',
      cap: '#dc2626',
      trim: '#fef08a',
      defaultLineup: HOME_DEFAULT_LINEUP.slice(),
      pitcherId: 'bossk',
      closerId: 'catboss',
      ...buildRivalTeamData('C'),
      desc: '經典紅白戰袍！各項能力最均衡，且全隊必殺集氣速度最快，最容易狂放魔球與必殺強振！'
    },
    {
      code: 'D',
      name: '藍海甲方龍',
      shortName: '藍海龍',
      tag: '🛡️ 鐵壁',
      styleTitle: '🛡️ 鐵壁守備・魔球王國',
      auraSummary: '守備範圍 +16%・變化球彎度 +32%・超耐投',
      aceCharId: 'rock',
      difficulty: 5,
      ratings: { pwr: 3, spd: 3, fld: 5, pit: 5 },
      aura: { chargeMul: 1.00, exitVelMul: 0.98, runSpeedMul: 0.98, fieldSpeedMul: 1.16, catchBonus: 0.35, curveMul: 1.32, staminaMul: 0.65, clutchMul: 1.00 },
      jersey: '#ffffff',
      primary: '#2563eb',
      secondary: '#1d4ed8',
      cap: '#2563eb',
      trim: '#93c5fd',
      defaultLineup: HOME_DEFAULT_LINEUP.slice(),
      pitcherId: 'rock',
      closerId: 'catboss',
      ...buildRivalTeamData('D'),
      desc: '銅牆鐵壁守備與鬼神變化球！守備撲接超廣、投手曲球極度刁鑽又省體力，投手戰王者！'
    },
    {
      code: 'G',
      name: '橘黑高層巨人',
      shortName: '高層巨人',
      tag: '💥 重砲',
      styleTitle: '💥 暴力重砲全壘打型',
      auraSummary: '擊球初速與全壘打距離 +13%（跑壘稍慢）',
      aceCharId: 'blaze',
      difficulty: 4,
      ratings: { pwr: 5, spd: 2, fld: 3, pit: 4 },
      aura: { chargeMul: 1.00, exitVelMul: 1.13, runSpeedMul: 0.90, fieldSpeedMul: 0.96, catchBonus: 0, curveMul: 1.00, staminaMul: 1.00, clutchMul: 1.00 },
      jersey: '#fff7ed',
      primary: '#ea580c',
      secondary: '#18181b',
      cap: '#18181b',
      trim: '#fb923c',
      defaultLineup: HOME_DEFAULT_LINEUP.slice(),
      pitcherId: 'blaze',
      closerId: 'catboss',
      ...buildRivalTeamData('G'),
      desc: '全聯盟最恐怖的暴力長打打線！只要咬中甜蜜點就輕鬆送出全壘打牆，一棒定江山！'
    },
    {
      code: 'S',
      name: '青燕加班隊',
      shortName: '青燕加班',
      tag: '⚡ 快腿',
      styleTitle: '⚡ 極速快腿・關鍵殺手',
      auraSummary: '跑壘盜壘 +18%・得點圈/2出局打擊 +16%',
      aceCharId: 'wind',
      difficulty: 4,
      ratings: { pwr: 3, spd: 5, fld: 4, pit: 3 },
      aura: { chargeMul: 1.05, exitVelMul: 0.96, runSpeedMul: 1.18, fieldSpeedMul: 1.06, catchBonus: 0.1, curveMul: 1.00, staminaMul: 1.00, clutchMul: 1.16 },
      jersey: '#f8fafc',
      primary: '#059669',
      secondary: '#0f172a',
      cap: '#059669',
      trim: '#34d399',
      defaultLineup: HOME_DEFAULT_LINEUP.slice(),
      pitcherId: 'wind',
      closerId: 'catboss',
      ...buildRivalTeamData('S'),
      desc: '閃電般的機動力與超強抗壓！快腿瘋狂盜壘搶壘，二三壘有人或兩出局時火力瞬間暴衝！'
    }
  ];

  // 標準 9 守位在全景外野座標 (單位：正規化球場空間，本壘=(0,0)，二壘=(0,38.8)，外野牆半徑≈105)
  // 座標系：x 左右(-左外野,+右外野)，z 距離本壘往前(0=本壘, 18.4=投手丘, 38.8=二壘, 102=中外野牆)
  // 1B=(19.4, 19.4), 2B=(0, 38.8), 3B=(-19.4, 19.4)
  const FIELD_POSITIONS = {
    P:  { x: 0,     z: 18.4, label: '投手' },
    C:  { x: 0,     z: -3.2, label: '捕手' },
    '1B': { x: 22.5, z: 23.5, label: '一壘' },
    '2B': { x: 11.5, z: 36.5, label: '二壘' },
    SS: { x: -11.5, z: 36.5, label: '游擊' },
    '3B': { x: -22.5, z: 23.5, label: '三壘' },
    LF: { x: -40.0, z: 68.0, label: '左外' },
    CF: { x: 0.0,   z: 78.0, label: '中外' },
    RF: { x: 40.0,  z: 68.0, label: '右外' }
  };

  const BASES = [
    { x: 0,     z: 0,    name: '本壘' },
    { x: 19.4,  z: 19.4, name: '一壘' },
    { x: 0,     z: 38.8, name: '二壘' },
    { x: -19.4, z: 19.4, name: '三壘' }
  ];

  // 八大名場面 6 秒震撼演出定義（依優先權排序，單一打席最多只播一張最高優先！）
  // recolorBlue: true -> 方案 B 前端即時將純寶藍球衣／護具轉換為當下隊伍主色！
  const EPIC_SCENES = {
    grandslam: {
      id: 'grandslam',
      priority: 100,
      label: '滿貫砲（4分全壘打）',
      badge: '🏆 驚天滿貫砲！！ GRAND SLAM!!',
      src: 'assets/cg/grandslam.png',
      theme: 'gold',
      recolorBlue: false,
      stamp: '滿貫砲!!',
      particles: ['#fde047', '#f472b6', '#fb7185', '#ffffff']
    },
    homerun: {
      id: 'homerun',
      priority: 90,
      label: '非滿貫全壘打（1~3分砲）',
      badge: '🔥 特大號全壘打！！ HOME RUN!!',
      src: 'assets/cg/homerun.png',
      theme: 'gold',
      recolorBlue: true,
      stamp: '全壘打!!',
      particles: ['#fde047', '#f97316', '#ef4444', '#ffffff']
    },
    double_play: {
      id: 'double_play',
      priority: 80,
      label: '1出局・雙殺交換守備',
      badge: '💥 完美雙殺・交換守備！！ DOUBLE PLAY!!',
      src: 'assets/cg/double_play.png',
      theme: 'electric',
      recolorBlue: false,
      stamp: '雙殺!!',
      particles: ['#38bdf8', '#fde047', '#ffffff', '#60a5fa']
    },
    home_tag: {
      id: 'home_tag',
      priority: 75,
      label: '捕手本壘板觸殺阻殺',
      badge: '🛡️ 本壘極限觸殺！！ OUT AT HOME!!',
      src: 'assets/cg/home_tag.png',
      theme: 'crimson',
      recolorBlue: true,
      stamp: '本壘阻殺!!',
      particles: ['#fb923c', '#fde047', '#ef4444', '#ffffff']
    },
    caught_stealing: {
      id: 'caught_stealing',
      priority: 70,
      label: '2出局・捕手雷射狙殺盜壘',
      badge: '🎯 雷射肩阻殺盜壘！！ CAUGHT STEALING!!',
      src: 'assets/cg/caught_stealing.png',
      theme: 'electric',
      recolorBlue: false,
      stamp: '阻殺出局!!',
      particles: ['#fde047', '#38bdf8', '#f97316', '#ffffff']
    },
    clutch_k: {
      id: 'clutch_k',
      priority: 65,
      label: '2出局・三振結束半局（第3出局K）',
      badge: '⚡ 2出局・絕命三振下莊！！ STRIKEOUT!!',
      src: 'assets/cg/clutch_k.png',
      theme: 'electric',
      recolorBlue: false,
      stamp: '三振出局!!',
      particles: ['#38bdf8', '#a855f7', '#e0f2fe', '#fde047']
    },
    dive_outfield: {
      id: 'dive_outfield',
      priority: 60,
      label: '2出局・外野飛撲美技',
      badge: '🦅 外野超人飛撲美技！！ SUPER CATCH!!',
      src: 'assets/cg/dive_outfield.png',
      theme: 'emerald',
      recolorBlue: false,
      stamp: '美技接殺!!',
      particles: ['#4ade80', '#fde047', '#ffffff', '#38bdf8']
    },
    dive_infield: {
      id: 'dive_infield',
      priority: 55,
      label: '2出局・內野飛撲截擊',
      badge: '🧤 內野極限飛撲截擊！！ WEB GEM!!',
      src: 'assets/cg/dive_infield.png',
      theme: 'emerald',
      recolorBlue: false,
      stamp: '神攔截!!',
      particles: ['#fde047', '#fb923c', '#4ade80', '#ffffff']
    },
    power_swing: {
      id: 'power_swing',
      priority: 45,
      durationMs: 2400,
      label: '打者啟動・必殺強振（限一擊）',
      badge: '🔥 打者覺醒・必殺強振！！ POWER SWING!!',
      src: 'assets/cg/power_swing.png',
      theme: 'crimson',
      recolorBlue: false,
      stamp: '必殺強振!!',
      particles: ['#fde047', '#f97316', '#38bdf8', '#ef4444']
    },
    magic_pitch: {
      id: 'magic_pitch',
      priority: 45,
      durationMs: 2400,
      label: '投手啟動・秘傳魔球解禁',
      badge: '⚡ 投手覺醒・秘傳魔球！！ MAGIC PITCH!!',
      src: 'assets/cg/magic_pitch.png',
      theme: 'electric',
      recolorBlue: false,
      stamp: '魔球解禁!!',
      particles: ['#38bdf8', '#fde047', '#f97316', '#ffffff']
    }
  };

  // 方案 B：6 支隊伍之 HSL 色相轉換目標參數（專為純寶藍球衣／護具精準換色）
  const TEAM_RECOLOR = {
    C: { targetHue: 2,   satMul: 1.05, lightMul: 0.96 }, // 社畜紅鯉：正紅
    D: { targetHue: 222, satMul: 1.00, lightMul: 1.00 }, // 藍海甲方龍：原純藍
    G: { targetHue: 24,  satMul: 1.10, lightMul: 1.00 }, // 橘黑高層巨人：鮮橘
    S: { targetHue: 154, satMul: 0.98, lightMul: 0.88 }, // 青燕加班隊：翡翠綠
    T: { targetHue: 47,  satMul: 1.12, lightMul: 1.06 }, // 黃黑猛虎隊：亮金黃
    W: { targetHue: 198, satMul: 1.05, lightMul: 0.92 }  // 深海機房鯨：海洋天藍
  };

  const ASSET_MANIFEST = [
    ...CHARACTERS.map(c => ({ id: c.id, label: `${c.name}（${c.title}）`, src: c.portrait })),
    { id: 'stadium_infield', label: '內野投打平滑球場', src: 'assets/stadium/stadium_infield.png' },
    { id: 'stadium_outfield', label: '全景外野平滑球場', src: 'assets/stadium/stadium_outfield.png' },
    { id: 'title_bg', label: '陽光球場主視覺', src: 'assets/stadium/title_bg.png' },
    ...Object.values(EPIC_SCENES).map(s => ({ id: 'cg_' + s.id, label: `名場面CG・${s.label}`, src: s.src })),
    { id: 'cheer_opening', label: '啦啦隊・開賽開幕女神', src: 'assets/cheer/cheer_opening.png' },
    { id: 'cheer_left', label: '啦啦隊・左側黑金應援', src: 'assets/cheer/cheer_left.png' },
    { id: 'cheer_left_celebrate', label: '啦啦隊・左側黑金跳躍慶祝', src: 'assets/cheer/cheer_left_celebrate.png' },
    { id: 'cheer_right', label: '啦啦隊・右側粉藍應援', src: 'assets/cheer/cheer_right.png' },
    { id: 'cheer_right_celebrate', label: '啦啦隊・右側粉藍愛心慶祝', src: 'assets/cheer/cheer_right_celebrate.png' },
    { id: 'cheer_trio_show', label: '啦啦隊・三人合體球場舞台秀 A', src: 'assets/cheer/cheer_trio_show.png' },
    { id: 'cheer_trio_show_2', label: '啦啦隊・三人合體球場舞台秀 B', src: 'assets/cheer/cheer_trio_show_2.png' }
  ];

  function getChar(id) {
    if (RIVAL_CHARS[id]) return RIVAL_CHARS[id];
    return CHARACTERS.find(c => c.id === id) || CHARACTERS[0];
  }

  function getTeam(code) {
    return TEAMS.find(t => t.code === code) || TEAMS[0];
  }

  function getDelivery(charOrId) {
    const ch = typeof charOrId === 'string' ? getChar(charOrId) : charOrId;
    const key = (ch && ch.delivery) || 'three_quarter';
    return DELIVERY_STYLES[key] || DELIVERY_STYLES.three_quarter;
  }

  global.BASEBALL_DATA = {
    DELIVERY_STYLES,
    CHARACTERS,
    TEAMS,
    FIELD_POSITIONS,
    BASES,
    EPIC_SCENES,
    TEAM_RECOLOR,
    ASSET_MANIFEST,
    getChar,
    getTeam,
    getDelivery
  };
})(window);
