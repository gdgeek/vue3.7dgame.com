/**
 * 主题系统
 * 支持多风格主题切换（颜色 + 样式 + 装饰）
 * 每个主题是独立的风格，不再区分日间/夜间模式
 */

// 风格变量接口
export interface StyleVariables {
  // 圆角
  radiusSmall: string;
  radiusMedium: string;
  radiusLarge: string;
  radiusFull: string;

  // 阴影
  shadowSmall: string;
  shadowMedium: string;
  shadowLarge: string;
  shadowPrimary: string;

  // 间距
  spacingXs: string;
  spacingSm: string;
  spacingMd: string;
  spacingLg: string;
  spacingXl: string;

  // 字体
  fontFamily: string;
  fontSizeXs: string;
  fontSizeSm: string;
  fontSizeMd: string;
  fontSizeLg: string;
  fontSizeXl: string;
  fontWeight: string;
  fontWeightMedium: string;
  fontWeightBold: string;

  // 动画
  transitionFast: string;
  transitionNormal: string;
  transitionSlow: string;

  // 边框
  borderWidth: string;

  // 侧边栏
  sidebarWidth: string;
  sidebarItemRadius: string;
  sidebarBg: string;
  sidebarGradient: string;

  // 卡片
  cardHoverTransform: string;
  cardHoverShadow: string;

  // 装饰
  decorationPattern: string;
  decorationOpacity: string;
  glowEffect: string;
  borderStyle: string;
}

// 颜色变量接口
export interface ColorVariables {
  primary: string;
  primaryHover: string;
  primaryLight: string;
  primaryDark: string;
  primaryGradient: string;

  secondary: string;
  secondaryLight: string;

  accent: string;
  accentLight: string;

  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  textInverse: string;

  bgPage: string;
  bgPageGradient: string;
  bgCard: string;
  bgCardGradient: string;
  bgHover: string;
  bgActive: string;
  bgSidebar: string;
  bgSidebarGradient: string;

  borderColor: string;
  borderColorHover: string;
  borderColorActive: string;

  success: string;
  successLight: string;
  warning: string;
  warningLight: string;
  danger: string;
  dangerLight: string;
  info: string;
  infoLight: string;
}

// 完整主题接口 - 每个主题是独立的风格
export interface Theme {
  name: string;
  displayName: string;
  description: string;
  isDark: boolean;
  style: StyleVariables;
  colors: ColorVariables;
}

// 兼容旧接口
export interface LegacyTheme {
  name: string;
  displayName: string;
  description: string;
  style: StyleVariables;
  light: ColorVariables;
  dark: ColorVariables;
}

// ============================================
// 风格预设
// ============================================

// 标准独立保留原来的尺寸和交互，其余主题仅复用共同的排版基础。
const standardStyle: StyleVariables = {
  radiusSmall: "8px",
  radiusMedium: "12px",
  radiusLarge: "16px",
  radiusFull: "9999px",
  shadowSmall: "0 1px 2px rgb(0 0 0 / 4%)",
  shadowMedium: "0 2px 8px rgb(0 0 0 / 6%)",
  shadowLarge: "0 4px 24px rgb(0 0 0 / 10%), 0 1px 4px rgb(0 0 0 / 4%)",
  shadowPrimary: "none",
  spacingXs: "4px",
  spacingSm: "8px",
  spacingMd: "16px",
  spacingLg: "24px",
  spacingXl: "32px",
  fontFamily:
    '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
  fontSizeXs: "12px",
  fontSizeSm: "13px",
  fontSizeMd: "14px",
  fontSizeLg: "16px",
  fontSizeXl: "18px",
  fontWeight: "400",
  fontWeightMedium: "500",
  fontWeightBold: "600",
  transitionFast: "0.1s ease",
  transitionNormal: "0.15s ease",
  transitionSlow: "0.3s ease",
  borderWidth: "1px",
  sidebarWidth: "240px",
  sidebarItemRadius: "8px",
  sidebarBg: "var(--bg-sidebar)",
  sidebarGradient: "none",
  cardHoverTransform: "none",
  cardHoverShadow: "0 2px 6px rgb(0 0 0 / 6%)",
  decorationPattern: "none",
  decorationOpacity: "0",
  glowEffect: "none",
  borderStyle: "solid",
};

