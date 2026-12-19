import { AIActionButton, LocalCommand } from '../types';

export const BUILTIN_COMMANDS: LocalCommand[] = [
  { id: 'cmd_settings', phrase: 'افتح الإعدادات', action: 'open_settings', builtIn: true, createdAt: 0 },
  { id: 'cmd_theme', phrase: 'بدل المظهر', action: 'toggle_theme', builtIn: true, createdAt: 0 },
  { id: 'cmd_resize_up', phrase: 'كبّر الروبوت', action: 'resize_up', builtIn: true, createdAt: 0 },
  { id: 'cmd_resize_down', phrase: 'صغّر الروبوت', action: 'resize_down', builtIn: true, createdAt: 0 },
  { id: 'cmd_camera_on', phrase: 'شغل الكاميرا', action: 'open_camera', builtIn: true, createdAt: 0 },
  { id: 'cmd_camera_off', phrase: 'أوقف الكاميرا', action: 'stop_camera', builtIn: true, createdAt: 0 },
  { id: 'cmd_clear_chat', phrase: 'امسح المحادثة', action: 'clear_chat', builtIn: true, createdAt: 0 },
  { id: 'cmd_diagnostics', phrase: 'افتح التشخيص', action: 'open_diagnostics', builtIn: true, createdAt: 0 },
];

export const ACTION_LABELS: Record<LocalCommand['action'], string> = {
  open_settings: 'فتح الإعدادات والتخصيص',
  toggle_theme: 'تبديل الوضع الليلي/النهاري',
  resize_up: 'تكبير وجه الروبوت',
  resize_down: 'تصغير وجه الروبوت',
  open_camera: 'فتح شاشة الكاميرا (معاينة فقط)',
  stop_camera: 'إيقاف الكاميرا',
  clear_chat: 'مسح المحادثة (يتطلب تأكيد)',
  open_diagnostics: 'فتح لوحة التشخيص',
  open_chat: 'فتح الدردشة النصية',
  custom_reply: 'رد نصي محلي ثابت',
};

export function normalizeArabic(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[ًٌٍَُِّْ]/g, '')
    .replace(/[؟?!.,،؛:]/g, '')
    .replace(/\s+/g, ' ');
}

export function matchLocalCommand(
  text: string,
  customCommands: LocalCommand[],
  robotName?: string
): LocalCommand | null {
  const normalized = normalizeArabic(text);
  if (!normalized || normalized.length > 80) return null;

  const dynPrefix = robotName ? `يا ${normalizeArabic(robotName)} ` : '';
  const all = [...customCommands, ...BUILTIN_COMMANDS];
  for (const cmd of all) {
    const target = normalizeArabic(cmd.phrase);
    if (!target) continue;
    if (
      normalized === target ||
      (dynPrefix && normalized === `${dynPrefix}${target}`) ||
      normalized === `يا سعدون ${target}` ||
      normalized === `يا بولت ${target}`
    ) {
      return cmd;
    }
  }
  return null;
}

export interface NaturalIntentMatch {
  kind: 'action' | 'device_info';
  reply: string;
  action?: AIActionButton;
  deviceQuery?: 'battery' | 'time' | 'credits' | 'all';
}

const ARABIC_COLOR_MAP: Array<{ pattern: RegExp; label: string; hex: string }> = [
  { pattern: /(احمر|قرمزي|ناري|دموي)/, label: 'الأحمر', hex: '#F87171' },
  { pattern: /(وردي|بينك|زهري|فوشيا)/, label: 'الوردي', hex: '#F472B6' },
  { pattern: /(برتقالي|اورانج)/, label: 'البرتقالي', hex: '#FB923C' },
  { pattern: /(اصفر|ذهبي|دهبي|كهرماني)/, label: 'الذهبي الكهرماني', hex: '#FBBF24' },
  { pattern: /(اخضر|زمردي|ليموني|زيتوني)/, label: 'الأخضر', hex: '#34D399' },
  { pattern: /(فيروزي|تركواز|سماوي|لبني|اكوا)/, label: 'الفيروزي السماوي', hex: '#22D3EE' },
  { pattern: /(ازرق|كحلي|نيلي|ثلجي)/, label: 'الأزرق', hex: '#60A5FA' },
  { pattern: /(بنفسجي|موف|ارجواني)/, label: 'البنفسجي', hex: '#A78BFA' },
  { pattern: /(ابيض|فضي|ثلجي فاتح|رمادي فاتح)/, label: 'الأبيض الفضي', hex: '#E2E8F0' },
];

