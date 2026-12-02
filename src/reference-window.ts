// <wp-reference-window> —— 参考图浮动小窗，家族 web component 约定试点（C9）。
// 约定全文见 ai-docs/20260810-family-web-component-convention.md。要点：
//   - 组件自带 chrome（shadow DOM：样式/图标/手势），宿主 store 零知识——不 import desk/i18n/backend。
//   - 入向 = 属性/property 下灌（**程序性 set 不发事件**，同原生 <input>.value 语义）；
//     出向 = CustomEvent（只有**用户交互**发：pan/pinch/wheel/拖窗/resize/菜单/翻页/删除/吸色）。
//     宿主对回声事件做值比较（RO 在程序性改动后也会 fire）——见 side-windows.ts 适配层。
//   - 主题 = CSS 变量穿透（--bg/--ink/--line/--radius/--shadow/--z-window/--void，
//     全带 fallback，裸挂也能看）；文案 = slot（empty，宿主 light DOM 走自家 i18n）+ labels property。
//   - 图标烤进 shadow（<use href="#id"> 不穿 shadow 边界），源=家族 sprite（20260708 SVG Icons），
//     对账 id：folder / cloud / picture-in-picture / x / new(＋) / paste / trash-can（库原几何烤入）；
//     库缺的两件 = chips 裸 chevron 左右 + 1:1 像素，stopgap 自绘，2026-08-30 登记该仓 TODO.md 待画。
//   - live 镜像的**合成知识在宿主**（backend/doc-render）：宿主 set 一次 liveProvider 端口。
//
// ══ 0830 整改批（spec=ai-docs/20260830-reference-window-rework-spec.md，user 逐条拍板）══
//   borderless：标题栏退役；常驻件只剩 ＋（菜单+拖把）/ 角 grip / N>1 时 ‹ › chip（闲置淡出）。
//   多参考：单窗翻页模型（items[]，每项自带 vp；live=其中一页）。
//   长按=吸色（恒开，吸色钮/开关门退役——窗内不能画，长按无歧义）；双击=适应（显式钮退役）。
//   放大 nearest（scale≥2 关 smoothing，像素画 friendly）；底=void+点阵（屏幕空间，对齐主画布）。
//
// 手势数学仍走 common/pointer-gesture（与主画布同一套三角）。
//
// ══ 2026-09-29 抽库（edited by Claude Fable 5.1）══
//   本文件从 WeebPaint v0.14.20 src/frontend/reference-window.ts 原样抄入，随后把「那一叠卡」拆进了
//   牌组模型（./deck/deck.ts，零 DOM）。本组件 = 牌组的默认视图：卡片 / 顺序 / 当前页 / 每卡视图状态归牌组，
//   解好的位图、画布小窗的帧、手势和 gizmo 归这里。对外的方法和事件保持原样（setItems / addImage / …），
//   它们现在是牌组之上的薄包装；宿主也可以直接用 .deck。上面注释里的 ai-docs 路径都指 WeebPaint 仓。
// ══ 0.3.0：文字卡 + 链接（user 2026-09-29「reference window能不能link图片页和文字页…一个立绘只用存一次」）══
//   文字卡 = 只读、可选中、可滚动的一层 DOM（.text）：vp.scale = 字号倍率，vp.ty = 滚动位置；不走画布。
//   链接卡 = bytes 为空但有 target 的非 live 卡：内容由宿主的 linkProvider(target, kind) 按需给（书里的某一页、
//   某个图层…），只显示不存；宿主 deck.invalidate 就重取；给不出来 → 卡上如实写「内容不可用」。
// ══ 0.5.0：视频卡（user 2026-09-30「视频一定需要支持按帧播放，按帧rewind怎么办呢」「我贪一下，打开一个anime，一帧帧照着画」；
//   2026-10-21「音视频应该是当此有效」；Claude Fable 5.1 lane 7）══
//   视频**画在同一块 canvas 上**（<video> 是合法的 drawImage 源）：平移 / 捏合 / 旋转 / 1:1 / 长按吸色全和图片卡一套，零新代码；
//   <video> 本身藏在 shadow 里（1 px、clip-path 裁空，仍算「可见」——Safari 对不在画面里的 video 会停更帧）。卡上只多一条底部控制条：
//   上一帧 / 播放 / 下一帧 / 进度 / 时间。**逐帧**：浏览器没有按帧 API，正解是——
//   · 下一帧：知道帧长就 seek 到「这一帧的起点 + 1.5 帧」（落在下一帧正中，稳）；还不知道帧长时**静音播到下一帧就停**（requestVideoFrameCallback
//     报出下一帧的 mediaTime → 暂停 → 精确 seek 回那一帧），顺手量出帧长；
//   · 上一帧：seek 到「这一帧的起点 − 0.5 帧」（落在上一帧正中）；
//   · 帧长 = 连续播放时相邻两帧 mediaTime 之差的最小值（帧掉了差会变大，取最小 = 真帧长），记进 Card.play.fps（视图态，不标脏），下次开盘直接用；
//   · 没有 requestVideoFrameCallback 的浏览器（老 Firefox）：按 play.fps 或 24 估，时间栏如实不显示帧号。
//   翻到别的卡 = 暂停（画面不在眼前；音频那套「不停」是给 BGM 的，不适用）；空格 = 播放 / 暂停，← → 、, . = 上一帧 / 下一帧（窗有焦点时）。

import { pinchScaleRot, solveAnchorTranslation } from "./pointer-gesture.ts";
import type { GestureViewport } from "./pointer-gesture.ts";
import { createDeck } from "./deck/deck.ts";
import type { Card, Deck, DeckChange } from "./deck/deck.ts";
import { importIntoDeck, type RefImportOptions, type RefImportResult } from "./deck/import.ts";

export type RefViewport = GestureViewport;
export interface RefPanelRect { left: number; top: number; width: number; height: number; }
// bitmap 源：鸭子 union（只用 .close?.()/.width/.height/drawImage）。
export type RefBitmapSource = (ImageBitmap | HTMLImageElement | HTMLCanvasElement | OffscreenCanvas) & { close?: () => void };
export type RefLiveSource = HTMLCanvasElement | OffscreenCanvas | ImageBitmap;
/** 要帧时告诉宿主：窗口现在有多少设备像素。只是提示——「铺满窗口看，这么多像素就够了」。 */
export interface RefLiveWant { width: number; height: number }
/** 宿主交回的一帧。直接给画面 = 画面的像素尺寸就是这张卡的尺寸（WeebPaint 的画布小窗）。
 *  按提示出了小尺寸的宿主要另外说明这张卡「本来多大」（source 之外带 width / height），否则窗口一变大小，同样的缩放下图就跟着变大变小。 */
export type RefLiveFrame = RefLiveSource | { source: RefLiveSource; width: number; height: number };
/** 出帧函数。两个参数都可以不理（WeebPaint 现有的 provider 就不理）。返回 null = 这一帧出不了，保留上一帧。 */
export type RefLiveProvider = (want: RefLiveWant, target: string | null) => RefLiveFrame | null;
/** 链接卡的内容端口：宿主按 target 给字节（图片 / 文字…）。null = 现在给不出来（页被删了、还没加载）。 */
export type RefLinkProvider = (target: string, kind: string) => Promise<Blob | null> | Blob | null;
/** ＋ 菜单里列哪些「宿主出画面的卡」。不给 = 只有一项，用 labels.live。 */
export interface RefLiveTarget { target: string | null; label: string }
export interface RefLabels {
  load?: string; paste?: string; cloud?: string; live?: string; oneToOne?: string;
  del?: string; delConfirm?: string; closeWin?: string;
  /** move = 左上角圆钮的提示（0.4.3 起：点一下缩成小图标、按住拖动挪位置；以前只是拖把手）。 */
  prev?: string; next?: string; menu?: string; move?: string; resize?: string; resizeAria?: string;
  /** ＋ 菜单：把当前这张卡往前 / 往后挪一位。 */
  moveEarlier?: string; moveLater?: string;
  /** 计数钮（「3/12」）的提示：点它按名字跳转。 */
  jump?: string;
  /** 没有名字的卡在跳转列表里叫什么，按种类给（如 image → 图片、live → 画布镜像）。 */
  kindNames?: Record<string, string>;
  /** 链接卡取不到内容时卡上写什么。 */
  linkMissing?: string;
  /** 0.4.0 音频卡：播放 / 暂停钮、＋ 菜单里的「循环」「速度」（速度项后面跟「0.75×」）。 */
  play?: string; pause?: string; loop?: string; rate?: string;
  /** 0.4.0「只放内存」：＋ 菜单里的开关；读回来是空位时卡上那句话（前面库自己写「名字 · 大小」）。 */
  ram?: string; ramMissing?: string;
  /** 0.4.1：＋ 菜单里的「收成小图标」；收起后那颗小图标的提示（点它恢复、拖它挪位置）。 */
  minimize?: string; restore?: string;
  /** 0.5.0 视频卡：上一帧 / 下一帧钮的提示。 */
  prevFrame?: string; nextFrame?: string;
  /** 0.6.1 打码：＋ 菜单「打码」那一项的名字（后面库自己接「: 32P」或「: <lowResOff>」）、关着时写什么；
   *  「样子」那一项的名字（后面接三种样子之一的名字：低清 / 马赛克 / 模糊）。 */
  lowRes?: string; lowResOff?: string; lowResMode?: string;
  lowResSmooth?: string; lowResBlocky?: string; lowResGaussian?: string;
}
/** 卡上写的大小（「3.2 MB」）。 */
function fmtBytes(n: number): string { return n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`; }
// 多参考 item（组件运行时形；持久化映射在宿主 side-windows）。vp=null → 首次显示时 fit。
export type RefItem =
  | { kind: "image"; bitmap: RefBitmapSource; blob: Blob | null; vp: RefViewport | null }
  | { kind: "live"; vp: RefViewport | null };
// 菜单端口（2026-09-02）：菜单**不在 shadow 里**——absolute 子节点被 :host overflow:hidden 裁、又困在 :host 的
//   stacking context 被别的浮窗盖（老错误复发根因）。根治 = 挂 body 的 popup-menu 深模块（src/ui/popup-menu.ts），
//   但 frontend/ 不得 import src/ui（C2 目录格律）→ 同 liveProvider 一样由宿主 set 一次端口（形状 = togglePopupMenu 子集）。
export interface RefMenuItem { id: string; label: string; icon?: string; hidden?: boolean; danger?: boolean; separatorBefore?: boolean; }
export interface RefMenuOpts {
  anchor: HTMLElement; items: () => RefMenuItem[];
  onPick: (id: string) => void | "keep"; onClose?: () => void;
  align?: "left" | "right"; band?: "menu"; swallowOutsideTap?: boolean; ariaLabel?: string;
}
export interface RefMenuHandle { close(): void; refresh(): void; readonly isOpen: boolean; }
/** toggle 语义：同锚已开 → 关并返回 null；否则开并返回句柄。 */
export type RefMenuPort = (opts: RefMenuOpts) => RefMenuHandle | null;

const REF_LONG_PRESS_MS = 450;                // 长按吸色延迟（对齐 input.ts）
const REF_LONG_PRESS_CANCEL_SQ = 64;          // 8px²：长按期间移动超此 → 取消，回 pan
const LIVE_THROTTLE_MS = 300;                 // S9：live 全量合成节流；到期 timer 补帧收尾。这是缺省值，宿主按自己的出帧成本改 liveMinIntervalMs
const IDLE_DIM_MS = 2500;                     // 闲置淡出（.35 透明度）
const NEAREST_MIN_SCALE = 2;                  // 放大 nearest 阈值（像素画 friendly；与编辑器手感对齐可调）
// 缩放护栏（user 0830）：放大顶 50×；缩小只护到「眼睛能看到」——长边显示 ≥16px 即可
//   （user 会故意缩很小看像素图标效果，别护过头）。平移护栏 = 图的 bbox 与画布保 ≥24px 重叠（找得回来）。
const MAX_SCALE = 50;
const MIN_VISIBLE_PX = 16;
const PAN_KEEP_PX = 24;
// WeebPaint 布局事实（组件自有默认；宿主布局大改时同步这里）：
const SPAWN_LEFT = 112, SPAWN_TOP = 104;      // v112/v267：默认避开 topbar(56)+左栏(80)+iPad 状态栏
const CLAMP_MIN_LEFT = 96, CLAMP_MIN_TOP = 96;   // v268b：旧持久化位置钳进安全区
const DRAG_TOP_FLOOR = 60;                    // 拖窗 top 地板=出血区（v0.4.11，同 layers-panel）
const MIN_EDGE = 96;                          // 丝薄：最小边（user 0830「最小宽度也需要能非常小」）
const TEXT_SCALE_MIN = 0.5, TEXT_SCALE_MAX = 4;   // 文字卡字号倍率界限（基准 13px）
// 0.6.1 打码（user 11-17：网卡时 YouTube 给了 144P，反而看清了护卫舰是一个个盒子怎么搭的）。
//   档位 = 窗口画面的短边分成多少块（按窗口算，不按图：user 12-01「应该是对视口而不是对图片」）。窗只有两三百像素高，所以档位比 144 低。
//   ＋ 菜单那一项每点一下换下一档，最后一档之后回到关。
export const REF_LOW_RES_LEVELS: readonly number[] = [64, 32, 16];
/** 打码的样子（user 12-01「两种模式都可以要，可以配置」）：smooth = 压小再平滑放大（低清视频的样子，缺省）；blocky = 压小再按格子放大（马赛克）；gaussian = 高斯模糊（半径按同一档位的块大小算）。 */
export type RefLowResMode = "smooth" | "blocky" | "gaussian";
export const REF_LOW_RES_MODES: readonly RefLowResMode[] = ["smooth", "blocky", "gaussian"];

interface PanelDragState { id: number; sx: number; sy: number; ol: number; ot: number; moved: boolean; }
interface ResizeDragState { id: number; sx: number; sy: number; w0: number; h0: number; l0: number; t0: number }
interface GestureStartState { midX: number; midY: number; dist: number; angle: number; vp: RefViewport; }
interface PointerPos { x: number; y: number; }

// ══ 图标：零手抄（user 0830「svg 风格从 svg icons 取作 SSoT，不要在别处乱塞」）══
// <use href="#id"> 穿不过 shadow 边界，此前的做法是把几何烤进组件——一烤就漂（手画 chevron/1:1 事故）。
// 现在：构造时从宿主文档的内联 sprite（assets/icons.svg + icons-local.svg，皆图标库提取物/烤字 stopgap）
// **clone `<symbol>` 内容**进 shadow；文档里没这个 id → 按库协议出虚线占位（icon-missing 同形），
// 且 test/reference-icons.test.mjs 逐 id 对 index.html 守着——组件里不存在任何自绘几何。
export const REF_ICON_IDS = {
  folder: "folder", paste: "paste", cloud: "cloud", pip: "picture-in-picture", oneToOne: "one-to-one",
  trash: "trash-can", x: "x", plus: "new", prev: "chevron-left", next: "chevron-right",
  // 2026-09-29：挪动顺序 / 跳转列表。都是库里现成的图标（带杆的左右箭头、勾），没有新画。
  earlier: "back", later: "forward", current: "check",
  // 0.4.0（2026-10-09）：音频卡的播放 / 暂停。图标库里现成的。
  play: "play", pause: "pause",
  // 0.5.0（2026-10-21）：视频卡的上一帧 / 下一帧 = 图标库现成的 ⏮ ⏭（skip-prev / skip-next，20260821 入库）。没有新画。
  prevFrame: "skip-prev", nextFrame: "skip-next",
} as const;
function iconMarkup(id: string): string {
  const sym = (typeof document !== "undefined") ? document.querySelector(`svg symbol[id="${id}"]`) : null;
  if (!sym) {
    // icon-missing 占位（库协议同形：虚线方框），不静默空白
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.2" stroke-dasharray="2 2" aria-hidden="true" data-icon-missing="${id}"><rect x="4" y="4" width="16" height="16" rx="2"/></svg>`;
  }
  const attrs = ["viewBox", "fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin"]
    .map((a) => { const v = sym.getAttribute(a); return v != null ? `${a}="${v}"` : ""; })
    .filter(Boolean).join(" ");
  return `<svg ${attrs} aria-hidden="true" data-icon="${id}">${sym.innerHTML}</svg>`;
}