const modernStyle: StyleVariables = {
  ...standardStyle,
  radiusSmall: "10px",
  radiusMedium: "15px",
  radiusLarge: "22px",
  sidebarWidth: "232px",
  sidebarItemRadius: "10px",
  shadowSmall: "0 2px 5px rgb(26 61 120 / 4%)",
  shadowMedium: "0 6px 24px -8px rgb(26 61 120 / 14%)",
  shadowLarge:
    "0 24px 76px -16px rgb(20 46 94 / 22%), 0 3px 10px rgb(25 50 95 / 6%)",
  shadowPrimary: "0 5px 16px -5px rgb(35 87 217 / 36%)",
  cardHoverTransform: "translateY(-2px)",
  cardHoverShadow: "0 12px 28px -10px rgb(30 67 132 / 19%)",
  transitionFast: "140ms ease-out",
  transitionNormal: "220ms cubic-bezier(.2,.7,.2,1)",
};

const deepSpaceStyle: StyleVariables = {
  ...modernStyle,
  radiusSmall: "9px",
  radiusMedium: "14px",
  radiusLarge: "20px",
  sidebarWidth: "236px",
  shadowSmall: "0 2px 4px rgb(0 0 0 / 18%)",
  shadowMedium: "0 10px 30px rgb(0 0 0 / 20%)",
  shadowLarge: "0 22px 72px rgb(0 0 0 / 45%)",
  shadowPrimary: "0 4px 20px -5px rgb(186 158 255 / 26%)",
  cardHoverShadow: "0 12px 30px rgb(0 0 0 / 28%)",
  sidebarGradient:
    "linear-gradient(160deg, rgb(177 156 255 / 7%), transparent 45%)",
};

const techStyle: StyleVariables = {
  ...deepSpaceStyle,
  radiusSmall: "4px",
  radiusMedium: "6px",
  radiusLarge: "10px",
  radiusFull: "5px",
  sidebarItemRadius: "5px",
  sidebarWidth: "224px",
  sidebarGradient: "none",
  shadowPrimary: "0 0 18px rgb(71 243 217 / 10%)",
  cardHoverTransform: "none",
  cardHoverShadow: "0 0 0 1px var(--primary-color)",
};

const eduStyle: StyleVariables = {
  ...modernStyle,
  radiusSmall: "13px",
  radiusMedium: "20px",
  radiusLarge: "28px",
  sidebarItemRadius: "22px",
  sidebarWidth: "244px",
  shadowSmall: "0 2px 4px rgb(88 45 18 / 4%)",
  shadowMedium: "0 7px 22px rgb(88 45 18 / 8%)",
  shadowLarge: "0 24px 68px -12px rgb(88 45 18 / 23%)",
  shadowPrimary: "0 5px 14px -4px rgb(186 65 12 / 30%)",
  cardHoverShadow: "0 14px 26px -8px rgb(88 45 18 / 15%)",
};

const brutalismStyle: StyleVariables = {
  ...standardStyle,
  radiusSmall: "3px",
  radiusMedium: "5px",
  radiusLarge: "7px",
  radiusFull: "4px",
  sidebarItemRadius: "4px",
  sidebarWidth: "228px",
  borderWidth: "2px",
  shadowSmall: "2px 2px 0 #171715",
  shadowMedium: "3px 3px 0 #171715",
  shadowLarge: "6px 6px 0 #171715",
  shadowPrimary: "3px 3px 0 #171715",
  cardHoverTransform: "translate(-1px, -1px)",
  cardHoverShadow: "3px 3px 0 #171715",
  fontWeightBold: "750",
};

const minimalStyle: StyleVariables = {
  ...standardStyle,
  radiusSmall: "2px",
  radiusMedium: "3px",
  radiusLarge: "4px",
  radiusFull: "2px",
  sidebarItemRadius: "2px",
  sidebarWidth: "220px",
  shadowSmall: "none",
  shadowMedium: "none",
  shadowLarge: "0 12px 40px rgb(35 30 21 / 10%)",
  cardHoverShadow: "none",
};

// 语义色成对使用，文字在实色底和浅色提示底上都要清晰。
const lightStatus = {
  success: "#13704C",
  successLight: "#E2F5EB",
  warning: "#89500B",
  warningLight: "#FFF1D7",
  danger: "#B32439",
  dangerLight: "#FFEAEF",
  info: "#2557A8",
  infoLight: "#E9F1FF",
};
const darkStatus = {
  success: "#67E4B1",
  successLight: "#14332C",
  warning: "#F6C87F",
  warningLight: "#392E1F",
  danger: "#FF90A2",
  dangerLight: "#41242F",
  info: "#90C7FF",
  infoLight: "#1D304B",
};

