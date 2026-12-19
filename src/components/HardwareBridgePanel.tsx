import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUp, ArrowDown, ArrowLeft, ArrowRight, Square, Bluetooth, Wifi, Zap, Radar, BatteryCharging, Battery, Code2, Unplug } from 'lucide-react';
import { HardwareTelemetry } from '../types';
import { ESP32_SAADOUN_SKETCH } from '../lib/esp32Sketch';

interface HardwareBridgePanelProps { onOpenSketchInEditor: (code: string) => void; }
type ConnectionMode = 'http' | 'ws' | 'ble';
interface BluetoothDeviceLike {
  name?: string;
  gatt?: {
    connect: () => Promise<{ getPrimaryService: (s: string) => Promise<{ getCharacteristic: (c: string) => Promise<{ writeValueWithoutResponse?: (d: BufferSource) => Promise<void>; writeValue: (d: BufferSource) => Promise<void>; }> }> }>;
    disconnect: () => void;
  };
}

export const HardwareBridgePanel: React.FC<HardwareBridgePanelProps> = ({ onOpenSketchInEditor }) => {
  const [mode, setMode] = useState<ConnectionMode>('http');
  const [endpoint, setEndpoint] = useState('http://192.168.1.50');
  const [wsEndpoint, setWsEndpoint] = useState('ws://192.168.1.50:81');
  const [connected, setConnected] = useState(false);
  const [statusMsg, setStatusMsg] = useState('غير متصل بمتحكم ESP32');
  const [speedPwm, setSpeedPwm] = useState(180);
  const [telemetry, setTelemetry] = useState<HardwareTelemetry>({
    distanceCm: null, batteryPercent: null, batteryVoltage: null,
    isDocked: false, isCharging: false, lastDirection: 'STOP', speedPwm: 180, updatedAt: null,
  });

  const wsRef = useRef<WebSocket | null>(null);
  const bleDeviceRef = useRef<BluetoothDeviceLike | null>(null);
  const bleCharRef = useRef<{ writeValueWithoutResponse?: (d: BufferSource) => Promise<void>; writeValue: (d: BufferSource) => Promise<void> } | null>(null);

  const disconnect = useCallback(() => {
    if (wsRef.current) { wsRef.current.close(); wsRef.current = null; }
    if (bleDeviceRef.current?.gatt) bleDeviceRef.current.gatt.disconnect();
    bleDeviceRef.current = null; bleCharRef.current = null;
    setConnected(false); setStatusMsg('تم قطع الاتصال بمتحكم ESP32');
  }, []);

  const connect = useCallback(async () => {
    disconnect(); setStatusMsg('جاري محاولة الاتصال...');
    if (mode === 'http') {
      try {
        const res = await fetch(`${endpoint.replace(/\/$/, '')}/telemetry`);
        if (!res.ok) throw new Error();
        const data = await res.json();
        setTelemetry({
          distanceCm: typeof data.distanceCm === 'number' ? data.distanceCm : null,
          batteryPercent: typeof data.batteryPercent === 'number' ? data.batteryPercent : null,
          batteryVoltage: typeof data.batteryVoltage === 'number' ? data.batteryVoltage : null,
          isDocked: Boolean(data.isDocked), isCharging: Boolean(data.isCharging),
          lastDirection: String(data.direction || 'STOP'), speedPwm: typeof data.speedPwm === 'number' ? data.speedPwm : speedPwm, updatedAt: Date.now(),
        });
        setConnected(true); setStatusMsg('متصل عبر HTTP API مع ESP32');
      } catch { setConnected(false); setStatusMsg('تعذر الوصول لعنوان ESP32. تأكد إن الهاتف على نفس شبكة Wi-Fi.'); }
      return;
    }
    if (mode === 'ws') {
      try {
        const ws = new WebSocket(wsEndpoint); wsRef.current = ws;
        ws.onopen = () => { setConnected(true); setStatusMsg('متصل عبر WebSocket مع ESP32'); };
        ws.onmessage = (e) => {
          try {
            const data = JSON.parse(e.data);
            setTelemetry((prev) => ({
              ...prev,
              distanceCm: typeof data.distanceCm === 'number' ? data.distanceCm : prev.distanceCm,
              batteryPercent: typeof data.batteryPercent === 'number' ? data.batteryPercent : prev.batteryPercent,
              batteryVoltage: typeof data.batteryVoltage === 'number' ? data.batteryVoltage : prev.batteryVoltage,
              isDocked: typeof data.isDocked === 'boolean' ? data.isDocked : prev.isDocked,
              isCharging: typeof data.isCharging === 'boolean' ? data.isCharging : prev.isCharging,
              lastDirection: String(data.direction || prev.lastDirection), updatedAt: Date.now(),
            }));
          } catch { /* ignore */ }
        };
        ws.onerror = () => { setConnected(false); setStatusMsg('فشل اتصال WebSocket بالمتحكم.'); };
        ws.onclose = () => setConnected(false);
      } catch { setStatusMsg('عنوان WebSocket غير صالح.'); }
      return;
    }
    const nav = navigator as Navigator & { bluetooth?: { requestDevice: (opts: { acceptAllDevices?: boolean; optionalServices?: string[] }) => Promise<BluetoothDeviceLike> } };
    if (!nav.bluetooth) { setStatusMsg('متصفحك الحالي لا يدعم Web Bluetooth. جرب Chrome على Android أو سطح المكتب.'); return; }
    try {
      const device = await nav.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: ['0000ffe0-0000-1000-8000-00805f9b34fb'] });
      bleDeviceRef.current = device;
      const server = await device.gatt!.connect();
      const service = await server.getPrimaryService('0000ffe0-0000-1000-8000-00805f9b34fb');
      bleCharRef.current = await service.getCharacteristic('0000ffe1-0000-1000-8000-00805f9b34fb');
      setConnected(true); setStatusMsg(`متصل بلوتوث مع ${device.name || 'ESP32'}`);
    } catch { setConnected(false); setStatusMsg('تم إلغاء اتصال البلوتوث أو تعذر العثور على خدمة BLE.'); }
  }, [disconnect, endpoint, mode, speedPwm, wsEndpoint]);

  const sendCommand = useCallback(async (cmd: 'FORWARD' | 'BACKWARD' | 'RIGHT' | 'LEFT' | 'STOP' | 'DOCK') => {
    setTelemetry((prev) => ({ ...prev, lastDirection: cmd, speedPwm, updatedAt: Date.now() }));
    if (!connected) { setStatusMsg(`تم تجهيز الأمر (${cmd}) — قم بالاتصال بالمتحكم لإرساله فعلياً`); return; }
    if (mode === 'http') {
      try {
        const res = await fetch(`${endpoint.replace(/\/$/, '')}/move?cmd=${cmd}&speed=${speedPwm}`);
        if (res.ok) { const d = await res.json(); setTelemetry({ distanceCm: typeof d.distanceCm === 'number' ? d.distanceCm : null, batteryPercent: typeof d.batteryPercent === 'number' ? d.batteryPercent : null, batteryVoltage: typeof d.batteryVoltage === 'number' ? d.batteryVoltage : null, isDocked: Boolean(d.isDocked), isCharging: Boolean(d.isCharging), lastDirection: String(d.direction || cmd), speedPwm, updatedAt: Date.now() }); setStatusMsg(`تم إرسال الأمر: ${cmd}`); }
      } catch { setStatusMsg('فشل إرسال الأمر عبر HTTP لمتحكم ESP32.'); }
    } else if (mode === 'ws' && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ cmd, speed: speedPwm })); setStatusMsg(`تم إرسال الأمر: ${cmd}`);
    } else if (mode === 'ble' && bleCharRef.current) {
      try {
        const payload = new TextEncoder().encode(`${cmd}:${speedPwm}\n`);
        if (bleCharRef.current.writeValueWithoutResponse) await bleCharRef.current.writeValueWithoutResponse(payload);
        else await bleCharRef.current.writeValue(payload);
        setStatusMsg(`تم إرسال الأمر عبر BLE: ${cmd}`);
      } catch { setStatusMsg('تعذر إرسال الأمر عبر البلوتوث.'); }
    }
  }, [connected, endpoint, mode, speedPwm]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) return;
      if (e.key === 'ArrowUp') void sendCommand('FORWARD');
      else if (e.key === 'ArrowDown') void sendCommand('BACKWARD');
      else if (e.key === 'ArrowRight') void sendCommand('RIGHT');
      else if (e.key === 'ArrowLeft') void sendCommand('LEFT');
      else if (e.key === ' ') { e.preventDefault(); void sendCommand('STOP'); }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sendCommand]);

  useEffect(() => () => disconnect(), [disconnect]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[1.15fr_0.95fr] gap-4">
      <div className="glass-panel rounded-3xl p-5 flex flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-100">جسر الهاردوير — ESP32</h2>
            <p className="text-xs text-slate-400 mt-0.5">L298N / TB6612FNG · HC-SR04 · A3144 Hall Effect</p>
          </div>
          <button type="button" onClick={() => onOpenSketchInEditor(ESP32_SAADOUN_SKETCH)} className="glass-button flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-sky-200 min-h-[40px]">
            <Code2 className="w-4 h-4" /><span>كود ESP32</span>
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-white/[0.04] border border-white/[0.08]">
          {[{ id: 'http', label: 'HTTP API', icon: Wifi }, { id: 'ws', label: 'WebSocket', icon: Wifi }, { id: 'ble', label: 'Bluetooth', icon: Bluetooth }].map((item) => {
            const Icon = item.icon;
            return (
              <button key={item.id} type="button" onClick={() => setMode(item.id as ConnectionMode)} className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition-colors min-h-[40px] ${mode === item.id ? 'bg-sky-400/20 text-sky-200 border border-sky-400/30' : 'text-slate-400 hover:text-slate-200'}`}>
                <Icon className="w-3.5 h-3.5" /><span>{item.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          {mode === 'http' && <input type="text" value={endpoint} onChange={(e) => setEndpoint(e.target.value)} dir="ltr" className="flex-1 bg-white/[0.05] border border-white/[0.1] rounded-2xl px-4 py-2.5 text-sm font-mono text-slate-100 focus:outline-none focus:border-sky-400/50 min-h-[44px]" />}
          {mode === 'ws' && <input type="text" value={wsEndpoint} onChange={(e) => setWsEndpoint(e.target.value)} dir="ltr" className="flex-1 bg-white/[0.05] border border-white/[0.1] rounded-2xl px-4 py-2.5 text-sm font-mono text-slate-100 focus:outline-none focus:border-sky-400/50 min-h-[44px]" />}
          {mode === 'ble' && <div className="flex-1 flex items-center text-xs text-slate-300 px-3 py-2 rounded-2xl bg-white/[0.04] border border-white/[0.08]">الاتصال المباشر عبر Web Bluetooth (0xFFE0 / 0xFFE1)</div>}
          {connected ? (
            <button type="button" onClick={disconnect} className="glass-button flex items-center justify-center gap-2 rounded-2xl px-5 py-2.5 text-xs font-bold text-red-300 border-red-400/30 min-h-[44px] shrink-0"><Unplug className="w-4 h-4" /><span>قطع الاتصال</span></button>
          ) : (
            <button type="button" onClick={() => void connect()} className="flex items-center justify-center gap-2 rounded-2xl bg-sky-400 text-slate-950 font-bold px-5 py-2.5 text-xs hover:bg-sky-300 transition-colors min-h-[44px] shrink-0"><span>اتصال</span></button>
          )}
        </div>

        <p className="text-xs text-slate-400">{statusMsg}</p>

        <div className="flex flex-col items-center gap-2.5 py-2">
          <button type="button" onClick={() => void sendCommand('FORWARD')} className="glass-button w-20 h-16 rounded-2xl flex flex-col items-center justify-center gap-1 text-slate-100 hover:text-sky-200"><ArrowUp className="w-5 h-5" /><span className="text-[11px] font-semibold">أمام</span></button>
          <div className="flex items-center gap-2.5" dir="ltr">
            <button type="button" onClick={() => void sendCommand('LEFT')} className="glass-button w-20 h-16 rounded-2xl flex flex-col items-center justify-center gap-1 text-slate-100 hover:text-sky-200"><ArrowLeft className="w-5 h-5" /><span className="text-[11px] font-semibold">يسار</span></button>
            <button type="button" onClick={() => void sendCommand('STOP')} className="w-20 h-16 rounded-2xl bg-red-500/20 border border-red-400/35 text-red-200 hover:bg-red-500/30 transition-colors flex flex-col items-center justify-center gap-1"><Square className="w-5 h-5" /><span className="text-[11px] font-bold">توقف</span></button>
            <button type="button" onClick={() => void sendCommand('RIGHT')} className="glass-button w-20 h-16 rounded-2xl flex flex-col items-center justify-center gap-1 text-slate-100 hover:text-sky-200"><ArrowRight className="w-5 h-5" /><span className="text-[11px] font-semibold">يمين</span></button>
          </div>
          <button type="button" onClick={() => void sendCommand('BACKWARD')} className="glass-button w-20 h-16 rounded-2xl flex flex-col items-center justify-center gap-1 text-slate-100 hover:text-sky-200"><ArrowDown className="w-5 h-5" /><span className="text-[11px] font-semibold">خلف</span></button>
        </div>

        <div className="flex flex-col gap-3 pt-2 border-t border-white/[0.08]">
          <div className="flex items-center justify-between gap-4">
            <label htmlFor="pwm-speed" className="text-xs text-slate-300 shrink-0">سرعة المواتير (PWM)</label>
            <input id="pwm-speed" type="range" min={60} max={255} value={speedPwm} onChange={(e) => setSpeedPwm(Number(e.target.value))} className="flex-1 accent-sky-400" />
            <span className="text-xs font-mono text-sky-200 tabular-nums w-10 text-left">{speedPwm}</span>
          </div>
          <button type="button" onClick={() => void sendCommand('DOCK')} className="glass-button w-full rounded-2xl py-3 text-xs font-bold text-emerald-200 border-emerald-400/30 hover:bg-emerald-500/15 flex items-center justify-center gap-2 min-h-[44px]">
            <Zap className="w-4 h-4" /><span>الرجوع لقاعدة الشحن الذكية (A3144)</span>
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-4">
        <div className="glass-panel rounded-3xl p-5 space-y-5">
          <h3 className="text-sm font-bold text-slate-100">قراءات الحساسات والبطارية</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="glass-surface rounded-2xl p-4">
              <div className="flex items-center justify-between text-xs text-slate-400 mb-2"><span>مسافة العوائق</span><Radar className="w-4 h-4 text-sky-300" /></div>
              <div className="text-2xl font-bold text-slate-100 tabular-nums">{telemetry.distanceCm !== null ? `${telemetry.distanceCm.toFixed(1)} سم` : '—'}</div>
              <div className="text-[11px] text-slate-400 mt-1">حساس HC-SR04</div>
            </div>
            <div className="glass-surface rounded-2xl p-4">
              <div className="flex items-center justify-between text-xs text-slate-400 mb-2"><span>حالة البطارية</span>{telemetry.isCharging ? <BatteryCharging className="w-4 h-4 text-emerald-300" /> : <Battery className="w-4 h-4 text-sky-300" />}</div>
              <div className="text-2xl font-bold text-slate-100 tabular-nums">{telemetry.batteryPercent !== null ? `${telemetry.batteryPercent}%` : '—'}</div>
              <div className="text-[11px] text-slate-400 mt-1 tabular-nums">{telemetry.batteryVoltage !== null ? `${telemetry.batteryVoltage.toFixed(2)}V` : 'بانتظار القراءة'}</div>
            </div>
          </div>
          <div className="glass-surface rounded-2xl p-4 flex items-center justify-between">
            <div>
              <div className="text-xs text-slate-400">حساس قاعدة الشحن (A3144 Hall Effect)</div>
              <div className={`text-sm font-bold mt-1 ${telemetry.isDocked ? 'text-emerald-300' : 'text-slate-200'}`}>{telemetry.isDocked ? 'متصل بقاعدة الشحن ويتم الشحن' : 'غير متصل بالقاعدة'}</div>
            </div>
            <div className="text-xs font-mono text-sky-200">{telemetry.lastDirection}</div>
          </div>
        </div>
        <div className="glass-panel rounded-3xl p-5">
          <h3 className="text-sm font-bold text-slate-100 mb-3">دليل التوصيل السريع (ESP32)</h3>
          <div className="space-y-2 text-xs text-slate-300 font-mono" dir="ltr">
            <div className="flex justify-between py-1.5 border-b border-white/[0.06]"><span>L298N / TB6612 Right</span><span className="text-sky-300">ENA:25 · IN1:26 · IN2:27</span></div>
            <div className="flex justify-between py-1.5 border-b border-white/[0.06]"><span>L298N / TB6612 Left</span><span className="text-sky-300">ENB:14 · IN3:12 · IN4:13</span></div>
            <div className="flex justify-between py-1.5 border-b border-white/[0.06]"><span>HC-SR04 Ultrasonic</span><span className="text-sky-300">TRIG:32 · ECHO:33</span></div>
            <div className="flex justify-between py-1.5 border-b border-white/[0.06]"><span>A3144 Hall Sensor</span><span className="text-sky-300">OUT:34 (Active LOW)</span></div>
            <div className="flex justify-between py-1.5"><span>Battery ADC Divider</span><span className="text-sky-300">GPIO:35</span></div>
          </div>
        </div>
      </div>
    </div>
  );
};