// chrome 全 overlay（borderless）：窗体只有 1px 边框+阴影当边界 affordance（无边界在同款点阵底上
// 根本看不见窗在哪），内容满铺。模板在构造时刻生成（图标从宿主 sprite clone，见 iconMarkup）。
function buildTemplate(): string { return `<style>
:host {
  position: fixed;
  top: 60px; left: 16px;
  display: block;
  width: 280px; height: 320px;
  min-width: ${MIN_EDGE}px; min-height: ${MIN_EDGE}px;
  resize: both;              /* 桌面鼠标拖右下角；touch 走 .grip */
  overflow: hidden;
  border: 1px solid var(--line, #3c4043);
  border-radius: var(--radius, 10px);
  outline: none;
  box-shadow: var(--shadow, 0 8px 24px rgba(0, 0, 0, 0.4));
  z-index: var(--z-window, 100);
  -webkit-tap-highlight-color: transparent;
  font-size: 13px;
  /* 底 = 纯色 --void（0.3.1，user 2026-09-30「背景也不需要加点，就纯色」）。想要和自己画布同款点阵的宿主
     （WeebPaint 0830「底=editor 画布 void 同款」）在宿主 CSS 里对 wp-reference-window 写 background-image——
     外部样式盖得过 :host。 */
  background-color: var(--void, #e6e2d6);
}
:host(:not([open])) { display: none; }
canvas {
  position: absolute; inset: 0; display: block;
  width: 100%; height: 100%;
  touch-action: none; cursor: grab;
}
canvas:active { cursor: grabbing; }
:host([pick]) canvas, :host([pick]) canvas:active { cursor: crosshair; }
/* gizmo 尺寸 = 家族浮窗标准件（user 0830「按 Layers 的大小来」）：把手 22×22 满铺（同 styles.css
   .float-panel-resize 的双斜纹渐变），＋ 28，chips 14px 图标。 */
/* 右上角两颗圆钮：＋（菜单）在左、×（关窗）在最右——关闭从菜单里提出来（2026-09-11 user「参考窗的关闭按钮提出来放在…右边。不然找不到」） */
.plus, .close {
  position: absolute; top: 4px; z-index: 3;
  width: 28px; height: 28px; padding: 0; border: none; border-radius: 50%;
  display: flex; align-items: center; justify-content: center;
  background: color-mix(in srgb, var(--bg, #202124) 72%, transparent);
  color: var(--ink, #e8eaed); cursor: pointer;   /* 纯菜单钮（0830 user：＋兼拖把很奇怪，拖归左上角点阵把手） */
  user-select: none; -webkit-user-select: none;
  transition: opacity 0.35s;
}
.close { right: 4px; }
.plus { right: 36px; }
.plus svg, .close svg { width: 16px; height: 16px; pointer-events: none; }
/* 0.4.4：三颗圆钮加一圈淡边——底色和卡片一样暗的时候（KudsRocket 文字卡）圆钮整个看不见、只剩个图标（10-18 截图核过） */
.plus, .close, .move .knob { box-shadow: 0 0 0 1px color-mix(in srgb, var(--ink, #e8eaed) 28%, transparent); }
.plus:hover, .close:hover { background: color-mix(in srgb, var(--bg, #202124) 90%, transparent); }
/* 拖动把手（user 0830「左上角加一点小点一样的拖动区域…三角形布局，没有按钮式高亮，参考 resize」）：
   与右下 resize 把手同形制同尺寸——点阵裁成左上三角、无底无框，只靠 opacity 呼吸。gizmo 纹理非 icon。 */
/* 两把手在暗图（三次元相片）上看不清（user 0830）→ 与 ＋ 同款「半透明主题底 + 主色 gizmo」：
   元素本身裁成三角形底板（clip-path），纹理走 ::after 用 currentColor=--ink。浅主题=白底黑点、暗主题=黑底白点。 */
/* 0.4.1（user 2026-10-13「参考窗左上角其实一直比较难拖」）：可点区放大到 36 px 透明方块，看得见的还是 22 px 小三角——人瞄着三角按，还是点不中。
   0.4.3（user 2026-10-18「左上角那个很akward很难点的。。。总是点不中，优化一下，或者干脆换成一个点了之后变成图标，拖动是拖动的多义按钮」）：
   换成和 ＋ / × 同款的圆钮（28 px，半透明主题底 + 图标），可点区 36 px（触屏 44 px）。**点一下 = 缩成小图标**（小图标就出现在同一个位置、同一个图标，
   再点一下恢复），**按住拖 = 挪窗**（动过 4 px 才算拖）。图标用小窗那个（= 收起后的小图标），看得出「点了会变成什么」。 */
.move {
  position: absolute; left: 0; top: 0; width: 36px; height: 36px; z-index: 3;
  padding: 0; border: none; background: transparent;
  cursor: grab; touch-action: none; user-select: none; -webkit-user-select: none;
  color: var(--ink, #e8eaed); opacity: 0.85;
  transition: opacity 0.35s;
}
@media (pointer: coarse) { .move { width: 44px; height: 44px; } }
.move .knob {
  position: absolute; left: 4px; top: 4px; width: 28px; height: 28px; border-radius: 50%;
  display: flex; align-items: center; justify-content: center;
  background: color-mix(in srgb, var(--bg, #202124) 72%, transparent);
  pointer-events: none;
}
.move .knob svg { width: 16px; height: 16px; }
.move:hover { opacity: 1; }
.move:hover .knob { background: color-mix(in srgb, var(--bg, #202124) 90%, transparent); }
.move:active { cursor: grabbing; }
/* resize 把手：斜纹沿 styles.css .float-panel-resize 家族标准件；19（user 0830：视觉上斜纹比点阵显大，稍小一点） */
.grip {
  position: absolute; right: 0; bottom: 0; width: 19px; height: 19px;
  cursor: nwse-resize; touch-action: none; z-index: 2;
  color: var(--ink, #e8eaed); opacity: 0.85;
  background: color-mix(in srgb, var(--bg, #202124) 72%, transparent);
  clip-path: polygon(100% 0, 100% 100%, 0 100%);
  transition: opacity 0.35s;
}
.grip:hover { opacity: 1; }
/* 斜纹位置：标准件是 45–52 / 66–73%，但本把手裁成三角后斜边正落在 135° 渐变线的 50% 位——第一道纹会被
   腰斩成细丝（user 0830 抓到）。整体往角落挪 13%：58–65 / 79–86%，斜边外留 ~2px 底板白边。 */
.grip::after {
  content: ""; position: absolute; inset: 0;
  background: linear-gradient(135deg,
    transparent 0 58%, currentColor 58% 65%,
    transparent 65% 79%, currentColor 79% 86%,
    transparent 86%);
}
.chips {
  position: absolute; left: 50%; bottom: 4px; transform: translateX(-50%); z-index: 2;
  display: flex; align-items: center; gap: 2px;
  background: color-mix(in srgb, var(--bg, #202124) 72%, transparent);
  border-radius: 12px; padding: 1px 4px;
  color: var(--ink, #e8eaed);
  cursor: default;   /* 计数文本不出 I-beam；按钮各自 pointer */
  transition: opacity 0.35s;
}
.chips.hidden { display: none; }
.chip { background: transparent; border: none; color: inherit; padding: 2px; cursor: pointer; display: flex; }
.chip svg { width: 14px; height: 14px; }
.chip-count { font-size: 11px; min-width: 26px; text-align: center; color: var(--ink-soft, #9aa0a6); font-family: inherit; justify-content: center; }
/* gizmo 显隐两档（user 0830「鼠标移走时 gizmos 都隐藏」；「12.12 iPad 看起来还行不干扰」→ 触屏档维持）：
   .away = 能悬停的设备指针离窗 → 全隐（进窗即现）；.idle = 闲置 2.5s 淡至 .35（触屏无悬停只有这档，
   全隐会让 chips 变盲操作）。菜单弹层不在其列。 */
:host(.idle) .plus, :host(.idle) .close, :host(.idle) .grip, :host(.idle) .chips, :host(.idle) .move { opacity: 0.35; }
/* 0.4.1 收成小图标（user 2026-10-09「reference window加一个最小化（变成一个可拖动小图标）的功能，以后让opus弄」）：
   窗缩成 44 px 圆钮（尺寸用 !important 压住 style 里的宽高——原来的宽高原样留着，恢复就回去）；里面只剩 .bubble：拖 = 挪位置，点 = 恢复。 */
:host([minimized]) {
  box-sizing: border-box !important; width: 44px !important; height: 44px !important; min-width: 0 !important; min-height: 0 !important;
  border-radius: 50% !important; resize: none !important; background-color: color-mix(in srgb, var(--bg, #202124) 85%, transparent);
}
:host([minimized]) :is(canvas, .text, .audio, .video, .empty, .move, .plus, .close, .grip, .chips) { display: none !important; }
.bubble { display: none; }
:host([minimized]) .bubble {
  display: flex; position: absolute; inset: 0; z-index: 4; align-items: center; justify-content: center;
  padding: 0; border: none; border-radius: 50%; background: transparent; color: var(--ink, #e8eaed);
  cursor: grab; touch-action: none; user-select: none; -webkit-user-select: none;
}
:host([minimized]) .bubble:active { cursor: grabbing; }
.bubble svg { width: 22px; height: 22px; pointer-events: none; }
:host(.away) .plus, :host(.away) .close, :host(.away) .grip, :host(.away) .chips, :host(.away) .move { opacity: 0; }
/* 菜单不在 shadow 里（2026-09-02）：挂 body 走 ui/popup-menu——absolute 子节点会被 :host overflow:hidden 裁、
   也困在 :host 的 stacking context 里被别的浮窗盖（老错误复发根因）。 */
/* 文字卡：只读、可选中、可滚动。单指滚动交给浏览器（touch-action: pan-y），双指捏合调字号由组件接。
   底色用主题底而不是点阵：字要能读。选中文字需要把焦点拿过来 → data-takes-focus 放行（其余 gizmo 不抢焦点）。 */
.text {
  position: absolute; inset: 0; display: none; overflow: auto; z-index: 1;
  box-sizing: border-box; padding: 36px 12px 30px 12px;   /* 0.4.4：上边留出圆钮那一排（4 + 28 px），字不再被左上角圆钮 / ＋ / × 盖住 */
  color: var(--ink, #e8eaed);
  background: color-mix(in srgb, var(--bg, #202124) 94%, transparent);
  font-size: calc(13px * var(--ref-text-scale, 1)); line-height: 1.55;
  white-space: pre-wrap; overflow-wrap: anywhere;
  user-select: text; -webkit-user-select: text;
  touch-action: pan-y; cursor: text;
  -webkit-overflow-scrolling: touch;
}
.text.shown { display: block; }
.text.missing { color: var(--ink-soft, #9aa0a6); font-style: italic; }
.empty {
  position: absolute; inset: 0;
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  gap: 6px; text-align: center; color: var(--ink-soft, #9aa0a6);
  pointer-events: none; padding: 12px; font-size: 12px;
}
.empty.hidden { display: none; }
/* 0.4.0 音频卡（2026-10-09）：卡片内容区一个播放 / 暂停 + 名字 + 能拖的进度条 + 时间；不自动放（user「其实我也觉得自动放反而烦，要不还是播放键吧」） */
.audio { position: absolute; inset: 0; display: none; z-index: 1; align-items: center; gap: 12px; padding: 12px 14px 30px 14px; box-sizing: border-box;
  color: var(--ink, #e8eaed); background: color-mix(in srgb, var(--bg, #202124) 94%, transparent); }
.audio.shown { display: flex; }
.audio .aplay { flex: none; width: 52px; height: 52px; border-radius: 50%; border: 1px solid var(--line, #5f6368); background: transparent; color: inherit; display: grid; place-items: center; cursor: pointer; padding: 0; }
.audio .aplay svg { width: 26px; height: 26px; }
.audio .ainfo { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.audio .aname { font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.audio .aseek { width: 100%; margin: 0; accent-color: var(--ink, #e8eaed); }
.audio .atime { font-size: 12px; color: var(--ink-soft, #9aa0a6); font-variant-numeric: tabular-nums; }
.audio.missing .aname { color: var(--ink-soft, #9aa0a6); font-style: italic; }
/* 0.5.0 视频卡（2026-10-21）：画面走 canvas（和图片一套手势），这里只有一条底部控制条：上一帧 / 播放 / 下一帧 / 进度 / 时间。翻页条在底下时让出一排。 */
.video { position: absolute; left: 4px; right: 4px; bottom: 4px; display: none; z-index: 2; align-items: center; gap: 2px; padding: 2px 6px; box-sizing: border-box; border-radius: 14px;
  background: color-mix(in srgb, var(--bg, #202124) 72%, transparent); color: var(--ink, #e8eaed); font-size: 11px; transition: opacity 0.35s; }
.video.shown { display: flex; }
.video.paged { bottom: 28px; }
.video button { flex: none; width: 24px; height: 24px; padding: 0; border: none; border-radius: 50%; background: transparent; color: inherit; cursor: pointer; display: grid; place-items: center; }
.video button:hover { background: color-mix(in srgb, var(--ink, #e8eaed) 14%, transparent); }
.video button:disabled { opacity: 0.35; cursor: default; }
.video button svg { width: 16px; height: 16px; pointer-events: none; }
.video .vseek { flex: 1; min-width: 24px; margin: 0 4px; accent-color: var(--ink, #e8eaed); }
.video .vtime { flex: none; color: var(--ink-soft, #9aa0a6); font-variant-numeric: tabular-nums; white-space: nowrap; }
/* <video> 本尊：藏起来但不 display:none（WebKit 对不在画面里的 video 会停更帧 / 不发帧回调），画面由 canvas 画 */
.vsrc { position: absolute; left: 0; top: 0; width: 1px; height: 1px; clip-path: inset(50%); pointer-events: none; }
.empty ::slotted(*), .empty p { margin: 0; }
:host(:focus) { box-shadow: var(--shadow, 0 8px 24px rgba(0, 0, 0, 0.4)), inset 0 0 0 2px color-mix(in srgb, var(--ink, #e8eaed) 45%, transparent); }   /* 有焦点 = 粘贴落这里：一圈细描边 */
</style>
<canvas></canvas>
<div class="text" part="text" data-takes-focus></div>
<div class="audio" part="audio"><button class="aplay" type="button"></button><div class="ainfo"><div class="aname"></div><input class="aseek" type="range" min="0" max="1000" step="1" value="0"><div class="atime"></div></div></div>
<div class="video" part="video"><button class="vprev" type="button" title="Previous frame" aria-label="Previous frame">${iconMarkup(REF_ICON_IDS.prevFrame)}</button><button class="vplay" type="button"></button><button class="vnext" type="button" title="Next frame" aria-label="Next frame">${iconMarkup(REF_ICON_IDS.nextFrame)}</button><input class="vseek" type="range" min="0" max="1000" step="1" value="0"><div class="vtime"></div></div>
<div class="empty"><slot name="empty"><p>＋ 导入参考</p></slot></div>
<button class="move" part="move" type="button" title="Tap: minimize · drag: move" aria-label="Tap: minimize · drag: move"><span class="knob">${iconMarkup(REF_ICON_IDS.pip)}</span></button>
<button class="plus" part="plus" type="button" aria-haspopup="true">${iconMarkup(REF_ICON_IDS.plus)}</button>
<button class="close" part="close" type="button">${iconMarkup(REF_ICON_IDS.x)}</button>
<div class="grip" part="grip"></div>
<button class="bubble" part="bubble" type="button" title="Restore (drag to move)" aria-label="Restore (drag to move)">${iconMarkup(REF_ICON_IDS.pip)}</button>
<div class="chips hidden">
  <button class="chip" data-page="-1" type="button">${iconMarkup(REF_ICON_IDS.prev)}</button>
  <button class="chip chip-count" data-jump type="button">1/1</button>
  <button class="chip" data-page="1" type="button">${iconMarkup(REF_ICON_IDS.next)}</button>
</div>
`; }