const modernBlueColors: ColorVariables = {
  ...lightStatus,
  primary: "#2256D4",
  primaryHover: "#1947BD",
  primaryDark: "#143B9E",
  primaryLight: "rgba(34, 86, 212, 0.09)",
  primaryGradient: "linear-gradient(125deg, #2C60DE, #1948C5)",
  secondary: "#4C54AA",
  secondaryLight: "#EDEEFD",
  accent: "#1554DA",
  accentLight: "#E5EEFF",
  textPrimary: "#10223E",
  textSecondary: "#415675",
  textMuted: "#556A86",
  textInverse: "#FFFFFF",
  bgPage: "#F4F7FC",
  bgPageGradient: "none",
  bgCard: "#FFFFFF",
  bgCardGradient: "none",
  bgHover: "#EFF4FB",
  bgActive: "#E3EDFF",
  bgSidebar: "#FFFFFF",
  bgSidebarGradient: "none",
  borderColor: "#DCE4F0",
  borderColorHover: "#96AED1",
  borderColorActive: "#2256D4",
};

const deepSpaceColors: ColorVariables = {
  ...darkStatus,
  primary: "#C5B5FF",
  primaryHover: "#D6CAFF",
  primaryDark: "#AD99FC",
  primaryLight: "rgba(197, 181, 255, 0.13)",
  primaryGradient: "linear-gradient(120deg, #D9C6FF, #B5B0FF)",
  secondary: "#99BFFF",
  secondaryLight: "#202A44",
  accent: "#E6C3F5",
  accentLight: "#342640",
  textPrimary: "#F4F2FF",
  textSecondary: "#C1BFD4",
  textMuted: "#A39FBA",
  textInverse: "#1C153A",
  bgPage: "#101019",
  bgPageGradient: "none",
  bgCard: "#1B1B29",
  bgCardGradient: "none",
  bgHover: "#252537",
  bgActive: "#352E50",
  bgSidebar: "#14141F",
  bgSidebarGradient: "none",
  borderColor: "#353448",
  borderColorHover: "#70678D",
  borderColorActive: "#C5B5FF",
};

const cyberNeonColors: ColorVariables = {
  ...darkStatus,
  primary: "#5CEAD3",
  primaryHover: "#88FFEA",
  primaryDark: "#38CEB5",
  primaryLight: "rgba(92, 234, 211, 0.11)",
  primaryGradient: "linear-gradient(110deg, #5CEAD3, #7EF3D9)",
  secondary: "#7CCAF5",
  secondaryLight: "#162F3A",
  accent: "#FFA46D",
  accentLight: "#39271D",
  textPrimary: "#ECF8F7",
  textSecondary: "#B5CCCD",
  textMuted: "#8BA7AA",
  textInverse: "#052320",
  bgPage: "#090F11",
  bgPageGradient: "none",
  bgCard: "#101A1D",
  bgCardGradient: "none",
  bgHover: "#18282C",
  bgActive: "#163936",
  bgSidebar: "#0B1416",
  bgSidebarGradient: "none",
  borderColor: "#293E42",
  borderColorHover: "#51787B",
  borderColorActive: "#5CEAD3",
};

const eduOrangeColors: ColorVariables = {
  ...lightStatus,
  primary: "#B6410D",
  primaryHover: "#9B3307",
  primaryDark: "#842B09",
  primaryLight: "rgba(185, 65, 13, 0.10)",
  primaryGradient: "linear-gradient(110deg, #BD450E, #AB3610)",
  secondary: "#356E59",
  secondaryLight: "#E4F3E8",
  accent: "#99530F",
  accentLight: "#FFEBC8",
  textPrimary: "#3E281C",
  textSecondary: "#674B39",
  textMuted: "#79604F",
  textInverse: "#FFFFFF",
  bgPage: "#FFF8EE",
  bgPageGradient: "none",
  bgCard: "#FFFEFB",
  bgCardGradient: "none",
  bgHover: "#FFF1DE",
  bgActive: "#FFE6C9",
  bgSidebar: "#FFFBF4",
  bgSidebarGradient: "none",
  borderColor: "#EEDFCF",
  borderColorHover: "#D7AA83",
  borderColorActive: "#B6410D",
};

