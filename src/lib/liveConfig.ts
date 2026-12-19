import type { AIActionButton, AIActionType, VoiceOption } from '../types';

export const LIVE_MODEL = 'gemini-4-live';

export const ALLOWED_VOICES = new Set<VoiceOption>(['Puck', 'Kore', 'Charon', 'Zephyr', 'Fenrir']);

export const ALLOWED_UI_ACTIONS = new Set<string>([
  'navigate',
  'open_url',
  'open_auth',
  'open_profile_settings',
  'open_recharge',
  'open_pip',
  'open_fullscreen',
  'exit_fullscreen',
  'toggle_floating_face',
  'move_floating_face',
  'face_gesture',
  'start_screen_record',
  'stop_screen_record',
  'set_robot_name',
  'set_user_name',
  'set_theme_mode',
  'set_face_theme',
  'set_custom_face_color',
  'set_accessory',
  'set_voice',
  'set_stt_provider',
  'set_tts_provider',
  'set_face_scale',
  'set_face_offset_y',
  'set_animation_speed',
  'set_motion_intensity',
  'set_barge_in_sensitivity',
  'set_review_transcript',
  'set_memory_enabled',
  'set_rule_based_mood',
  'add_memory',
  'generate_robot_avatar',
  'set_user_prompt',
  'toggle_search',
]);

export function sanitizeVoice(input: unknown): VoiceOption {
  return typeof input === 'string' && ALLOWED_VOICES.has(input as VoiceOption)
    ? (input as VoiceOption)
    : 'Puck';
}

export function resolveLiveConnectionTarget(viteApiKey: unknown): {
  mode: 'direct' | 'proxy';
  apiKey?: string;
} {
  if (typeof viteApiKey === 'string') {
    const trimmed = viteApiKey.trim();
    if (trimmed.length > 0) {
      return { mode: 'direct', apiKey: trimmed };
    }
  }
  return { mode: 'proxy' };
}

export function parseControlAppToolCall(args: Record<string, unknown>): {
  button: AIActionButton | null;
  resultMessage: string;
} {
  const action = String(args.action || '').trim();
  if (!ALLOWED_UI_ACTIONS.has(action)) {
    return {
      button: null,
      resultMessage: `الأمر ${action || 'غير معروف'} غير مسموح.`,
    };
  }

  let value: string | number | boolean | undefined;
  if (typeof args.value === 'string') {
    if (args.value === 'true') value = true;
    else if (args.value === 'false') value = false;
    else value = args.value.slice(0, 200);
  } else if (typeof args.value === 'number' || typeof args.value === 'boolean') {
    value = args.value;
  }

  const target = typeof args.target === 'string' ? args.target.slice(0, 100) : undefined;

  if (action === 'open_url' && (!target || !/^https?:\/\//i.test(target))) {
    return {
      button: null,
      resultMessage: 'الرابط غير آمن أو غير صالح.',
    };
  }

  return {
    button: {
      label: action,
      action: action as AIActionType,
      target,
      value,
      autoRun: action === 'open_url' ? false : true,
    },
    resultMessage: `تم تنفيذ الأمر ${action} فعلياً على واجهة التطبيق بنجاح.`,
  };
}

interface LiveToolSchema<TType> {
  type: TType;
  description?: string;
  properties?: Record<string, LiveToolSchema<TType>>;
  required?: string[];
}

interface LiveFunctionDecl<TType> {
  name: string;
  description: string;
  parameters: LiveToolSchema<TType>;
}

export function buildLiveToolDeclarations<TType>(typeEnum: {
  OBJECT: TType;
  STRING: TType;
}): Array<{ functionDeclarations: Array<LiveFunctionDecl<TType>> }> {
  return [
    {
      functionDeclarations: [
        {
          name: 'control_app',
          description:
            'التحكم الكامل في كل إعدادات التطبيق والروبوت (تحريك الوجه العائم في أي مكان بالشاشة يمين/يسار/فوق/تحت/وسط، عمل حركات وتعبيرات مثل الضحك/الغمز/الرقص/القفز/الدوران/هز الرأس، لبس/خلع إكسسوارات الوجه، المظهر داكن/فاتح، أي لون hex لإضاءة الوجه، حجم الوجه، الموضع العمودي، سرعة الحركة، شدة التفاعل، الصوت ومحرّكات STT/TTS، حساسية المقاطعة، مراجعة النص، تفعيل الذاكرة، حفظ معلومة، توليد وتغيير صورة الروبوت، ملء الشاشة، النافذة العائمة، الوجه العائم الشفاف، تسجيل الشاشة، التنقل بين الصفحات).',
          parameters: {
            type: typeEnum.OBJECT,
            properties: {
              action: {
                type: typeEnum.STRING,
                description:
                  'نوع الأمر: navigate | open_profile_settings | open_recharge | open_pip | open_fullscreen | exit_fullscreen | toggle_floating_face | move_floating_face | face_gesture | start_screen_record | stop_screen_record | set_robot_name | set_user_name | set_theme_mode | set_face_theme | set_custom_face_color | set_accessory | set_voice | set_stt_provider | set_tts_provider | set_face_scale | set_face_offset_y | set_animation_speed | set_motion_intensity | set_barge_in_sensitivity | set_review_transcript | set_memory_enabled | set_rule_based_mood | add_memory | generate_robot_avatar | toggle_search',
              },
              target: {
                type: typeEnum.STRING,
                description: 'الهدف للتنقل مثل: face | chat | guard | code | customize',
              },
              value: {
                type: typeEnum.STRING,
                description:
                  'القيمة المطلوبة (مثل موقع move_floating_face: right|left|center|top|bottom|top_right|top_left|bottom_right|bottom_left|right_step|left_step|up_step|down_step|random، أو حركة face_gesture: laugh|wink|nod|shake|dance|bounce|spin|happy|sad|surprised|alert|sleep|calm|thinking، أو hex لون، إكسسوار، مظهر، صوت، رقم).',
              },
            },
            required: ['action'],
          },
        },
        {
          name: 'get_device_info',
          description:
            'قراءة معلومات الجهاز المسجلة حالياً مثل نسبة البطارية، حالة الشحن، الاتصال، الوقت، الشاشة، والرصيد المتبقي.',
          parameters: {
            type: typeEnum.OBJECT,
            properties: {},
          },
        },
      ],
    },
  ];
}
