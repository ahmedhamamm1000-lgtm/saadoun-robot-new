import { FaceTheme, RobotAccessory, ThemeMode } from '../types';

export interface DeviceSnapshot {
  batteryPercent: number | null;
  batteryCharging: boolean | null;
  online: boolean;
  connectionType: string;
  screen: string;
  language: string;
  platform: string;
  localTime: string;
  localDate: string;
}

type BatteryManagerLike = {
  level: number;
  charging: boolean;
};

export async function readDeviceSnapshot(): Promise<DeviceSnapshot> {
  let batteryPercent: number | null = null;
  let batteryCharging: boolean | null = null;

  if (typeof navigator !== 'undefined') {
    const nav = navigator as Navigator & {
      getBattery?: () => Promise<BatteryManagerLike>;
      connection?: { effectiveType?: string; downlink?: number };
    };
    if (typeof nav.getBattery === 'function') {
      try {
        const b = await nav.getBattery();
        batteryPercent = Math.round(b.level * 100);
        batteryCharging = Boolean(b.charging);
      } catch {
        // Browser denied or unsupported
      }
    }

    const now = new Date();
    const conn = nav.connection?.effectiveType
      ? `${nav.connection.effectiveType}${typeof nav.connection.downlink === 'number' ? ` (${nav.connection.downlink} Mbps)` : ''}`
      : nav.onLine
        ? 'متصل'
        : 'غير متصل';

    return {
      batteryPercent,
      batteryCharging,
      online: Boolean(nav.onLine),
      connectionType: conn,
      screen: typeof window !== 'undefined' ? `${window.innerWidth}×${window.innerHeight}` : 'غير متاح',
      language: nav.language || 'ar',
      platform: nav.platform || 'غير محدد',
      localTime: now.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' }),
      localDate: now.toLocaleDateString('ar-EG', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }),
    };
  }

  return {
    batteryPercent: null,
    batteryCharging: null,
    online: true,
    connectionType: 'غير متاح',
    screen: 'غير متاح',
    language: 'ar',
    platform: 'غير محدد',
    localTime: '',
    localDate: '',
  };
}

export function formatDeviceContextForPrompt(
  snap: DeviceSnapshot,
  appState: {
    robotName: string;
    accessory: RobotAccessory;
    theme: FaceTheme;
    customFaceColor?: string | null;
    themeMode: ThemeMode;
    voice?: string;
    sttProvider?: string;
    ttsProvider?: string;
    faceScale?: number;
    faceOffsetY?: number;
    animationSpeed?: number;
    motionIntensity?: number;
    bargeInSensitivity?: number;
    reviewTranscriptBeforeSend?: boolean;
    memoryEnabled?: boolean;
    remainingCredits: number;
    dailyLimit?: number;
    dailyUsed?: number;
    bonusCredits?: number;
    isAdmin: boolean;
    isRecordingScreen: boolean;
    visionContext?: string;
  }
): string {
  const batteryText =
    snap.batteryPercent !== null
      ? `${snap.batteryPercent}% (${snap.batteryCharging ? 'جاري الشحن حالياً' : 'غير متصل بالشاحن'})`
      : 'غير متاح لأن المتصفح الحالي لا يسمح بقراءة نسبة البطارية (Battery API غير مدعوم)';
  const creditsText = appState.isAdmin
    ? 'غير محدود (حساب المطور / المدير)'
    : `${appState.remainingCredits} نقطة متبقية (الحد اليومي: ${appState.dailyLimit ?? 15} | المستخدم اليوم: ${appState.dailyUsed ?? 0} | الرصيد الإضافي: ${appState.bonusCredits ?? 0})`;
  return [
    `- نسبة البطارية: ${batteryText}`,
    `- الاتصال بالإنترنت: ${snap.online ? 'متصل' : 'غير متصل'} (${snap.connectionType})`,
    `- الوقت المحلي: ${snap.localTime} — التاريخ: ${snap.localDate}`,
    `- أبعاد الشاشة: ${snap.screen} | المنصة: ${snap.platform} | اللغة: ${snap.language}`,
    `- الرصيد المتبقي الآن في الحساب: ${creditsText}`,
    `- حالة الوجه الحالية: الاسم=${appState.robotName} | الإكسسوار=${appState.accessory} | اللون=${appState.customFaceColor || appState.theme} | المظهر=${appState.themeMode} | الحجم=${Math.round((appState.faceScale ?? 1) * 100)}% | الموضع العمودي=${appState.faceOffsetY ?? 0}px | سرعة الحركة=${appState.animationSpeed ?? 1}x | شدة التفاعل=${Math.round((appState.motionIntensity ?? 1) * 100)}%`,
    `- إعدادات الصوت والذاكرة: الصوت=${appState.voice || 'Puck'} | STT=${appState.sttProvider || 'gemini-live'} | TTS=${appState.ttsProvider || 'google-tts'} | حساسية المقاطعة=${appState.bargeInSensitivity ?? 0.085} | مراجعة النص=${appState.reviewTranscriptBeforeSend ? 'مفعلة' : 'موقوفة'} | الذاكرة الدائمة=${appState.memoryEnabled ? 'مفعلة' : 'موقوفة'}`,
    `- تسجيل الشاشة: ${appState.isRecordingScreen ? 'قيد التسجيل الآن' : 'متوقف'}`,
    ...(appState.visionContext ? [appState.visionContext] : []),
  ].join('\n');
}