export class WpReferenceWindow extends HTMLElement {
  static get observedAttributes() { return ["open", "no-cloud", "minimized"]; }
  /** 0.3.1：窗身可拿焦点（粘贴归焦点）。属性只能在这里加（自定义元素构造器里加属性 = createElement 直接炸）；宿主可自定 tabindex。 */
  connectedCallback() { if (!this.hasAttribute("tabindex")) this.tabIndex = 0; }   // no-cloud：宿主云功能关 → 藏云盘选图项

  // 宿主端口：live 合成 provider（一次性 set；组件在当前页 kind=live 时消费）。null = 这个宿主没有画面可出。
  liveProvider: RefLiveProvider | null = null;
  /** 两帧之间至少隔多久（毫秒）。归宿主定：只有宿主知道自己出一帧多贵。缺省 300 = WeebPaint 现值。 */
  liveMinIntervalMs = LIVE_THROTTLE_MS;
  /** ＋ 菜单里列哪些画面（多台相机的宿主用）。null = 只列一项。 */
  liveTargets: (() => RefLiveTarget[]) | null = null;
  /** 链接卡的内容端口（0.3.0）：bytes 为空、有 target 的非 live 卡从这里要内容。null = 这个宿主没有可链接的东西。 */
  linkProvider: RefLinkProvider | null = null;
  // 宿主端口：＋ 菜单（一次性 set = ui/popup-menu 的 togglePopupMenu）。null = 没菜单（裸挂时 ＋ 无反应）。
  menuPort: RefMenuPort | null = null;
  /** 0.6.0 宿主端口：现在让不让改这副牌——人在窗里挪卡、删卡、从 ＋ 菜单加一张宿主画面的卡之前问它。
   *  返回 false = 不让：这一下什么都不做，发一个 `editrefused` 事件（宿主拿去提示，比如「这幅画锁着」）。null = 永远让（0.5 行为）。
   *  **翻页、跳到某一张、缩放平移、播放不问**——那是看，不是改。宿主自己调的 addImage / addText / deck.add 也不问：宿主在调之前自己把关。
   *  起因 = 家族「源文件原则上只读」（牌组跟着文档保存，文档锁着时不该在窗里改它；user 2026-11-08「参考窗那里也加一个让不让改的口」）。 */
  canEdit: (() => boolean) | null = null;
  private _mayEdit(): boolean {
    let ok = true;
    try { ok = !this.canEdit || this.canEdit() !== false; } catch { ok = false; }   // 端口自己抛了 = 不知道让不让 → 不让
    if (!ok) this._emit("editrefused", {});
    return ok;
  }
  /** 拖把地板（宿主注入 = ui/floating-window 运行时量的「顶栏下缘」；缺省 60 = 旧常数，裸挂可用）。
   *  拖 / 恢复 / 视口钳制三条路都吃它——出血区规则只准一个出处（2026-09-02 C2）。 */
  topFloor = DRAG_TOP_FLOOR;
  /** 0.4.0 音频卡的速度档（宿主注入，如 [1, 0.75, 0.5]；保音高）。null = 不给速度（库的缺省；user 2026-10-09「默认不开，moonsinger开」）。0.5.0 起视频卡也用它。 */
  audioRates: readonly number[] | null = null;
  /** 底边地板（宿主注入 = 屏底被占掉的高度：app 内软键盘、iOS 键盘那一块……；缺省 0）。拖 / resize / 视口钳制都吃它——
   *  否则右下角的 resize 把手会被键盘盖住（user 2026-09-30「参考窗或者任何浮窗需要保证 move 和 resize 能点到」）。改了之后宿主调 reclamp()。 */
  bottomFloor = 0;

  private _canvas: HTMLCanvasElement;
  private _cctx: CanvasRenderingContext2D;
  private _textEl: HTMLElement;
  private _audioLayer: HTMLElement; private _aPlay: HTMLButtonElement; private _aName: HTMLElement; private _aSeek: HTMLInputElement; private _aTime: HTMLElement;
  /** 0.4.0 音频卡：一个窗一个 <audio>，记着正在放哪张卡。翻到别的卡 / 关窗都不停（user「关窗的时候音乐不停」、2026-10-09「1. 不停」）。 */
  private _audio: HTMLAudioElement | null = null; private _audioOf: string | null = null; private _audioUrl: string | null = null;
  private _rate = 1;
  private _lowRes = 0;
  private _lowResMode: RefLowResMode = "smooth";
  // 打码的工作画布：两块轮流做逐级减半（一步压太狠浏览器多半只取样不平均，会走样出噪点；低清视频是好好滤过的）。
  private _lrA: HTMLCanvasElement | null = null;
  private _lrB: HTMLCanvasElement | null = null;
  /** 0.5.0 视频卡：一个窗一个 <video>（藏在 shadow 里，画面由 canvas 画）。 */
  private _videoLayer: HTMLElement; private _vPlay: HTMLButtonElement; private _vPrev: HTMLButtonElement; private _vNext: HTMLButtonElement; private _vSeek: HTMLInputElement; private _vTime: HTMLElement;
  private _video: HTMLVideoElement | null = null; private _videoOf: string | null = null; private _videoUrl: string | null = null;
  private _vFrameTime: number | null = null;    // 现在画着的这一帧的 mediaTime（requestVideoFrameCallback 报的；seek 之后清空等下一帧）
  private _vFrameDur: number | null = null;     // 量到 / 宿主给的帧长（秒）；null = 还不知道
  private _vStepping: { from: number; restoreMuted: boolean; timer: ReturnType<typeof setTimeout> } | null = null;   // 「播到下一帧就停」进行中
  private _vRaf: number | null = null;          // 播放时逐帧重画的循环
  private _emptyEl: HTMLElement;
  private _plusEl: HTMLButtonElement;
  private _menu: RefMenuHandle | null = null;     // 菜单句柄（开着才非 null）
  private _delArmed = false;                       // 删除二段确认 armed（菜单关即复位）
  private _chipsEl: HTMLElement;
  private _chipCountEl: HTMLElement;
  private _menuAnchor: HTMLElement | null = null;   // 现在开着的菜单挂在谁身上（＋ 或计数钮）

  // ---- 多参考模型：卡片归牌组；这里只留画它们要用的东西 ----
  private _deck: Deck = createDeck();
  private _offDeck: (() => void) | null = null;
  private _muted = false;                                   // 自己改牌组的那一下不听自己的回声（同步的重入守卫，不是时间窗）
  private _shownId: string | null = null;                   // 现在画着的是哪张卡
  private _bitmaps = new Map<string, RefBitmapSource>();    // 解好的位图，按卡 id
  private _decoding = new Set<string>();                    // 正在解的卡
  private _texts = new Map<string, string>();               // 解好的文字，按卡 id
  private _linked = new Map<string, Blob>();                // 链接卡取回来的字节（只显示不存）
  private _linkMissing = new Set<string>();                 // 链接卡这次取不到（页删了…）
  private _resolving = new Set<string>();                   // 正在向宿主要内容的链接卡
  private _textPinch: { id: number; x: number; y: number }[] = [];   // 文字层上的指针（捏合调字号）
  private _textPinchStart: { dist: number; scale: number } | null = null;
  private _textScrollRaf: number | null = null;
  private _labels: RefLabels = {};

  private _liveSource: RefLiveSource | null = null;
  private _liveSize: { w: number; h: number } | null = null;   // 这张卡「本来多大」（宿主没说 = 画面的像素尺寸）
  private _liveOf: string | null = null;                        // 手上这一帧是哪张卡的
  private _liveDirty = false;
  private _lastLiveComposeT: number | undefined;
  private _liveThrottle: ReturnType<typeof setTimeout> | null = null;