const brutalismColors: ColorVariables = {
  ...lightStatus,
  primary: "#242DB9",
  primaryHover: "#1C229F",
  primaryDark: "#13197E",
  primaryLight: "rgba(36, 45, 185, 0.09)",
  primaryGradient: "linear-gradient(#242DB9, #242DB9)",
  secondary: "#171715",
  secondaryLight: "#F2F1EA",
  accent: "#CC400E",
  accentLight: "#FFEBE1",
  textPrimary: "#171715",
  textSecondary: "#383833",
  textMuted: "#5F5E55",
  textInverse: "#FFFFFF",
  bgPage: "#F8F7F0",
  bgPageGradient: "none",
  bgCard: "#FFFFFF",
  bgCardGradient: "none",
  bgHover: "#F1F0E9",
  bgActive: "#FFEF59",
  bgSidebar: "#FFFEF7",
  bgSidebarGradient: "none",
  borderColor: "#1D1D1A",
  borderColorHover: "#171715",
  borderColorActive: "#242DB9",
};

const minimalColors: ColorVariables = {
  ...lightStatus,
  primary: "#242521",
  primaryHover: "#40413C",
  primaryDark: "#11120F",
  primaryLight: "rgba(36, 37, 33, 0.07)",
  primaryGradient: "linear-gradient(#242521, #242521)",
  secondary: "#585A53",
  secondaryLight: "#F0F0EB",
  accent: "#655738",
  accentLight: "#F1EFE7",
  textPrimary: "#20211E",
  textSecondary: "#50524B",
  textMuted: "#666861",
  textInverse: "#FFFFFF",
  bgPage: "#F9F9F6",
  bgPageGradient: "none",
  bgCard: "#FFFFFF",
  bgCardGradient: "none",
  bgHover: "#F1F1ED",
  bgActive: "#E8E8E2",
  bgSidebar: "#F5F5F1",
  bgSidebarGradient: "none",
  borderColor: "#DEDED7",
  borderColorHover: "#979990",
  borderColorActive: "#242521",
};

/**
 * 根据主色生成完整的颜色配置
 * @param primaryColor 主色调 HEX 值
 * @returns 完整的颜色配置
 */
export function generateModernColors(primaryColor: string): ColorVariables {
  // 将 HEX 转换为 RGB
  const hex = primaryColor.replace("#", "");
  const r = parseInt(hex.substring(0, 2), 16);
  const g = parseInt(hex.substring(2, 4), 16);
  const b = parseInt(hex.substring(4, 6), 16);

  // 生成 hover 色（稍暗）
  const darken = (value: number, amount: number) =>
    Math.max(0, Math.min(255, Math.round(value * (1 - amount))));
  const hoverR = darken(r, 0.15);
  const hoverG = darken(g, 0.15);
  const hoverB = darken(b, 0.15);
  const primaryHover = `#${hoverR.toString(16).padStart(2, "0")}${hoverG.toString(16).padStart(2, "0")}${hoverB.toString(16).padStart(2, "0")}`;

  // 生成 dark 色（更暗）
  const darkR = darken(r, 0.3);
  const darkG = darken(g, 0.3);
  const darkB = darken(b, 0.3);
  const primaryDark = `#${darkR.toString(16).padStart(2, "0")}${darkG.toString(16).padStart(2, "0")}${darkB.toString(16).padStart(2, "0")}`;

  return {
    primary: primaryColor,
    primaryHover,
    primaryLight: `rgba(${r}, ${g}, ${b}, 0.1)`,
    primaryDark,
    primaryGradient: `linear-gradient(135deg, ${primaryColor} 0%, ${primaryHover} 100%)`,

    secondary: "#6366f1",
    secondaryLight: "rgba(99, 102, 241, 0.1)",

    accent: "#f59e0b",
    accentLight: "rgba(245, 158, 11, 0.1)",

    textPrimary: "#1e293b",
    textSecondary: "#64748b",
    textMuted: "#94a3b8",
    textInverse: "#ffffff",

    bgPage: "#f0f4f8",
    bgPageGradient: "linear-gradient(180deg, #f0f4f8 0%, #e2e8f0 100%)",
    bgCard: "#ffffff",
    bgCardGradient: "none",
    bgHover: "#f8fafc",
    bgActive: "#e2e8f0",
    bgSidebar: "#ffffff",
    bgSidebarGradient: "none",

    borderColor: "#e2e8f0",
    borderColorHover: "#94a3b8",
    borderColorActive: primaryColor,

    success: "#22c55e",
    successLight: "rgba(34, 197, 94, 0.1)",
    warning: "#f59e0b",
    warningLight: "rgba(245, 158, 11, 0.1)",
    danger: "#ef4444",
    dangerLight: "rgba(239, 68, 68, 0.1)",
    info: primaryColor,
    infoLight: `rgba(${r}, ${g}, ${b}, 0.1)`,
  };
}