export function formatDirectDeviceReply(
  snap: DeviceSnapshot,
  query: 'battery' | 'time' | 'credits' | 'all',
  extra?: {
    remainingCredits?: number;
    dailyLimit?: number;
    dailyUsed?: number;
    bonusCredits?: number;
    isAdmin?: boolean;
  }
): string {
  if (query === 'credits') {
    if (extra?.isAdmin) {
      return 'رصيدك **غير محدود** لأنك داخل بحساب المطور/المدير يا هندسة!';
    }
    const rem = extra?.remainingCredits ?? 0;
    const limit = extra?.dailyLimit ?? 15;
    const used = extra?.dailyUsed ?? 0;
    const bonus = extra?.bonusCredits ?? 0;
    return `رصيدك المتبقي في الحساب دلوقتي هو **${rem} نقطة** يا هندسة:\n• الحد اليومي: ${limit} نقطة\n• المستخدم النهارده: ${used} نقطة\n• الرصيد الإضافي (المشحون): ${bonus} نقطة`;
  }
  if (query === 'battery') {
    if (snap.batteryPercent !== null) {
      return `نسبة البطارية المسجلة عندك دلوقتي يا هندسة هي **${snap.batteryPercent}%** ${
        snap.batteryCharging ? 'وجهازك بيتشحن حالياً ⚡' : '(مش متوصل بالشاحن)'
      }.`;
    }
    return 'متصفحك الحالي (زي Safari أو بعض متصفحات الهاتف/Desktop) مش بيدعم قراءة نسبة البطارية مباشرة عبر Battery API. لو فتحت التطبيق من Chrome أو Edge على Android/Windows هقرأهالك فوراً!';
  }
  if (query === 'time') {
    return `الساعة دلوقتي **${snap.localTime}** — النهارده **${snap.localDate}**.`;
  }
  const bat =
    snap.batteryPercent !== null
      ? `${snap.batteryPercent}% (${snap.batteryCharging ? 'بيتشحن' : 'على البطارية'})`
      : 'غير متاح من المتصفح';
  return `دي المعلومات المسجلة لجهازك وحسابك دلوقتي يا هندسة:
• البطارية: ${bat}
• الإنترنت: ${snap.online ? 'متصل' : 'غير متصل'} (${snap.connectionType})
• الوقت والتاريخ: ${snap.localTime} — ${snap.localDate}
• الشاشة: ${snap.screen} | المنصة: ${snap.platform}
• الرصيد المتبقي: ${extra?.isAdmin ? 'غير محدود' : `${extra?.remainingCredits ?? 0} نقطة (يومي ${extra?.dailyUsed ?? 0}/${extra?.dailyLimit ?? 15} + إضافي ${extra?.bonusCredits ?? 0})`}`;
}