  private _vp: RefViewport = { tx: 0, ty: 0, scale: 1, rot: 0 };
  private _raf: number | null = null;
  private _panelDrag: PanelDragState | null = null;
  private _resizeDrag: ResizeDragState | null = null;
  private _pointers = new Map<number, PointerPos>();
  private _gestureStart: GestureStartState | null = null;
  private _picking = false;
  private _longPressTimer: ReturnType<typeof setTimeout> | null = null;
  private _lpStart: PointerPos | null = null;
  private _lpEvent: PointerEvent | null = null;
  private _idleTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    super();
    // 视口护栏（user 0830 反馈）：浏览器窗口 resize 后小窗可能整个落屏外——钳回。这不是宿主 app
    //   事件（组件约定禁的是 wp:*），是组件对自身定位环境的自理；修正后 emitRect 让宿主持久化真值。
    window.addEventListener?.("resize", () => {
      if (!this.open) return;
      if (this._clampIntoViewport()) this._emitRect();
    });
    const root = this.attachShadow({ mode: "open" });
    root.innerHTML = buildTemplate();
    this._canvas = root.querySelector("canvas")!;
    this._textEl = root.querySelector(".text")!;
    this._audioLayer = root.querySelector(".audio")!;
    this._aPlay = root.querySelector(".aplay")!; this._aName = root.querySelector(".aname")!; this._aSeek = root.querySelector(".aseek")!; this._aTime = root.querySelector(".atime")!;
    this._aPlay.innerHTML = iconMarkup(REF_ICON_IDS.play);
    this._aPlay.addEventListener("click", () => this.togglePlay());
    this._aSeek.addEventListener("input", () => { const a = this._audio; if (a && this._audioOf === this._deck.current?.id && Number.isFinite(a.duration)) { a.currentTime = (Number(this._aSeek.value) / 1000) * a.duration; this._updateAudioLayer(); } });
    this._aSeek.addEventListener("change", () => this._saveAudioPos());
    // 0.5.0 视频卡的控制条
    this._videoLayer = root.querySelector(".video")!;
    this._vPlay = root.querySelector(".vplay")!; this._vPrev = root.querySelector(".vprev")!; this._vNext = root.querySelector(".vnext")!; this._vSeek = root.querySelector(".vseek")!; this._vTime = root.querySelector(".vtime")!;
    this._vPlay.innerHTML = iconMarkup(REF_ICON_IDS.play);
    this._vPlay.addEventListener("click", () => this.togglePlay());
    this._vPrev.addEventListener("click", () => this.stepFrame(-1));
    this._vNext.addEventListener("click", () => this.stepFrame(1));
    this._vSeek.addEventListener("input", () => { const v = this._video; if (v && this._videoOf === this._deck.current?.id && Number.isFinite(v.duration)) { this._cancelStep(); v.currentTime = (Number(this._vSeek.value) / 1000) * v.duration; this._updateVideoLayer(); } });
    // 空格 = 播放 / 暂停（窗有焦点、当前是音视频卡时；文字卡 / 进度条自己的键照旧）；视频卡另有 ← → 、, . = 上一帧 / 下一帧
    this.addEventListener("keydown", (e) => {
      const cur = this._deck.current;
      if (!cur || (cur.kind !== "audio" && cur.kind !== "video") || (e.composedPath()[0] as Element)?.closest?.("input, .text")) return;
      if (e.key === " ") { e.preventDefault(); e.stopPropagation(); this.togglePlay(); }
      else if (cur.kind === "video" && (e.key === "ArrowRight" || e.key === ".")) { e.preventDefault(); e.stopPropagation(); this.stepFrame(1); }
      else if (cur.kind === "video" && (e.key === "ArrowLeft" || e.key === ",")) { e.preventDefault(); e.stopPropagation(); this.stepFrame(-1); }
    });
    this._emptyEl = root.querySelector(".empty")!;
    this._plusEl = root.querySelector(".plus")!;
    this._chipsEl = root.querySelector(".chips")!;
    this._chipCountEl = root.querySelector(".chip-count")!;
    this._cctx = this._canvas.getContext("2d")!;
    this._bind(root);
    this._offDeck = this._deck.onChange((what) => this._onDeckChange(what));
  }

  // ---- 牌组（宿主可以直接用；也可以换成自己的，比如和 VR 视图共用一副）----
  get deck(): Deck { return this._deck; }
  set deck(d: Deck) {
    if (!d || d === this._deck) return;
    this._offDeck?.();
    this._closeAllBitmaps();
    this._deck = d;
    this._shownId = null;
    this._offDeck = d.onChange((what) => this._onDeckChange(what));
    this._syncFromDeck();
  }

  // ---- 属性面（入向；程序性 set 不发事件）----
  /** 键盘焦点在参考窗上（含窗内文字卡）= 宿主的 Ctrl+V 应落到这里（0.3.1，user「看 focus」）。 */
  get hasFocus(): boolean { return document.activeElement === this; }
  get open(): boolean { return this.hasAttribute("open"); }
  set open(v: boolean) { this.toggleAttribute("open", !!v); if (!v) { this._menu?.close(); this.toggleAttribute("minimized", false); } }   // 关窗 = 菜单一并收（菜单挂 body，不随窗隐）；收着的小图标也一起还原（再开 = 整窗）
  /** 0.4.1 收成小图标（程序性 set 不发事件，同 open）。收着的时候 `rect` 照样报原来的宽高（只有位置跟着小图标走），宿主存的大小不会被 44×44 盖掉。 */
  get minimized(): boolean { return this.hasAttribute("minimized"); }
  set minimized(v: boolean) {
    if (!!v === this.minimized) return;
    if (v) {   // 收起前记下外框大小（rect 的口径 = 外框，含边框），收着的时候 rect 报它
      const r = this.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) this._restoreSize = { w: r.width, h: r.height };
    }
    this.toggleAttribute("minimized", !!v);
    if (v) this._menu?.close(); else this._afterRestore();
  }
  private _restoreSize: { w: number; h: number } | null = null;
  /** 0.6.1 打码：窗口画面的短边分成多少块（0 = 关；菜单里轮的档位见 REF_LOW_RES_LEVELS）。按窗口算：块固定在窗上，平移缩放时图在块底下走。
   *  整个窗一个状态，翻到哪张卡都照这个画；只管眼前怎么看，不改卡、不标脏、不进清单（那是看，不是改；canEdit 不问）。
   *  程序性 set 不发事件；人在菜单里换了发 `lowreschange {lowRes, mode}`，宿主想记住就记。文字卡、音频卡不受影响。 */
  get lowRes(): number { return this._lowRes; }
  set lowRes(v: number) {
    const n = Number.isFinite(v) && v > 0 ? Math.max(1, Math.round(v)) : 0;
    if (n === this._lowRes) return;
    this._lowRes = n; this._menu?.refresh(); this._invalidate();
  }
  /** 0.6.1 打码的样子（见 RefLowResMode）。程序性 set 不发事件。
   *  长按吸色：低清 / 马赛克吸的是眼前糊过的颜色；高斯模糊是加在画布上的 CSS 滤镜，吸到的是没糊的颜色。 */
  get lowResMode(): RefLowResMode { return this._lowResMode; }
  set lowResMode(v: RefLowResMode) {
    const m = REF_LOW_RES_MODES.includes(v) ? v : "smooth";
    if (m === this._lowResMode) return;
    this._lowResMode = m; this._menu?.refresh(); this._invalidate();
  }
  attributeChangedCallback(name: string, oldV: string | null, newV: string | null) {
    if (name === "no-cloud") {
      this._menu?.refresh();   // 云盘项显隐由 items() 现算
      return;
    }
    if (name === "open" && oldV !== newV && newV != null) this._afterShow();
  }
  close() { this.open = false; }   // 程序性关（不发事件）
  /** 0.4.0 导入漏斗（deck/import.ts）：嗅种类 → 够大就问宿主（ask）→ 原样 / 压（宿主注入的 transcoder）/ 只放内存 / 不要 → 进牌组；加进去了就开窗。
   *  kinds 缺省 = 图片 / 文字 / 音频 / 视频（0.5.0 起含视频）。音频 / 视频默认只放内存（0.5.0；opts.defaultRam 可按种类改）。结果（加了哪些、哪些没进、为什么）原样还给宿主，由宿主明说。 */
  async importFiles(files: readonly Blob[], opts: Omit<RefImportOptions, "kinds"> & { kinds?: readonly string[] } = {}): Promise<RefImportResult> {
    const r = await importIntoDeck(this._deck, files, { ...opts, kinds: opts.kinds ?? ["image", "text", "audio", "video"] });
    if (r.added.length || r.filled.length) this.open = true;
    return r;
  }
  /** 元素从文档里拿掉 = 停（关窗不停；整个窗没了才停）。 */
  disconnectedCallback() { this._audio?.pause(); this._cancelStep(); this._video?.pause(); }

  // ---- 0.4.0 音频卡 / 0.5.0 视频卡 ----
  /** 当前这张音频 / 视频卡：播放 / 暂停（换了一张卡 = 先停上一张、从这张记着的位置放）。不是音视频卡 = 什么都不做。 */
  togglePlay(): void {
    const cur = this._deck.current; if (!cur || (cur.kind !== "audio" && cur.kind !== "video")) return;
    const bytes = cur.bytes ?? this._linked.get(cur.id) ?? null; if (!bytes) return;
    const fail = (e: unknown) => this._emit("notice", { level: "error", code: "decode-failed", id: cur.id, name: cur.name, message: String((e as { message?: unknown })?.message ?? e) });
    if (cur.kind === "video") {
      if (this._videoOf !== cur.id) this._loadVideo(cur, bytes);
      this._cancelStep();
      const v = this._video!;
      if (v.paused || v.ended) v.play().catch(fail); else v.pause();
      this._updateVideoLayer();
      return;
    }
    if (this._audioOf !== cur.id) this._loadAudio(cur, bytes);
    const a = this._audio!;
    if (a.paused) a.play().catch(fail);
    else a.pause();
    this._updateAudioLayer();
  }
  /** 正在放（任何一张音频卡，或当前这张视频卡；逐帧时那一下短暂的静音播放不算）。 */
  get playing(): boolean { return (!!this._audio && !this._audio.paused) || (!!this._video && !this._video.paused && !this._video.ended && !this._vStepping); }

  // ---- 0.5.0 视频卡 ----
  /** 当前这张视频卡：上一帧（-1）/ 下一帧（+1）。放着的先暂停。不是视频卡 = 什么都不做。做法见文件头「0.5.0」。 */
  stepFrame(delta: -1 | 1): void {
    const cur = this._deck.current; if (!cur || cur.kind !== "video") return;
    const bytes = cur.bytes ?? this._linked.get(cur.id) ?? null; if (!bytes) return;
    if (this._videoOf !== cur.id) this._loadVideo(cur, bytes);
    const v = this._video!;
    if (this._vStepping) return;                      // 上一步还没落定
    if (!v.paused) v.pause();
    const base = this._vFrameTime ?? v.currentTime;   // 这一帧的起点（有帧回调就是精确的；没有就是 currentTime）
    const d = this._vFrameDur;
    if (delta > 0) {
      if (d != null) this._seekVideo(base + 1.5 * d);
      else if (typeof (v as HTMLVideoElement & { requestVideoFrameCallback?: unknown }).requestVideoFrameCallback === "function") {
        // 还不知道帧长：静音播到下一帧就停（_onVideoFrame 收尾）；300 ms 没等到帧（到尾了 / 解不出）就在原地停下
        const timer = setTimeout(() => { if (this._vStepping?.timer === timer) { const st = this._vStepping; this._vStepping = null; v.pause(); v.muted = st.restoreMuted; this._updateVideoLayer(); } }, 300);
        this._vStepping = { from: base, restoreMuted: v.muted, timer };
        v.muted = true;
        v.play().catch(() => { this._cancelStep(); });
      } else this._seekVideo(v.currentTime + 1 / (cur.play?.fps ?? 24));
    } else {
      this._seekVideo(Math.max(0, base - 0.5 * (d ?? 1 / (cur.play?.fps ?? 24))));
    }
    this._updateVideoLayer();
  }
  private _seekVideo(t: number) {
    const v = this._video; if (!v) return;
    v.currentTime = Number.isFinite(v.duration) ? Math.max(0, Math.min(v.duration, t)) : Math.max(0, t);
  }
  private _cancelStep() {
    const st = this._vStepping; if (!st) return;
    this._vStepping = null; clearTimeout(st.timer);
    const v = this._video; if (v) { v.pause(); v.muted = st.restoreMuted; }
  }
  /** requestVideoFrameCallback：新画了一帧。记帧的起点、量帧长、收「播到下一帧就停」的尾。 */
  private _onVideoFrame(v: HTMLVideoElement, mediaTime: number) {
    const prev = this._vFrameTime; this._vFrameTime = mediaTime;
    if (prev != null && !v.seeking) {   // 连续播放时相邻两帧之差；取最小 = 真帧长（掉帧只会让差变大）
      const d = mediaTime - prev;
      if (d > 1 / 240 && d < 1 && (this._vFrameDur == null || d < this._vFrameDur - 1e-6)) { this._vFrameDur = d; this._saveVideoPos(); }
    }
    const st = this._vStepping;
    if (st && mediaTime > st.from + 1e-6) {   // 到下一帧了：停、精确停在这一帧
      this._vStepping = null; clearTimeout(st.timer);
      v.pause(); v.muted = st.restoreMuted;
      if (Math.abs(v.currentTime - mediaTime) > 1e-4) v.currentTime = mediaTime;
    }
    this._invalidate(); this._updateVideoLayer();
  }
  private _armFrameCallback(v: HTMLVideoElement) {
    const rvfc = (v as HTMLVideoElement & { requestVideoFrameCallback?: (cb: (now: number, meta: { mediaTime: number }) => void) => number }).requestVideoFrameCallback;
    if (typeof rvfc !== "function") return;
    rvfc.call(v, (_now, meta) => { if (this._video !== v) return; this._onVideoFrame(v, meta.mediaTime); this._armFrameCallback(v); });
  }
  private _loadVideo(c: Card, bytes: Blob) {
    this._stopVideo();
    const v = document.createElement("video"), t0 = c.play?.t ?? 0;
    v.className = "vsrc"; v.playsInline = true; v.preload = "auto"; v.loop = !!c.play?.loop; v.playbackRate = this._rate;
    (v as HTMLVideoElement & { preservesPitch?: boolean }).preservesPitch = true;
    this._videoUrl = URL.createObjectURL(bytes); v.src = this._videoUrl;
    this._vFrameDur = c.play?.fps ? 1 / c.play.fps : null; this._vFrameTime = null;
    // 媒体事件是异步派发的：这个 <video> 被换掉之后晚到的 pause / seeked / error 不许碰新的那个（停掉新视频的重画循环、往别的卡记位置、报假错）
    const on = (ev: string, fn: () => void, opts?: AddEventListenerOptions) => v.addEventListener(ev, () => { if (this._video === v) fn(); }, opts);
    on("loadedmetadata", () => { if (t0 > 0) v.currentTime = Math.min(t0, Number.isFinite(v.duration) ? v.duration : t0); this._updateVideoLayer(); }, { once: true });
    on("loadeddata", () => {   // 第一帧到了：没看过的卡先按窗适应一次，再画
      if (this._deck.current?.id === c.id) { if (!this._deck.current.vp) this.fitToPanelSilent(); this._invalidate(); }
      this._updateVideoLayer();
    });
    for (const ev of ["play", "pause", "ended", "timeupdate", "durationchange"]) on(ev, () => this._updateVideoLayer());
    on("seeking", () => { this._vFrameTime = null; });
    on("seeked", () => { this._saveVideoPos(); this._invalidate(); this._updateVideoLayer(); });
    on("play", () => this._startVideoLoop(v));
    on("pause", () => { this._saveVideoPos(); this._stopVideoLoop(); });
    on("ended", () => { this._cancelStep(); this._stopVideoLoop(); this._saveVideoPos(); });
    on("error", () => this._emit("notice", { level: "error", code: "decode-failed", id: c.id, name: c.name, message: "video could not be decoded" }));
    this.shadowRoot!.appendChild(v);
    this._video = v; this._videoOf = c.id;
    this._armFrameCallback(v);
  }
  private _stopVideo() {
    this._cancelStep(); this._stopVideoLoop();
    if (this._video) { this._saveVideoPos(); this._video.pause(); this._video.removeAttribute("src"); this._video.load(); this._video.remove(); }
    if (this._videoUrl) URL.revokeObjectURL(this._videoUrl);
    this._video = null; this._videoOf = null; this._videoUrl = null; this._vFrameTime = null; this._vFrameDur = null;
  }
  /** 播放中逐帧重画（有没有帧回调都画——帧回调只管精确计时）。 */
  private _startVideoLoop(v: HTMLVideoElement) {
    if (this._vRaf != null) return;
    const tick = () => { this._vRaf = null; if (this._video !== v || v.paused || v.ended) return; this._render(); this._updateVideoLayer(); this._vRaf = requestAnimationFrame(tick); };
    this._vRaf = requestAnimationFrame(tick);
  }
  private _stopVideoLoop() { if (this._vRaf != null) { cancelAnimationFrame(this._vRaf); this._vRaf = null; } }
  /** 放到哪 / 循环 / 帧率记进卡（视图态：牌组发 view，不标脏）。 */
  private _saveVideoPos() {
    const v = this._video, id = this._videoOf; if (!v || !id || this._deck.indexOf(id) < 0) return;
    const fps = this._vFrameDur ? Math.round((1 / this._vFrameDur) * 1000) / 1000 : undefined;
    this._deck.setPlay(id, { t: Math.round(v.currentTime * 1000) / 1000, loop: v.loop, ...(fps ? { fps } : {}) });
  }
  private _updateVideoLayer() {
    const cur = this._deck.current, isVideo = cur?.kind === "video";
    const v = this._video;
    if (v && (!isVideo || this._videoOf !== cur!.id)) { this._cancelStep(); if (!v.paused) v.pause(); }   // 翻到别的卡 = 暂停
    const bytes = isVideo && cur ? (cur.bytes ?? this._linked.get(cur.id) ?? null) : null;
    const shown = !!bytes;
    this._videoLayer.classList.toggle("shown", shown);
    if (!shown || !cur) return;
    if (this._videoOf !== cur.id) this._loadVideo(cur, bytes!);
    const vv = this._video!, playing = !vv.paused && !vv.ended && !this._vStepping;
    const want = playing ? REF_ICON_IDS.pause : REF_ICON_IDS.play;
    if (this._vPlay.dataset.icon !== want) { this._vPlay.innerHTML = iconMarkup(want); this._vPlay.dataset.icon = want; }
    this._vPlay.setAttribute("aria-label", playing ? (this._labels.pause ?? "Pause") : (this._labels.play ?? "Play"));
    this._videoLayer.classList.toggle("paged", this._deck.size >= 2);
    const dur = Number.isFinite(vv.duration) ? vv.duration : null, t = vv.currentTime, d = this._vFrameDur;
    this._vSeek.disabled = !dur; this._vSeek.value = String(dur ? Math.round((t / dur) * 1000) : 0);
    this._vPrev.disabled = this._vNext.disabled = !!this._vStepping;
    const fmt = (x: number) => `${Math.floor(x / 60)}:${String(Math.floor(x % 60)).padStart(2, "0")}.${Math.floor((x % 1) * 10)}`;
    const text = `${fmt(t)}${dur ? ` / ${fmt(dur)}` : ""}${d ? ` · #${Math.round((this._vFrameTime ?? t) / d)}` : ""}${vv.playbackRate !== 1 ? ` · ${vv.playbackRate}×` : ""}${cur.play?.loop ? ` · ${this._labels.loop ?? "loop"}` : ""}`;
    if (this._vTime.textContent !== text) this._vTime.textContent = text;
  }
  private _loadAudio(c: Card, bytes: Blob) {
    this._stopAudio();
    const a = new Audio(), t0 = c.play?.t ?? 0;
    this._audioUrl = URL.createObjectURL(bytes); a.preload = "auto"; a.src = this._audioUrl;
    a.loop = !!c.play?.loop; a.playbackRate = this._rate; (a as HTMLAudioElement & { preservesPitch?: boolean }).preservesPitch = true;
    if (t0 > 0) a.addEventListener("loadedmetadata", () => { a.currentTime = Math.min(t0, Number.isFinite(a.duration) ? a.duration : t0); }, { once: true });
    for (const ev of ["timeupdate", "play", "pause", "ended", "loadedmetadata", "durationchange"]) a.addEventListener(ev, () => this._updateAudioLayer());
    a.addEventListener("pause", () => this._saveAudioPos());
    a.addEventListener("error", () => this._emit("notice", { level: "error", code: "decode-failed", id: c.id, name: c.name, message: "audio could not be decoded" }));
    this._audio = a; this._audioOf = c.id;
  }
  private _stopAudio() {
    if (this._audio) { this._saveAudioPos(); this._audio.pause(); this._audio.removeAttribute("src"); }
    if (this._audioUrl) URL.revokeObjectURL(this._audioUrl);
    this._audio = null; this._audioOf = null; this._audioUrl = null;
  }
  /** 放到哪 / 循环记进卡（视图态：牌组发 view，不标脏）。 */
  private _saveAudioPos() {
    const a = this._audio, id = this._audioOf; if (!a || !id || this._deck.indexOf(id) < 0) return;
    this._deck.setPlay(id, { t: Math.round(a.currentTime * 100) / 100, loop: a.loop });
  }
  private _updateAudioLayer() {
    const cur = this._deck.current, isAudio = cur?.kind === "audio";
    this._audioLayer.classList.toggle("shown", isAudio);
    if (!isAudio || !cur) return;
    const a = this._audio && this._audioOf === cur.id ? this._audio : null, playing = !!a && !a.paused;
    const want = playing ? REF_ICON_IDS.pause : REF_ICON_IDS.play;
    if (this._aPlay.dataset.icon !== want) { this._aPlay.innerHTML = iconMarkup(want); this._aPlay.dataset.icon = want; }
    this._aPlay.setAttribute("aria-label", playing ? (this._labels.pause ?? "Pause") : (this._labels.play ?? "Play"));
    const missing = !cur.bytes && !this._linked.get(cur.id);
    this._audioLayer.classList.toggle("missing", missing);
    const hole = missing && !!cur.ram;   // 「只放内存」读回来的空位：说清楚、教怎么补
    const name = hole ? `${cur.name || this._labels.kindNames?.audio || "audio"} · ${fmtBytes(cur.ram!.bytes)} — ${this._ramMissingText()}`
      : missing && this._linkMissing.has(cur.id) ? (this._labels.linkMissing ?? "Content unavailable") : (cur.name || this._labels.kindNames?.audio || "audio");
    if (this._aName.textContent !== name) this._aName.textContent = name;
    const dur = a && Number.isFinite(a.duration) ? a.duration : null, t = a ? a.currentTime : (cur.play?.t ?? 0);
    this._aPlay.disabled = missing; this._aSeek.disabled = !dur; this._aSeek.value = String(dur ? Math.round((t / dur) * 1000) : 0);
    const fmt = (x: number) => `${Math.floor(x / 60)}:${String(Math.floor(x % 60)).padStart(2, "0")}`;
    this._aTime.textContent = `${fmt(t)}${dur ? ` / ${fmt(dur)}` : ""}${a && a.playbackRate !== 1 ? ` · ${a.playbackRate}×` : ""}${cur.play?.loop ? ` · ${this._labels.loop ?? "loop"}` : ""}`;
  }

  get live(): boolean { return this._deck.current?.kind === "live"; }
  isLive(): boolean { return this.live; }

  get viewport(): RefViewport { return { ...this._vp }; }
  set viewport(v: RefViewport | null | undefined) {
    if (!v) return;
    if (Number.isFinite(v.tx)) this._vp.tx = v.tx;
    if (Number.isFinite(v.ty)) this._vp.ty = v.ty;
    if (Number.isFinite(v.scale)) this._vp.scale = v.scale;
    if (Number.isFinite(v.rot)) this._vp.rot = v.rot;
    this._saveCurrentVp();
    this._invalidate();
  }

  get rect(): RefPanelRect {
    const r = this.getBoundingClientRect();
    if (this.minimized) {   // 收着：位置是小图标的，宽高报收起前的外框（没量到 = style 里的宽高 + 边框；都没有 = 默认 280 × 320）
      const w = this._restoreSize?.w ?? (parseFloat(this.style.width) || 280) + 2, h = this._restoreSize?.h ?? (parseFloat(this.style.height) || 320) + 2;
      return { left: r.left, top: r.top, width: w, height: h };
    }
    return { left: r.left, top: r.top, width: r.width, height: r.height };
  }
  set rect(o: Partial<RefPanelRect> | null | undefined) {
    if (o && o.left != null && o.top != null) {
      // v268b：旧的(或越界的)持久化位置钳进安全区（iPad 顶部日期栏 + 左侧工具栏）
      this.style.left = Math.max(CLAMP_MIN_LEFT, o.left) + "px";
      this.style.top = Math.max(CLAMP_MIN_TOP, this.topFloor, o.top) + "px";
      if (o.width) this.style.width = o.width + "px";
      if (o.height) this.style.height = o.height + "px";
      if (this.minimized && o.width && o.height) this._restoreSize = null;   // 宿主收着的时候灌了新大小：以 style 为准
      this._clampIntoViewport();   // 越界持久化（大屏存小屏开）：右/下边同样钳回（未 open 时 _afterShow 兜）
    } else if (!this.style.left || !this.style.top) {
      this.style.left = SPAWN_LEFT + "px";
      this.style.top = SPAWN_TOP + "px";
    }
  }

  set labels(l: RefLabels) {
    this._labels = { ...this._labels, ...l };
    this._menu?.refresh();   // 菜单文案由 items() 现算（开着就重绘）
    const setTitle = (sel: string, title?: string, aria?: string) => {
      const b = this.shadowRoot!.querySelector(sel) as HTMLElement | null;
      if (!b) return;
      if (title) b.title = title;
      if (aria || title) b.setAttribute("aria-label", aria || title!);
    };
    setTitle(".plus", l.menu);
    setTitle(".close", l.closeWin);
    setTitle(".move", l.move);
    setTitle('[data-page="-1"]', l.prev);
    setTitle('[data-page="1"]', l.next);
    setTitle("[data-jump]", l.jump);
    setTitle(".grip", l.resize, l.resizeAria);
    setTitle(".bubble", l.restore);   // 0.4.2：收起后的小图标（0.4.1 漏挂了；没给 = 模板里的英文默认）
    setTitle(".vprev", l.prevFrame); setTitle(".vnext", l.nextFrame);   // 0.5.0 视频卡
  }

  // ---- 多参考内容 API（宿主灌注；程序性，不发事件）----
  /** 整表替换（load 恢复用）。旧 image bitmap 全部释放。 */
  setItems(items: RefItem[], index = 0) {
    this._closeAllBitmaps();
    const ids = this._mute(() => this._deck.restore({
      index,
      cards: items.map((it) => it.kind === "image"
        ? { kind: "image", bytes: it.blob, mime: it.blob?.type ?? "", vp: it.vp }
        : { kind: "live", vp: it.vp }),
    }));
    items.forEach((it, i) => { if (it.kind === "image") this._bitmaps.set(ids[i]!, it.bitmap); });
    this._shownId = this._deck.current?.id ?? null;
    this._loadCurrentVp({ fitIfMissing: true });
    this._afterItemsChanged();
  }
  /** 追加一张图并翻到它（导入漏斗尾）。 */
  addImage(bitmap: RefBitmapSource, blob: Blob | null, opts?: { name?: string; origin?: string | null }) {
    this._saveCurrentVp();
    const id = this._mute(() => this._deck.add({ kind: "image", bytes: blob, mime: blob?.type ?? "", name: opts?.name ?? "", origin: opts?.origin ?? null }));
    this._bitmaps.set(id, bitmap);
    this._shownId = id;
    this._loadCurrentVp({ fitIfMissing: true });
    this._afterItemsChanged();
  }
  /** 追加一张文字卡并翻到它（0.3.0）。name 缺省取首行。 */
  addText(text: string, opts?: { name?: string; origin?: string | null; mime?: string }) {
    this._saveCurrentVp();
    const mime = opts?.mime ?? "text/plain";
    const id = this._mute(() => this._deck.add({ kind: "text", bytes: new Blob([text], { type: mime }), mime, name: opts?.name ?? "", origin: opts?.origin ?? null }));
    this._texts.set(id, text);
    this._shownId = id;
    this._loadCurrentVp({ fitIfMissing: true });
    this._afterItemsChanged();
  }
  /** 画布镜像页：已有 → 翻过去；没有 → 追加并翻到（liveProvider 缺席 = no-op）。 */
  showLive(target: string | null = null, name = "") {
    if (!this.liveProvider) return;
    const i = this._deck.cards().findIndex((c) => c.kind === "live" && (c.target ?? null) === target);
    this._saveCurrentVp();
    this._mute(() => { if (i >= 0) this._deck.select(i); else this._deck.add({ kind: "live", target, name }); });
    this._shownId = this._deck.current?.id ?? null;
    this._liveDirty = true;
    this._loadCurrentVp({ fitIfMissing: true });
    this._afterItemsChanged();
  }
  /** 清空（换画/重置）。 */
  clearAll() {
    this._closeAllBitmaps();
    this._mute(() => this._deck.clear());
    this._shownId = null;
    this._stopLiveTimer();
    this._afterItemsChanged();
  }
  /** 宿主读走全部状态（desk 同步 + 保存收集）。当前页 vp 先回写。 */
  getRefState(): { index: number; items: Array<{ kind: "image"; blob: Blob | null; vp: RefViewport | null } | { kind: "live"; vp: RefViewport | null }> } {
    this._saveCurrentVp();
    return {
      index: this._deck.index,
      items: this._deck.cards().map((c) => c.kind === "live"
        ? { kind: "live" as const, vp: c.vp ? { ...c.vp } : null }
        : { kind: "image" as const, blob: c.bytes, vp: c.vp ? { ...c.vp } : null }),
    };
  }
  get itemCount(): number { return this._deck.size; }

  fitToPanel() {
    const src = this._sourceSize();
    if (!src) return;
    const bw = this._canvas.width / (window.devicePixelRatio || 1);
    const bh = this._canvas.height / (window.devicePixelRatio || 1);
    if (src.w <= 0 || src.h <= 0 || bw <= 0 || bh <= 0) return;
    const s = Math.min(bw / src.w, bh / src.h) * 0.95;
    this._vp = { tx: bw / 2, ty: bh / 2, scale: s, rot: 0 };
    this._saveCurrentVp();
    this._emitViewport();   // 状态真变（双击适应/载图自适应）→ 宿主该持久化；非属性回灌
    this._invalidate();
  }

  /** 1:1 像素（user 0830）：1 图像素 = 1 **设备**像素（像素图标真面目；scale=1/dpr）、摆正（rot=0）、
   *  当前画布中心的图点保持锚定。菜单项触发 = 用户交互 → 发事件。 */
  oneToOne() {
    const src = this._sourceSize();
    if (!src) return;
    const dpr = window.devicePixelRatio || 1;
    const bw = this._canvas.width / dpr, bh = this._canvas.height / dpr;
    const ip = screenToImg(bw / 2, bh / 2, this._vp);   // 锚：当前在画布中心的图点
    const scale = 1 / dpr;
    const t = solveAnchorTranslation(ip, scale, 0, bw / 2, bh / 2);
    this._vp = { tx: t.tx, ty: t.ty, scale, rot: 0 };
    this._containVp();
    this._saveCurrentVp();
    this._emitViewport();
    this._invalidate();
  }

  // 缩放界限：放大顶 MAX_SCALE；缩小到长边显示 ≥ MIN_VISIBLE_PX 即止（小图不设限到 1:1 之上）。
  private _scaleBounds(): { lo: number; hi: number } {
    const src = this._sourceSize();
    const lo = src ? Math.min(1, MIN_VISIBLE_PX / Math.max(src.w, src.h)) : 0.02;
    return { lo, hi: MAX_SCALE };
  }
  // 平移护栏：图的（旋转后）bbox 与画布保 ≥keep 重叠——图永远找得回来；keep 对小图/小窗自适应收缩。
  private _containVp() {
    const src = this._sourceSize();
    if (!src) return;
    const dpr = window.devicePixelRatio || 1;
    const cw = this._canvas.width / dpr, ch = this._canvas.height / dpr;
    if (!(cw > 0) || !(ch > 0)) return;
    const v = this._vp;
    const c = Math.abs(Math.cos(v.rot)), s = Math.abs(Math.sin(v.rot));
    const halfW = ((src.w * c + src.h * s) / 2) * v.scale;
    const halfH = ((src.w * s + src.h * c) / 2) * v.scale;
    const keepX = Math.min(PAN_KEEP_PX, halfW, cw / 2);
    const keepY = Math.min(PAN_KEEP_PX, halfH, ch / 2);
    v.tx = clamp(v.tx, keepX - halfW, cw - keepX + halfW);
    v.ty = clamp(v.ty, keepY - halfH, ch - keepY + halfH);
  }

  // 宿主在 doc 像素/结构变化时调（组件不监听宿主全局事件）。真合成在 _render 里按脏标+节流做。
  //   target 不给 = 「有东西变了」（WeebPaint 现有用法）；给了 = 只有那一个画面变了，当前看的不是它就不理。
  markLiveDirty(target?: string | null) {
    if (!this.live) return;
    if (target !== undefined && (this._deck.current?.target ?? null) !== target) return;
    this._liveDirty = true;
    this._invalidate();
  }

  // ---- 出向事件 ----
  private _emit(name: string, detail?: unknown) {
    this.dispatchEvent(new CustomEvent(name, { detail }));
  }
  private _emitViewport() { this._emit("viewportchange", { ...this._vp }); }
  private _emitRect() { this._emit("rectchange", this.rect); }
  private _emitItems() { this._emit("itemschange", { index: this._deck.index, count: this._deck.size }); }

  // ---- 内部：item 切换 ----
  private _saveCurrentVp() {
    const cur = this._deck.current;
    if (cur) this._mute(() => this._deck.setView(cur.id, this._vp));
  }
  private _loadCurrentVp(opts: { fitIfMissing: boolean }) {
    const cur = this._deck.current;
    if (!cur) return;
    if (cur.vp) this._vp = { ...cur.vp };
    else if (opts.fitIfMissing) {
      // 画布可能还没 size（窗未开）：先置单位 vp，_afterShow/_render 前再 fit
      this._vp = { tx: 0, ty: 0, scale: 1, rot: 0 };
      queueMicrotask(() => { if (!this._deck.current?.vp) this.fitToPanelSilent(); });
    }
  }
  /** fit 但不发事件（程序性初始适应；用户双击走 fitToPanel）。 */
  fitToPanelSilent() {
    if (this._deck.current?.kind === "text") { this._vp = { tx: 0, ty: 0, scale: 1, rot: 0 }; this._saveCurrentVp(); this._updateTextLayer(); return; }
    const src = this._sourceSize();
    if (!src) return;
    const bw = this._canvas.width / (window.devicePixelRatio || 1);
    const bh = this._canvas.height / (window.devicePixelRatio || 1);
    if (src.w <= 0 || src.h <= 0 || bw <= 0 || bh <= 0) return;
    const s = Math.min(bw / src.w, bh / src.h) * 0.95;
    this._vp = { tx: bw / 2, ty: bh / 2, scale: s, rot: 0 };
    this._saveCurrentVp();
    this._invalidate();
  }
  private _page(delta: number) {
    const n = this._deck.size;
    if (n < 2) return;
    this._saveCurrentVp();
    this._mute(() => this._deck.select((this._deck.index + delta + n) % n));
    this._shownId = this._deck.current?.id ?? null;
    if (this.live) this._liveDirty = true;
    this._loadCurrentVp({ fitIfMissing: true });
    this._afterItemsChanged();
    this._emitItems();   // 用户翻页 → 宿主持久化 index
  }
  /** 用户把当前这张卡挪一位。还在看这张卡，只是它排的位置变了。 */
  private _moveCurrent(delta: number) {
    const cur = this._deck.current;
    const to = this._deck.index + delta;
    if (!cur || to < 0 || to >= this._deck.size) return;
    if (!this._mayEdit()) return;   // 0.6.0：宿主说现在不让改
    this._saveCurrentVp();
    this._mute(() => this._deck.move(cur.id, to));
    this._afterItemsChanged();
    this._emitItems();   // 用户改了顺序 → 宿主持久化
  }
  /** 用户从跳转列表里点了第 i 张。 */
  private _jumpTo(i: number) {
    if (i === this._deck.index || i < 0 || i >= this._deck.size) return;
    this._saveCurrentVp();
    this._mute(() => this._deck.select(i));
    this._shownId = this._deck.current?.id ?? null;
    if (this.live) this._liveDirty = true;
    this._loadCurrentVp({ fitIfMissing: true });
    this._afterItemsChanged();
    this._emitItems();
  }
  private _cardLabel(c: Card, i: number): string {
    const firstLine = c.kind === "text" ? (this._texts.get(c.id) ?? "").split("\n").find((l) => l.trim())?.trim().slice(0, 24) : "";
    const name = c.name || firstLine || this._labels.kindNames?.[c.kind] || c.kind;
    return `${i + 1}  ${name}`;
  }
  private _deleteCurrent() {
    const cur = this._deck.current;
    if (!cur) return;
    if (!this._mayEdit()) return;   // 0.6.0：宿主说现在不让改
    this._bitmaps.get(cur.id)?.close?.();
    this._bitmaps.delete(cur.id);
    this._mute(() => this._deck.remove(cur.id));
    this._shownId = this._deck.current?.id ?? null;
    if (this.live) this._liveDirty = true;
    this._loadCurrentVp({ fitIfMissing: true });
    this._afterItemsChanged();
    this._emitItems();   // 用户删除 → 宿主持久化
  }

  // ---- 牌组 ⇄ 视图 ----
  /** 自己改牌组的那一下不听自己的回声。别的监听者（宿主、VR 视图）照常收到。 */
  private _mute<T>(fn: () => T): T {
    const was = this._muted;
    this._muted = true;
    try { return fn(); } finally { this._muted = was; }
  }
  private _closeAllBitmaps() {
    for (const bm of this._bitmaps.values()) bm.close?.();
    this._bitmaps.clear();
    this._texts.clear(); this._linked.clear(); this._linkMissing.clear();
    this._stopVideo();   // 整副牌换了：视频跟着卡走
  }
  /** 别人（宿主直接用 .deck、或共用这副牌的另一个视图）改了牌组。 */
  private _onDeckChange(what: DeckChange) {
    if (this._muted) return;
    if (what.type === "invalidate") {
      const c = this._deck.get(what.id);
      if (c?.kind === "live") { if (this._deck.current?.id === what.id) this.markLiveDirty(); return; }
      // 链接卡：内容变了 → 扔掉手上那份，重新向宿主要
      if (c && !c.bytes && c.target) {
        this._linked.delete(c.id); this._linkMissing.delete(c.id);
        this._texts.delete(c.id);
        this._bitmaps.get(c.id)?.close?.(); this._bitmaps.delete(c.id);
        if (this._videoOf === c.id) this._stopVideo();   // 0.5.0：链接视频卡内容变了 → 拿掉旧 <video>，取回新字节后重新装（不接着放旧的）
      }
    }
    this._syncFromDeck();
  }
  /** 把视图对齐到牌组现状。幂等：牌组没变就什么都不做。 */
  private _syncFromDeck() {
    for (const [id, bm] of this._bitmaps) {
      if (this._deck.indexOf(id) < 0) { bm.close?.(); this._bitmaps.delete(id); }
    }
    for (const m of [this._texts, this._linked] as Map<string, unknown>[]) for (const id of [...m.keys()]) if (this._deck.indexOf(id) < 0) m.delete(id);
    for (const id of [...this._linkMissing]) if (this._deck.indexOf(id) < 0) this._linkMissing.delete(id);
    if (this._audioOf && this._deck.indexOf(this._audioOf) < 0) this._stopAudio();   // 正在放的那张被删了 = 停
    if (this._videoOf && this._deck.indexOf(this._videoOf) < 0) this._stopVideo();
    for (const c of this._deck.cards()) {
      if (c.kind === "live") continue;
      const bytes = c.bytes ?? this._linked.get(c.id) ?? null;
      if (!bytes) {
        if (c.target && !this._linkMissing.has(c.id) && !this._resolving.has(c.id)) this._resolveLink(c);
        continue;
      }
      if (c.kind === "image" && !this._bitmaps.has(c.id) && !this._decoding.has(c.id)) this._decode(c, bytes);
      else if (c.kind === "text" && !this._texts.has(c.id) && !this._decoding.has(c.id)) this._decodeText(c, bytes);
    }
    const cur = this._deck.current;
    if ((cur?.id ?? null) !== this._shownId) {
      this._shownId = cur?.id ?? null;
      if (cur?.kind === "live") this._liveDirty = true;
      this._loadCurrentVp({ fitIfMissing: true });
    } else if (cur?.vp) {
      const a = cur.vp, b = this._vp;
      if (a.tx !== b.tx || a.ty !== b.ty || a.scale !== b.scale || a.rot !== b.rot) this._vp = { ...a };
    }
    this._afterItemsChanged();
  }
  /** 只给了字节没给位图的图片卡（宿主直接往牌组里加的）：这里解。解不出来要说，不许装没事。 */
  private _decode(c: Card, bytes: Blob) {
    if (typeof createImageBitmap !== "function") return;
    this._decoding.add(c.id);
    createImageBitmap(bytes).then((bm) => {
      this._decoding.delete(c.id);
      if (this._deck.indexOf(c.id) < 0 || this._bitmaps.has(c.id)) { bm.close?.(); return; }
      this._bitmaps.set(c.id, bm);
      if (this._deck.current?.id === c.id) {
        if (!this._deck.current.vp) this.fitToPanelSilent();
        this._invalidate();
      }
    }, (e: unknown) => {
      this._decoding.delete(c.id);
      this._emit("notice", { level: "error", code: "decode-failed", id: c.id, name: c.name, message: String((e as { message?: unknown })?.message ?? e) });
    });
  }
  private _decodeText(c: Card, bytes: Blob) {
    this._decoding.add(c.id);
    bytes.text().then((text) => {
      this._decoding.delete(c.id);
      if (this._deck.indexOf(c.id) < 0) return;
      this._texts.set(c.id, text);
      if (this._deck.current?.id === c.id) this._afterItemsChanged();
    }, (e: unknown) => {
      this._decoding.delete(c.id);
      this._emit("notice", { level: "error", code: "decode-failed", id: c.id, name: c.name, message: String((e as { message?: unknown })?.message ?? e) });
    });
  }
  /** 链接卡：向宿主要内容。要不到 → 记下「缺」，卡上如实写；宿主 invalidate 后再要。 */
  private _resolveLink(c: Card) {
    if (!this.linkProvider || !c.target) { this._linkMissing.add(c.id); if (this._deck.current?.id === c.id) this._afterItemsChanged(); return; }
    this._resolving.add(c.id);
    Promise.resolve().then(() => this.linkProvider!(c.target!, c.kind)).then((blob) => {
      this._resolving.delete(c.id);
      if (this._deck.indexOf(c.id) < 0) return;
      if (blob) this._linked.set(c.id, blob); else this._linkMissing.add(c.id);
      this._syncFromDeck();
    }, (e: unknown) => {
      this._resolving.delete(c.id);
      this._linkMissing.add(c.id);
      this._emit("notice", { level: "error", code: "link-failed", id: c.id, name: c.name, target: c.target, message: String((e as { message?: unknown })?.message ?? e) });
      this._syncFromDeck();
    });
  }
  private _afterItemsChanged() {
    if (!this.live) this._stopLiveTimer();
    this._updateEmptyHint();
    this._updateChips();
    this._updateTextLayer();
    this._updateAudioLayer();
    this._updateVideoLayer();
    this._invalidate();
  }
  /** 文字卡：内容层显示 / 隐藏 + 灌内容 + 字号 + 滚动位置。 */
  private _updateTextLayer() {
    const cur = this._deck.current;
    const hole = !!cur && cur.kind !== "audio" && cur.kind !== "live" && !!cur.ram && !cur.bytes;   // 「只放内存」的空位（图片 / 文字）：这一层写一句话
    const isText = cur?.kind === "text" || hole;
    this._textEl.classList.toggle("shown", isText);
    this._canvas.style.visibility = isText || cur?.kind === "audio" ? "hidden" : "";
    if (!isText || !cur) return;
    if (hole) {
      this._textEl.classList.add("missing");
      const content = `${cur.name || this._labels.kindNames?.[cur.kind] || cur.kind} · ${fmtBytes(cur.ram!.bytes)}\n${this._ramMissingText()}`;
      if (this._textEl.textContent !== content) this._textEl.textContent = content;
      return;
    }
    const text = this._texts.get(cur.id);
    const missing = text === undefined && this._linkMissing.has(cur.id);
    this._textEl.classList.toggle("missing", missing);
    const content = text ?? (missing ? (this._labels.linkMissing ?? "Content unavailable") : "");
    if (this._textEl.textContent !== content) this._textEl.textContent = content;
    this._textEl.style.setProperty("--ref-text-scale", String(this._vp.scale));
    // 滚动位置：内容刚灌进去时 scrollHeight 还没长出来，下一帧再对
    const ty = this._vp.ty;
    if (Math.abs(this._textEl.scrollTop - ty) > 0.5) requestAnimationFrame(() => { if (this._deck.current?.id === cur.id) this._textEl.scrollTop = ty; });
  }
  private _updateChips() {
    const n = this._deck.size;
    this._chipsEl.classList.toggle("hidden", n < 2);
    if (n >= 2) this._chipCountEl.textContent = `${this._deck.index + 1}/${n}`;
  }
  private _sourceSize(): { w: number; h: number } | null {
    const cur = this._deck.current;
    if (!cur) return null;
    if (cur.kind === "live") {
      this._dropLiveIfOther(cur);
      if (!this._liveSource && this.liveProvider) this._takeLiveFrame(cur);
      return this._liveSource ? this._liveSize : null;
    }
    if (cur.kind === "video") {
      const v = this._video;
      return v && this._videoOf === cur.id && v.videoWidth > 0 ? { w: v.videoWidth, h: v.videoHeight } : null;   // 还没到第一帧 → 暂时没有尺寸
    }
    const bm = this._bitmaps.get(cur.id);
    return bm ? { w: bm.width, h: bm.height } : null;   // 还在解 → 暂时没有尺寸
  }

  // ---- 内部：显示/绑定 ----
  private _afterShow() {
    if (!this.style.left || !this.style.top) {
      this.style.left = SPAWN_LEFT + "px";
      this.style.top = SPAWN_TOP + "px";
    }
    this._clampIntoViewport();   // 开窗即钳（restore 的越界位置在 display:none 期钳不了）
    this._resizeCanvasToBody();
    this._updateEmptyHint();
    this._updateChips();
    if (this.live) this._liveDirty = true;   // 重新打开 = 默认重画一次
    // 窗关着时灌入的 item 没法 fit（canvas 零尺寸）→ 开窗补一次静默适应
    if (this._deck.current && !this._deck.current.vp) this.fitToPanelSilent();
    this._pokeIdle();
    this._invalidate();
  }

  private _bind(root: ShadowRoot) {
    // ＋ = 纯菜单钮（0830：兼拖把「很奇怪」→ 拖归左上角点阵把手 .move）
    this._plusEl.addEventListener("click", () => this._toggleMenu());
    // ×（2026-09-11 从菜单提出来）：用户交互关窗 → 发 openchange（宿主写 desk + 同步主菜单 toggle 态）
    root.querySelector(".close")!.addEventListener("click", () => { this.open = false; this._emit("openchange", { open: false }); });
    // 左上角圆钮（0.4.3）：按住拖过 4 px = 拖整窗（钳在视口内）；没拖就松手 = 缩成小图标（同 ＋ 菜单那一项，发 minimizechange）；键盘回车 / 空格同点一下
    const move = root.querySelector(".move") as HTMLElement;
    move.addEventListener("pointerdown", (e) => {
      const r = this.getBoundingClientRect();
      this._panelDrag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, ol: r.left, ot: r.top, moved: false };
      try { move.setPointerCapture(e.pointerId); } catch {}
      e.preventDefault();
    });
    move.addEventListener("pointermove", (e) => {
      const d = this._panelDrag;
      if (!d || e.pointerId !== d.id) return;
      if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 4) return;   // 手抖不算拖（松手 = 点）
      d.moved = true;
      const w = this.offsetWidth, h = this.offsetHeight;
      const left = clamp(d.ol + (e.clientX - d.sx), 0, window.innerWidth - w);
      const top = clamp(d.ot + (e.clientY - d.sy), this.topFloor, Math.max(this.topFloor, window.innerHeight - this.bottomFloor - h));
      this.style.left = left + "px";
      this.style.top = top + "px";
      this._emitRect();
    });
    const endMove = (e: PointerEvent) => {
      const d = this._panelDrag;
      if (d && e.pointerId === d.id) {
        try { move.releasePointerCapture(e.pointerId); } catch {}
        this._panelDrag = null;
        if (e.type === "pointerup" && !d.moved) this._setMinimizedByUser(true);
      }
    };
    move.addEventListener("pointerup", endMove);
    move.addEventListener("pointercancel", endMove);
    move.addEventListener("click", (e) => { if ((e as MouseEvent).detail === 0) this._setMinimizedByUser(true); });   // 键盘（detail 0）；鼠标 / 触屏的点在 pointerup 里处理过了

    // 0.4.1 收起后的小图标：按下拖过 4 px = 挪位置（钳在视口内，发 rectchange——宿主存的宽高不变，见 rect getter）；没拖就松手 = 恢复。
    const bubble = root.querySelector(".bubble") as HTMLElement;
    let bub: { id: number; sx: number; sy: number; ol: number; ot: number; moved: boolean } | null = null;
    bubble.addEventListener("pointerdown", (e) => {
      const r = this.getBoundingClientRect();
      bub = { id: e.pointerId, sx: e.clientX, sy: e.clientY, ol: r.left, ot: r.top, moved: false };
      try { bubble.setPointerCapture(e.pointerId); } catch {}
      e.preventDefault();
    });
    bubble.addEventListener("pointermove", (e) => {
      if (!bub || e.pointerId !== bub.id) return;
      const dx = e.clientX - bub.sx, dy = e.clientY - bub.sy;
      if (!bub.moved && Math.hypot(dx, dy) < 4) return;
      bub.moved = true;
      const w = this.offsetWidth, h = this.offsetHeight;
      this.style.left = clamp(bub.ol + dx, 0, window.innerWidth - w) + "px";
      this.style.top = clamp(bub.ot + dy, this.topFloor, Math.max(this.topFloor, window.innerHeight - this.bottomFloor - h)) + "px";
      this._emitRect();
    });
    const endBubble = (e: PointerEvent) => {
      if (!bub || e.pointerId !== bub.id) return;
      try { bubble.releasePointerCapture(e.pointerId); } catch {}
      const tap = !bub.moved && e.type === "pointerup";
      bub = null;
      if (tap) this._setMinimizedByUser(false);
    };
    bubble.addEventListener("pointerup", endBubble);
    bubble.addEventListener("pointercancel", endBubble);

    // 菜单 = ui/popup-menu 深模块（挂 body；外点关 + 吞掉那一击 + Escape 都在模块里）。这里只剩闲置计时。
    root.addEventListener("pointerdown", () => this._pokeIdle(), { capture: true });
    root.addEventListener("pointermove", () => this._pokeIdle(), { capture: true, passive: true });
    // 能悬停的设备（鼠标 / 带悬停的笔；iPad 触屏主指针 = hover:none 走 idle 档）：指针离窗全隐、进窗即现。
    //   拖窗/resize/手势进行中不隐（capture 期指针可能在窗外）。
    const hoverCapable = typeof matchMedia === "function" && matchMedia("(hover: hover)").matches;
    if (hoverCapable) {
      this.addEventListener("pointerenter", () => this.classList.remove("away"));
      this.addEventListener("pointerleave", () => {
        if (this._panelDrag || this._resizeDrag || this._pointers.size > 0) return;
        this.classList.add("away");
      });
    }

    // 翻页 chips；中间的计数是跳转列表的入口
    this._chipsEl.addEventListener("click", (e) => {
      const t = e.target as Element;
      if (t.closest("[data-jump]")) { this._toggleJump(); return; }
      const b = t.closest("[data-page]") as HTMLElement | null;
      if (b) this._page(parseInt(b.dataset.page!, 10));
    });

    // 瞥一眼不能有代价（user 2026-09-29 同意）：用鼠标 / 手指点窗里的任何东西，都不许把键盘焦点从宿主那里拿走
    //   ——写作 app 里点一下参考窗就把软键盘收了，是在冷启动时添堵。拦的是「按下」的默认行为（挪焦点、起选区），
    //   click 照常触发；用 Tab 键走到这些按钮上不受影响。将来要让用户选中文字的卡，在内容上标 data-takes-focus 放行。
    //   **0.3.1（user 2026-09-30「这个看 focus 吧」）**：粘贴归焦点——窗身（画面 / 空态 / 拖把 / 手柄）按下就拿焦点
    //   （宿主元素 tabindex=0；宿主的 paste 监听看 hasFocus 分流），只有四个小钮（翻页 / ＋ / ×）仍不夺焦点：瞥一眼翻页零代价。
    const keepHostFocus = (e: Event) => {
      const t = e.target as Element | null;
      if (!t?.closest?.("button")) return;   // 窗身 → 让浏览器把焦点落到 host（tabindex=0）
      e.preventDefault();
    };
    root.addEventListener("pointerdown", keepHostFocus);
    root.addEventListener("mousedown", keepHostFocus);

    // v134 touch resize 手柄（CSS resize:both 只支持鼠标）
    const grip = root.querySelector(".grip") as HTMLElement;
    grip.addEventListener("pointerdown", (e: PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      try { grip.setPointerCapture(e.pointerId); } catch {}
      const r = this.getBoundingClientRect();
      this._resizeDrag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, w0: r.width, h0: r.height, l0: r.left, t0: r.top };
    });
    grip.addEventListener("pointermove", (e: PointerEvent) => {
      if (!this._resizeDrag || e.pointerId !== this._resizeDrag.id) return;
      // 右 / 下边不出视口（下边还要留出 bottomFloor：把手别缩进键盘底下）
      const w = Math.max(MIN_EDGE, Math.min(window.innerWidth - 8 - this._resizeDrag.l0, this._resizeDrag.w0 + (e.clientX - this._resizeDrag.sx)));
      const h = Math.max(MIN_EDGE, Math.min(window.innerHeight - this.bottomFloor - 8 - this._resizeDrag.t0, this._resizeDrag.h0 + (e.clientY - this._resizeDrag.sy)));
      this.style.width = w + "px";
      this.style.height = h + "px";
      this._emitRect();
    });
    const endResize = (e: PointerEvent) => {
      if (this._resizeDrag && e.pointerId === this._resizeDrag.id) {
        try { grip.releasePointerCapture(e.pointerId); } catch {}
        this._resizeDrag = null;
      }
    };
    grip.addEventListener("pointerup", endResize);
    grip.addEventListener("pointercancel", endResize);

    // 文字层（0.3.0）：单指滚动 / 选字归浏览器；双指捏合 = 字号；ctrl+滚轮 = 字号；滚动位置进牌组（不标脏）
    const tx = this._textEl;
    tx.addEventListener("scroll", () => {
      if (this._textScrollRaf != null) return;
      this._textScrollRaf = requestAnimationFrame(() => {
        this._textScrollRaf = null;
        if (this._deck.current?.kind !== "text") return;
        this._vp.ty = tx.scrollTop;
        this._saveCurrentVp();
        this._emitViewport();
      });
    }, { passive: true });
    tx.addEventListener("pointerdown", (e) => {
      this._textPinch.push({ id: e.pointerId, x: e.clientX, y: e.clientY });
      if (this._textPinch.length === 2) {
        const [a, b] = this._textPinch;
        this._textPinchStart = { dist: Math.hypot(b.x - a.x, b.y - a.y) || 1, scale: this._vp.scale };
        try { tx.setPointerCapture(e.pointerId); } catch {}
        e.preventDefault();
      }
    });
    tx.addEventListener("pointermove", (e) => {
      const p = this._textPinch.find((q) => q.id === e.pointerId);
      if (!p) return;
      p.x = e.clientX; p.y = e.clientY;
      if (this._textPinch.length >= 2 && this._textPinchStart) {
        const [a, b] = this._textPinch;
        const dist = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        this._setTextScale(this._textPinchStart.scale * (dist / this._textPinchStart.dist));
        e.preventDefault();
      }
    });
    const endTextPointer = (e: PointerEvent) => {
      this._textPinch = this._textPinch.filter((q) => q.id !== e.pointerId);
      if (this._textPinch.length < 2) this._textPinchStart = null;
    };
    tx.addEventListener("pointerup", endTextPointer);
    tx.addEventListener("pointercancel", endTextPointer);
    tx.addEventListener("wheel", (e) => {
      if (!(e.ctrlKey || e.metaKey)) return;   // 普通滚轮 = 滚动，归浏览器
      e.preventDefault();
      this._setTextScale(this._vp.scale * Math.exp(-e.deltaY * 0.005));
    }, { passive: false });

    // 内部画布手势（pan / pinch / rotate / wheel / 双击适应 / 吸色）
    this._canvas.addEventListener("pointerdown", (e) => this._onDown(e), { passive: false });
    this._canvas.addEventListener("pointermove", (e) => this._onMove(e), { passive: false });
    this._canvas.addEventListener("pointerup", (e) => this._onUp(e), { passive: false });
    this._canvas.addEventListener("pointercancel", (e) => this._onUp(e), { passive: false });
    this._canvas.addEventListener("wheel", (e) => this._onWheel(e), { passive: false });
    this._canvas.addEventListener("dblclick", () => this.fitToPanel());

    // 窗口大小变 → 重画。v216：canvas.width 赋值立即清空画布——同步 _render 而非 rAF defer，
    // 避免 resize 时 1 帧空白闪屏。rectchange 在这里也发（桌面 CSS resize:both 没有拖 handle 事件，
    // RO 是唯一出口）；程序性 rect 下灌产生的回声由宿主值比较吸收。
    const ro = new ResizeObserver(() => {
      this._clampIntoViewport();   // native CSS resize:both 没有 handle 事件可钳 → 这里兜（幂等收敛）
      this._resizeCanvasToBody();
      if (this._raf) { cancelAnimationFrame(this._raf); this._raf = null; }
      this._render();
      this._emitRect();
    });
    ro.observe(this);
  }

  private _ramMissingText(): string { return this._labels.ramMissing ?? "Kept in memory only, not saved. Drop the file here or import it again with ＋."; }
  private _menuItems(): RefMenuItem[] {
    const l = this._labels, cur = this._deck.current;
    return [
      { id: "load",     label: l.load ?? "Load image",   icon: REF_ICON_IDS.folder },
      { id: "paste",    label: l.paste ?? "Paste",       icon: REF_ICON_IDS.paste },
      { id: "cloud",    label: l.cloud ?? "From cloud",  icon: REF_ICON_IDS.cloud, hidden: this.hasAttribute("no-cloud") },
      // 宿主出画面的卡：宿主没给 provider 就不列（写作 app 没有画布可镜像）；多台相机的宿主经 liveTargets 列多项
      ...this._liveMenuItems(),
      { id: "onetoone", label: l.oneToOne ?? "1:1",      icon: REF_ICON_IDS.oneToOne, hidden: this._deck.current?.kind === "audio" },
      // 0.6.1 打码（user 11-17 愿望单 F-288）：只对画在画布上的卡（图片 / 视频 / 宿主画面）有意义。点一下换下一档，菜单不关，可以连点着比。
      ...(cur && (cur.kind === "image" || cur.kind === "video" || cur.kind === "live") ? this._lowResMenuItems() : []),
      // 0.4.0 音频卡（0.5.0 视频卡同）：循环（ROUND 的设想：放在 ＋ 菜单）；速度只在宿主给了档位时列（user 2026-10-09「默认不开，moonsinger开」）。点了不关，可以连点
      ...(cur?.kind === "audio" || cur?.kind === "video" ? this._audioMenuItems() : []),
      // 只放内存（user 2026-10-09「然后能不能加RAM only，就是不落盘，每次重新上传」）：有自己字节的卡才有（链接卡 / 宿主画面 / 读回来的空位没有）
      { id: "minimize", label: l.minimize ?? "Minimize to icon", icon: REF_ICON_IDS.pip, separatorBefore: true },
      { id: "ram", label: l.ram ?? "Keep in memory only (not saved)", ...(cur?.ram ? { icon: REF_ICON_IDS.current } : {}),
        hidden: !cur || cur.kind === "live" || !!cur.target || !cur.bytes, separatorBefore: true },
      // 挪动顺序的逃生口（user 2026-09-29「reorder也需要有逃生口」）：点完菜单不关，可以连点；到头的那一项藏起来
      { id: "earlier",  label: l.moveEarlier ?? "Move earlier", icon: REF_ICON_IDS.earlier,
        hidden: this._deck.size < 2 || this._deck.index === 0, separatorBefore: true },
      { id: "later",    label: l.moveLater ?? "Move later",     icon: REF_ICON_IDS.later,
        hidden: this._deck.size < 2 || this._deck.index === this._deck.size - 1,
        separatorBefore: this._deck.size >= 2 && this._deck.index === 0 },
      // 删除 = 二段确认（防误碰，user 0830）：第一下 arm（文案换 delConfirm 变红），第二下才删；没有可删的页时藏。
      { id: "delete",   label: this._delArmed ? (l.delConfirm ?? l.del ?? "Delete") : (l.del ?? "Delete"),
        icon: REF_ICON_IDS.trash, danger: this._delArmed, hidden: this._deck.size === 0, separatorBefore: true },
      // 「关闭」2026-09-11 从菜单提出成窗右上角 × 钮（user「不然找不到」）
    ];
  }
  private _lowResMenuItems(): RefMenuItem[] {
    const l = this._labels, on = this._lowRes > 0;
    const modeName = { smooth: l.lowResSmooth ?? "low-res", blocky: l.lowResBlocky ?? "mosaic", gaussian: l.lowResGaussian ?? "blur" }[this._lowResMode];
    return [
      { id: "lowres", label: `${l.lowRes ?? "Obscure"}: ${on ? this._lowRes + "P" : (l.lowResOff ?? "off")}`, ...(on ? { icon: REF_ICON_IDS.current } : {}), separatorBefore: true },
      { id: "lowresmode", label: `${l.lowResMode ?? "Look"}: ${modeName}`, hidden: !on },
    ];
  }
  private _audioMenuItems(): RefMenuItem[] {
    const cur = this._deck.current!, l = this._labels, loop = !!cur.play?.loop;
    return [
      { id: "loop", label: l.loop ?? "Loop", ...(loop ? { icon: REF_ICON_IDS.current } : {}), separatorBefore: true },
      ...(this.audioRates ?? []).map((r, i) => ({ id: "rate:" + r, label: `${l.rate ?? "Speed"} ${r}×`, ...(r === this._rate ? { icon: REF_ICON_IDS.current } : {}), ...(i === 0 ? { separatorBefore: true } : {}) })),
    ];
  }
  private _liveMenuId(target: string | null): string { return target == null ? "live" : "live:" + target; }
  private _liveMenuTargets(): RefLiveTarget[] {
    if (!this.liveProvider) return [];
    const list = this.liveTargets?.();
    return list && list.length ? list : [{ target: null, label: this._labels.live ?? "Live mirror" }];
  }
  private _liveMenuItems(): RefMenuItem[] {
    return this._liveMenuTargets().map((t) => ({ id: this._liveMenuId(t.target), label: t.label, icon: REF_ICON_IDS.pip }));
  }
  /** 跳转列表：点计数钮弹出，一张卡一行，点哪个跳哪个。复用同一个菜单端口，不加新 gizmo。 */
  private _toggleJump() {
    if (!this.menuPort || this._deck.size < 2) return;
    this._swapMenuAnchor(this._chipCountEl);
    this._menu = this.menuPort({
      anchor: this._chipCountEl,
      items: () => this._deck.cards().map((c, i) => ({
        id: "jump:" + i, label: this._cardLabel(c, i),
        ...(i === this._deck.index ? { icon: REF_ICON_IDS.current } : {}),
      })),
      align: "left", band: "menu",
      swallowOutsideTap: true,
      ariaLabel: this._labels.jump,
      onClose: () => { this._menu = null; this._menuAnchor = null; },
      onPick: (id) => { this._jumpTo(parseInt(id.slice(5), 10)); },
    });
    this._menuAnchor = this._menu ? this._chipCountEl : null;
  }
  /** 两个菜单共用一个端口：要开的和正开着的不是同一个锚 → 先把开着的收掉（同一个锚则交给端口自己的 toggle 语义）。 */
  private _swapMenuAnchor(next: HTMLElement) {
    if (this._menu && this._menuAnchor !== next) this._menu.close();
  }
  private _toggleMenu() {
    if (!this.menuPort) return;
    this._swapMenuAnchor(this._plusEl);
    this._delArmed = false;
    this._menu = this.menuPort({
      anchor: this._plusEl,
      items: () => this._menuItems(),
      align: "right", band: "menu",
      swallowOutsideTap: true,   // 菜单开着时点别处 = 只关菜单，那一击不落到画布/主画布（原 shadow 内行为保留并推广）
      ariaLabel: this._labels.menu,
      onClose: () => { this._menu = null; this._menuAnchor = null; this._delArmed = false; },
      onPick: (id) => {
        if (id === "delete") {
          if (!this._delArmed) { this._delArmed = true; return "keep"; }
          this._deleteCurrent();
          return;
        }
        if (id === "earlier" || id === "later") {
          this._delArmed = false;
          this._moveCurrent(id === "earlier" ? -1 : 1);
          return "keep";
        }
        if (id === "loop") {
          const cur = this._deck.current; if (!cur) return;
          const loop = !cur.play?.loop;
          if (this._audio && this._audioOf === cur.id) this._audio.loop = loop;
          if (this._video && this._videoOf === cur.id) this._video.loop = loop;
          const media = this._audioOf === cur.id ? this._audio : this._videoOf === cur.id ? this._video : null;
          this._deck.setPlay(cur.id, { t: media ? media.currentTime : (cur.play?.t ?? 0), loop, ...(cur.play?.fps ? { fps: cur.play.fps } : {}) });
          this._updateAudioLayer(); this._updateVideoLayer(); return "keep";
        }
        if (id === "lowres" || id === "lowresmode") {
          if (id === "lowres") {
            const i = REF_LOW_RES_LEVELS.indexOf(this._lowRes);
            this.lowRes = i < 0 ? (this._lowRes > 0 ? 0 : REF_LOW_RES_LEVELS[0]!) : (REF_LOW_RES_LEVELS[i + 1] ?? 0);
          } else this.lowResMode = REF_LOW_RES_MODES[(REF_LOW_RES_MODES.indexOf(this._lowResMode) + 1) % REF_LOW_RES_MODES.length]!;
          this._emit("lowreschange", { lowRes: this._lowRes, mode: this._lowResMode });
          return "keep";
        }
        if (id === "ram") {
          const cur = this._deck.current; if (cur) this._deck.setRam(cur.id, !cur.ram);
          return "keep";
        }
        if (id.startsWith("rate:")) {
          this._rate = Number(id.slice(5)) || 1;
          if (this._audio) this._audio.playbackRate = this._rate;
          if (this._video) this._video.playbackRate = this._rate;
          this._updateAudioLayer(); this._updateVideoLayer(); return "keep";
        }
        if (id === "load") this._emit("requestload");
        else if (id === "paste") this._emit("requestpaste");
        else if (id === "cloud") this._emit("requestcloudload");
        else if (id === "live" || id.startsWith("live:")) {
          if (!this._mayEdit()) return;   // 0.6.0：加一张宿主画面的卡也是改牌组
          const t = this._liveMenuTargets().find((x) => this._liveMenuId(x.target) === id);
          this.showLive(t?.target ?? null, t?.target == null ? "" : t.label);
          this._emitItems();
        }
        else if (id === "onetoone") this.oneToOne();
        else if (id === "minimize") this._setMinimizedByUser(true);
      },
    });
    this._menuAnchor = this._menu ? this._plusEl : null;
  }
  private _pokeIdle() {
    this.classList.remove("idle");
    if (this._idleTimer) clearTimeout(this._idleTimer);
    this._idleTimer = setTimeout(() => { this.classList.add("idle"); }, IDLE_DIM_MS);
  }

  private _onDown(e: PointerEvent) {
    if (!this.hasAttribute("pick")) this.focus({ preventScroll: true });   // 0.3.1 粘贴归焦点：点窗身 = 窗拿焦点（手势 preventDefault 会吞掉默认的落焦，所以显式来）；吸管态不动焦点
    try { this._canvas.setPointerCapture?.(e.pointerId); } catch {}
    this._pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    // 吸色：pick 属性（吸管工具态）→ 立即吸；touch 长按 → 恒吸色（0830：吸色钮/设置门退役，
    //   窗内不能画长按无歧义，与画布长按吸色肌肉记忆同构）
    if (this._pointers.size === 1) {
      if (this.hasAttribute("pick")) { this._beginPick(e); e.preventDefault(); return; }
      if (e.pointerType === "touch") {
        this._lpStart = { x: e.clientX, y: e.clientY };
        this._lpEvent = e;
        this._longPressTimer = setTimeout(() => {
          this._longPressTimer = null;
          if (this._lpEvent) this._beginPick(this._lpEvent);
        }, REF_LONG_PRESS_MS);
      }
    }
    if (this._pointers.size === 2) {
      // 第二指进来 → 取消吸色/长按，进 gesture
      this._cancelLongPress();
      this._endPick();
      const arr = [...this._pointers.values()];
      const dx = arr[1].x - arr[0].x, dy = arr[1].y - arr[0].y;
      this._gestureStart = {
        midX: (arr[0].x + arr[1].x) / 2,
        midY: (arr[0].y + arr[1].y) / 2,
        dist: Math.hypot(dx, dy) || 1,
        angle: Math.atan2(dy, dx),
        vp: { ...this._vp },
      };
    }
    e.preventDefault();
  }
  private _onMove(e: PointerEvent) {
    const p = this._pointers.get(e.pointerId);
    if (!p) return;
    const px = p.x, py = p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (this._longPressTimer && this._lpStart) {
      const ddx = e.clientX - this._lpStart.x, ddy = e.clientY - this._lpStart.y;
      if (ddx * ddx + ddy * ddy > REF_LONG_PRESS_CANCEL_SQ) this._cancelLongPress();
    }
    if (this._picking && this._pointers.size === 1) {
      this._pickAt(e.clientX, e.clientY);
      e.preventDefault();
      return;
    }
    if (this._pointers.size === 1) {
      this._vp.tx += (e.clientX - px);
      this._vp.ty += (e.clientY - py);
      this._containVp();
      this._saveCurrentVp();
      this._emitViewport();
      this._invalidate();
    } else if (this._pointers.size >= 2 && this._gestureStart) {
      const arr = [...this._pointers.values()];
      const dx = arr[1].x - arr[0].x, dy = arr[1].y - arr[0].y;
      const dist = Math.hypot(dx, dy) || 1;
      const midX = (arr[0].x + arr[1].x) / 2;
      const midY = (arr[0].y + arr[1].y) / 2;
      const angle = Math.atan2(dy, dx);
      const g = this._gestureStart;
      // 共享 scale/rot + anchor 解（image-origin 约定）：起手按住的 image 点保持在当前两指中点
      const b = this._scaleBounds();
      const { scale, rot } = pinchScaleRot(g, dist, angle, b.lo, b.hi);
      const rect = this._canvas.getBoundingClientRect();
      const ip = screenToImg(g.midX - rect.left, g.midY - rect.top, g.vp);
      const t = solveAnchorTranslation(ip, scale, rot, midX - rect.left, midY - rect.top);
      this._vp = { tx: t.tx, ty: t.ty, scale, rot };
      this._containVp();
      this._saveCurrentVp();
      this._emitViewport();
      this._invalidate();
    }
    e.preventDefault();
  }
  private _onUp(e: PointerEvent) {
    this._pointers.delete(e.pointerId);
    this._cancelLongPress();
    if (this._pointers.size === 0) this._endPick();
    if (this._pointers.size < 2) this._gestureStart = null;
    e.preventDefault?.();
  }
  private _onWheel(e: WheelEvent) {
    e.preventDefault();
    const rect = this._canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const ip = screenToImg(sx, sy, this._vp);
    const factor = e.ctrlKey || e.metaKey ? Math.exp(-e.deltaY * 0.01) : Math.exp(-e.deltaY * 0.005);
    const b = this._scaleBounds();
    const newScale = clamp(this._vp.scale * factor, b.lo, b.hi);
    const t = solveAnchorTranslation(ip, newScale, this._vp.rot, sx, sy);
    this._vp.tx = t.tx; this._vp.ty = t.ty; this._vp.scale = newScale;
    this._containVp();
    this._saveCurrentVp();
    this._emitViewport();
    this._invalidate();
  }

  private _setTextScale(scale: number) {
    const s = clamp(scale, TEXT_SCALE_MIN, TEXT_SCALE_MAX);
    if (s === this._vp.scale) return;
    this._vp.scale = s;
    this._textEl.style.setProperty("--ref-text-scale", String(s));
    this._saveCurrentVp();
    this._emitViewport();
  }

  // ---- 吸色（v154；宿主拿事件接主吸色 setColor + pin）----
  private _cancelLongPress() {
    if (this._longPressTimer) { clearTimeout(this._longPressTimer); this._longPressTimer = null; }
    this._lpStart = null;
    this._lpEvent = null;
  }
  private _beginPick(e: PointerEvent) {
    this._picking = true;
    this._cancelLongPress();
    this._emit("colorpickstart");
    this._pickAt(e.clientX, e.clientY);
  }
  private _endPick() {
    if (!this._picking) return;
    this._picking = false;
    this._emit("colorpickend");
  }
  // 读自家 canvas 像素（所见即所吸）。透明区 hex=null（宿主收 pin）。半透明合成到白底。
  private _pickAt(clientX: number, clientY: number) {
    const rect = this._canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    let px = Math.round((clientX - rect.left) * dpr);
    let py = Math.round((clientY - rect.top) * dpr);
    px = Math.max(0, Math.min(this._canvas.width - 1, px));
    py = Math.max(0, Math.min(this._canvas.height - 1, py));
    let d;
    try { d = this._cctx.getImageData(px, py, 1, 1).data; } catch { return; }
    let r = d[0], g = d[1], b = d[2]; const a = d[3];
    if (a === 0) { this._emit("colorpick", { hex: null, screenX: clientX, screenY: clientY }); return; }
    if (a < 255) { const f = a / 255; r = Math.round(r * f + 255 * (1 - f)); g = Math.round(g * f + 255 * (1 - f)); b = Math.round(b * f + 255 * (1 - f)); }
    const hex = "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");
    this._emit("colorpick", { hex, screenX: clientX, screenY: clientY });
  }

  // ---- 渲染 ----
  private _resizeCanvasToBody() {
    const dpr = window.devicePixelRatio || 1;
    const w = this.clientWidth;
    const h = this.clientHeight;
    if (w <= 0 || h <= 0) return;
    this._canvas.width = Math.round(w * dpr);
    this._canvas.height = Math.round(h * dpr);
    this._canvas.style.width = w + "px";
    this._canvas.style.height = h + "px";
  }
  private _invalidate() {
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => {
      this._raf = null;
      this._render();
    });
  }
  private _stopLiveTimer() {
    this._liveSource = null;
    this._liveSize = null;
    this._liveOf = null;
    this._liveDirty = false;
    if (this._liveThrottle != null) { clearTimeout(this._liveThrottle); this._liveThrottle = null; }
  }
  /** 手上的帧是另一张卡的（多台相机之间翻页）→ 扔掉，连节流的计时一起清：新卡的第一帧要立刻出，不许先画一下别人的画面。 */
  private _dropLiveIfOther(cur: Card) {
    if (this._liveOf === cur.id) return;
    this._liveSource = null;
    this._liveSize = null;
    this._liveOf = cur.id;
    this._lastLiveComposeT = undefined;
    if (this._liveThrottle != null) { clearTimeout(this._liveThrottle); this._liveThrottle = null; }
  }
  /** 向宿主要一帧。要到了返回 true。 */
  private _takeLiveFrame(cur: Card): boolean {
    if (!this.liveProvider) return false;
    const want: RefLiveWant = { width: this._canvas.width, height: this._canvas.height };
    const got = this.liveProvider(want, cur.target ?? null);
    if (!got) return false;
    const wrapped = "source" in got;
    const src = wrapped ? got.source : got;
    this._liveSource = src;
    this._liveSize = wrapped ? { w: got.width, h: got.height } : { w: src.width, h: src.height };
    this._liveOf = cur.id;
    this._lastLiveComposeT = performance.now();
    return true;
  }
  // live 合成：只在脏标真起时问 provider；节流内保留脏标等 timer 补帧（S9）。
  private _recomposeLive(): boolean {
    const cur = this._deck.current;
    if (!this.liveProvider || !cur) return true;
    this._dropLiveIfOther(cur);
    const gap = Math.max(0, this.liveMinIntervalMs);
    const now = performance.now();
    const since = now - (this._lastLiveComposeT ?? -Infinity);
    if (since < gap) {
      if (this._liveThrottle == null) {
        this._liveThrottle = setTimeout(() => { this._liveThrottle = null; this._invalidate(); }, gap + 20 - since);
      }
      return false;
    }
    this._takeLiveFrame(cur);   // 要不到（GL lost）→ 保留上帧；照样丢脏标，避免空转
    return true;
  }
  private _render() {
    const cur = this._deck.current;
    if (cur?.kind === "live" && this._liveDirty) {
      if (this._recomposeLive()) this._liveDirty = false;
    }
    const dpr = window.devicePixelRatio || 1;
    const W = this._canvas.width, H = this._canvas.height;
    const ctx = this._cctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    let source: RefBitmapSource | RefLiveSource | HTMLVideoElement | null = null;
    if (cur?.kind === "live") {
      if (!this._liveSource) this._recomposeLive();   // 首帧（节流窗自己排 timer 补）
      source = this._liveSource;
    } else if (cur?.kind === "video") {
      const v = this._video;
      source = v && this._videoOf === cur.id && v.readyState >= 2 && v.videoWidth > 0 ? v : null;   // HAVE_CURRENT_DATA：手上有一帧才画
    } else if (cur) source = this._bitmaps.get(cur.id) ?? null;
    if (!source) return;
    // 宿主出的帧可能比这张卡「本来的大小」小（按提示出了小尺寸）→ 拉伸到本来的大小画；图片卡两者相等；视频按画面像素（videoWidth，不是元素的 width）。
    const size = cur?.kind === "live" && this._liveSize ? this._liveSize
      : source instanceof HTMLVideoElement ? { w: source.videoWidth, h: source.videoHeight }
      : { w: source.width, h: source.height };
    // 底不 canvas 自画：clearRect 透底，:host 的 void+点阵 CSS 从图外与图的透明部分透出（对齐 editor）。
    // 放大 nearest（0830 像素画 friendly）：scale≥2 关平滑走硬像素；缩小保持平滑防摩尔纹。
    const nearest = this._vp.scale >= NEAREST_MIN_SCALE;
    ctx.imageSmoothingEnabled = !nearest;
    if (!nearest) ctx.imageSmoothingQuality = "high";
    // viewport：tx/ty 是 CSS 像素，要 × dpr；scale/rot 不动
    const v = this._vp;
    const c = Math.cos(v.rot), s = Math.sin(v.rot);
    ctx.setTransform(
      v.scale * c * dpr, v.scale * s * dpr,
      -v.scale * s * dpr, v.scale * c * dpr,
      v.tx * dpr, v.ty * dpr,
    );
    ctx.drawImage(source as CanvasImageSource, -size.w / 2, -size.h / 2, size.w, size.h);
    this._lowResPass();
  }
  /** 0.6.1 打码：画完之后整块画面再过一道（按窗口算）。低清 / 马赛克 = 压到「短边 = 档位」那么小再放大回来；
   *  逐级减半到不足两倍再一步到位（一步从几百像素压到十几像素会走样出噪点）。高斯模糊 = 画布元素上的 CSS 滤镜（WebKit 也支持；canvas 2D 的 filter WebKit 不一定有）。 */
  private _lowResPass() {
    const cv = this._canvas, W = cv.width, H = cv.height, level = this._lowRes;
    const gaussian = level > 0 && this._lowResMode === "gaussian";
    const blur = gaussian ? `blur(${(Math.min(this.clientWidth, this.clientHeight) / level / 2).toFixed(1)}px)` : "";
    if (cv.style.filter !== blur) cv.style.filter = blur;
    if (!level || gaussian || !(W > 0 && H > 0) || Math.min(W, H) <= level) return;
    const k = level / Math.min(W, H);
    const tw = Math.max(1, Math.round(W * k)), th = Math.max(1, Math.round(H * k));
    let from: CanvasImageSource = cv, cw = W, ch = H, flip = false;
    do {
      const c = flip ? (this._lrB ??= document.createElement("canvas")) : (this._lrA ??= document.createElement("canvas"));
      flip = !flip;
      const w = cw > tw * 2 ? Math.ceil(cw / 2) : tw, h = ch > th * 2 ? Math.ceil(ch / 2) : th;
      c.width = w; c.height = h;   // 设宽高 = 清空
      const x = c.getContext("2d")!; x.imageSmoothingEnabled = true; x.imageSmoothingQuality = "high";
      x.drawImage(from, 0, 0, cw, ch, 0, 0, w, h);
      from = c; cw = w; ch = h;
    } while (cw > tw || ch > th);
    const ctx = this._cctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.imageSmoothingEnabled = this._lowResMode !== "blocky";
    if (ctx.imageSmoothingEnabled) ctx.imageSmoothingQuality = "high";
    ctx.drawImage(from, 0, 0, cw, ch, 0, 0, W, H);
  }

  private _updateEmptyHint() {
    this._emptyEl.classList.toggle("hidden", this._deck.size > 0);
  }

  /** 视口护栏：尺寸不超视口预算、位置不落屏外（拖已自钳；这里兜 restore/open/浏览器窗口 resize/
   *  native CSS resize 四条路）。返回是否有修正。 */
  /** 地板变了（键盘露 / 收、顶栏高度变）之后宿主调：整窗钳回可见区，动了就发 rectchange。 */
  reclamp(): void { if (this._clampIntoViewport()) this._emitRect(); }
  /** 0.4.1 用户收起 / 恢复（菜单项、点小图标）：改状态 + 发 minimizechange（宿主想记住就记）。 */
  private _setMinimizedByUser(v: boolean): void {
    if (v === this.minimized) return;
    this.minimized = v;
    this._emit("minimizechange", { minimized: v });
  }
  /** 恢复成整窗之后：小图标可能被挪到了右下角——整窗钳回可见区；画面重新按窗大小铺（收着时 canvas 是隐藏的）。 */
  private _afterRestore(): void {
    if (!this.open) return;
    if (this._clampIntoViewport()) this._emitRect();
    this._resizeCanvasToBody();
    if (this.live) this._liveDirty = true;
    this._pokeIdle();
    this._invalidate();
  }
  private _clampIntoViewport(): boolean {
    const vw = window.innerWidth, vh = window.innerHeight;
    if (!(vw > 0) || !(vh > 0)) return false;
    let w = this.offsetWidth, h = this.offsetHeight;
    if (!(w > 0) || !(h > 0)) return false;   // display:none（未 open）：开窗时 _afterShow 再钳
    let changed = false;
    const maxW = Math.max(MIN_EDGE, vw - 8), maxH = Math.max(MIN_EDGE, vh - this.topFloor - this.bottomFloor - 8);
    // 量的是外框（offset*，含边框），写的是 style（可能不含边框）：差的那一圈要扣掉，否则缩完还是高出两像素、钳位置时也按错的高算
    if (w > maxW || h > maxH) {
      const cs = getComputedStyle(this), bw = w - parseFloat(cs.width), bh = h - parseFloat(cs.height);
      if (w > maxW) { this.style.width = Math.max(0, maxW - (bw > 0 ? bw : 0)) + "px"; changed = true; }
      if (h > maxH) { this.style.height = Math.max(0, maxH - (bh > 0 ? bh : 0)) + "px"; changed = true; }
      w = this.offsetWidth; h = this.offsetHeight;
    }
    const r = this.getBoundingClientRect();
    const left = clamp(r.left, 0, vw - w);
    const top = clamp(r.top, this.topFloor, Math.max(this.topFloor, vh - this.bottomFloor - h));
    if (Math.abs(left - r.left) > 0.5) { this.style.left = left + "px"; changed = true; }
    if (Math.abs(top - r.top) > 0.5) { this.style.top = top + "px"; changed = true; }
    return changed;
  }
}

function clamp(x: number, lo: number, hi: number) { return Math.max(lo, Math.min(hi, x)); }

// 屏幕→图像坐标逆变换（anchor-preserving 用）。正变换：screen = R(rot)·S(scale)·img + (tx,ty)
function screenToImg(sx: number, sy: number, vp: RefViewport) {
  const c = Math.cos(-vp.rot), s = Math.sin(-vp.rot);
  const dx = sx - vp.tx, dy = sy - vp.ty;
  return { x: (dx * c - dy * s) / vp.scale, y: (dx * s + dy * c) / vp.scale };
}

export const WP_REFERENCE_WINDOW_TAG = "wp-reference-window";
if (!customElements.get(WP_REFERENCE_WINDOW_TAG)) {
  customElements.define(WP_REFERENCE_WINDOW_TAG, WpReferenceWindow);
}