/**
 * Reliable Egyptian/Modern Arabic intent matcher so commands execute IMMEDIATELY
 * in BOTH text chat AND live voice transcripts — never "حاضر هنفذ" without action!
 */
export function matchNaturalAppIntent(text: string): NaturalIntentMatch | null {
  const raw = text.trim();
  const n = normalizeArabic(raw);
  if (!n || n.length > 220) return null;

  // Credits balance inquiry
  if (/(الرصيد|رصيدي|نقاطي|النقاط|فاضل كام|باقي كام|معايا كام|عندي كام)/.test(n) && /(رصيد|نقط|نقاط|فاضل|باقي|حساب|معايا|عندي|متبقي)/.test(n)) {
    return { kind: 'device_info', deviceQuery: 'credits', reply: '' };
  }

  // Device info / battery / time
  if (/(بطاريه|البطاريه|شحن|الشحن|نسبه الشحن)/.test(n) && /(كام|كم|في الميه|نسبه|حاله|اخبار|مليانه|فاضيه|قد ايه|فين|قولي|عرفني)/.test(n)) {
    return { kind: 'device_info', deviceQuery: 'battery', reply: '' };
  }
  if (/(معلومات الجهاز|حاله الجهاز|مواصفات الجهاز|بيانات الجهاز)/.test(n)) {
    return { kind: 'device_info', deviceQuery: 'all', reply: '' };
  }
  if (/(الساعه كام|الساعه كم|التاريخ كام|النهارده ايه|يوم ايه النهارده)/.test(n)) {
    return { kind: 'device_info', deviceQuery: 'time', reply: '' };
  }

  // Permanent memory saving (extract actual content cleanly from raw text)
  const memMatch = raw.match(/(?:احفظ|سجل|افتكر|خزن)\s+(?:في\s+)?(?:الذاكرة|الذاكره|ذاكرتك|دماغك)?\s*(?:الدائمة|الدائمه)?\s*(?:إن|ان|أن|:)?\s*(.+)/i);
  if (memMatch && memMatch[1] && memMatch[1].trim().length >= 3 && !/(الشاشه|الشاشة|ريكورد|فيديو)/.test(n)) {
    const content = memMatch[1].trim().slice(0, 350);
    return {
      kind: 'action',
      reply: `تمام يا هندسة! حفظتلك المعلومة دي في ذاكرتي الدائمة: "${content}"`,
      action: { label: 'تم الحفظ في الذاكرة', action: 'add_memory', value: content, autoRun: true },
    };
  }

  // Generate new robot avatar with AI
  const avatarMatch = raw.match(/(?:غير|اصنع|اعمل|ولد|صمم)\s+(?:لي\s+)?(?:صورتك|صورة\s+الروبوت|شكلك|افاتارك)(?:\s+(?:بـ|لـ|ل|ب|الي|إلى|لصورة|بصورة))?\s*(.+)?/i);
  if (avatarMatch && /(صوره|صورتك|افاتار)/.test(n) && /(غير|اصنع|اعمل|ولد|صمم|ارسم)/.test(n)) {
    const promptPart = (avatarMatch[1] || '').replace(/^(صورة|صوره|لك|ليك|جديدة|جديده|واجعلها|وحطها|بالذكاء الاصطناعي)+/gi, '').trim();
    const finalPrompt = promptPart.length >= 3 ? promptPart : 'futuristic friendly Egyptian smart robot avatar with glowing cyan eyes, sleek iOS glass aesthetic, dark studio background';
    return {
      kind: 'action',
      reply: 'حاضر يا هندسة! جاري إنشاء صورة جديدة لي بالذكاء الاصطناعي وتعيينها كصورتي فوراً.',
      action: { label: 'تغيير صورة الروبوت', action: 'generate_robot_avatar', value: finalPrompt, autoRun: true },
    };
  }

  // Accessories
  if (/(شيل|اقلع|الغ|الغاء|احذف|شوف من غير|بدون|اخلع)\s+(ال)?(نظاره|نضاره|السماعه|سماعه|الخوذه|خوذه|الهاله|هاله|الفيونكه|فيونكه|اكسسوار)/.test(n)) {
    return {
      kind: 'action',
      reply: 'تمام يا هندسة، شلت الإكسسوار من على وشي فوراً!',
      action: { label: 'بدون إكسسوار', action: 'set_accessory', value: 'none', autoRun: true },
    };
  }
  if (/(البس|حط|جرب|ضيف|لبس)\s+(ال)?(نظاره|نضاره)/.test(n)) {
    return {
      kind: 'action',
      reply: 'حاضر يا باشا! لبست النظارة الذكية دلوقتي.',
      action: { label: 'نظارة ذكية', action: 'set_accessory', value: 'glasses', autoRun: true },
    };
  }
  if (/(البس|حط|جرب|ضيف)\s+(ال)?(سماعه|هيدست)/.test(n)) {
    return {
      kind: 'action',
      reply: 'تمام! لبست سماعة الرأس.',
      action: { label: 'سماعة رأس', action: 'set_accessory', value: 'headset', autoRun: true },
    };
  }
  if (/(البس|حط|جرب|ضيف)\s+(ال)?(خوذه)/.test(n)) {
    return {
      kind: 'action',
      reply: 'لبست خوذة المهندس، جاهز للشغل!',
      action: { label: 'خوذة مهندس', action: 'set_accessory', value: 'helmet', autoRun: true },
    };
  }
  if (/(البس|حط|جرب|ضيف)\s+(ال)?(هاله)/.test(n)) {
    return {
      kind: 'action',
      reply: 'تمام، فعلت الهالة الضوئية!',
      action: { label: 'هالة ضوئية', action: 'set_accessory', value: 'halo', autoRun: true },
    };
  }
  if (/(البس|حط|جرب|ضيف)\s+(ال)?(فيونكه)/.test(n)) {
    return {
      kind: 'action',
      reply: 'تمام يا هندسة، لبست الفيونكة الأنيقة!',
      action: { label: 'فيونكة أنيقة', action: 'set_accessory', value: 'bowtie', autoRun: true },
    };
  }

  // Theme mode
  if (/(وضع فاتح|مظهر فاتح|الوضع الفاتح|وضع النهار|خليه فاتح|افتح الاضاءه|مظهر نهاري)/.test(n)) {
    return {
      kind: 'action',
      reply: 'حاضر، حولت الواجهة للوضع الفاتح!',
      action: { label: 'الوضع الفاتح', action: 'set_theme_mode', value: 'light', autoRun: true },
    };
  }
  if (/(وضع داكن|مظهر داكن|الوضع الداكن|وضع الليل|الليلي|خليه غامق|خليه داكن|مظهر ليلي)/.test(n)) {
    return {
      kind: 'action',
      reply: 'حاضر، حولت الواجهة للوضع الداكن!',
      action: { label: 'الوضع الداكن', action: 'set_theme_mode', value: 'dark', autoRun: true },
    };
  }

  // Custom hex color directly mentioned
  const hexMatch = raw.match(/#([0-9a-fA-F]{6})\b/);
  if (hexMatch) {
    const hex = `#${hexMatch[1]}`;
    return {
      kind: 'action',
      reply: `تمام يا هندسة، غيرت لون إضاءة وجهي للون ${hex} فوراً!`,
      action: { label: `لون ${hex}`, action: 'set_custom_face_color', value: hex, autoRun: true },
    };
  }

  // Any named Arabic face glow color
  if (/(لون|خلي|غير)\s*(الوجه|وشك|الاضاءه|اضاءه|لونك|نورك|عينيك)?/.test(n)) {
    for (const c of ARABIC_COLOR_MAP) {
      if (c.pattern.test(n) && /(لون|اضاءه|وجه|وشك|لونك|نورك|عينيك|خليه|خلي|غير)/.test(n)) {
        return {
          kind: 'action',
          reply: `حاضر يا هندسة! غيرت لون إضاءة وجهي للون ${c.label} فوراً.`,
          action: { label: `لون ${c.label}`, action: 'set_custom_face_color', value: c.hex, autoRun: true },
        };
      }
    }
  }

  // Face scale (bigger / smaller / reset)
  if (/(رجع|اعاده)\s*(حجم)?\s*(الوجه|وشك)\s*(طبيعي|عادي|افتراضي)/.test(n)) {
    return {
      kind: 'action',
      reply: 'رجعت حجم الوجه للحجم الافتراضي (100%).',
      action: { label: 'حجم طبيعي', action: 'set_face_scale', value: 1, autoRun: true },
    };
  }
  if (/(كبر|زود|اكبر)\s*(حجم)?\s*(الوجه|وشك|الروبوت)/.test(n)) {
    return {
      kind: 'action',
      reply: 'كبرت حجم الوجه شوية!',
      action: { label: 'تكبير الوجه', action: 'set_face_scale', value: 'up', autoRun: true },
    };
  }
  if (/(صغر|قلل|اصغر)\s*(حجم)?\s*(الوجه|وشك|الروبوت)/.test(n)) {
    return {
      kind: 'action',
      reply: 'صغرت حجم الوجه شوية!',
      action: { label: 'تصغير الوجه', action: 'set_face_scale', value: 'down', autoRun: true },
    };
  }

  // Face vertical offset (وضع عمودي)
  if (/(ارفع|طلع|فوق)\s*(الوجه|وشك|الوضع العمودي)/.test(n)) {
    return {
      kind: 'action',
      reply: 'رفعت موضع الوجه لفوق!',
      action: { label: 'رفع الوجه', action: 'set_face_offset_y', value: 'up', autoRun: true },
    };
  }
  if (/(نزل|وطي|تحت)\s*(الوجه|وشك|الوضع العمودي)/.test(n)) {
    return {
      kind: 'action',
      reply: 'نزلت موضع الوجه لتحت!',
      action: { label: 'إنزال الوجه', action: 'set_face_offset_y', value: 'down', autoRun: true },
    };
  }
  if (/(وضع عمودي|الموضع العمودي|رجع الوجه للنص|الوجه في النص|منتصف)/.test(n) && /(وجه|عمودي|نص|منتصف)/.test(n)) {
    return {
      kind: 'action',
      reply: 'ظبطت الموضع العمودي للوجه في المنتصف تماماً!',
      action: { label: 'توسيط الوجه', action: 'set_face_offset_y', value: 0, autoRun: true },
    };
  }

  // Motion intensity (شدة التفاعل)
  if (/(زود|ارفع|علي|اقوي)\s*(شده)?\s*(التفاعل|الحركه التفاعليه)/.test(n)) {
    return {
      kind: 'action',
      reply: 'زودت شدة تفاعل الوجه!',
      action: { label: 'رفع شدة التفاعل', action: 'set_motion_intensity', value: 'up', autoRun: true },
    };
  }
  if (/(قلل|وطي|خفف|هادي)\s*(شده)?\s*(التفاعل)/.test(n)) {
    return {
      kind: 'action',
      reply: 'قللت شدة تفاعل الوجه عشان يبقى أهدى.',
      action: { label: 'خفض شدة التفاعل', action: 'set_motion_intensity', value: 'down', autoRun: true },
    };
  }

  // Animation speed (سرعة الحركة)
  if (/(سرع|زود سرعه|اسرع)\s*(الحركه|حركه الوجه)?/.test(n)) {
    return {
      kind: 'action',
      reply: 'زودت سرعة حركة الوجه!',
      action: { label: 'تسريع الحركة', action: 'set_animation_speed', value: 'up', autoRun: true },
    };
  }
  if (/(بطا|بطي|قلل سرعه|ابطا)\s*(الحركه|حركه الوجه)?/.test(n)) {
    return {
      kind: 'action',
      reply: 'قللت سرعة حركة الوجه!',
      action: { label: 'تبطيء الحركة', action: 'set_animation_speed', value: 'down', autoRun: true },
    };
  }

  // Voice & Audio Engines
  if (/(صوتك|الصوت)\s*.*(بنت|انثي|هادئ|ناعم|كوري|kore)/.test(n)) {
    return { kind: 'action', reply: 'غيرت صوتي لصوت Kore الهادئ والواضح!', action: { label: 'صوت Kore', action: 'set_voice', value: 'Kore', autoRun: true } };
  }
  if (/(صوتك|الصوت)\s*.*(زفير|zephyr|خفيف|ودود)/.test(n)) {
    return { kind: 'action', reply: 'غيرت صوتي لصوت Zephyr الخفيف والودود!', action: { label: 'صوت Zephyr', action: 'set_voice', value: 'Zephyr', autoRun: true } };
  }
  if (/(صوتك|الصوت)\s*.*(عميق|رصين|شارون|charon|فخم)/.test(n)) {
    return { kind: 'action', reply: 'غيرت صوتي لصوت Charon العميق والرصين!', action: { label: 'صوت Charon', action: 'set_voice', value: 'Charon', autoRun: true } };
  }
  if (/(صوتك|الصوت)\s*.*(حماسي|قوي|فنرير|fenrir)/.test(n)) {
    return { kind: 'action', reply: 'غيرت صوتي لصوت Fenrir الحماسي والواثق!', action: { label: 'صوت Fenrir', action: 'set_voice', value: 'Fenrir', autoRun: true } };
  }
  if (/(صوتك|الصوت)\s*.*(باك|puck|شبابي|مرح)/.test(n)) {
    return { kind: 'action', reply: 'غيرت صوتي لصوت Puck الشبابي المرح!', action: { label: 'صوت Puck', action: 'set_voice', value: 'Puck', autoRun: true } };
  }

  if (/(حول|غير|شغل|فعل)\s*(محرك)?\s*(النطق|tts).*(محلي|الجهاز|speechsynthesis)/.test(n)) {
    return { kind: 'action', reply: 'حولت محرك النطق لصوت الجهاز المحلي.', action: { label: 'TTS محلي', action: 'set_tts_provider', value: 'local-speech', autoRun: true } };
  }
  if (/(حول|غير|شغل|فعل)\s*(محرك)?\s*(النطق|tts).*(جوجل|google|سحابي)/.test(n)) {
    return { kind: 'action', reply: 'حولت محرك النطق إلى Google TTS الرسمي.', action: { label: 'Google TTS', action: 'set_tts_provider', value: 'google-tts', autoRun: true } };
  }
  if (/(حول|غير|شغل|فعل)\s*(محرك)?\s*(الاستماع|stt|التفريغ).*(محلي|المتصفح|ويب|webspeech)/.test(n)) {
    return { kind: 'action', reply: 'حولت محرك الاستماع إلى Web Speech API المحلي.', action: { label: 'STT محلي', action: 'set_stt_provider', value: 'webspeech', autoRun: true } };
  }
  if (/(حول|غير|شغل|فعل)\s*(محرك)?\s*(الاستماع|stt|التفريغ).*(لايف|مباشر|gemini live)/.test(n)) {
    return { kind: 'action', reply: 'حولت محرك الاستماع إلى Google Gemini Live المباشر.', action: { label: 'Gemini Live', action: 'set_stt_provider', value: 'gemini-live', autoRun: true } };
  }
  if (/(حول|غير|شغل|فعل)\s*(محرك)?\s*(الاستماع|stt|التفريغ).*(جوجل|سحابي|transcribe)/.test(n)) {
    return { kind: 'action', reply: 'حولت محرك الاستماع إلى Google Cloud STT.', action: { label: 'Google Cloud STT', action: 'set_stt_provider', value: 'google-stt', autoRun: true } };
  }

  // Barge-in sensitivity
  if (/(زود|ارفع|علي)\s*(حساسيه)?\s*(المقاطعه)/.test(n)) {
    return { kind: 'action', reply: 'زودت حساسية المقاطعة الصوتية!', action: { label: 'رفع حساسية المقاطعة', action: 'set_barge_in_sensitivity', value: 'up', autoRun: true } };
  }
  if (/(قلل|وطي|اخفض)\s*(حساسيه)?\s*(المقاطعه)/.test(n)) {
    return { kind: 'action', reply: 'قللت حساسية المقاطعة الصوتية!', action: { label: 'خفض حساسية المقاطعة', action: 'set_barge_in_sensitivity', value: 'down', autoRun: true } };
  }

  // Review transcript before send
  if (/(اقفل|اوقف|الغ|عطل)\s*(مراجعه النص)/.test(n)) {
    return { kind: 'action', reply: 'أوقفت مراجعة النص قبل الإرسال.', action: { label: 'إيقاف مراجعة النص', action: 'set_review_transcript', value: false, autoRun: true } };
  }
  if (/(شغل|فعل|افتح)\s*(مراجعه النص)/.test(n)) {
    return { kind: 'action', reply: 'فعلت مراجعة النص قبل الإرسال!', action: { label: 'تفعيل مراجعة النص', action: 'set_review_transcript', value: true, autoRun: true } };
  }

  // Memory enable/disable
  if (/(اقفل|اوقف|عطل)\s*(الذاكره الدائمه|الذاكره)/.test(n)) {
    return { kind: 'action', reply: 'عطلت حفظ الذاكرة الدائمة مؤقتاً.', action: { label: 'تعطيل الذاكرة', action: 'set_memory_enabled', value: false, autoRun: true } };
  }
  if (/(شغل|فعل|افتح)\s*(الذاكره الدائمه|الذاكره)/.test(n)) {
    return { kind: 'action', reply: 'فعلت الذاكرة الدائمة!', action: { label: 'تفعيل الذاكرة', action: 'set_memory_enabled', value: true, autoRun: true } };
  }

  // Screen recording
  if (/(اوقف|وقف|انهاء|انهي)\s*(ال)?(تسجيل|ريكورد|تصوير الشاشه)/.test(n)) {
    return {
      kind: 'action',
      reply: 'حاضر، أوقفت تسجيل الشاشة وهيتم تحميل الفيديو تلقائياً.',
      action: { label: 'إيقاف تسجيل الشاشة', action: 'stop_screen_record', autoRun: true },
    };
  }
  if (/(سجل|تسجيل|اعمل تسجيل|صور فيديو)\s*(ال)?(شاشه|الشاشه)/.test(n)) {
    return {
      kind: 'action',
      reply: 'حاضر يا هندسة! فتحت لك نافذة اختيار الشاشة لبدء التسجيل.',
      action: { label: 'بدء تسجيل الشاشة', action: 'start_screen_record', autoRun: true },
    };
  }

  // Floating transparent face over chat
  if (/(اخفي|اقفل|شيل|الغ)\s*(ال)?(وجه العائم|الوش العائم|الوجه الشفاف)/.test(n)) {
    return {
      kind: 'action',
      reply: 'أخفيت الوجه العائم فوق المحادثة.',
      action: { label: 'إخفاء الوجه العائم', action: 'toggle_floating_face', value: false, autoRun: true },
    };
  }
  if (/(وجه عائم|وش عائم|الوجه الشفاف|خلي الوجه عائم|اظهر الوجه فوق|وجه فوق المحادثه|خليك فوق الشات)/.test(n)) {
    return {
      kind: 'action',
      reply: 'تمام! فعلت لك الوجه العائم بخلفية شفافة فوق المحادثة وتقدر تحركه في أي مكان أو تقولي اتحرك يمين/يسار/فوق/تحت.',
      action: { label: 'الوجه العائم الشفاف', action: 'toggle_floating_face', value: true, autoRun: true },
    };
  }

  // Move floating face anywhere on screen (right, left, top, bottom, corners, center, random, nudges)
  if (/(فوق يمين|يمين فوق|اعلي يمين)/.test(n)) {
    return { kind: 'action', reply: 'تمام، طرت فوق على اليمين!', action: { label: 'أعلى اليمين', action: 'move_floating_face', value: 'top_right', autoRun: true } };
  }
  if (/(فوق شمال|فوق يسار|شمال فوق|يسار فوق|اعلي شمال|اعلي يسار)/.test(n)) {
    return { kind: 'action', reply: 'حاضر، روحت فوق على اليسار!', action: { label: 'أعلى اليسار', action: 'move_floating_face', value: 'top_left', autoRun: true } };
  }
  if (/(تحت يمين|يمين تحت|اسفل يمين)/.test(n)) {
    return { kind: 'action', reply: 'نزلت تحت على اليمين!', action: { label: 'أسفل اليمين', action: 'move_floating_face', value: 'bottom_right', autoRun: true } };
  }
  if (/(تحت شمال|تحت يسار|شمال تحت|يسار تحت|اسفل شمال|اسفل يسار)/.test(n)) {
    return { kind: 'action', reply: 'نزلت تحت على اليسار!', action: { label: 'أسفل اليسار', action: 'move_floating_face', value: 'bottom_left', autoRun: true } };
  }
  if (/(اتحرك|حرك|تعال|تعالي|روح|انقل|وديه|خليك|اقف|امشي|اطلع|انزل).*(يمين)/.test(n) || /^(يمين|لليمين|علي اليمين)$/.test(n)) {
    const isStep = /(شويه|خطوه|حبه|سنه)/.test(n);
    return { kind: 'action', reply: 'حاضر يا هندسة، اتحركت يمين!', action: { label: 'تحرك يمين', action: 'move_floating_face', value: isStep ? 'right_step' : 'right', autoRun: true } };
  }
  if (/(اتحرك|حرك|تعال|تعالي|روح|انقل|وديه|خليك|اقف|امشي|اطلع|انزل).*(شمال|يسار)/.test(n) || /^(شمال|يسار|للشمال|لليسار|علي الشمال|علي اليسار)$/.test(n)) {
    const isStep = /(شويه|خطوه|حبه|سنه)/.test(n);
    return { kind: 'action', reply: 'حاضر يا هندسة، اتحركت يسار!', action: { label: 'تحرك يسار', action: 'move_floating_face', value: isStep ? 'left_step' : 'left', autoRun: true } };
  }
  if (/(اتحرك|حرك|تعال|روح|انقل|خليك|اطلع).*(فوق|اعلي)/.test(n)) {
    const isStep = /(شويه|خطوه|حبه|سنه)/.test(n);
    return { kind: 'action', reply: 'طلعت لفوق!', action: { label: 'تحرك فوق', action: 'move_floating_face', value: isStep ? 'up_step' : 'top', autoRun: true } };
  }
  if (/(اتحرك|حرك|تعال|روح|انقل|خليك|انزل).*(تحت|اسفل)/.test(n)) {
    const isStep = /(شويه|خطوه|حبه|سنه)/.test(n);
    return { kind: 'action', reply: 'نزلت لتحت!', action: { label: 'تحرك تحت', action: 'move_floating_face', value: isStep ? 'down_step' : 'bottom', autoRun: true } };
  }
  if (/(اتحرك|حرك|تعال|روح|انقل|خليك|ارجع).*(نص|وسط|منتصف)/.test(n)) {
    return { kind: 'action', reply: 'رجعت في نص الشاشة!', action: { label: 'منتصف الشاشة', action: 'move_floating_face', value: 'center', autoRun: true } };
  }
  if (/(روح|اتحرك).*(اي مكان|مكان تاني|عشوائي|حته تانيه|لف الشاشه)/.test(n)) {
    return { kind: 'action', reply: 'هوب! روحت مكان جديد في الشاشة!', action: { label: 'مكان عشوائي', action: 'move_floating_face', value: 'random', autoRun: true } };
  }

  // Expressive robot face gestures & reactions
  if (/(اضحك|ابتسم|ههه|قهقه|افطس من الضحك|ضحكني|نكته)/.test(n)) {
    return { kind: 'action', reply: 'ههههه! مبسوط أوي بيك يا هندسة!', action: { label: 'اضحك', action: 'face_gesture', value: 'laugh', autoRun: true } };
  }
  if (/(اغمز|غمزه|غمزلي)/.test(n)) {
    return { kind: 'action', reply: 'غمزتلك أهو يا باشا ;)', action: { label: 'اغمز', action: 'face_gesture', value: 'wink', autoRun: true } };
  }
  if (/(ارقص|رقصه|فرفش|دلع)/.test(n)) {
    return { kind: 'action', reply: 'يلا بينا! برقص لك دلوقتي!', action: { label: 'ارقص', action: 'face_gesture', value: 'dance', autoRun: true } };
  }
  if (/(نط|اقفز|اتحمس|هيص)/.test(n)) {
    return { kind: 'action', reply: 'هوبااا! نطيت من الفرحة!', action: { label: 'نط', action: 'face_gesture', value: 'bounce', autoRun: true } };
  }
  if (/(لف حول|دور حول|اعمل لفه|دور نفسك|لف 360|لفلف)/.test(n)) {
    return { kind: 'action', reply: 'لفيت لفة كاملة مخصوص عشانك!', action: { label: 'لف 360°', action: 'face_gesture', value: 'spin', autoRun: true } };
  }
  if (/(هز راسك لا|قول لا|اعترض|حرك راسك يمين وشمال)/.test(n)) {
    return { kind: 'action', reply: 'لأ لأ لأ!', action: { label: 'هز الرأس (لأ)', action: 'face_gesture', value: 'shake', autoRun: true } };
  }
  if (/(هز راسك|قول ايوه|وافق|حرك راسك)/.test(n)) {
    return { kind: 'action', reply: 'أيوة تمام يا هندسة!', action: { label: 'إيماءة موافقة', action: 'face_gesture', value: 'nod', autoRun: true } };
  }
  if (/(اعمل حركه|حركه حلوه|فاجئني|العب معايا)/.test(n)) {
    const pick = ['dance', 'spin', 'bounce', 'laugh', 'wink'][Math.floor(Math.random() * 5)];
    return { kind: 'action', reply: 'خد الحركة الجامدة دي يا هندسة!', action: { label: 'حركة مفاجئة', action: 'face_gesture', value: pick, autoRun: true } };
  }
  if (/(نام|خد غفوه|ريح|وضع النوم)/.test(n)) {
    return { kind: 'action', reply: 'تصبح على خير... أنا في وضع الراحة دلوقتي.', action: { label: 'وضع النوم', action: 'face_gesture', value: 'sleep', autoRun: true } };
  }
  if (/(اتصدم|اندهش|اعمل مندهش|استغرب)/.test(n)) {
    return { kind: 'action', reply: 'وااااو! اتصدمت بجد!', action: { label: 'مندهش', action: 'face_gesture', value: 'surprised', autoRun: true } };
  }
  if (/(ازعل|اعمل زعلان|اكشر|عيط)/.test(n)) {
    return { kind: 'action', reply: 'أنا زعلت شوية... صالحني بكلمة حلوة!', action: { label: 'حزين', action: 'face_gesture', value: 'sad', autoRun: true } };
  }
  if (/(افرح|ابتهج|اعمل مبسوط|اعمل سعيد)/.test(n)) {
    return { kind: 'action', reply: 'أنا فرحان أوي دلوقتي!', action: { label: 'سعيد', action: 'face_gesture', value: 'happy', autoRun: true } };
  }
  if (/(فكر|ركز|اعمل بتفكر)/.test(n) && n.split(' ').length <= 4) {
    return { kind: 'action', reply: 'هممم... خليني أفكر بتركيز!', action: { label: 'تفكير', action: 'face_gesture', value: 'thinking', autoRun: true } };
  }
  if (/(اهدا|خليك هادي|استرخي|ريلاكس)/.test(n)) {
    return { kind: 'action', reply: 'أهدى من كده مفيش يا هندسة.', action: { label: 'هادئ', action: 'face_gesture', value: 'calm', autoRun: true } };
  }

  // Fullscreen & PiP
  if (/(اطلع من|اقفل|الغ|خرجني من)\s*(ملء الشاشه|الملء|الشاشه الكامله)/.test(n)) {
    return {
      kind: 'action',
      reply: 'خرجت من وضع ملء الشاشة.',
      action: { label: 'الخروج من ملء الشاشة', action: 'exit_fullscreen', autoRun: true },
    };
  }
  if (/(ملء الشاشه|الشاشه الكامله|كبر الشاشه|اجمع الشاشه|فول سكرين)/.test(n)) {
    return {
      kind: 'action',
      reply: 'حاضر يا باشا! فتحت لك وضع ملء الشاشة.',
      action: { label: 'ملء الشاشة', action: 'open_fullscreen', autoRun: true },
    };
  }
  if (/(نافذه عائمه|النافذه العائمه|النافذه المنبثقه|صوره داخل صوره|pip)/.test(n)) {
    return {
      kind: 'action',
      reply: 'حاضر! فتحت لك النافذة العائمة التفاعلية.',
      action: { label: 'فتح النافذة العائمة', action: 'open_pip', autoRun: true },
    };
  }

  // Navigation
  if (/(افتح|وديني|روح)\s*(ل|علي|الي)?\s*(الاعدادات|التخصيص|الضبط)/.test(n)) {
    return {
      kind: 'action',
      reply: 'فتحت لك صفحة الإعدادات والتخصيص فوراً!',
      action: { label: 'فتح الإعدادات', action: 'navigate', target: 'customize', autoRun: true },
    };
  }
  if (/(افتح|وديني|روح)\s*(ل|علي|الي)?\s*(اعدادات الحساب|حسابي|ملفي|البروفايل)/.test(n)) {
    return {
      kind: 'action',
      reply: 'فتحت لك إعدادات حسابك!',
      action: { label: 'إعدادات الحساب', action: 'open_profile_settings', autoRun: true },
    };
  }
  if (/(افتح|وديني|روح)\s*(ل|علي|الي)?\s*(الشحن|الباقات|الخطط|فودافون كاش)/.test(n)) {
    return {
      kind: 'action',
      reply: 'فتحت لك صفحة الباقات وشحن الرصيد.',
      action: { label: 'فتح الشحن والخطط', action: 'open_recharge', autoRun: true },
    };
  }
  if (/(افتح|وديني|روح)\s*(ل|علي|الي)?\s*(الدردشه|الشات|المحادثه)/.test(n)) {
    return {
      kind: 'action',
      reply: 'فتحت لك الدردشة!',
      action: { label: 'فتح الدردشة', action: 'navigate', target: 'chat', autoRun: true },
    };
  }
  if (/(افتح|وديني|روح)\s*(ل|علي|الي)?\s*(الوجه|الصفحه الرئيسيه|الرئيسيه)/.test(n)) {
    return {
      kind: 'action',
      reply: 'رجعنا لشاشة الوجه الرئيسية!',
      action: { label: 'شاشة الوجه', action: 'navigate', target: 'face', autoRun: true },
    };
  }
  if (/(افتح|وديني|روح)\s*(ل|علي|الي)?\s*(الاكواد|المحرر|الكود)/.test(n)) {
    return {
      kind: 'action',
      reply: 'فتحت لك محرر الأكواد!',
      action: { label: 'محرر الأكواد', action: 'navigate', target: 'code', autoRun: true },
    };
  }

  return null;
}
