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
  'generate_or_edit_image',
  'send_chat_message',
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

  const maxValueLen = action === 'generate_or_edit_image' || action === 'send_chat_message' || action === 'set_user_prompt' ? 600 : 200;
  let value: string | number | boolean | undefined;
  if (typeof args.value === 'string') {
    if (args.value === 'true') value = true;
    else if (args.value === 'false') value = false;
    else value = args.value.slice(0, maxValueLen);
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
            'التحكم الكامل في كل إعدادات التطبيق والروبوت (تحريك الوجه العائم، عمل حركات وتعبيرات، لبس/خلع إكسسوارات الوجه، المظهر داكن/فاتح، أي لون hex لإضاءة الوجه، حجم الوجه، الموضع العمودي، سرعة الحركة، شدة التفاعل، الصوت ومحرّكات STT/TTS، حساسية المقاطعة، مراجعة النص، تفعيل الذاكرة، حفظ معلومة، توليد وتغيير صورة الروبوت، ملء الشاشة، النافذة العائمة، تسجيل الشاشة، التنقل بين الصفحات).',
          parameters: {
            type: typeEnum.OBJECT,
            properties: {
              action: {
                type: typeEnum.STRING,
                description:
                  'نوع الأمر: navigate | open_profile_settings | open_recharge | open_pip | open_fullscreen | exit_fullscreen | toggle_floating_face | move_floating_face | face_gesture | start_screen_record | stop_screen_record | set_robot_name | set_user_name | set_theme_mode | set_face_theme | set_custom_face_color | set_accessory | set_voice | set_stt_provider | set_tts_provider | set_face_scale | set_face_offset_y | set_animation_speed | set_motion_intensity | set_barge_in_sensitivity | set_review_transcript | set_memory_enabled | set_rule_based_mood | add_memory | generate_robot_avatar | generate_or_edit_image | send_chat_message | toggle_search',
              },
              target: {
                type: typeEnum.STRING,
                description: 'الهدف للتنقل مثل: face | chat | guard | code | customize، أو نسبة الصورة مثل 1:1 | 16:9 | 9:16',
              },
              value: {
                type: typeEnum.STRING,
                description:
                  'القيمة المطلوبة (مثل موقع move_floating_face، أو حركة face_gesture، أو وصف الصورة المطلوب رسمها/تعديلها، أو نص الرسالة المطلوب إرسالها في الدردشة، أو hex لون، إكسسوار، مظهر، صوت، رقم).',
              },
            },
            required: ['action'],
          },
        },
        {
          name: 'generate_or_edit_image',
          description:
            'توليد صورة جديدة أو تعديل آخر صورة مرفوعة داخل الدردشة مباشرة عندما يطلب المستخدم صوتياً رسم أو تصميم أو تعديل صورة. يفتح تبويب الدردشة ويشغل مولد الصور الحقيقي فوراً.',
          parameters: {
            type: typeEnum.OBJECT,
            properties: {
              prompt: {
                type: typeEnum.STRING,
                description: 'وصف تفصيلي واضح للصورة المطلوب توليدها أو التعديل المطلوب على الصورة الحالية.',
              },
              aspectRatio: {
                type: typeEnum.STRING,
                description: 'نسبة الأبعاد الاختيارية: 1:1 أو 16:9 أو 9:16 أو 4:3 أو 3:4.',
              },
            },
            required: ['prompt'],
          },
        },
        {
          name: 'send_chat_message',
          description:
            'إرسال رسالة أو رد من المساعد الصوتي إلى نافذة الدردشة النصية مباشرة (لعرض نص طويل أو كود برمجي أو إجابة مكتوبة يقرأها المستخدم).',
          parameters: {
            type: typeEnum.OBJECT,
            properties: {
              message: {
                type: typeEnum.STRING,
                description: 'نص الرسالة أو السؤال المراد إرساله أو كتابته في الدردشة النصية.',
              },
              mode: {
                type: typeEnum.STRING,
                description: 'اختر post لعرض ردك المكتوب مباشرة في الدردشة، أو ask لإرسال سؤال لمحرك الدردشة والبحث.',
              },
            },
            required: ['message'],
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
