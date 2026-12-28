"use client";

import { useEffect, useRef, useState } from "react";
import { useLocalParticipant } from "@livekit/components-react";

const FATAL_SPEECH_ERRORS = new Set([
  "network",
  "service-not-allowed",
  "audio-capture",
  "language-not-supported",
  "not-allowed",
]);

function emitSpeechStatus(detail) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("vsr:speech-status", { detail }));
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = typeof reader.result === "string" ? reader.result : "";
      const commaIdx = res.indexOf(",");
      resolve(commaIdx >= 0 ? res.slice(commaIdx + 1) : res);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

/**
 * LiveKitSpeechBridge — Cầu nối nhận diện giọng nói thời gian thực
 * 1. Ưu tiên Web Speech API (0ms độ trễ, không tốn quota Gemini).
 * 2. Tự động chuyển sang chế độ dự phòng MediaRecorder (6s + VAD chống gửi im lặng)
 *    gửi `room:speech-audio-chunk` lên Gemini khi trình duyệt không hỗ trợ hoặc Web Speech lỗi (network/audio-capture).
 */
export function LiveKitSpeechBridge({
  roomCode,
  currentUser,
  currentUserId,
  socket,
  transcriptionOn = false,
  roomHasActiveTranscription = false,
}) {
  const { isMicrophoneEnabled, microphoneTrack } = useLocalParticipant();
  const recognitionRef = useRef(null);
  const restartTimerRef = useRef(null);
  const shouldListenRef = useRef(false);
  const [useFallbackRecorder, setUseFallbackRecorder] = useState(false);

  const shouldListen = Boolean(
    isMicrophoneEnabled && (transcriptionOn || roomHasActiveTranscription)
  );
  shouldListenRef.current = shouldListen;

  // Reset trạng thái fallback khi tắt hẳn chép lời hoặc tắt mic
  useEffect(() => {
    if (!shouldListen) {
      setUseFallbackRecorder(false);
      emitSpeechStatus({ mode: "idle", error: null });
    }
  }, [shouldListen]);

  // 1. Ưu tiên Web Speech API (0ms, 0 quota)
  useEffect(() => {
    if (typeof window === "undefined" || !shouldListen || useFallbackRecorder) return;

    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      setUseFallbackRecorder(true);
      return;
    }

    let cancelled = false;
    let consecutiveErrors = 0;
    let recognition = null;

    const clearRestart = () => {
      if (restartTimerRef.current) {
        clearTimeout(restartTimerRef.current);
        restartTimerRef.current = null;
      }
    };

    try {
      recognition = new SpeechRecognition();
      recognition.lang = "vi-VN";
      recognition.interimResults = true;
      recognition.continuous = true;

      recognition.onstart = () => {
        consecutiveErrors = 0;
        emitSpeechStatus({ mode: "webspeech", error: null });
      };

      recognition.onresult = (event) => {
        consecutiveErrors = 0;
        let currentInterim = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          const text = result[0]?.transcript || "";
          if (result.isFinal) {
            const trimmed = text.trim();
            if (trimmed) {
              const timeStr = new Date().toLocaleTimeString("vi-VN", {
                hour: "2-digit",
                minute: "2-digit",
              });
              const segment = {
                id: `ts_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
                roomCode,
                userId: currentUserId,
                speakerId: currentUserId,
                speakerName: currentUser?.name || "Bạn",
                text: trimmed,
                time: timeStr,
                aiPowered: false,
              };

              window.dispatchEvent(
                new CustomEvent("vsr:local-transcript-segment", {
                  detail: segment,
                })
              );

              if (socket && socket.connected && roomCode) {
                socket.emit("room:transcript-segment", {
                  roomCode,
                  text: trimmed,
                  speakerName: currentUser?.name || "Bạn",
                  userId: currentUserId,
                  id: segment.id,
                });
              }
            }
          } else {
            currentInterim += text;
          }
        }

        const interimTrimmed = currentInterim.trim();
        if (socket && socket.connected && roomCode) {
          socket.emit("room:transcript-interim", {
            roomCode,
            userId: currentUserId,
            speakerName: currentUser?.name || "Bạn",
            text: interimTrimmed,
          });
        }

        window.dispatchEvent(
          new CustomEvent("vsr:local-transcript-interim", {
            detail: {
              text: interimTrimmed,
              speakerName: "Bạn",
              speakerId: currentUserId,
            },
          })
        );
      };

      recognition.onerror = (event) => {
        const errCode = event?.error || "unknown";
        if (errCode === "no-speech" || errCode === "aborted") return;
        console.warn("[LiveKitSpeechBridge] Recognition error:", errCode);
        consecutiveErrors += 1;
        if (FATAL_SPEECH_ERRORS.has(errCode) || consecutiveErrors >= 2) {
          cancelled = true;
          clearRestart();
          try {
            recognition?.stop();
          } catch (_) {}
          recognitionRef.current = null;
          setUseFallbackRecorder(true);
        }
      };

      recognition.onend = () => {
        if (cancelled || !shouldListenRef.current || !recognitionRef.current) return;
        clearRestart();
        restartTimerRef.current = setTimeout(() => {
          if (cancelled || !shouldListenRef.current || !recognitionRef.current) return;
          try {
            recognitionRef.current.start();
          } catch (_) {}
        }, 350);
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch (err) {
      console.warn("[LiveKitSpeechBridge] Khởi động SpeechRecognition thất bại:", err);
      setUseFallbackRecorder(true);
    }

    return () => {
      cancelled = true;
      clearRestart();
      if (recognitionRef.current) {
        try {
          recognitionRef.current.onend = null;
          recognitionRef.current.stop();
        } catch (_) {}
        recognitionRef.current = null;
      }
    };
  }, [shouldListen, useFallbackRecorder, roomCode, currentUser?.name, currentUserId, socket]);

  // 2. Chế độ dự phòng tự động: Clone track mic LiveKit + VAD + MediaRecorder (6s/đoạn) -> Gemini AI
  useEffect(() => {
    if (typeof window === "undefined" || !shouldListen || !useFallbackRecorder) return;
    if (typeof MediaRecorder === "undefined") {
      emitSpeechStatus({
        mode: "error",
        error: "Trình duyệt không hỗ trợ ghi âm nhận diện giọng nói.",
      });
      return;
    }

    let cancelled = false;
    let clonedTrack = null;
    let stream = null;
    let audioCtx = null;
    let vadInterval = null;
    let cycleTimer = null;
    let recorder = null;
    let peakInWindow = 0;

    const startFallback = async () => {
      try {
        const livekitTrack = microphoneTrack?.track?.mediaStreamTrack;
        if (livekitTrack && livekitTrack.readyState === "live") {
          clonedTrack = livekitTrack.clone();
          stream = new MediaStream([clonedTrack]);
        } else {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        }
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        // Voice Activity Detection (VAD) nhẹ để không gửi đoạn im lặng tốn quota Gemini
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          audioCtx = new AudioCtx();
          const source = audioCtx.createMediaStreamSource(stream);
          const analyser = audioCtx.createAnalyser();
          analyser.fftSize = 512;
          source.connect(analyser);
          const data = new Uint8Array(analyser.fftSize);
          vadInterval = setInterval(() => {
            analyser.getByteTimeDomainData(data);
            for (let i = 0; i < data.length; i++) {
              const amp = Math.abs(data[i] - 128) / 128;
              if (amp > peakInWindow) peakInWindow = amp;
            }
          }, 150);
        } else {
          peakInWindow = 1;
        }

        const preferredMime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
          ? "audio/webm;codecs=opus"
          : MediaRecorder.isTypeSupported("audio/webm")
            ? "audio/webm"
            : "";

        emitSpeechStatus({ mode: "gemini-fallback", error: null });

        const runSlice = () => {
          if (cancelled || !shouldListenRef.current || !stream) return;
          const chunks = [];
          peakInWindow = 0;

          try {
            recorder = preferredMime
              ? new MediaRecorder(stream, { mimeType: preferredMime })
              : new MediaRecorder(stream);
          } catch (err) {
            emitSpeechStatus({ mode: "error", error: "Không khởi tạo được bộ ghi âm." });
            return;
          }

          recorder.ondataavailable = (ev) => {
            if (ev.data && ev.data.size > 0) chunks.push(ev.data);
          };

          recorder.onstop = async () => {
            const hadVoice = peakInWindow >= 0.018;
            if (!cancelled && hadVoice && chunks.length > 0 && socket?.connected && roomCode) {
              try {
                const blob = new Blob(chunks, {
                  type: recorder?.mimeType || "audio/webm",
                });
                if (blob.size >= 1500 && blob.size <= 1800000) {
                  const audioBase64 = await blobToBase64(blob);
                  if (!cancelled && audioBase64) {
                    socket.emit("room:speech-audio-chunk", {
                      roomCode,
                      audioBase64,
                      mimeType: blob.type || "audio/webm",
                      id: `gm_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
                    });
                  }
                }
              } catch (err) {
                console.warn("[LiveKitSpeechBridge] Lỗi gửi audio chunk:", err);
              }
            }
            if (!cancelled && shouldListenRef.current) {
              runSlice();
            }
          };

          recorder.start();
          cycleTimer = setTimeout(() => {
            if (recorder && recorder.state === "recording") {
              try {
                recorder.stop();
              } catch (_) {}
            }
          }, 6000);
        };

        runSlice();
      } catch (err) {
        console.warn("[LiveKitSpeechBridge] Fallback recorder lỗi:", err);
        emitSpeechStatus({
          mode: "error",
          error: "Không truy cập được micro để chép lời. Hãy kiểm tra quyền micro của trình duyệt.",
        });
      }
    };

    startFallback();

    return () => {
      cancelled = true;
      if (cycleTimer) clearTimeout(cycleTimer);
      if (vadInterval) clearInterval(vadInterval);
      if (recorder && recorder.state === "recording") {
        try {
          recorder.onstop = null;
          recorder.stop();
        } catch (_) {}
      }
      if (audioCtx) {
        try {
          audioCtx.close();
        } catch (_) {}
      }
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
      if (clonedTrack) {
        try {
          clonedTrack.stop();
        } catch (_) {}
      }
    };
  }, [shouldListen, useFallbackRecorder, microphoneTrack, roomCode, socket]);

  return null;
}

export default LiveKitSpeechBridge;
