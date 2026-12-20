import { useCallback, useEffect, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import type { GroupRoomParticipant, GroupRoomSignal } from '../../types';

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

interface UseGroupVoiceCallParams {
  roomCode: string | null;
  currentUid: string | null;
  participants: GroupRoomParticipant[];
  forceMutedByHost?: boolean;
  forceStopCallAt?: number;
  onHostForceStopCall?: () => void;
  onUpdateMyCallState: (patch: { inCall?: boolean; isMuted?: boolean; isSpeaking?: boolean }) => void;
}

export function useGroupVoiceCall({
  roomCode,
  currentUid,
  participants,
  forceMutedByHost = false,
  forceStopCallAt,
  onHostForceStopCall,
  onUpdateMyCallState,
}: UseGroupVoiceCallParams) {
  const [inCall, setInCall] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [connectedPeers, setConnectedPeers] = useState<string[]>([]);
  const [callError, setCallError] = useState<string | null>(null);

  const localStreamRef = useRef<MediaStream | null>(null);
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const audioElementsRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const audioCtxRef = useRef<AudioContext | null>(null);
  const meterTimerRef = useRef<number | null>(null);
  const lastSpeakingRef = useRef<boolean>(false);
  const speakerMutedRef = useRef<boolean>(false);
  const onUpdateRef = useRef(onUpdateMyCallState);
  const onHostForceStopRef = useRef(onHostForceStopCall);
  const forceMutedRef = useRef(forceMutedByHost);
  const lastForceStopAtRef = useRef<number>(forceStopCallAt || 0);

  useEffect(() => {
    onUpdateRef.current = onUpdateMyCallState;
  }, [onUpdateMyCallState]);

  useEffect(() => {
    onHostForceStopRef.current = onHostForceStopCall;
  }, [onHostForceStopCall]);

  useEffect(() => {
    forceMutedRef.current = forceMutedByHost;
  }, [forceMutedByHost]);

  useEffect(() => {
    speakerMutedRef.current = speakerMuted;
    audioElementsRef.current.forEach((el) => {
      el.muted = speakerMuted;
    });
  }, [speakerMuted]);

  const syncConnectedPeers = useCallback(() => {
    const active: string[] = [];
    peersRef.current.forEach((pc, uid) => {
      if (pc.connectionState === 'connected' || pc.connectionState === 'connecting') {
        active.push(uid);
      }
    });
    setConnectedPeers(active);
  }, []);

  const closePeer = useCallback(
    (peerUid: string) => {
      const pc = peersRef.current.get(peerUid);
      if (pc) {
        try {
          pc.close();
        } catch {
          // ignore
        }
        peersRef.current.delete(peerUid);
      }
      const el = audioElementsRef.current.get(peerUid);
      if (el) {
        try {
          el.pause();
          el.srcObject = null;
          el.remove();
        } catch {
          // ignore
        }
        audioElementsRef.current.delete(peerUid);
      }
      syncConnectedPeers();
    },
    [syncConnectedPeers]
  );

  const sendSignal = useCallback(
    async (toUid: string, kind: 'offer' | 'answer' | 'ice', payloadObj: unknown) => {
      if (!roomCode || !currentUid) return;
      const signalId = `sig_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      const payload = JSON.stringify(payloadObj);
      if (payload.length > 11_800) return;
      try {
        await setDoc(doc(db, 'groupRooms', roomCode, 'signals', signalId), {
          id: signalId,
          fromUid: currentUid,
          toUid,
          kind,
          payload,
          createdAt: serverTimestamp(),
        });
      } catch {
        // non-fatal signaling error
      }
    },
    [roomCode, currentUid]
  );

  const getOrCreatePeer = useCallback(
    (peerUid: string): RTCPeerConnection => {
      const existing = peersRef.current.get(peerUid);
      if (existing) return existing;

      const pc = new RTCPeerConnection(RTC_CONFIG);
      peersRef.current.set(peerUid, pc);

      const stream = localStreamRef.current;
      if (stream) {
        stream.getTracks().forEach((track) => pc.addTrack(track, stream));
      }

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          void sendSignal(peerUid, 'ice', event.candidate.toJSON());
        }
      };

      pc.ontrack = (event) => {
        const remoteStream = event.streams[0];
        if (!remoteStream) return;
        let audio = audioElementsRef.current.get(peerUid);
        if (!audio) {
          audio = document.createElement('audio');
          audio.autoplay = true;
          audio.setAttribute('playsinline', 'true');
          audio.muted = speakerMutedRef.current;
          audio.style.display = 'none';
          document.body.appendChild(audio);
          audioElementsRef.current.set(peerUid, audio);
        }
        audio.srcObject = remoteStream;
        void audio.play().catch(() => {
          // autoplay may require a user gesture
        });
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          closePeer(peerUid);
        } else {
          syncConnectedPeers();
        }
      };

      syncConnectedPeers();
      return pc;
    },
    [closePeer, sendSignal, syncConnectedPeers]
  );

  const teardownLocalCall = useCallback(() => {
    if (meterTimerRef.current !== null) {
      window.clearInterval(meterTimerRef.current);
      meterTimerRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    peersRef.current.forEach((pc) => {
      try {
        pc.close();
      } catch {
        // ignore
      }
    });
    peersRef.current.clear();
    audioElementsRef.current.forEach((el) => {
      try {
        el.pause();
        el.srcObject = null;
        el.remove();
      } catch {
        // ignore
      }
    });
    audioElementsRef.current.clear();
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    lastSpeakingRef.current = false;
    setConnectedPeers([]);
    setIsSpeaking(false);
    setIsMuted(false);
    setInCall(false);
  }, []);

  const leaveCall = useCallback(() => {
    teardownLocalCall();
    onUpdateRef.current({ inCall: false, isMuted: false, isSpeaking: false });
  }, [teardownLocalCall]);

  const joinCall = useCallback(async () => {
    if (!roomCode || !currentUid || inCall) return;
    setCallError(null);

    if (typeof RTCPeerConnection === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCallError('المتصفح الحالي لا يدعم المكالمات الصوتية WebRTC أو يحتاج اتصال HTTPS.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      localStreamRef.current = stream;
      const startMuted = forceMutedRef.current;
      stream.getAudioTracks().forEach((track) => {
        track.enabled = !startMuted;
      });
      setInCall(true);
      setIsMuted(startMuted);
      onUpdateRef.current({ inCall: true, isMuted: startMuted, isSpeaking: false });

      // Simple RMS speaking meter (throttled to reduce Firestore writes)
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          audioCtxRef.current = ctx;
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          src.connect(analyser);
          const data = new Uint8Array(analyser.frequencyBinCount);
          meterTimerRef.current = window.setInterval(() => {
            const track = localStreamRef.current?.getAudioTracks()[0];
            const mutedNow = !track || !track.enabled;
            if (mutedNow) {
              if (lastSpeakingRef.current) {
                lastSpeakingRef.current = false;
                setIsSpeaking(false);
                onUpdateRef.current({ isSpeaking: false });
              }
              return;
            }
            analyser.getByteFrequencyData(data);
            let sum = 0;
            for (let i = 0; i < data.length; i++) sum += data[i];
            const avg = sum / data.length;
            const speakingNow = avg > 18;
            if (speakingNow !== lastSpeakingRef.current) {
              lastSpeakingRef.current = speakingNow;
              setIsSpeaking(speakingNow);
              onUpdateRef.current({ isSpeaking: speakingNow });
            }
          }, 350);
        }
      } catch {
        // non-fatal speaking indicator
      }
    } catch {
      setCallError('اسمح بالوصول للميكروفون من المتصفح عشان تدخل المكالمة الصوتية الجماعية.');
      teardownLocalCall();
    }
  }, [currentUid, inCall, roomCode, teardownLocalCall]);

  const toggleMute = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    if (forceMutedRef.current) {
      setCallError('المضيف قام بكتم الميكروفون الخاص بك حالياً — ارفع يدك لطلب الكلام.');
      return;
    }
    const nextMuted = !isMuted;
    stream.getAudioTracks().forEach((track) => {
      track.enabled = !nextMuted;
    });
    setIsMuted(nextMuted);
    if (nextMuted) {
      setIsSpeaking(false);
      lastSpeakingRef.current = false;
    }
    onUpdateRef.current({ isMuted: nextMuted, isSpeaking: nextMuted ? false : lastSpeakingRef.current });
  }, [isMuted]);

  // Enforce host mute / mute-all dynamically on active mic track
  useEffect(() => {
    if (!inCall) return;
    const stream = localStreamRef.current;
    if (!stream) return;
    if (forceMutedByHost) {
      stream.getAudioTracks().forEach((track) => {
        track.enabled = false;
      });
      if (!isMuted) {
        setIsMuted(true);
        setIsSpeaking(false);
        lastSpeakingRef.current = false;
        onUpdateRef.current({ isMuted: true, isSpeaking: false });
      }
    }
  }, [forceMutedByHost, inCall, isMuted]);

  // Disconnect immediately if host ends the voice call for everyone
  useEffect(() => {
    if (!forceStopCallAt) return;
    if (lastForceStopAtRef.current === 0) {
      lastForceStopAtRef.current = forceStopCallAt;
      return;
    }
    if (forceStopCallAt > lastForceStopAtRef.current) {
      lastForceStopAtRef.current = forceStopCallAt;
      if (inCall) {
        leaveCall();
        setCallError('أنهى صاحب الغرفة المكالمة الصوتية للجميع.');
        onHostForceStopRef.current?.();
      }
    }
  }, [forceStopCallAt, inCall, leaveCall]);

  // Reset stop marker when switching rooms
  useEffect(() => {
    lastForceStopAtRef.current = 0;
  }, [roomCode]);

  const toggleSpeakerMute = useCallback(() => {
    setSpeakerMuted((v) => !v);
  }, []);

  // Initiate offers deterministically (smaller UID initiates to prevent WebRTC glare)
  useEffect(() => {
    if (!inCall || !roomCode || !currentUid) return;
    const activeCallUids = new Set(
      participants.filter((p) => p.inCall && p.uid !== currentUid).map((p) => p.uid)
    );

    // Close peers who left the call
    Array.from(peersRef.current.keys()).forEach((peerUid) => {
      if (!activeCallUids.has(peerUid)) {
        closePeer(peerUid);
      }
    });

    activeCallUids.forEach((peerUid) => {
      if (peersRef.current.has(peerUid)) return;
      if (currentUid < peerUid) {
        const pc = getOrCreatePeer(peerUid);
        void (async () => {
          try {
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            await sendSignal(peerUid, 'offer', offer);
          } catch {
            // ignore failed offer
          }
        })();
      }
    });
  }, [closePeer, currentUid, getOrCreatePeer, inCall, participants, roomCode, sendSignal]);

  // Listen for incoming WebRTC SDP / ICE signals directed to currentUid
  useEffect(() => {
    if (!inCall || !roomCode || !currentUid) return;
    const q = query(
      collection(db, 'groupRooms', roomCode, 'signals'),
      where('toUid', '==', currentUid)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        snap.docChanges().forEach((change) => {
          if (change.type !== 'added') return;
          const sig = change.doc.data() as GroupRoomSignal;
          const docRef = change.doc.ref;
          if (!sig || !sig.fromUid || sig.fromUid === currentUid) {
            void deleteDoc(docRef).catch(() => {});
            return;
          }
          void (async () => {
            try {
              const parsed = JSON.parse(sig.payload) as Record<string, unknown>;
              const pc = getOrCreatePeer(sig.fromUid);
              if (sig.kind === 'offer') {
                await pc.setRemoteDescription(new RTCSessionDescription(parsed as unknown as RTCSessionDescriptionInit));
                const answer = await pc.createAnswer();
                await pc.setLocalDescription(answer);
                await sendSignal(sig.fromUid, 'answer', answer);
              } else if (sig.kind === 'answer') {
                if (pc.signalingState === 'have-local-offer') {
                  await pc.setRemoteDescription(new RTCSessionDescription(parsed as unknown as RTCSessionDescriptionInit));
                }
              } else if (sig.kind === 'ice') {
                if (pc.remoteDescription) {
                  await pc.addIceCandidate(new RTCIceCandidate(parsed as unknown as RTCIceCandidateInit));
                }
              }
            } catch {
              // ignore stale signal
            } finally {
              void deleteDoc(docRef).catch(() => {});
            }
          })();
        });
      },
      () => {
        // ignore transient listener error
      }
    );
    return () => unsub();
  }, [currentUid, getOrCreatePeer, inCall, roomCode, sendSignal]);

  // Cleanup when leaving room or unmounting
  useEffect(() => {
    return () => {
      teardownLocalCall();
    };
  }, [roomCode, teardownLocalCall]);

  return {
    inCall,
    isMuted,
    isHostMuted: forceMutedByHost,
    isSpeaking,
    speakerMuted,
    connectedPeers,
    callError,
    setCallError,
    joinCall,
    leaveCall,
    toggleMute,
    toggleSpeakerMute,
  };
}