/**
 * 根据主色生成主色阴影
 * @param primaryColor 主色调 HEX 值
 * @returns 主色阴影 CSS 值
 */
export function generatePrimaryShadow(primaryColor: string): string {
  const hex = primaryColor.replace("#", "");
  const r = parseInt(hex.substring(0, 2), 16);
  const g = parseInt(hex.substring(2, 4), 16);
  const b = parseInt(hex.substring(4, 6), 16);
  return `0 8px 20px -4px rgba(${r}, ${g}, ${b}, 0.3)`;
}

// 预设主题色（用于色盘快速选择）
export const presetPrimaryColors = [
  { name: "钴蓝", color: modernBlueColors.primary },
  { name: "科技蓝", color: "#00BAFF" },
  { name: "活力橙", color: "#FF6B35" },
  { name: "自然绿", color: "#10B981" },
  { name: "优雅紫", color: "#8B5CF6" },
  { name: "玫瑰粉", color: "#F43F5E" },
  { name: "天空蓝", color: "#0EA5E9" },
  { name: "琥珀黄", color: "#F59E0B" },
  { name: "靛蓝", color: "#6366F1" },
  { name: "青色", color: "#14B8A6" },
  { name: "石板灰", color: "#64748B" },
];

const standardColors: ColorVariables = {
  primary: "#202020",
  primaryHover: "#383838",
  primaryLight: "rgba(0, 0, 0, 0.06)",
  primaryDark: "#111111",
  primaryGradient: "none",
  secondary: "#484848",
  secondaryLight: "#F2F2F2",
  accent: "#145DC1",
  accentLight: "#EBF3FF",

  textPrimary: "#181818",
  textSecondary: "#484848",
  textMuted: "#686868",
  textInverse: "#FFFFFF",

  bgPage: "#FFFFFF",
  bgPageGradient: "none",
  bgCard: "#FFFFFF",
  bgCardGradient: "none",
  bgHover: "#F3F3F3",
  bgActive: "#EAEAEA",
  bgSidebar: "#F8F8F8",
  bgSidebarGradient: "none",

  borderColor: "#E5E5E5",
  borderColorHover: "#B5B5B5",
  borderColorActive: "#202020",

  success: "#137348",
  successLight: "#E4F7ED",
  warning: "#915008",
  warningLight: "#FFF3DC",
  danger: "#BB2B34",
  dangerLight: "#FFEEEE",
  info: "#245EA8",
  infoLight: "#ECF4FF",
};

// ============================================
// 主题定义 - 每个主题是独立的风格
// ============================================

// 域名配置 default_config.style 使用从 1 开始的序号，新主题追加到末尾。
export const themes: Theme[] = [
  {
    name: "modern-blue",
    displayName: "日间模式",
    description: "瓷白与钴蓝，可自选主题色",
    isDark: false,
    style: modernStyle,
    colors: modernBlueColors,
  },
  {
    name: "deep-space",
    displayName: "夜间模式",
    description: "墨紫夜色与柔和月光",
    isDark: true,
    style: deepSpaceStyle,
    colors: deepSpaceColors,
  },
  {
    name: "cyber-tech",
    displayName: "赛博科技",
    description: "碳黑底色与薄荷青线条",
    isDark: true,
    style: techStyle,
    colors: cyberNeonColors,
  },
  {
    name: "edu-friendly",
    displayName: "暖阳橙韵",
    description: "奶油色背景与暖橙色按钮",
    isDark: false,
    style: eduStyle,
    colors: eduOrangeColors,
  },
  {
    name: "neo-brutalism",
    displayName: "新粗犷主义",
    description: "柠檬黄、群青与硬边投影",
    isDark: false,
    style: brutalismStyle,
    colors: brutalismColors,
  },
  {
    name: "minimal-pure",
    displayName: "极简纯净",
    description: "石灰白与墨色衬线标题",
    isDark: false,
    style: minimalStyle,
    colors: minimalColors,
  },
  {
    name: "standard",
    displayName: "标准",
    description: "浅灰侧栏与白色工作区，简洁专注",
    isDark: false,
    style: standardStyle,
    colors: standardColors,
  },
];

// 获取主题
export function getTheme(name: string): Theme | undefined {
  return themes.find((t) => t.name === name);
}

// 默认主题
export const defaultTheme = themes[0];
