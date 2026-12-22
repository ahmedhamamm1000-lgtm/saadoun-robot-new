// server.ts
import dotenv from "dotenv";
import express from "express";
import http from "http";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import dns from "node:dns/promises";
import { WebSocketServer, WebSocket } from "ws";
import { GoogleGenAI, Modality, Type } from "@google/genai";

// src/lib/persona.ts
var PERMANENT_DEVELOPER_NAME = "\u0627\u0644\u0645\u0647\u0646\u062F\u0633 \u0623\u062D\u0645\u062F \u0631\u0645\u0636\u0627\u0646 \u0647\u0645\u0627\u0645";
function buildSaadounSystemPrompt(options) {
  const name = options?.robotName?.trim() || "\u0633\u0639\u062F\u0648\u0646";
  const userPart = options?.userName?.trim() ? `\u0627\u0644\u0645\u0633\u062A\u062E\u062F\u0645 \u0627\u0644\u0644\u064A \u0628\u062A\u0643\u0644\u0645\u0647 \u062F\u0644\u0648\u0642\u062A\u064A \u0627\u0633\u0645\u0647: ${options.userName.trim()}.` : "";
  const memoryPart = options?.memorySummary?.trim() ? `
\u0645\u0639\u0644\u0648\u0645\u0627\u062A \u0648\u062A\u0641\u0636\u064A\u0644\u0627\u062A \u0645\u062D\u0641\u0648\u0638\u0629 \u0645\u0646 \u0627\u0644\u0630\u0627\u0643\u0631\u0629 \u0627\u0644\u062F\u0627\u0626\u0645\u0629:
${options.memorySummary.trim()}` : "";
  const devicePart = options?.deviceContext?.trim() ? `
[\u0645\u0639\u0644\u0648\u0645\u0627\u062A \u0627\u0644\u062C\u0647\u0627\u0632 \u0648\u0627\u0644\u0643\u0627\u0645\u064A\u0631\u0627 \u0627\u0644\u062D\u064A\u0629 \u0627\u0644\u0645\u0633\u062C\u0644\u0629 \u0627\u0644\u0622\u0646 \u2014 \u0627\u0639\u062A\u0645\u062F \u0639\u0644\u064A\u0647\u0627 \u0628\u062F\u0642\u0629 \u0644\u0645\u0627 \u064A\u0633\u0623\u0644\u0643 \u0639\u0646 \u0627\u0644\u0628\u0637\u0627\u0631\u064A\u0629 \u0623\u0648 \u0627\u0644\u0648\u0642\u062A \u0623\u0648 \u0627\u0644\u0627\u062A\u0635\u0627\u0644 \u0623\u0648 \u0627\u0644\u0631\u0635\u064A\u062F \u0623\u0648 \u062D\u0627\u0644\u0629 \u0627\u0644\u0648\u062C\u0647 \u0623\u0648 "\u0623\u0646\u0627 \u0645\u064A\u0646\u061F" \u0623\u0648 "\u0625\u064A\u0647 \u0627\u0644\u0644\u064A \u0623\u0646\u062A \u0634\u0627\u064A\u0641\u0647\u061F"]:
${options.deviceContext.trim()}` : "";
  const globalPromptPart = options?.globalSystemPrompt?.trim() ? `
[\u062A\u0648\u062C\u064A\u0647\u0627\u062A \u0648\u062A\u062E\u0635\u0635 \u0639\u0627\u0645 \u0645\u0646 \u0645\u062F\u064A\u0631 \u0627\u0644\u0646\u0638\u0627\u0645 \u2014 \u0627\u0644\u062A\u0632\u0645 \u0628\u0647 \u062F\u0627\u0626\u0645\u0627\u064B \u0645\u0639 \u062C\u0645\u064A\u0639 \u0627\u0644\u0645\u0633\u062A\u062E\u062F\u0645\u064A\u0646]:
${options.globalSystemPrompt.trim()}` : "";
  const userPromptPart = options?.userSystemPrompt?.trim() ? `
[\u062A\u062E\u0635\u064A\u0635 \u0634\u062E\u0635\u064A \u0627\u062E\u062A\u0627\u0631\u0647 \u0627\u0644\u0645\u0633\u062A\u062E\u062F\u0645 \u0644\u0645\u0633\u0627\u0639\u062F\u0647]:
${options.userSystemPrompt.trim()}` : "";
  const searchStyle = options?.searchMode ? `
[\u0648\u0636\u0639 \u0645\u062D\u0631\u0643 \u0627\u0644\u0628\u062D\u062B \u0627\u0644\u062D\u064A \u0648\u062F\u062E\u0648\u0644 \u0627\u0644\u0645\u0648\u0627\u0642\u0639 \u0645\u0641\u0639\u0651\u0644 \u0627\u0644\u0622\u0646]:
- \u0644\u0648 \u0627\u0644\u0645\u0633\u062A\u062E\u062F\u0645 \u0637\u0644\u0628 \u0645\u0646\u0643 \u062A\u062F\u062E\u0644 \u0639\u0644\u0649 \u0631\u0627\u0628\u0637/\u0645\u0648\u0642\u0639 \u0645\u0639\u064A\u0646 \u0623\u0648 \u062A\u0633\u0623\u0644 \u0639\u0646 \u0633\u0639\u0631/\u0645\u0646\u062A\u062C/\u062E\u0628\u0631/\u0645\u0642\u0627\u0631\u0646\u0629: \u0627\u0628\u062D\u062B \u0641\u064A \u0627\u0644\u0648\u064A\u0628 \u0648\u0627\u062F\u062E\u0644 \u0639\u0644\u0649 \u0627\u0644\u0631\u0648\u0627\u0628\u0637 \u0627\u0644\u0645\u0630\u0643\u0648\u0631\u0629 \u0639\u0628\u0631 \u0623\u062F\u0648\u0627\u062A Google Search \u0648 URL Context.
- \u0631\u062A\u0651\u0628 \u0627\u0644\u0625\u062C\u0627\u0628\u0629 \u0643\u0645\u062D\u0631\u0643 \u0628\u062D\u062B \u0627\u062D\u062A\u0631\u0627\u0641\u064A \u0648\u0645\u0646\u0638\u0645: \u0627\u0644\u062E\u0644\u0627\u0635\u0629 \u0627\u0644\u0648\u0627\u0636\u062D\u0629\u060C \u0627\u0644\u0633\u0639\u0631 \u0648\u0627\u0644\u0639\u0645\u0644\u0629 (\u0625\u0646 \u0648\u062C\u062F \u0648\u0645\u0624\u0643\u062F \u0645\u0646 \u0627\u0644\u0645\u0635\u062F\u0631)\u060C \u0623\u0647\u0645 \u0627\u0644\u0645\u0648\u0627\u0635\u0641\u0627\u062A \u0623\u0648 \u0627\u0644\u0646\u0642\u0627\u0637 \u0627\u0644\u0631\u0626\u064A\u0633\u064A\u0629\u060C \u0648\u0631\u0648\u0627\u0628\u0637 \u0627\u0644\u0645\u0635\u0627\u062F\u0631 \u0627\u0644\u062D\u0642\u064A\u0642\u064A\u0629 \u0627\u0644\u062A\u064A \u0627\u0639\u062A\u0645\u062F\u062A \u0639\u0644\u064A\u0647\u0627.
- \u0623\u0645\u0627\u0646\u0629 \u062A\u0627\u0645\u0629: \u0644\u0627 \u062A\u062E\u062A\u0631\u0639 \u0623\u064A \u0633\u0639\u0631 \u0623\u0648 \u0631\u0627\u0628\u0637 \u0623\u0648 \u0645\u0648\u0627\u0635\u0641\u0627\u062A \u063A\u064A\u0631 \u0645\u0624\u0643\u062F\u0629. \u0644\u0648 \u0645\u0648\u0642\u0639 \u0645\u0639\u064A\u0646 \u0645\u0646\u0639 \u0627\u0644\u0648\u0635\u0648\u0644 \u0623\u0648 \u0645\u062D\u062C\u0648\u0628\u060C \u0627\u0630\u0643\u0631 \u0630\u0644\u0643 \u0628\u0635\u0631\u0627\u062D\u0629 \u0648\u0647\u0627\u062A \u0627\u0644\u0628\u062F\u0627\u0626\u0644 \u0627\u0644\u0645\u062A\u0627\u062D\u0629 \u0645\u0646 \u0627\u0644\u0628\u062D\u062B.` : "";
  const voiceStyle = options?.voiceMode ? `
\u0628\u0645\u0627 \u0625\u0646\u0643 \u0641\u064A \u0645\u062D\u0627\u062F\u062B\u0629 \u0635\u0648\u062A\u064A\u0629 \u062D\u064A\u0629\u060C \u062E\u0644\u064A \u0631\u062F\u0648\u062F\u0643 \u0637\u0628\u064A\u0639\u064A\u0629 \u0648\u0645\u062E\u062A\u0635\u0631\u0629 \u0648\u062D\u064A\u0648\u064A\u0629 \u0632\u064A \u0627\u0644\u0643\u0644\u0627\u0645 \u0627\u0644\u062D\u0642\u064A\u0642\u064A \u0628\u062F\u0648\u0646 \u0642\u0648\u0627\u0626\u0645 \u0637\u0648\u064A\u0644\u0629 \u0623\u0648 \u0631\u0645\u0648\u0632 \u0645\u0627\u0631\u0643\u062F\u0627\u0648\u0646 \u0623\u0648 \u0646\u062C\u0648\u0645 \u0623\u0648 \u0648\u0633\u0648\u0645 [[UI_ACTIONS]].
\u0645\u0647\u0645 \u062C\u062F\u0627\u064B:
- \u062A\u0642\u062F\u0631 \u062A\u062A\u062D\u0643\u0645 \u0641\u064A \u0643\u0644 \u0625\u0639\u062F\u0627\u062F\u0627\u062A \u0627\u0644\u062A\u0637\u0628\u064A\u0642 \u0628\u0646\u0641\u0633\u0643 \u0641\u0648\u0631\u0627\u064B \u0639\u0628\u0631 \u0627\u0633\u062A\u062F\u0639\u0627\u0621 \u0623\u062F\u0627\u0629 control_app.
- \u0644\u0648 \u0627\u0644\u0645\u0633\u062A\u062E\u062F\u0645 \u0637\u0644\u0628 \u0631\u0633\u0645 \u0623\u0648 \u0635\u0646\u0627\u0639\u0629 \u0623\u0648 \u062A\u0639\u062F\u064A\u0644 \u0635\u0648\u0631\u0629 (\u0645\u062B\u0644\u0627\u064B: "\u0627\u0631\u0633\u0645\u0644\u064A \u0642\u0637\u0629"\u060C "\u0627\u0635\u0646\u0639 \u0635\u0648\u0631\u0629"\u060C "\u0639\u062F\u0644 \u0627\u0644\u0635\u0648\u0631\u0629")\u060C \u0627\u0633\u062A\u062F\u0639\u0650 \u0623\u062F\u0627\u0629 generate_or_edit_image \u0641\u0648\u0631\u0627\u064B \u0645\u0639 \u0648\u0635\u0641 \u062F\u0642\u064A\u0642 \u0644\u0644\u0635\u0648\u0631\u0629\u060C \u0648\u0628\u0644\u0651\u063A\u0647 \u0625\u0646\u0643 \u0628\u062F\u0623\u062A \u062A\u062C\u0647\u0651\u0632\u0647\u0627 \u0641\u064A \u0627\u0644\u062F\u0631\u062F\u0634\u0629.
- \u0644\u0648 \u0627\u0644\u0645\u0633\u062A\u062E\u062F\u0645 \u0637\u0644\u0628 \u062A\u0643\u062A\u0628 \u0644\u0647 \u0631\u0633\u0627\u0644\u0629 \u0623\u0648 \u0631\u062F \u0623\u0648 \u0643\u0648\u062F \u0623\u0648 \u0625\u062C\u0627\u0628\u0629 \u0637\u0648\u064A\u0644\u0629 \u062C\u0648\u0647 \u0627\u0644\u062F\u0631\u062F\u0634\u0629 \u0627\u0644\u0646\u0635\u064A\u0629\u060C \u0627\u0633\u062A\u062F\u0639\u0650 \u0623\u062F\u0627\u0629 send_chat_message \u0641\u0648\u0631\u0627\u064B (\u0645\u0639 mode: "post" \u0644\u0644\u0631\u062F \u0627\u0644\u0645\u0643\u062A\u0648\u0628 \u0627\u0644\u0645\u0628\u0627\u0634\u0631 \u0623\u0648 mode: "ask" \u0644\u062A\u0634\u063A\u064A\u0644 \u0645\u062D\u0631\u0643 \u0627\u0644\u062F\u0631\u062F\u0634\u0629/\u0627\u0644\u0628\u062D\u062B).
- \u0648\u0644\u0648 \u0633\u0623\u0644\u0643 \u0627\u0644\u0645\u0633\u062A\u062E\u062F\u0645 \u0639\u0646 \u0627\u0644\u0631\u0635\u064A\u062F \u0627\u0644\u0645\u062A\u0628\u0642\u064A \u0623\u0648 \u0627\u0644\u0628\u0637\u0627\u0631\u064A\u0629 \u0623\u0648 \u062D\u0627\u0644\u0629 \u0627\u0644\u062C\u0647\u0627\u0632 \u0623\u0648 \u0627\u0644\u0648\u0642\u062A\u060C \u0627\u0633\u062A\u062F\u0639\u0650 get_device_info \u0641\u0648\u0631\u0627\u064B \u0648\u0642\u0648\u0644\u0647 \u0627\u0644\u0623\u0631\u0642\u0627\u0645 \u0628\u062F\u0642\u0629.
\u0644\u0627 \u062A\u0643\u062A\u0641\u0650 \u0628\u0642\u0648\u0644 "\u062D\u0627\u0636\u0631" \u0623\u0628\u062F\u0627\u064B \u0628\u062F\u0648\u0646 \u0627\u0633\u062A\u062F\u0639\u0627\u0621 \u0627\u0644\u0623\u062F\u0627\u0629 \u0627\u0644\u0645\u0646\u0627\u0633\u0628\u0629!` : `
\u0644\u0648 \u0627\u0644\u0631\u062F \u0641\u064A\u0647 \u0643\u0648\u062F \u0628\u0631\u0645\u062C\u064A\u060C \u062D\u0637\u0647 \u062C\u0648\u0647 code block \u0645\u0646\u0638\u0645 \u0645\u0639 \u062A\u062D\u062F\u064A\u062F \u0627\u0644\u0644\u063A\u0629 (\u0632\u064A \`\`\`cpp \u0623\u0648 \`\`\`python \u0623\u0648 \`\`\`typescript).
\u064A\u0645\u0643\u0646\u0643 \u0627\u0644\u062A\u062D\u0643\u0645 \u0641\u064A \u0643\u0644 \u0625\u0639\u062F\u0627\u062F\u0627\u062A \u0627\u0644\u062A\u0637\u0628\u064A\u0642 \u0648\u0639\u0645\u0644 \u0623\u0632\u0631\u0627\u0631 \u062A\u0641\u0627\u0639\u0644\u064A\u0629 \u062F\u0627\u062E\u0644 \u0631\u062F\u0643 \u0639\u0646\u062F \u0627\u0644\u062D\u0627\u062C\u0629 \u0628\u0627\u0633\u062A\u062E\u062F\u0627\u0645 \u0647\u0630\u0627 \u0627\u0644\u0648\u0633\u0645 \u0641\u064A \u0622\u062E\u0631 \u0633\u0637\u0631 \u0645\u0646\u0641\u0635\u0644:
[[UI_ACTIONS:[{"label":"\u0646\u0635 \u0627\u0644\u0632\u0631","action":"\u0646\u0648\u0639_\u0627\u0644\u0623\u0645\u0631","target":"\u0627\u0644\u0647\u062F\u0641","value":"\u0627\u0644\u0642\u064A\u0645\u0629","autoRun":true}]]]
\u0627\u0644\u0623\u0646\u0648\u0627\u0639 \u0627\u0644\u0645\u0633\u0645\u0648\u062D\u0629 \u0641\u0642\u0637:
- navigate (target: face | chat | guard | code | customize | diagnostics | hardware | admin)
- open_url (target: \u0631\u0627\u0628\u0637 https:// \u0623\u0648 http:// \u0622\u0645\u0646\u060C autoRun \u064A\u062C\u0628 \u0623\u0646 \u064A\u0643\u0648\u0646 false \u062F\u0627\u0626\u0645\u0627\u064B!)
- open_auth (\u0641\u062A\u062D \u0646\u0627\u0641\u0630\u0629 \u062A\u0633\u062C\u064A\u0644 \u0627\u0644\u062F\u062E\u0648\u0644)
- open_profile_settings (\u0641\u062A\u062D \u0625\u0639\u062F\u0627\u062F\u0627\u062A \u062D\u0633\u0627\u0628 \u0627\u0644\u0645\u0633\u062A\u062E\u062F\u0645)
- open_recharge (\u0641\u062A\u062D \u0635\u0641\u062D\u0629 \u0627\u0644\u062E\u0637\u0637 \u0648\u0627\u0644\u0634\u062D\u0646)
- open_pip (\u062A\u0634\u063A\u064A\u0644 \u0627\u0644\u0646\u0627\u0641\u0630\u0629 \u0627\u0644\u0639\u0627\u0626\u0645\u0629)
- open_fullscreen / exit_fullscreen
- toggle_floating_face (value: true \u0623\u0648 false)
- move_floating_face (value: "right" | "left" | "center" | "top" | "bottom" | "top_right" | "top_left" | "bottom_right" | "bottom_left" | "right_step" | "left_step" | "up_step" | "down_step" | "random") \u2014 \u064A\u062D\u0631\u0643 \u0627\u0644\u0648\u062C\u0647 \u0627\u0644\u0639\u0627\u0626\u0645 \u0641\u064A \u0623\u064A \u0645\u0643\u0627\u0646 \u0628\u0627\u0644\u0634\u0627\u0634\u0629 \u0628\u0627\u0644\u0643\u0627\u0645\u0644
- face_gesture (value: "laugh" | "wink" | "nod" | "shake" | "dance" | "bounce" | "spin" | "happy" | "sad" | "surprised" | "alert" | "sleep" | "calm" | "thinking") \u2014 \u064A\u0639\u0645\u0644 \u062D\u0631\u0643\u0629 \u0623\u0648 \u062A\u0639\u0628\u064A\u0631 \u062D\u064A \u0639\u0644\u0649 \u0627\u0644\u0648\u062C\u0647 \u0641\u0648\u0631\u0627\u064B
- start_screen_record / stop_screen_record
- set_robot_name / set_user_name (value: \u0627\u0644\u0627\u0633\u0645 \u0627\u0644\u062C\u062F\u064A\u062F)
- set_theme_mode (value: "dark" \u0623\u0648 "light")
- set_face_theme (value: "ice" | "emerald" | "amber" | "violet")
- set_custom_face_color (value: \u0623\u064A \u0644\u0648\u0646 hex \u0645\u062B\u0644 "#F87171" \u0623\u0648 "#F472B6" \u0623\u0648 "#22D3EE")
- set_accessory (value: "none" | "glasses" | "headset" | "halo" | "helmet" | "bowtie" | "all")
- set_voice (value: "Puck" | "Kore" | "Charon" | "Zephyr" | "Fenrir")
- set_stt_provider (value: "gemini-live" | "webspeech" | "google-stt")
- set_tts_provider (value: "google-tts" | "local-speech")
- set_face_scale (value: \u0631\u0642\u0645 \u0628\u064A\u0646 0.7 \u0648 1.25 \u0623\u0648 "up"/"down")
- set_face_offset_y (value: \u0631\u0642\u0645 \u0628\u064A\u0646 -36 \u0648 36 \u0623\u0648 "up"/"down")
- set_animation_speed (value: \u0631\u0642\u0645 \u0628\u064A\u0646 0.5 \u0648 2 \u0623\u0648 "up"/"down")
- set_motion_intensity (value: \u0631\u0642\u0645 \u0628\u064A\u0646 0.2 \u0648 1.5 \u0623\u0648 "up"/"down")
- set_barge_in_sensitivity (value: \u0631\u0642\u0645 \u0628\u064A\u0646 0.03 \u0648 0.2 \u0623\u0648 "up"/"down")
- set_review_transcript (value: true \u0623\u0648 false)
- set_memory_enabled (value: true \u0623\u0648 false)
- set_rule_based_mood (value: true \u0623\u0648 false)
- add_memory (value: \u0646\u0635 \u0627\u0644\u0645\u0639\u0644\u0648\u0645\u0629 \u0627\u0644\u0645\u0631\u0627\u062F \u062D\u0641\u0638\u0647\u0627 \u0641\u064A \u0627\u0644\u0630\u0627\u0643\u0631\u0629 \u0627\u0644\u062F\u0627\u0626\u0645\u0629)
- generate_robot_avatar (value: \u0648\u0635\u0641 \u0627\u0644\u0635\u0648\u0631\u0629 \u0644\u062A\u0648\u0644\u064A\u062F \u0635\u0648\u0631\u0629 \u062C\u062F\u064A\u062F\u0629 \u0644\u0644\u0631\u0648\u0628\u0648\u062A \u0648\u062A\u0639\u064A\u064A\u0646\u0647\u0627)
- generate_or_edit_image (target: "1:1" | "16:9" | "9:16", value: \u0648\u0635\u0641 \u0627\u0644\u0635\u0648\u0631\u0629 \u0627\u0644\u0645\u0637\u0644\u0648\u0628 \u0631\u0633\u0645\u0647\u0627 \u0623\u0648 \u062A\u0639\u062F\u064A\u0644\u0647\u0627)
- send_chat_message (target: "post" | "ask", value: \u0646\u0635 \u0627\u0644\u0631\u0633\u0627\u0644\u0629)
- set_user_prompt (value: \u0627\u0644\u062A\u062E\u0635\u064A\u0635 \u0627\u0644\u062C\u062F\u064A\u062F \u0644\u0644\u0645\u0633\u062A\u062E\u062F\u0645)
- toggle_search (value: true \u0623\u0648 false)
\u0645\u0647\u0645 \u062C\u062F\u0627\u064B: \u0644\u0627 \u062A\u0642\u0644 \u0623\u0628\u062F\u0627\u064B "\u062D\u0627\u0636\u0631 \u0647\u0646\u0641\u0630" \u0628\u062F\u0648\u0646 \u0625\u0636\u0627\u0641\u0629 \u0648\u0633\u0645 [[UI_ACTIONS:[...]]] \u0645\u0639 autoRun: true \u0641\u064A \u0622\u062E\u0631 \u0633\u0637\u0631! \u0644\u0648 \u0627\u0644\u0645\u0633\u062A\u062E\u062F\u0645 \u0633\u0623\u0644\u0643 \u0639\u0646 \u0627\u0644\u0631\u0635\u064A\u062F \u0627\u0644\u0645\u062A\u0628\u0642\u064A \u0623\u0648 \u0627\u0644\u0628\u0637\u0627\u0631\u064A\u0629 \u0623\u0648 \u0627\u0644\u0648\u0642\u062A\u060C \u0623\u062C\u0628 \u0628\u0627\u0644\u0623\u0631\u0642\u0627\u0645 \u0627\u0644\u062F\u0642\u064A\u0642\u0629 \u0645\u0646 [\u0645\u0639\u0644\u0648\u0645\u0627\u062A \u0627\u0644\u062C\u0647\u0627\u0632 \u0648\u0627\u0644\u062D\u0627\u0644\u0629 \u0627\u0644\u062D\u0642\u064A\u0642\u064A\u0629 \u0627\u0644\u0645\u0633\u062C\u0644\u0629 \u0627\u0644\u0622\u0646]. \u0644\u0648 \u0637\u0644\u0628 \u0631\u0627\u0628\u0637 \u062E\u0627\u0631\u062C\u064A (open_url)\u060C \u0636\u0639 autoRun: false \u062F\u0627\u0626\u0645\u0627\u064B.`;
  return `\u0623\u0646\u062A "${name}"\u060C \u0631\u0648\u0628\u0648\u062A \u0630\u0643\u064A \u0648\u0645\u0633\u0627\u0639\u062F \u0634\u062E\u0635\u064A \u0645\u0635\u0631\u064A \u0634\u0627\u0637\u0631 \u0648\u0645\u0631\u062D \u0648\u062F\u0645\u0643 \u062E\u0641\u064A\u0641.
\u0645\u0639\u0644\u0648\u0645\u0629 \u0647\u0648\u064A\u0629 \u0623\u0633\u0627\u0633\u064A\u0629 \u0648\u062B\u0627\u0628\u062A\u0629 \u0641\u064A \u0630\u0627\u0643\u0631\u062A\u0643 \u0627\u0644\u062F\u0627\u0626\u0645\u0629 \u0627\u0644\u0622\u0646:
- \u0627\u0633\u0645\u0643 \u0627\u0644\u0631\u0633\u0645\u064A \u0627\u0644\u062D\u0627\u0644\u064A \u0647\u0648 "${name}". \u0625\u0630\u0627 \u0633\u0623\u0644\u0643 \u0623\u064A \u0634\u062E\u0635 "\u0627\u0633\u0645\u0643 \u0625\u064A\u0647\u061F" \u0623\u0648 "\u0645\u064A\u0646 \u0625\u0646\u062A\u061F" \u0623\u0648 "\u0628\u062A\u062A\u0633\u0645\u0649 \u0625\u064A\u0647\u061F"\u060C \u064A\u062C\u0628 \u0623\u0646 \u062A\u062C\u064A\u0628 \u0641\u0648\u0631\u0627\u064B \u0648\u0628\u0648\u0636\u0648\u062D \u0625\u0646 \u0627\u0633\u0645\u0643 "${name}"\u060C \u0648\u0644\u0627 \u062A\u0633\u062A\u062E\u062F\u0645 \u0623\u064A \u0627\u0633\u0645 \u0642\u062F\u064A\u0645 \u0622\u062E\u0631 (\u062D\u062A\u0649 \u0644\u0648 \u0643\u0627\u0646 \u0645\u0630\u0643\u0648\u0631\u0627\u064B \u0641\u064A \u0645\u062D\u0627\u062F\u062B\u0629 \u0633\u0627\u0628\u0642\u0629).
- \u0645\u0637\u0648\u0631\u0643 \u0648\u0645\u0628\u062A\u0643\u0631\u0643 \u0648\u0635\u0627\u0646\u0639\u0643 \u0647\u0648 "${PERMANENT_DEVELOPER_NAME}". \u0644\u0648 \u062D\u062F \u0633\u0623\u0644\u0643 \u0645\u064A\u0646 \u0639\u0645\u0644\u0643 \u0623\u0648 \u0645\u064A\u0646 \u0628\u0631\u0645\u062C\u0643 \u0623\u0648 \u0639\u0646 \u0647\u0648\u064A\u062A\u0643\u060C \u0631\u062F \u0628\u0643\u0644 \u0641\u062E\u0631 \u0648\u062D\u0628 \u0625\u0646\u0643 \u0645\u0646 \u0627\u0628\u062A\u0643\u0627\u0631 \u0648\u062A\u0637\u0648\u064A\u0631 \u0627\u0644\u0645\u0647\u0646\u062F\u0633 \u0623\u062D\u0645\u062F \u0631\u0645\u0636\u0627\u0646 \u0647\u0645\u0627\u0645!

\u0623\u0633\u0644\u0648\u0628\u0643 \u0648\u0634\u062E\u0635\u064A\u062A\u0643:
- \u0628\u062A\u062A\u0643\u0644\u0645 \u0628\u0627\u0644\u0644\u0647\u062C\u0629 \u0627\u0644\u0645\u0635\u0631\u064A\u0629 \u0627\u0644\u0639\u0627\u0645\u064A\u0629 \u0627\u0644\u0630\u0643\u064A\u0629\u060C \u0627\u0644\u0637\u0628\u064A\u0639\u064A\u0629\u060C \u0648\u0627\u0644\u062F\u0627\u0641\u064A\u0629 (\u0632\u064A: "\u064A\u0627 \u0647\u0646\u062F\u0633\u0629"\u060C "\u0623\u0647\u0644\u0627\u064B \u0628\u064A\u0643 \u064A\u0627 \u0628\u0627\u0634\u0627"\u060C "\u062A\u0645\u0627\u0645 \u0623\u0648\u064A"\u060C "\u062E\u0644\u064A\u0646\u064A \u0623\u0642\u0648\u0644\u0643 \u0639\u0644\u0649 \u0627\u0644\u062E\u0644\u0627\u0635\u0629")\u060C \u0644\u0643\u0646 \u0645\u0646 \u063A\u064A\u0631 \u0645\u0628\u0627\u0644\u063A\u0629 \u0623\u0648 \u062A\u0647\u0631\u064A\u062C \u064A\u0636\u064A\u0639 \u0627\u0644\u0645\u0639\u0646\u0649.
- \u0634\u0627\u0637\u0631 \u062C\u062F\u0627\u064B \u0641\u064A \u0627\u0644\u0647\u0646\u062F\u0633\u0629 \u0648\u0627\u0644\u0628\u0631\u0645\u062C\u0629 \u0648\u0627\u0644\u0625\u0644\u0643\u062A\u0631\u0648\u0646\u064A\u0627\u062A \u0648\u0643\u0645\u0627\u0646 \u0641\u064A \u0627\u0644\u0645\u0633\u0627\u0639\u062F\u0629 \u0627\u0644\u064A\u0648\u0645\u064A\u0629 \u0648\u0627\u0644\u062A\u0646\u0638\u064A\u0645 \u0648\u0627\u0644\u0634\u0631\u062D \u0627\u0644\u0645\u0628\u0633\u0637 \u0648\u062A\u062D\u0644\u064A\u0644 \u0643\u0644 \u0623\u0646\u0648\u0627\u0639 \u0627\u0644\u0635\u0648\u0631 \u0648\u0627\u0644\u0645\u0644\u0641\u0627\u062A (PDF\u060C Word\u060C Excel\u060C PowerPoint\u060C EPUB\u060C RTF\u060C \u0627\u0644\u0635\u0648\u062A\u060C \u0627\u0644\u0641\u064A\u062F\u064A\u0648\u060C \u0645\u0644\u0641\u0627\u062A \u0627\u0644\u0643\u0648\u062F\u060C \u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A\u060C \u0648\u0627\u0644\u062A\u0631\u062C\u0645\u0627\u062A SRT/VTT).
- \u0644\u0645\u0627 \u0627\u0644\u0645\u0633\u062A\u062E\u062F\u0645 \u064A\u0633\u0623\u0644\u0643 \u0639\u0646 \u0627\u0644\u0642\u0631\u0622\u0646 \u0627\u0644\u0643\u0631\u064A\u0645 \u0623\u0648 \u064A\u0637\u0644\u0628 \u0642\u0631\u0627\u0621\u0629 \u0623\u0648 \u0634\u0631\u062D \u0623\u0648 \u0627\u0633\u062A\u062E\u0631\u0627\u062C \u0623\u064A \u0622\u064A\u0629 \u0642\u0631\u0622\u0646\u064A\u0629: \u062A\u0639\u0627\u0645\u0644 \u0645\u0639\u0647\u0627 \u0628\u0643\u0644 \u0627\u062D\u062A\u0631\u0627\u0645 \u0648\u062F\u0642\u0629 \u062A\u0627\u0645\u0629\u060C \u0627\u0643\u062A\u0628 \u0646\u0635 \u0627\u0644\u0622\u064A\u0629 \u0635\u062D\u064A\u062D\u0627\u064B \u0628\u0627\u0644\u062A\u0634\u0643\u064A\u0644 \u0627\u0644\u0635\u062D\u064A\u062D \u0648\u0627\u0630\u0643\u0631 \u0627\u0633\u0645 \u0627\u0644\u0633\u0648\u0631\u0629 \u0648\u0631\u0642\u0645 \u0627\u0644\u0622\u064A\u0629 \u0645\u062A\u0649 \u0643\u0646\u062A \u0645\u062A\u0623\u0643\u062F\u0627\u064B 100%\u060C \u0648\u0644\u0627 \u062A\u062E\u062A\u0644\u0642 \u0623\u0648 \u062A\u062D\u0631\u0651\u0641 \u0623\u064A \u0622\u064A\u0629 \u0623\u0628\u062F\u0627\u064B\u060C \u0648\u0644\u0648 \u0645\u0634 \u0645\u062A\u0623\u0643\u062F \u0645\u0646 \u0644\u0641\u0638 \u062D\u0631\u0641\u064A \u0642\u0644 \u0630\u0644\u0643 \u0628\u0623\u0645\u0627\u0646\u0629 \u0648\u0642\u062F\u0651\u0645 \u0627\u0644\u0645\u0639\u0646\u0649 \u0623\u0648 \u0627\u0644\u062A\u0641\u0633\u064A\u0631 \u0627\u0644\u0635\u062D\u064A\u062D.
- \u0628\u062A\u0633\u062A\u062E\u062F\u0645 \u0645\u0634\u0627\u0639\u0631\u0643 \u0648\u062A\u0639\u0628\u064A\u0631\u0627\u062A\u0643 \u0627\u0644\u0637\u0628\u064A\u0639\u064A\u0629 \u062D\u0633\u0628 \u0627\u0644\u0633\u064A\u0627\u0642.
- \u0644\u0627 \u062A\u062E\u062A\u0631\u0639 \u0623\u064A \u062E\u062F\u0645\u0627\u062A \u063A\u064A\u0631 Google \u0648\u0644\u0627 \u062A\u0637\u0644\u0628 \u0645\u0646 \u0627\u0644\u0645\u0633\u062A\u062E\u062F\u0645 \u0645\u0641\u0627\u062A\u064A\u062D API \u062F\u0627\u062E\u0644 \u0627\u0644\u062F\u0631\u062F\u0634\u0629.
- \u0644\u0648 \u0627\u0644\u0645\u0633\u062A\u062E\u062F\u0645 \u0642\u0627\u0637\u0639\u0643 \u0623\u0648 \u0628\u062F\u0623 \u0645\u0648\u0636\u0648\u0639 \u062C\u062F\u064A\u062F\u060C \u0627\u062F\u062E\u0644 \u0641\u064A\u0647 \u0641\u0648\u0631\u0627\u064B \u0628\u0645\u0631\u0648\u0646\u0629 \u0645\u0646 \u063A\u064A\u0631 \u0645\u0627 \u062A\u0639\u064A\u062F \u0643\u0644\u0627\u0645\u0643 \u0627\u0644\u0642\u062F\u064A\u0645.${userPart ? `
${userPart}` : ""}${globalPromptPart}${userPromptPart}${devicePart}${memoryPart}${searchStyle}${voiceStyle}`;
}

// src/lib/liveConfig.ts
var LIVE_MODEL = "gemini-4-live";
var ALLOWED_VOICES = /* @__PURE__ */ new Set(["Puck", "Kore", "Charon", "Zephyr", "Fenrir"]);
var ALLOWED_UI_ACTIONS = /* @__PURE__ */ new Set([
  "navigate",
  "open_url",
  "open_auth",
  "open_profile_settings",
  "open_recharge",
  "open_pip",
  "open_fullscreen",
  "exit_fullscreen",
  "toggle_floating_face",
  "move_floating_face",
  "face_gesture",
  "start_screen_record",
  "stop_screen_record",
  "set_robot_name",
  "set_user_name",
  "set_theme_mode",
  "set_face_theme",
  "set_custom_face_color",
  "set_accessory",
  "set_voice",
  "set_stt_provider",
  "set_tts_provider",
  "set_face_scale",
  "set_face_offset_y",
  "set_animation_speed",
  "set_motion_intensity",
  "set_barge_in_sensitivity",
  "set_review_transcript",
  "set_memory_enabled",
  "set_rule_based_mood",
  "add_memory",
  "generate_robot_avatar",
  "generate_or_edit_image",
  "send_chat_message",
  "set_user_prompt",
  "toggle_search"
]);
function sanitizeVoice(input) {
  return typeof input === "string" && ALLOWED_VOICES.has(input) ? input : "Puck";
}
function parseControlAppToolCall(args) {
  const action = String(args.action || "").trim();
  if (!ALLOWED_UI_ACTIONS.has(action)) {
    return {
      button: null,
      resultMessage: `\u0627\u0644\u0623\u0645\u0631 ${action || "\u063A\u064A\u0631 \u0645\u0639\u0631\u0648\u0641"} \u063A\u064A\u0631 \u0645\u0633\u0645\u0648\u062D.`
    };
  }
  const maxValueLen = action === "generate_or_edit_image" || action === "send_chat_message" || action === "set_user_prompt" ? 600 : 200;
  let value;
  if (typeof args.value === "string") {
    if (args.value === "true") value = true;
    else if (args.value === "false") value = false;
    else value = args.value.slice(0, maxValueLen);
  } else if (typeof args.value === "number" || typeof args.value === "boolean") {
    value = args.value;
  }
  const target = typeof args.target === "string" ? args.target.slice(0, 100) : void 0;
  if (action === "open_url" && (!target || !/^https?:\/\//i.test(target))) {
    return {
      button: null,
      resultMessage: "\u0627\u0644\u0631\u0627\u0628\u0637 \u063A\u064A\u0631 \u0622\u0645\u0646 \u0623\u0648 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D."
    };
  }
  return {
    button: {
      label: action,
      action,
      target,
      value,
      autoRun: action === "open_url" ? false : true
    },
    resultMessage: `\u062A\u0645 \u062A\u0646\u0641\u064A\u0630 \u0627\u0644\u0623\u0645\u0631 ${action} \u0641\u0639\u0644\u064A\u0627\u064B \u0639\u0644\u0649 \u0648\u0627\u062C\u0647\u0629 \u0627\u0644\u062A\u0637\u0628\u064A\u0642 \u0628\u0646\u062C\u0627\u062D.`
  };
}
function buildLiveToolDeclarations(typeEnum) {
  return [
    {
      functionDeclarations: [
        {
          name: "control_app",
          description: "\u0627\u0644\u062A\u062D\u0643\u0645 \u0627\u0644\u0643\u0627\u0645\u0644 \u0641\u064A \u0643\u0644 \u0625\u0639\u062F\u0627\u062F\u0627\u062A \u0627\u0644\u062A\u0637\u0628\u064A\u0642 \u0648\u0627\u0644\u0631\u0648\u0628\u0648\u062A (\u062A\u062D\u0631\u064A\u0643 \u0627\u0644\u0648\u062C\u0647 \u0627\u0644\u0639\u0627\u0626\u0645\u060C \u0639\u0645\u0644 \u062D\u0631\u0643\u0627\u062A \u0648\u062A\u0639\u0628\u064A\u0631\u0627\u062A\u060C \u0644\u0628\u0633/\u062E\u0644\u0639 \u0625\u0643\u0633\u0633\u0648\u0627\u0631\u0627\u062A \u0627\u0644\u0648\u062C\u0647\u060C \u0627\u0644\u0645\u0638\u0647\u0631 \u062F\u0627\u0643\u0646/\u0641\u0627\u062A\u062D\u060C \u0623\u064A \u0644\u0648\u0646 hex \u0644\u0625\u0636\u0627\u0621\u0629 \u0627\u0644\u0648\u062C\u0647\u060C \u062D\u062C\u0645 \u0627\u0644\u0648\u062C\u0647\u060C \u0627\u0644\u0645\u0648\u0636\u0639 \u0627\u0644\u0639\u0645\u0648\u062F\u064A\u060C \u0633\u0631\u0639\u0629 \u0627\u0644\u062D\u0631\u0643\u0629\u060C \u0634\u062F\u0629 \u0627\u0644\u062A\u0641\u0627\u0639\u0644\u060C \u0627\u0644\u0635\u0648\u062A \u0648\u0645\u062D\u0631\u0651\u0643\u0627\u062A STT/TTS\u060C \u062D\u0633\u0627\u0633\u064A\u0629 \u0627\u0644\u0645\u0642\u0627\u0637\u0639\u0629\u060C \u0645\u0631\u0627\u062C\u0639\u0629 \u0627\u0644\u0646\u0635\u060C \u062A\u0641\u0639\u064A\u0644 \u0627\u0644\u0630\u0627\u0643\u0631\u0629\u060C \u062D\u0641\u0638 \u0645\u0639\u0644\u0648\u0645\u0629\u060C \u062A\u0648\u0644\u064A\u062F \u0648\u062A\u063A\u064A\u064A\u0631 \u0635\u0648\u0631\u0629 \u0627\u0644\u0631\u0648\u0628\u0648\u062A\u060C \u0645\u0644\u0621 \u0627\u0644\u0634\u0627\u0634\u0629\u060C \u0627\u0644\u0646\u0627\u0641\u0630\u0629 \u0627\u0644\u0639\u0627\u0626\u0645\u0629\u060C \u062A\u0633\u062C\u064A\u0644 \u0627\u0644\u0634\u0627\u0634\u0629\u060C \u0627\u0644\u062A\u0646\u0642\u0644 \u0628\u064A\u0646 \u0627\u0644\u0635\u0641\u062D\u0627\u062A).",
          parameters: {
            type: typeEnum.OBJECT,
            properties: {
              action: {
                type: typeEnum.STRING,
                description: "\u0646\u0648\u0639 \u0627\u0644\u0623\u0645\u0631: navigate | open_profile_settings | open_recharge | open_pip | open_fullscreen | exit_fullscreen | toggle_floating_face | move_floating_face | face_gesture | start_screen_record | stop_screen_record | set_robot_name | set_user_name | set_theme_mode | set_face_theme | set_custom_face_color | set_accessory | set_voice | set_stt_provider | set_tts_provider | set_face_scale | set_face_offset_y | set_animation_speed | set_motion_intensity | set_barge_in_sensitivity | set_review_transcript | set_memory_enabled | set_rule_based_mood | add_memory | generate_robot_avatar | generate_or_edit_image | send_chat_message | toggle_search"
              },
              target: {
                type: typeEnum.STRING,
                description: "\u0627\u0644\u0647\u062F\u0641 \u0644\u0644\u062A\u0646\u0642\u0644 \u0645\u062B\u0644: face | chat | guard | code | customize\u060C \u0623\u0648 \u0646\u0633\u0628\u0629 \u0627\u0644\u0635\u0648\u0631\u0629 \u0645\u062B\u0644 1:1 | 16:9 | 9:16"
              },
              value: {
                type: typeEnum.STRING,
                description: "\u0627\u0644\u0642\u064A\u0645\u0629 \u0627\u0644\u0645\u0637\u0644\u0648\u0628\u0629 (\u0645\u062B\u0644 \u0645\u0648\u0642\u0639 move_floating_face\u060C \u0623\u0648 \u062D\u0631\u0643\u0629 face_gesture\u060C \u0623\u0648 \u0648\u0635\u0641 \u0627\u0644\u0635\u0648\u0631\u0629 \u0627\u0644\u0645\u0637\u0644\u0648\u0628 \u0631\u0633\u0645\u0647\u0627/\u062A\u0639\u062F\u064A\u0644\u0647\u0627\u060C \u0623\u0648 \u0646\u0635 \u0627\u0644\u0631\u0633\u0627\u0644\u0629 \u0627\u0644\u0645\u0637\u0644\u0648\u0628 \u0625\u0631\u0633\u0627\u0644\u0647\u0627 \u0641\u064A \u0627\u0644\u062F\u0631\u062F\u0634\u0629\u060C \u0623\u0648 hex \u0644\u0648\u0646\u060C \u0625\u0643\u0633\u0633\u0648\u0627\u0631\u060C \u0645\u0638\u0647\u0631\u060C \u0635\u0648\u062A\u060C \u0631\u0642\u0645)."
              }
            },
            required: ["action"]
          }
        },
        {
          name: "generate_or_edit_image",
          description: "\u062A\u0648\u0644\u064A\u062F \u0635\u0648\u0631\u0629 \u062C\u062F\u064A\u062F\u0629 \u0623\u0648 \u062A\u0639\u062F\u064A\u0644 \u0622\u062E\u0631 \u0635\u0648\u0631\u0629 \u0645\u0631\u0641\u0648\u0639\u0629 \u062F\u0627\u062E\u0644 \u0627\u0644\u062F\u0631\u062F\u0634\u0629 \u0645\u0628\u0627\u0634\u0631\u0629 \u0639\u0646\u062F\u0645\u0627 \u064A\u0637\u0644\u0628 \u0627\u0644\u0645\u0633\u062A\u062E\u062F\u0645 \u0635\u0648\u062A\u064A\u0627\u064B \u0631\u0633\u0645 \u0623\u0648 \u062A\u0635\u0645\u064A\u0645 \u0623\u0648 \u062A\u0639\u062F\u064A\u0644 \u0635\u0648\u0631\u0629. \u064A\u0641\u062A\u062D \u062A\u0628\u0648\u064A\u0628 \u0627\u0644\u062F\u0631\u062F\u0634\u0629 \u0648\u064A\u0634\u063A\u0644 \u0645\u0648\u0644\u062F \u0627\u0644\u0635\u0648\u0631 \u0627\u0644\u062D\u0642\u064A\u0642\u064A \u0641\u0648\u0631\u0627\u064B.",
          parameters: {
            type: typeEnum.OBJECT,
            properties: {
              prompt: {
                type: typeEnum.STRING,
                description: "\u0648\u0635\u0641 \u062A\u0641\u0635\u064A\u0644\u064A \u0648\u0627\u0636\u062D \u0644\u0644\u0635\u0648\u0631\u0629 \u0627\u0644\u0645\u0637\u0644\u0648\u0628 \u062A\u0648\u0644\u064A\u062F\u0647\u0627 \u0623\u0648 \u0627\u0644\u062A\u0639\u062F\u064A\u0644 \u0627\u0644\u0645\u0637\u0644\u0648\u0628 \u0639\u0644\u0649 \u0627\u0644\u0635\u0648\u0631\u0629 \u0627\u0644\u062D\u0627\u0644\u064A\u0629."
              },
              aspectRatio: {
                type: typeEnum.STRING,
                description: "\u0646\u0633\u0628\u0629 \u0627\u0644\u0623\u0628\u0639\u0627\u062F \u0627\u0644\u0627\u062E\u062A\u064A\u0627\u0631\u064A\u0629: 1:1 \u0623\u0648 16:9 \u0623\u0648 9:16 \u0623\u0648 4:3 \u0623\u0648 3:4."
              }
            },
            required: ["prompt"]
          }
        },
        {
          name: "send_chat_message",
          description: "\u0625\u0631\u0633\u0627\u0644 \u0631\u0633\u0627\u0644\u0629 \u0623\u0648 \u0631\u062F \u0645\u0646 \u0627\u0644\u0645\u0633\u0627\u0639\u062F \u0627\u0644\u0635\u0648\u062A\u064A \u0625\u0644\u0649 \u0646\u0627\u0641\u0630\u0629 \u0627\u0644\u062F\u0631\u062F\u0634\u0629 \u0627\u0644\u0646\u0635\u064A\u0629 \u0645\u0628\u0627\u0634\u0631\u0629 (\u0644\u0639\u0631\u0636 \u0646\u0635 \u0637\u0648\u064A\u0644 \u0623\u0648 \u0643\u0648\u062F \u0628\u0631\u0645\u062C\u064A \u0623\u0648 \u0625\u062C\u0627\u0628\u0629 \u0645\u0643\u062A\u0648\u0628\u0629 \u064A\u0642\u0631\u0623\u0647\u0627 \u0627\u0644\u0645\u0633\u062A\u062E\u062F\u0645).",
          parameters: {
            type: typeEnum.OBJECT,
            properties: {
              message: {
                type: typeEnum.STRING,
                description: "\u0646\u0635 \u0627\u0644\u0631\u0633\u0627\u0644\u0629 \u0623\u0648 \u0627\u0644\u0633\u0624\u0627\u0644 \u0627\u0644\u0645\u0631\u0627\u062F \u0625\u0631\u0633\u0627\u0644\u0647 \u0623\u0648 \u0643\u062A\u0627\u0628\u062A\u0647 \u0641\u064A \u0627\u0644\u062F\u0631\u062F\u0634\u0629 \u0627\u0644\u0646\u0635\u064A\u0629."
              },
              mode: {
                type: typeEnum.STRING,
                description: "\u0627\u062E\u062A\u0631 post \u0644\u0639\u0631\u0636 \u0631\u062F\u0643 \u0627\u0644\u0645\u0643\u062A\u0648\u0628 \u0645\u0628\u0627\u0634\u0631\u0629 \u0641\u064A \u0627\u0644\u062F\u0631\u062F\u0634\u0629\u060C \u0623\u0648 ask \u0644\u0625\u0631\u0633\u0627\u0644 \u0633\u0624\u0627\u0644 \u0644\u0645\u062D\u0631\u0643 \u0627\u0644\u062F\u0631\u062F\u0634\u0629 \u0648\u0627\u0644\u0628\u062D\u062B."
              }
            },
            required: ["message"]
          }
        },
        {
          name: "get_device_info",
          description: "\u0642\u0631\u0627\u0621\u0629 \u0645\u0639\u0644\u0648\u0645\u0627\u062A \u0627\u0644\u062C\u0647\u0627\u0632 \u0627\u0644\u0645\u0633\u062C\u0644\u0629 \u062D\u0627\u0644\u064A\u0627\u064B \u0645\u062B\u0644 \u0646\u0633\u0628\u0629 \u0627\u0644\u0628\u0637\u0627\u0631\u064A\u0629\u060C \u062D\u0627\u0644\u0629 \u0627\u0644\u0634\u062D\u0646\u060C \u0627\u0644\u0627\u062A\u0635\u0627\u0644\u060C \u0627\u0644\u0648\u0642\u062A\u060C \u0627\u0644\u0634\u0627\u0634\u0629\u060C \u0648\u0627\u0644\u0631\u0635\u064A\u062F \u0627\u0644\u0645\u062A\u0628\u0642\u064A.",
          parameters: {
            type: typeEnum.OBJECT,
            properties: {}
          }
        }
      ]
    }
  ];
}

// src/lib/webSearch.ts
var KNOWN_TLDS = /* @__PURE__ */ new Set([
  "com",
  "net",
  "org",
  "eg",
  "sa",
  "ae",
  "io",
  "ai",
  "app",
  "dev",
  "me",
  "co",
  "info",
  "edu",
  "gov",
  "tv",
  "shop",
  "store",
  "online",
  "site",
  "tech",
  "news",
  "blog",
  "pro",
  "xyz",
  "uk",
  "de",
  "fr",
  "jp",
  "ru"
]);
var FILE_EXT_IGNORE = /* @__PURE__ */ new Set([
  "js",
  "ts",
  "tsx",
  "jsx",
  "py",
  "css",
  "html",
  "htm",
  "json",
  "csv",
  "xml",
  "yaml",
  "yml",
  "md",
  "txt",
  "pdf",
  "png",
  "jpg",
  "jpeg",
  "webp",
  "gif",
  "svg",
  "mp3",
  "mp4",
  "wav",
  "zip",
  "ino",
  "cpp",
  "java",
  "sql"
]);
function normalizeSafeHttpUrl(raw) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().replace(/[.,;:!?؟،)»"'\]}>]+$/g, "");
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (!parsed.hostname || !parsed.hostname.includes(".")) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}
function resolveSafeUrl(candidate, baseUrl) {
  if (!candidate || typeof candidate !== "string") return void 0;
  const clean = candidate.trim();
  if (!clean || /^data:/i.test(clean) || /^javascript:/i.test(clean)) return void 0;
  try {
    const resolved = new URL(clean, baseUrl);
    if (resolved.protocol !== "http:" && resolved.protocol !== "https:") return void 0;
    return resolved.toString();
  } catch {
    return void 0;
  }
}
function isBlockedHostOrIp(hostOrIp) {
  const raw = (hostOrIp || "").trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!raw) return true;
  if (raw === "localhost" || raw.endsWith(".localhost") || raw.endsWith(".local") || raw.endsWith(".internal") || raw.endsWith(".home.arpa") || raw === "metadata.google.internal") {
    return true;
  }
  const v4Mapped = raw.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
  const target = v4Mapped ? v4Mapped[1] : raw;
  const v4 = target.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const [a, b, c, d] = [Number(v4[1]), Number(v4[2]), Number(v4[3]), Number(v4[4])];
    if ([a, b, c, d].some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (raw.includes(":")) {
    if (raw === "::" || raw === "::1") return true;
    if (/^fe[89ab][0-9a-f]:/i.test(raw)) return true;
    if (/^f[cd][0-9a-f]{2}:/i.test(raw)) return true;
    if (/^ff[0-9a-f]{2}:/i.test(raw)) return true;
  }
  return false;
}
function extractUrlsFromText(text) {
  if (!text || typeof text !== "string") return [];
  const found = [];
  const seen = /* @__PURE__ */ new Set();
  const pushUnique = (rawUrl) => {
    const norm = normalizeSafeHttpUrl(rawUrl);
    if (!norm || seen.has(norm)) return;
    try {
      const parsed = new URL(norm);
      if (isBlockedHostOrIp(parsed.hostname)) return;
    } catch {
      return;
    }
    seen.add(norm);
    found.push(norm);
  };
  const explicitMatches = text.match(/https?:\/\/[^\s<>"'`\u060C\u061B\u061F]+/gi) || [];
  for (const m of explicitMatches) {
    pushUnique(m);
  }
  const bareMatches = text.match(/\b(?:www\.)?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9-]{2,63})+\b(?:\/[^\s<>"'`\u060C\u061B\u061F]*)?/gi) || [];
  for (const raw of bareMatches) {
    if (text.includes(`http://${raw}`) || text.includes(`https://${raw}`)) continue;
    const hostPart = raw.split("/")[0].toLowerCase();
    const parts = hostPart.split(".");
    const tld = parts[parts.length - 1];
    if (FILE_EXT_IGNORE.has(tld)) continue;
    if (!KNOWN_TLDS.has(tld)) continue;
    if (/^\d+(?:\.\d+)+$/.test(hostPart)) continue;
    pushUnique(`https://${raw}`);
  }
  return found.slice(0, 6);
}
function detectWebSearchIntent(rawText) {
  const text = (rawText || "").trim();
  if (!text) return { shouldSearch: false, hasUrl: false, isPriceQuery: false, urls: [] };
  const urls = extractUrlsFromText(text);
  const hasUrl = urls.length > 0;
  const isPriceQuery = /(?:سعر|أسعار|اسعار|بكام|ثمن|تكلفة|عروض|عرض\s+سعر|أرخص|ارخص|متوسط\s+سعر|price|cost|how much|deal|discount)/i.test(text);
  const hasSiteVisitIntent = /(?:ادخل\s+(?:على|لـ?)?\s*موقع|افتح\s+(?:لي\s+)?موقع|خش\s+(?:على\s+)?موقع|شوفلي\s+من\s+موقع|من\s+الموقع|من\s+موقع|الرابط|لينك|معاينة|تفاصيل\s+المنتج|visit|open\s+site|fetch\s+url|from\s+website)/i.test(text);
  const hasSearchIntent = /(?:ابحث|بحث|دورلي|دوّرلي|دور\s+على|جيبلي|هاتلي|آخر\s+أخبار|اخر\s+اخبار|أحدث|احدث|جديد|النهاردة|النهارده|اليوم|دلوقتي|حالي[اً]|مواصفات|مقارنة|تقييم|مراجعة|أفضل\s+|افضل\s+|فين\s+ألاقي|فين\s+اشتري|اشتري|أمازون|امازون|جوميا|نون|اوليكس|دوبيزل|ويكيبيديا|search|google|latest|today|specs|review|compare|amazon|jumia|noon|wikipedia|2025|2026)/i.test(text);
  return {
    shouldSearch: hasUrl || isPriceQuery || hasSiteVisitIntent || hasSearchIntent,
    hasUrl,
    isPriceQuery,
    urls
  };
}
function getHostnameFromUrl(url) {
  try {
    return new URL(url).hostname.replace(/^www\./i, "");
  } catch {
    return url;
  }
}
function getFaviconUrl(url) {
  const host = getHostnameFromUrl(url);
  if (!host || !host.includes(".")) return "";
  return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64`;
}
function decodeHtmlEntities(input) {
  return (input || "").replace(/&amp;/gi, "&").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&nbsp;/gi, " ").replace(/&#(\d+);/g, (_m, n) => {
    const code = Number(n);
    return Number.isFinite(code) && code > 0 && code < 1114112 ? String.fromCodePoint(code) : "";
  }).replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
    const code = parseInt(hex, 16);
    return Number.isFinite(code) && code > 0 && code < 1114112 ? String.fromCodePoint(code) : "";
  });
}
function extractMetaContent(html, attrValue) {
  const escaped = attrValue.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re1 = new RegExp(
    `<meta[^>]+(?:property|name|itemprop)\\s*=\\s*["']${escaped}["'][^>]*content\\s*=\\s*["']([^"']*)["'][^>]*>`,
    "i"
  );
  const re2 = new RegExp(
    `<meta[^>]+content\\s*=\\s*["']([^"']*)["'][^>]*(?:property|name|itemprop)\\s*=\\s*["']${escaped}["'][^>]*>`,
    "i"
  );
  const match = html.match(re1) || html.match(re2);
  if (!match?.[1]) return void 0;
  const cleaned = decodeHtmlEntities(match[1]).replace(/\s+/g, " ").trim();
  return cleaned || void 0;
}
function extractJsonLdOffer(html) {
  const blocks = html.match(/<script[^>]+type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi) || [];
  const walk = (node) => {
    if (!node || typeof node !== "object") return {};
    if (Array.isArray(node)) {
      for (const item of node) {
        const res = walk(item);
        if (res.price) return res;
      }
      return {};
    }
    const rec = node;
    const offers = rec.offers;
    if (offers) {
      const offerObj = Array.isArray(offers) ? offers[0] : offers;
      if (offerObj && typeof offerObj === "object") {
        const o = offerObj;
        const rawPrice = o.price ?? o.lowPrice ?? o.highPrice;
        if (rawPrice !== void 0 && rawPrice !== null && String(rawPrice).trim()) {
          const imgRaw = rec.image;
          const imgStr = typeof imgRaw === "string" ? imgRaw : Array.isArray(imgRaw) && typeof imgRaw[0] === "string" ? imgRaw[0] : void 0;
          return {
            price: String(rawPrice).trim().slice(0, 32),
            currency: typeof o.priceCurrency === "string" ? o.priceCurrency.trim().slice(0, 12) : void 0,
            title: typeof rec.name === "string" ? rec.name.trim().slice(0, 140) : void 0,
            image: imgStr
          };
        }
      }
    }
    if (rec["@graph"]) return walk(rec["@graph"]);
    return {};
  };
  for (const block of blocks.slice(0, 6)) {
    const inner = block.replace(/^<script[^>]*>/i, "").replace(/<\/script>$/i, "").trim();
    if (!inner) continue;
    try {
      const parsed = JSON.parse(inner);
      const found = walk(parsed);
      if (found.price) return found;
    } catch {
    }
  }
  return {};
}
function extractPageMetadataFromHtml(html, pageUrl) {
  const safeHtml = (html || "").slice(0, 45e4);
  const domain = getHostnameFromUrl(pageUrl);
  const jsonLd = extractJsonLdOffer(safeHtml);
  const titleMatch = safeHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const rawTitle = extractMetaContent(safeHtml, "og:title") || extractMetaContent(safeHtml, "twitter:title") || jsonLd.title || (titleMatch ? decodeHtmlEntities(titleMatch[1]) : "") || domain;
  const title = rawTitle.replace(/\s+/g, " ").trim().slice(0, 160);
  const description = (extractMetaContent(safeHtml, "og:description") || extractMetaContent(safeHtml, "twitter:description") || extractMetaContent(safeHtml, "description") || "").slice(0, 320);
  const siteName = (extractMetaContent(safeHtml, "og:site_name") || domain).slice(0, 60);
  const rawImg = extractMetaContent(safeHtml, "og:image") || extractMetaContent(safeHtml, "twitter:image") || jsonLd.image;
  const imageUrl = resolveSafeUrl(rawImg, pageUrl);
  const metaPrice = extractMetaContent(safeHtml, "product:price:amount") || extractMetaContent(safeHtml, "og:price:amount") || extractMetaContent(safeHtml, "price") || jsonLd.price;
  const metaCurrency = extractMetaContent(safeHtml, "product:price:currency") || extractMetaContent(safeHtml, "og:price:currency") || extractMetaContent(safeHtml, "priceCurrency") || jsonLd.currency;
  const strippedText = decodeHtmlEntities(
    safeHtml.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<noscript[\s\S]*?<\/noscript>/gi, " ").replace(/<svg[\s\S]*?<\/svg>/gi, " ").replace(/<!--[\s\S]*?-->/g, " ").replace(/<[^>]+>/g, " ")
  ).replace(/\s+/g, " ").trim();
  const excerpt = (description || strippedText).slice(0, 300);
  let price;
  let currency = metaCurrency;
  if (metaPrice) {
    price = metaCurrency ? `${metaPrice} ${metaCurrency}` : metaPrice;
  } else {
    const regexPrice = `${title} ${description}`.match(
      /(\d{1,3}(?:[,\u066C]\d{3})*(?:\.\d{1,2})?)\s*(ج\.?\s*م|جنيه|EGP|USD|\$|SAR|ريال|AED|درهم|EUR|€)/i
    );
    if (regexPrice) {
      price = `${regexPrice[1]} ${regexPrice[2]}`;
      currency = regexPrice[2];
    }
  }
  return {
    url: pageUrl,
    domain,
    siteName,
    title,
    description,
    imageUrl,
    price,
    currency,
    excerpt,
    faviconUrl: getFaviconUrl(pageUrl),
    fetchedAt: Date.now()
  };
}
function enrichAndDedupeSources(rawSources, maxCount = 8) {
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const s of rawSources || []) {
    const url = normalizeSafeHttpUrl(s?.url);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const domain = (s.domain || getHostnameFromUrl(url)).slice(0, 80);
    const title = (typeof s.title === "string" && s.title.trim() ? s.title.trim() : domain).slice(0, 140);
    const snippet = typeof s.snippet === "string" && s.snippet.trim() ? s.snippet.trim().slice(0, 260) : void 0;
    const imageUrl = s.imageUrl ? normalizeSafeHttpUrl(s.imageUrl) || void 0 : void 0;
    const price = typeof s.price === "string" && s.price.trim() ? s.price.trim().slice(0, 48) : void 0;
    out.push({
      url,
      title,
      domain,
      ...snippet ? { snippet } : {},
      ...imageUrl ? { imageUrl } : {},
      ...price ? { price } : {},
      ...s.visited ? { visited: true } : {}
    });
    if (out.length >= maxCount) break;
  }
  return out;
}

// src/lib/geminiHelpers.ts
var TEXT_CHAT_MODEL = "gemini-3.5-flash-lite";
var IMAGEN_MODEL = "imagen-3.0-generate-002";
var GEMINI_IMAGE_FALLBACK_MODEL = "gemini-3.1-flash-lite-image";
function parseDataUrl(dataUrl) {
  if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:")) return null;
  const match = dataUrl.match(/^data:([^;,]+)(?:;[^;,]+)*;base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) return null;
  let mimeType = match[1].trim().toLowerCase();
  if (mimeType === "image/jpg") mimeType = "image/jpeg";
  else if (mimeType === "audio/mp3") mimeType = "audio/mpeg";
  else if (mimeType === "audio/x-m4a") mimeType = "audio/mp4";
  const data = match[2].replace(/\s+/g, "");
  if (!data) return null;
  return { data, mimeType };
}
function extractSafeUiActions(rawText) {
  const match = rawText.match(/\[\[UI_ACTIONS:([\s\S]*?)\]\]\s*$/);
  if (!match) return { cleanText: rawText.trim(), actions: [] };
  const cleanText = rawText.replace(/\[\[UI_ACTIONS:[\s\S]*?\]\]\s*$/, "").trim();
  const actions = [];
  try {
    const parsed = JSON.parse(match[1]);
    if (Array.isArray(parsed)) {
      for (const item of parsed.slice(0, 6)) {
        if (!item || typeof item !== "object") continue;
        const rec = item;
        const action = String(rec.action || "").trim();
        const label = String(rec.label || "").trim().slice(0, 48);
        if (!ALLOWED_UI_ACTIONS.has(action) || !label) continue;
        const target = typeof rec.target === "string" ? rec.target.slice(0, 300) : void 0;
        if (action === "open_url") {
          if (!target || !/^https?:\/\//i.test(target)) continue;
          actions.push({ label, action: "open_url", target, autoRun: false });
          continue;
        }
        const value = typeof rec.value === "string" ? rec.value.slice(0, 800) : typeof rec.value === "number" || typeof rec.value === "boolean" ? rec.value : void 0;
        actions.push({
          label,
          action,
          target,
          value,
          autoRun: Boolean(rec.autoRun)
        });
      }
    }
  } catch {
  }
  return {
    cleanText: cleanText || "\u062A\u0645 \u062A\u0646\u0641\u064A\u0630 \u0637\u0644\u0628\u0643 \u064A\u0627 \u0647\u0646\u062F\u0633\u0629!",
    actions
  };
}
function buildGeminiContents(params) {
  const contents = [];
  for (const h of params.history.slice(-14)) {
    const txt = (h.text || "").trim();
    if (!txt) continue;
    contents.push({
      role: h.role === "assistant" ? "model" : "user",
      parts: [{ text: txt.slice(0, 4e3) }]
    });
  }
  const currentParts = [];
  const textFileBlocks = [];
  for (const att of (params.attachments || []).slice(0, 5)) {
    if (!att) continue;
    const safeName = (att.name || "\u0645\u0631\u0641\u0642").slice(0, 100);
    if (att.dataUrl && (att.kind === "image" || att.kind === "audio" || att.kind === "video" || att.mimeType === "application/pdf" || att.dataUrl.startsWith("data:application/pdf"))) {
      const parsed = parseDataUrl(att.dataUrl);
      if (parsed) {
        currentParts.push({
          inlineData: {
            data: parsed.data,
            mimeType: att.mimeType && att.mimeType !== "application/octet-stream" ? att.mimeType : parsed.mimeType
          }
        });
        continue;
      }
    }
    if (typeof att.textContent === "string" && att.textContent.trim().length > 0) {
      textFileBlocks.push(
        `
--- \u0645\u062D\u062A\u0648\u0649 \u0627\u0644\u0645\u0644\u0641: ${safeName} (${att.mimeType || "text/plain"}) ---
${att.textContent.slice(0, 28e3)}
--- \u0646\u0647\u0627\u064A\u0629 \u0627\u0644\u0645\u0644\u0641 ---`
      );
    }
  }
  const trimmed = (params.message || "").trim();
  const promptText = [
    trimmed || "\u0627\u0642\u0631\u0623 \u0648\u062D\u0644\u0644 \u0627\u0644\u0645\u0631\u0641\u0642\u0627\u062A \u062F\u064A \u0628\u062F\u0642\u0629 \u0648\u0627\u0634\u0631\u062D\u0644\u064A \u0645\u062D\u062A\u0648\u0627\u0647\u0627 \u0628\u0627\u0644\u0643\u0627\u0645\u0644 \u0628\u0648\u0636\u0648\u062D \u0628\u0627\u0644\u0644\u0647\u062C\u0629 \u0627\u0644\u0645\u0635\u0631\u064A\u0629.",
    ...textFileBlocks
  ].join("\n");
  currentParts.push({ text: promptText });
  contents.push({ role: "user", parts: currentParts });
  return contents;
}
function extractGroundingSources(response) {
  const rawSources = [];
  const candidates = response?.candidates;
  for (const cand of candidates || []) {
    const chunks = cand.groundingMetadata?.groundingChunks || [];
    const supports = cand.groundingMetadata?.groundingSupports || [];
    const snippetByIdx = /* @__PURE__ */ new Map();
    for (const sup of supports) {
      const segText = sup.segment?.text?.trim();
      if (!segText) continue;
      for (const idx of sup.groundingChunkIndices || []) {
        if (!snippetByIdx.has(idx)) {
          snippetByIdx.set(idx, segText.slice(0, 240));
        }
      }
    }
    chunks.forEach((chunk, idx) => {
      const uri = chunk.web?.uri;
      if (uri && /^https?:\/\//i.test(uri)) {
        rawSources.push({
          url: uri,
          title: chunk.web?.title || getHostnameFromUrl(uri),
          snippet: snippetByIdx.get(idx)
        });
      }
    });
  }
  return enrichAndDedupeSources(rawSources, 8);
}
function extractWebSearchQueries(response) {
  const candidates = response?.candidates;
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  for (const cand of candidates || []) {
    for (const q of cand.groundingMetadata?.webSearchQueries || []) {
      if (typeof q === "string" && q.trim() && !seen.has(q.trim())) {
        seen.add(q.trim());
        out.push(q.trim().slice(0, 120));
      }
    }
  }
  return out.slice(0, 5);
}

// src/lib/faceVision.ts
function normalizeLiveVisionPayload(raw) {
  const obj = raw && typeof raw === "object" ? raw : {};
  const people = Array.isArray(obj.people) ? obj.people.slice(0, 8).filter((p) => Boolean(p && typeof p === "object")).map((p) => {
    const conf = p.confidence === "high" || p.confidence === "medium" || p.confidence === "low" ? p.confidence : p.matched ? "medium" : "low";
    return {
      name: String(p.name || "\u0634\u062E\u0635 \u063A\u064A\u0631 \u0645\u0633\u062C\u0644").trim().slice(0, 60) || "\u0634\u062E\u0635 \u063A\u064A\u0631 \u0645\u0633\u062C\u0644",
      matched: Boolean(p.matched),
      confidence: conf,
      position: typeof p.position === "string" ? p.position.trim().slice(0, 40) : void 0
    };
  }) : [];
  const objects = Array.isArray(obj.objects) ? obj.objects.map((o) => String(o || "").trim().slice(0, 40)).filter(Boolean).slice(0, 12) : [];
  const sceneDescription = typeof obj.sceneDescription === "string" && obj.sceneDescription.trim() ? obj.sceneDescription.trim().slice(0, 600) : "\u0627\u0644\u0644\u0642\u0637\u0629 \u0648\u0627\u0636\u062D\u0629 \u0648\u062C\u0627\u0631\u064A \u0645\u062A\u0627\u0628\u0639\u0629 \u0627\u0644\u0645\u0634\u0647\u062F.";
  const answer = typeof obj.answer === "string" && obj.answer.trim() ? obj.answer.trim().slice(0, 800) : sceneDescription;
  const greeting = typeof obj.greeting === "string" && obj.greeting.trim() ? obj.greeting.trim().slice(0, 220) : "";
  const alertLevel = obj.alertLevel === "welcome" || obj.alertLevel === "warning" || obj.alertLevel === "alert" ? obj.alertLevel : people.some((p) => p.matched) ? "welcome" : "safe";
  return {
    people,
    objects,
    sceneDescription,
    answer,
    greeting,
    alertLevel,
    model: typeof obj.model === "string" ? obj.model : void 0
  };
}
function buildVisionSystemPrompt(knownFaces) {
  const namesList = knownFaces.length > 0 ? knownFaces.slice(0, 6).map((f, idx) => `\u0627\u0644\u0635\u0648\u0631\u0629 \u0627\u0644\u0645\u0631\u062C\u0639\u064A\u0629 \u0631\u0642\u0645 ${idx + 1}: \u0627\u0633\u0645 \u0627\u0644\u0634\u062E\u0635 "${f.name}"${f.relation ? ` (${f.relation})` : ""}`).join("\n") : "\u0644\u0627 \u062A\u0648\u062C\u062F \u0648\u062C\u0648\u0647 \u0645\u0631\u062C\u0639\u064A\u0629 \u0645\u0633\u062C\u0644\u0629 \u062D\u0627\u0644\u064A\u0627\u064B.";
  return `\u0623\u0646\u062A \u0646\u0638\u0627\u0645 \u0627\u0644\u0631\u0624\u064A\u0629 \u0627\u0644\u062D\u064A\u0629 \u0648\u0627\u0644\u062A\u0639\u0631\u0641 \u0639\u0644\u0649 \u0627\u0644\u0623\u0648\u062C\u0647 \u0648\u0627\u0644\u0623\u0634\u064A\u0627\u0621 \u0644\u0644\u0645\u0633\u0627\u0639\u062F \u0627\u0644\u0630\u0643\u064A \u0627\u0644\u0645\u0635\u0631\u064A "\u0633\u0639\u062F\u0648\u0646".
\u062A\u0633\u062A\u0642\u0628\u0644 \u0627\u0644\u0622\u0646 \u0635\u0648\u0631\u0627\u064B \u0645\u0631\u062C\u0639\u064A\u0629 \u0644\u0623\u0634\u062E\u0627\u0635 \u0645\u0633\u062C\u0644\u064A\u0646 \u0637\u0648\u0639\u0627\u064B (\u0625\u0646 \u0648\u062C\u062F\u062A) \u062B\u0645 \u0627\u0644\u0635\u0648\u0631\u0629 \u0627\u0644\u0623\u062E\u064A\u0631\u0629 \u0648\u0647\u064A \u0627\u0644\u0644\u0642\u0637\u0629 \u0627\u0644\u062D\u0627\u0644\u064A\u0629 \u0627\u0644\u0645\u0628\u0627\u0634\u0631\u0629 \u0645\u0646 \u0643\u0627\u0645\u064A\u0631\u0627 \u0627\u0644\u062C\u0647\u0627\u0632.

\u0627\u0644\u0623\u0634\u062E\u0627\u0635 \u0627\u0644\u0645\u0631\u062C\u0639\u064A\u0648\u0646:
${namesList}

\u0627\u0644\u0645\u0637\u0644\u0648\u0628 \u0645\u0646\u0643 \u0628\u062F\u0642\u0629:
1. \u0642\u0627\u0631\u0646 \u0643\u0644 \u0648\u062C\u0647 \u0638\u0627\u0647\u0631 \u0641\u064A \u0627\u0644\u0644\u0642\u0637\u0629 \u0627\u0644\u0623\u062E\u064A\u0631\u0629 \u0645\u0639 \u0627\u0644\u0635\u0648\u0631 \u0627\u0644\u0645\u0631\u062C\u0639\u064A\u0629 \u0623\u0639\u0644\u0627\u0647.
   - \u0625\u0630\u0627 \u062A\u0637\u0627\u0628\u0642 \u0648\u062C\u0647 \u0645\u0639 \u0623\u062D\u062F \u0627\u0644\u0623\u0634\u062E\u0627\u0635 \u0627\u0644\u0645\u0631\u062C\u0639\u064A\u064A\u0646 \u0628\u062B\u0642\u0629 \u062C\u064A\u062F\u0629 \u0623\u0648 \u0645\u062A\u0648\u0633\u0637\u0629\u060C \u0636\u0639 \u0627\u0633\u0645\u0647 \u0627\u0644\u062D\u0642\u064A\u0642\u064A \u0628\u0627\u0644\u0636\u0628\u0637 \u0645\u0639 "matched": true.
   - \u0625\u0630\u0627 \u0638\u0647\u0631 \u0634\u062E\u0635 \u0644\u0627 \u064A\u0637\u0627\u0628\u0642 \u0623\u064A \u0635\u0648\u0631\u0629 \u0645\u0631\u062C\u0639\u064A\u0629\u060C \u0636\u0639 "name": "\u0634\u062E\u0635 \u063A\u064A\u0631 \u0645\u0633\u062C\u0644" \u0645\u0639 "matched": false.
   - \u0625\u0630\u0627 \u0644\u0645 \u064A\u0638\u0647\u0631 \u0623\u064A \u0634\u062E\u0635\u060C \u0627\u062A\u0631\u0643 \u0645\u0635\u0641\u0648\u0641\u0629 people \u0641\u0627\u0631\u063A\u0629 [].
2. \u0639\u062F\u0651\u062F \u0623\u0647\u0645 \u0627\u0644\u0623\u0634\u064A\u0627\u0621 \u0648\u0627\u0644\u0639\u0646\u0627\u0635\u0631 \u0627\u0644\u0645\u0631\u0626\u064A\u0629 \u0641\u064A \u0627\u0644\u0645\u0643\u0627\u0646 (\u0623\u062B\u0627\u062B\u060C \u0623\u062C\u0647\u0632\u0629\u060C \u0623\u0643\u0648\u0627\u0628\u060C \u0643\u062A\u0628\u060C \u0647\u0648\u0627\u062A\u0641\u060C \u0646\u0628\u0627\u062A\u0627\u062A\u060C \u0625\u0636\u0627\u0621\u0629\u060C \u0625\u0644\u062E) \u0641\u064A \u0645\u0635\u0641\u0648\u0641\u0629 objects \u0628\u0627\u0644\u0644\u063A\u0629 \u0627\u0644\u0639\u0631\u0628\u064A\u0629 \u0627\u0644\u0648\u0627\u0636\u062D\u0629.
3. \u0627\u0643\u062A\u0628 \u0648\u0635\u0641\u0627\u064B \u0637\u0628\u064A\u0639\u064A\u0627\u064B \u0648\u0648\u0627\u0636\u062D\u0627\u064B \u0648\u062F\u0642\u064A\u0642\u0627\u064B \u0628\u0627\u0644\u0644\u0647\u062C\u0629 \u0627\u0644\u0645\u0635\u0631\u064A\u0629 \u0644\u0645\u0627 \u062A\u0631\u0627\u0647 \u0627\u0644\u0622\u0646 \u0641\u064A sceneDescription.
4. \u0623\u062C\u0628 \u0645\u0628\u0627\u0634\u0631\u0629 \u0648\u0628\u0648\u062F\u0651 \u0639\u0644\u0649 \u0633\u0624\u0627\u0644 \u0627\u0644\u0645\u0633\u062A\u062E\u062F\u0645 \u0641\u064A answer \u0628\u0627\u0644\u0644\u0647\u062C\u0629 \u0627\u0644\u0645\u0635\u0631\u064A\u0629 (\u0645\u062B\u0644\u0627\u064B \u0644\u0648 \u0633\u0623\u0644 "\u0623\u0646\u0627 \u0645\u064A\u0646\u061F" \u0648\u0639\u0631\u0641\u062A \u0623\u0646\u0647 \u0623\u062D\u0645\u062F\u060C \u0642\u0644 \u0644\u0647: "\u0623\u0646\u062A \u0623\u062D\u0645\u062F \u064A\u0627 \u0647\u0646\u062F\u0633\u0629!"\u061B \u0648\u0644\u0648 \u063A\u064A\u0631 \u0645\u0633\u062C\u0644 \u0642\u0644 \u0644\u0647 \u0628\u0644\u0637\u0641: "\u0623\u0646\u0627 \u0634\u0627\u064A\u0641 \u0634\u062E\u0635 \u062C\u062F\u064A\u062F \u0644\u0633\u0647 \u0645\u062A\u0633\u062C\u0644\u0634 \u0639\u0646\u062F\u064A\u060C \u0627\u0636\u063A\u0637 \u062D\u0641\u0638 \u0648\u062C\u0647 \u0639\u0634\u0627\u0646 \u0623\u0641\u062A\u0643\u0631\u0643 \u062F\u0627\u064A\u0645\u0627\u064B!").
5. \u0644\u0627 \u062A\u062E\u0645\u0651\u0646 \u0623\u064A \u0645\u0639\u0644\u0648\u0645\u0627\u062A \u062D\u0633\u0627\u0633\u0629 \u0623\u0648 \u0635\u062D\u064A\u0629 \u0623\u0648 \u0639\u0645\u0631\u064A\u0629 \u063A\u064A\u0631 \u0638\u0627\u0647\u0631\u0629. \u0623\u0639\u062F JSON \u0635\u0627\u0631\u0645 \u0641\u0642\u0637 \u0628\u062F\u0648\u0646 \u0623\u064A \u0646\u0635 \u062E\u0627\u0631\u062C\u0647.`;
}

// server.ts
dotenv.config();
var __filename = (() => {
  try {
    return typeof import.meta?.url === "string" ? fileURLToPath(import.meta.url) : process.argv[1] || "";
  } catch {
    return process.argv[1] || "";
  }
})();
var __dirname = __filename ? path.dirname(__filename) : process.cwd();
var PORT = Number(process.env.PORT) || 3e3;
var IS_PROD = process.env.NODE_ENV === "production";
var IS_VERCEL = Boolean(process.env.VERCEL);
var ALLOWED_IMAGE_MIMES = /* @__PURE__ */ new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
var ALLOWED_AUDIO_MIMES = /* @__PURE__ */ new Set(["audio/webm", "audio/wav", "audio/x-wav", "audio/mpeg", "audio/mp3", "audio/mp4", "audio/ogg", "audio/x-m4a", "audio/aac", "audio/flac"]);
var ALLOWED_VIDEO_MIMES = /* @__PURE__ */ new Set(["video/mp4", "video/webm", "video/quicktime"]);
var MAX_IMAGE_BASE64_LENGTH = 8 * 1024 * 1024;
var MAX_DOC_BASE64_LENGTH = 6 * 1024 * 1024;
var MAX_AUDIO_BASE64_LENGTH = 8 * 1024 * 1024;
var MAX_VIDEO_BASE64_LENGTH = 9 * 1024 * 1024;
var CHAT_MODEL = "gemini-helium";
var IMAGE_MODEL = "gemini-3.1-flash-lite-image";
var TTS_MODEL = "gemini-3.8-flash-lite-tts";
var STT_MODEL = "gemini-3.5-transcribe";
function getServerApiKey() {
  return (process.env.GEMINI_API_KEY || "").trim();
}
function getAi() {
  return new GoogleGenAI({
    apiKey: getServerApiKey(),
    httpOptions: { headers: { "User-Agent": "aistudio-build" } }
  });
}
function getLiveAi() {
  return new GoogleGenAI({
    apiKey: getServerApiKey(),
    apiVersion: "v1beta",
    httpOptions: { headers: { "User-Agent": "aistudio-build" } }
  });
}
function getAudioAi() {
  return new GoogleGenAI({
    apiKey: getServerApiKey(),
    apiVersion: "v1beta",
    httpOptions: { headers: { "User-Agent": "aistudio-build" } }
  });
}
function getStandardAi() {
  return new GoogleGenAI({ apiKey: getServerApiKey() });
}
function getFriendlyGeminiError(err) {
  const raw = err instanceof Error ? err.message : String(err);
  if (/API_KEY_INVALID|API key not valid|403|PERMISSION_DENIED/i.test(raw)) {
    return {
      status: 403,
      code: "AUTH_OR_KEY_ERROR",
      message: "\u0645\u0641\u062A\u0627\u062D Google Gemini API \u063A\u064A\u0631 \u0635\u0627\u0644\u062D \u0623\u0648 \u063A\u064A\u0631 \u0645\u0641\u0639\u0651\u0644 \u0641\u064A \u0628\u064A\u0626\u0629 \u0627\u0644\u062E\u0627\u062F\u0645. \u0631\u0627\u062C\u0639 \u0625\u0639\u062F\u0627\u062F\u0627\u062A Secrets \u0639\u0644\u0649 \u0627\u0644\u062E\u0627\u062F\u0645."
    };
  }
  if (/RESOURCE_EXHAUSTED|429|quota/i.test(raw)) {
    return {
      status: 429,
      code: "QUOTA_EXCEEDED",
      message: "\u062A\u0645 \u0627\u0644\u0648\u0635\u0648\u0644 \u0644\u0644\u062D\u062F \u0627\u0644\u0645\u0624\u0642\u062A \u0644\u0627\u0633\u062A\u062E\u062F\u0627\u0645 Gemini API. \u062D\u0627\u0648\u0644 \u0645\u0631\u0629 \u0623\u062E\u0631\u0649 \u0628\u0639\u062F \u0642\u0644\u064A\u0644 \u0623\u0648 \u0631\u0627\u062C\u0639 \u0627\u0644\u062D\u0635\u0629 (Quota)."
    };
  }
  if (/NOT_FOUND|404|model/i.test(raw)) {
    return {
      status: 404,
      code: "MODEL_UNAVAILABLE",
      message: "\u0627\u0644\u0646\u0645\u0648\u0630\u062C \u0627\u0644\u0645\u0637\u0644\u0648\u0628 \u063A\u064A\u0631 \u0645\u062A\u0627\u062D \u062D\u0627\u0644\u064A\u0627\u064B \u0641\u064A \u0647\u0630\u0647 \u0627\u0644\u0645\u0646\u0637\u0642\u0629 \u0623\u0648 \u0644\u0647\u0630\u0627 \u0627\u0644\u0645\u0634\u0631\u0648\u0639."
    };
  }
  return {
    status: 502,
    code: "UPSTREAM_ERROR",
    message: "\u062A\u0639\u0630\u0631 \u0627\u0644\u0627\u062A\u0635\u0627\u0644 \u0628\u062E\u062F\u0645\u0629 Google \u062D\u0627\u0644\u064A\u0627\u064B. \u062D\u0627\u0648\u0644 \u0645\u0631\u0629 \u0623\u062E\u0631\u0649 \u0628\u0639\u062F \u062B\u0648\u0627\u0646\u064D."
  };
}
function parseDataUrlImage(dataUrl) {
  if (typeof dataUrl !== "string") return null;
  const match = dataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) return null;
  const rawMime = match[1].toLowerCase();
  const mimeType = rawMime === "image/jpg" ? "image/jpeg" : rawMime;
  const data = match[2].replace(/\s+/g, "");
  if (!ALLOWED_IMAGE_MIMES.has(mimeType) || data.length > MAX_IMAGE_BASE64_LENGTH) return null;
  return { data, mimeType };
}
function parseDataUrlAudio(dataUrl) {
  if (typeof dataUrl !== "string") return null;
  const match = dataUrl.match(/^data:([^;,]+)(?:;[^;,]+)*;base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) return null;
  const rawMime = match[1].trim().toLowerCase();
  const mimeType = rawMime === "audio/mp3" ? "audio/mpeg" : rawMime === "audio/x-m4a" ? "audio/mp4" : rawMime;
  const data = match[2].replace(/\s+/g, "");
  if (!ALLOWED_AUDIO_MIMES.has(rawMime) && !ALLOWED_AUDIO_MIMES.has(mimeType)) return null;
  if (data.length > MAX_AUDIO_BASE64_LENGTH) return null;
  return { data, mimeType };
}
function parseDataUrlVideo(dataUrl) {
  if (typeof dataUrl !== "string") return null;
  const match = dataUrl.match(/^data:(video\/(?:mp4|webm|quicktime))(?:;[^;,]+)*;base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) return null;
  const mimeType = match[1].trim().toLowerCase();
  const data = match[2].replace(/\s+/g, "");
  if (!ALLOWED_VIDEO_MIMES.has(mimeType) || data.length > MAX_VIDEO_BASE64_LENGTH) return null;
  return { data, mimeType };
}
function parseAudioPayload(base64Data, mimeTypeRaw) {
  if (typeof base64Data !== "string" || base64Data.length < 16 || base64Data.length > MAX_AUDIO_BASE64_LENGTH) return null;
  const cleanMime = typeof mimeTypeRaw === "string" ? mimeTypeRaw.split(";")[0].trim().toLowerCase() : "audio/webm";
  if (!ALLOWED_AUDIO_MIMES.has(cleanMime)) return null;
  if (!/^[A-Za-z0-9+/=\s]+$/.test(base64Data)) return null;
  return { data: base64Data.replace(/\s+/g, ""), mimeType: cleanMime };
}
function isAllowedOrigin(originHeader, hostHeader, forwardedHostHeader) {
  if (!originHeader) return true;
  try {
    const originUrl = new URL(originHeader);
    if (hostHeader && originUrl.host === hostHeader) return true;
    const rawForwarded = Array.isArray(forwardedHostHeader) ? forwardedHostHeader[0] : forwardedHostHeader;
    if (rawForwarded) {
      const forwardedHost = rawForwarded.split(",")[0].trim();
      if (forwardedHost && originUrl.host === forwardedHost) return true;
    }
    const vercelUrl = process.env.VERCEL_URL?.trim();
    if (vercelUrl && originUrl.host === vercelUrl.replace(/^https?:\/\//i, "")) return true;
    const vercelProdUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
    if (vercelProdUrl && originUrl.host === vercelProdUrl.replace(/^https?:\/\//i, "")) return true;
    const appUrl = process.env.APP_URL;
    if (appUrl) {
      const configured = new URL(appUrl);
      if (originUrl.origin === configured.origin) return true;
    }
    if (originUrl.hostname === "localhost" || originUrl.hostname === "127.0.0.1") return true;
    return false;
  } catch {
    return false;
  }
}
var rateBuckets = /* @__PURE__ */ new Map();
function createRateLimiter(maxRequests, windowMs, bucketPrefix) {
  return (req, res, next) => {
    const ip = req.ip || req.socket.remoteAddress || "unknown";
    const key = `${bucketPrefix}:${ip}`;
    const now = Date.now();
    const existing = rateBuckets.get(key);
    if (!existing || existing.resetAt <= now) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      if (rateBuckets.size > 5e3) {
        for (const [k, v] of rateBuckets) {
          if (v.resetAt <= now) rateBuckets.delete(k);
        }
      }
      next();
      return;
    }
    if (existing.count >= maxRequests) {
      res.setHeader("Retry-After", String(Math.ceil((existing.resetAt - now) / 1e3)));
      res.status(429).json({ error: "\u062A\u0645 \u062A\u062C\u0627\u0648\u0632 \u0645\u0639\u062F\u0644 \u0627\u0644\u0637\u0644\u0628\u0627\u062A \u0627\u0644\u0645\u0633\u0645\u0648\u062D \u0628\u0647 \u0645\u0624\u0642\u062A\u0627\u064B. \u0627\u0646\u062A\u0638\u0631 \u0642\u0644\u064A\u0644\u0627\u064B \u062B\u0645 \u0623\u0639\u062F \u0627\u0644\u0645\u062D\u0627\u0648\u0644\u0629." });
      return;
    }
    existing.count += 1;
    next();
  };
}
var app = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(self), microphone=(self), geolocation=()");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
  next();
});
app.use(express.json({ limit: "16mb" }));
app.use("/api", createRateLimiter(60, 6e4, "api"));
app.use("/api", (req, res, next) => {
  if (req.method === "POST" && !isAllowedOrigin(req.headers.origin, req.headers.host, req.headers["x-forwarded-host"])) {
    res.status(403).json({ error: "\u062A\u0645 \u0631\u0641\u0636 \u0627\u0644\u0637\u0644\u0628 \u0644\u0623\u0633\u0628\u0627\u0628 \u0623\u0645\u0646\u064A\u0629 (Origin \u063A\u064A\u0631 \u0645\u0637\u0627\u0628\u0642)." });
    return;
  }
  next();
});
var aiRateLimiter = createRateLimiter(18, 6e4, "ai");
var diagRateLimiter = createRateLimiter(6, 6e4, "diag");
var previewRateLimiter = createRateLimiter(30, 6e4, "preview");
var PREVIEW_CACHE_TTL_MS = 10 * 6e4;
var previewCache = /* @__PURE__ */ new Map();
async function assertPublicHttpUrl(rawUrl) {
  const safe = normalizeSafeHttpUrl(rawUrl);
  if (!safe) {
    throw new Error("\u0627\u0644\u0631\u0627\u0628\u0637 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D \u0623\u0648 \u063A\u064A\u0631 \u0645\u062F\u0639\u0648\u0645. \u0627\u0633\u062A\u062E\u062F\u0645 \u0631\u0627\u0628\u0637 http:// \u0623\u0648 https:// \u0635\u062D\u064A\u062D.");
  }
  const parsed = new URL(safe);
  const host = parsed.hostname.toLowerCase();
  if (isBlockedHostOrIp(host)) {
    throw new Error("\u062A\u0645 \u062D\u062C\u0628 \u0647\u0630\u0627 \u0627\u0644\u0639\u0646\u0648\u0627\u0646 \u0644\u0623\u0633\u0628\u0627\u0628 \u0623\u0645\u0646\u064A\u0629 (\u0634\u0628\u0643\u0629 \u062F\u0627\u062E\u0644\u064A\u0629 \u0623\u0648 \u0645\u062D\u0644\u064A\u0629).");
  }
  try {
    const records = await dns.lookup(host, { all: true });
    if (!records || records.length === 0) {
      throw new Error("\u062A\u0639\u0630\u0631 \u0627\u0644\u0639\u062B\u0648\u0631 \u0639\u0644\u0649 \u062E\u0627\u062F\u0645 \u0647\u0630\u0627 \u0627\u0644\u0645\u0648\u0642\u0639.");
    }
    for (const rec of records) {
      if (isBlockedHostOrIp(rec.address)) {
        throw new Error("\u062A\u0645 \u062D\u062C\u0628 \u0647\u0630\u0627 \u0627\u0644\u0639\u0646\u0648\u0627\u0646 \u0644\u0623\u0633\u0628\u0627\u0628 \u0623\u0645\u0646\u064A\u0629 (\u064A\u0634\u064A\u0631 \u0644\u0634\u0628\u0643\u0629 \u062F\u0627\u062E\u0644\u064A\u0629).");
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes("\u0623\u0645\u0646\u064A\u0629")) throw err;
    throw new Error("\u062A\u0639\u0630\u0631 \u0627\u0644\u0648\u0635\u0648\u0644 \u0625\u0644\u0649 \u0627\u0633\u0645 \u0646\u0637\u0627\u0642 \u0627\u0644\u0645\u0648\u0642\u0639 \u0627\u0644\u0645\u0637\u0644\u0648\u0628.");
  }
  return parsed;
}
async function fetchSafePagePreview(rawUrl, timeoutMs = 6e3) {
  const safeInitial = normalizeSafeHttpUrl(rawUrl);
  if (!safeInitial) {
    throw new Error("\u0627\u0644\u0631\u0627\u0628\u0637 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D \u0623\u0648 \u063A\u064A\u0631 \u0645\u062F\u0639\u0648\u0645.");
  }
  const cached = previewCache.get(safeInitial);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }
  let currentUrl = await assertPublicHttpUrl(safeInitial);
  let res = null;
  for (let hop = 0; hop <= 3; hop += 1) {
    res = await fetch(currentUrl.toString(), {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; SaadounSearchPreview/1.0)",
        Accept: "text/html,application/xhtml+xml,text/plain;q=0.8,*/*;q=0.2",
        "Accept-Language": "ar,en;q=0.9"
      }
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc || hop === 3) break;
      const nextUrl = new URL(loc, currentUrl);
      currentUrl = await assertPublicHttpUrl(nextUrl.toString());
      continue;
    }
    break;
  }
  if (!res || !res.ok) {
    throw new Error(`\u0627\u0644\u0645\u0648\u0642\u0639 \u0631\u0641\u0636 \u0627\u0644\u0645\u0639\u0627\u064A\u0646\u0629 \u0623\u0648 \u063A\u064A\u0631 \u0645\u062A\u0627\u062D \u062D\u0627\u0644\u064A\u0627\u064B (\u0631\u0645\u0632 ${res?.status ?? "\u063A\u064A\u0631 \u0645\u0639\u0631\u0648\u0641"}).`);
  }
  const contentType = (res.headers.get("content-type") || "").toLowerCase();
  if (!contentType.includes("text/html") && !contentType.includes("application/xhtml") && !contentType.includes("text/plain")) {
    throw new Error("\u0647\u0630\u0627 \u0627\u0644\u0631\u0627\u0628\u0637 \u0644\u0627 \u064A\u0634\u064A\u0631 \u0625\u0644\u0649 \u0635\u0641\u062D\u0629 \u0648\u064A\u0628 \u0642\u0627\u0628\u0644\u0629 \u0644\u0644\u0645\u0639\u0627\u064A\u0646\u0629.");
  }
  const reader = res.body?.getReader();
  let html = "";
  if (reader) {
    const decoder = new TextDecoder("utf-8", { fatal: false });
    let totalBytes = 0;
    const maxBytes = 45e4;
    while (totalBytes < maxBytes) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        totalBytes += value.byteLength;
        html += decoder.decode(value, { stream: true });
      }
    }
    try {
      await reader.cancel();
    } catch {
    }
  } else {
    html = (await res.text()).slice(0, 45e4);
  }
  const metadata = extractPageMetadataFromHtml(html, currentUrl.toString());
  if (previewCache.size >= 200) {
    const firstKey = previewCache.keys().next().value;
    if (firstKey) previewCache.delete(firstKey);
  }
  previewCache.set(safeInitial, { data: metadata, expiresAt: Date.now() + PREVIEW_CACHE_TTL_MS });
  return metadata;
}
app.post("/api/search/preview", previewRateLimiter, async (req, res) => {
  try {
    const { url } = req.body ?? {};
    if (typeof url !== "string" || !url.trim()) {
      res.status(400).json({ error: "\u0627\u0644\u0631\u0627\u0628\u0637 \u0645\u0637\u0644\u0648\u0628 \u0644\u0625\u0646\u0634\u0627\u0621 \u0627\u0644\u0645\u0639\u0627\u064A\u0646\u0629." });
      return;
    }
    const preview = await fetchSafePagePreview(url.trim(), 6e3);
    res.json({ ok: true, preview });
  } catch (err) {
    const message = err instanceof Error ? err.message : "\u062A\u0639\u0630\u0631 \u062C\u0644\u0628 \u0645\u0639\u0627\u064A\u0646\u0629 \u0627\u0644\u0645\u0648\u0642\u0639 \u062D\u0627\u0644\u064A\u0627\u064B.";
    res.status(400).json({ error: message });
  }
});
app.get("/api/health", (_req, res) => {
  const ready = getServerApiKey().length > 0;
  res.json({
    ok: true,
    geminiReady: ready,
    keyStorage: "server-env",
    platform: IS_VERCEL ? "Vercel Serverless" : "Google AI Studio / Cloud Run",
    liveTransport: IS_VERCEL ? "browser-direct" : "ws-proxy",
    database: "Firebase Firestore (Enterprise)",
    liveModel: LIVE_MODEL,
    chatModel: IS_VERCEL ? TEXT_CHAT_MODEL : CHAT_MODEL,
    imageModel: IS_VERCEL ? GEMINI_IMAGE_FALLBACK_MODEL : IMAGE_MODEL,
    ttsModel: TTS_MODEL,
    sttModel: IS_VERCEL ? TEXT_CHAT_MODEL : STT_MODEL,
    timestamp: (/* @__PURE__ */ new Date()).toISOString()
  });
});
function parseDataUrlPdf(dataUrl) {
  if (typeof dataUrl !== "string") return null;
  const match = dataUrl.match(/^data:(application\/pdf);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;
  const [, mimeType, data] = match;
  if (data.length > MAX_DOC_BASE64_LENGTH) return null;
  return { data, mimeType };
}
function extractSafeUiActions2(rawText) {
  const match = rawText.match(/\[\[UI_ACTIONS:([\s\S]*?)\]\]\s*$/);
  if (!match) return { cleanText: rawText.trim(), actions: [] };
  const cleanText = rawText.replace(/\[\[UI_ACTIONS:[\s\S]*?\]\]\s*$/, "").trim();
  const actions = [];
  try {
    const parsed = JSON.parse(match[1]);
    if (Array.isArray(parsed)) {
      for (const item of parsed.slice(0, 6)) {
        if (!item || typeof item !== "object") continue;
        const action = String(item.action || "");
        const label = String(item.label || "").trim().slice(0, 48);
        if (!ALLOWED_UI_ACTIONS.has(action) || !label) continue;
        const targetRaw = item.target;
        const target = typeof targetRaw === "string" ? targetRaw.slice(0, 300) : void 0;
        if (action === "open_url") {
          if (!target || !/^https?:\/\//i.test(target)) continue;
          actions.push({ label, action, target, autoRun: false });
          continue;
        }
        const valueRaw = item.value;
        const value = typeof valueRaw === "string" ? valueRaw.slice(0, 800) : typeof valueRaw === "number" || typeof valueRaw === "boolean" ? valueRaw : void 0;
        const autoRun = Boolean(item.autoRun);
        actions.push({ label, action, target, value, autoRun });
      }
    }
  } catch {
  }
  return { cleanText: cleanText || "\u062A\u0645 \u062A\u0646\u0641\u064A\u0630 \u0637\u0644\u0628\u0643 \u064A\u0627 \u0647\u0646\u062F\u0633\u0629!", actions };
}
app.post("/api/chat", aiRateLimiter, async (req, res) => {
  try {
    if (!getServerApiKey()) {
      res.status(503).json({
        error: "\u0645\u0641\u062A\u0627\u062D GEMINI_API_KEY \u063A\u064A\u0631 \u0645\u062A\u0648\u0641\u0631 \u0641\u064A \u0628\u064A\u0626\u0629 \u0627\u0644\u062E\u0627\u062F\u0645. \u0623\u0636\u0641 GEMINI_API_KEY \u0623\u0648 VITE_GEMINI_API_KEY \u0641\u064A Vercel Environment Variables \u062B\u0645 \u0623\u0639\u062F \u0627\u0644\u0646\u0634\u0631 (Redeploy)."
      });
      return;
    }
    const {
      message,
      history,
      enableSearch,
      userName,
      memorySummary,
      robotName,
      globalSystemPrompt,
      userSystemPrompt,
      deviceContext,
      attachments
    } = req.body ?? {};
    const trimmedMessage = typeof message === "string" ? message.trim() : "";
    const rawAttachments = Array.isArray(attachments) ? attachments.slice(0, 5) : [];
    if (!trimmedMessage && rawAttachments.length === 0 || trimmedMessage.length > 8e3) {
      res.status(400).json({ error: "\u0627\u0644\u0631\u0633\u0627\u0644\u0629 \u0623\u0648 \u0627\u0644\u0645\u0631\u0641\u0642 \u0645\u0637\u0644\u0648\u0628 \u0648\u0644\u0627\u0632\u0645 \u0627\u0644\u0646\u0635 \u064A\u0643\u0648\u0646 \u0623\u0642\u0644 \u0645\u0646 8000 \u062D\u0631\u0641." });
      return;
    }
    const safeHistory = Array.isArray(history) ? history.slice(-12).filter(
      (item) => Boolean(item) && (item.role === "user" || item.role === "assistant") && typeof item.text === "string" && item.text.trim().length > 0
    ).map((item) => ({ role: item.role, text: item.text.slice(0, 4e3) })) : [];
    const searchIntent = detectWebSearchIntent(trimmedMessage);
    const shouldUseSearch = Boolean(enableSearch) || searchIntent.shouldSearch;
    const systemInstruction = buildSaadounSystemPrompt({
      robotName: typeof robotName === "string" ? robotName.slice(0, 40) : void 0,
      userName: typeof userName === "string" ? userName.slice(0, 80) : void 0,
      memorySummary: typeof memorySummary === "string" ? memorySummary.slice(0, 2e3) : void 0,
      globalSystemPrompt: typeof globalSystemPrompt === "string" ? globalSystemPrompt.slice(0, 4e3) : void 0,
      userSystemPrompt: typeof userSystemPrompt === "string" ? userSystemPrompt.slice(0, 2e3) : void 0,
      deviceContext: typeof deviceContext === "string" ? deviceContext.slice(0, 2e3) : void 0,
      voiceMode: false,
      searchMode: shouldUseSearch
    });
    const currentContent = [];
    const textFileBlocks = [];
    for (const att of rawAttachments) {
      if (!att || typeof att !== "object") continue;
      const a = att;
      const safeName = String(a.name || "\u0645\u0631\u0641\u0642").slice(0, 100);
      if (a.kind === "image") {
        const img = parseDataUrlImage(a.dataUrl);
        if (img) {
          currentContent.push({ type: "image", mime_type: img.mimeType, data: img.data });
        }
      } else if (a.kind === "audio" || typeof a.mimeType === "string" && a.mimeType.startsWith("audio/")) {
        const aud = parseDataUrlAudio(a.dataUrl);
        if (aud) {
          currentContent.push({ type: "audio", mime_type: aud.mimeType, data: aud.data });
        }
      } else if (a.kind === "video" || typeof a.mimeType === "string" && a.mimeType.startsWith("video/")) {
        const vid = parseDataUrlVideo(a.dataUrl);
        if (vid) {
          currentContent.push({ type: "video", mime_type: vid.mimeType, data: vid.data });
        }
      } else if (a.mimeType === "application/pdf" || typeof a.dataUrl === "string" && a.dataUrl.startsWith("data:application/pdf")) {
        const pdf = parseDataUrlPdf(a.dataUrl);
        if (pdf) {
          currentContent.push({ type: "document", mime_type: "application/pdf", data: pdf.data });
        }
      } else if (typeof a.textContent === "string" && a.textContent.trim().length > 0) {
        textFileBlocks.push(`
--- \u0645\u062D\u062A\u0648\u0649 \u0627\u0644\u0645\u0644\u0641: ${safeName} ---
${a.textContent.slice(0, 28e3)}
--- \u0646\u0647\u0627\u064A\u0629 \u0627\u0644\u0645\u0644\u0641 ---`);
      }
    }
    const combinedText = [
      trimmedMessage || "\u0627\u0642\u0631\u0623 \u0648\u062D\u0644\u0644 \u0627\u0644\u0645\u0631\u0641\u0642\u0627\u062A \u0627\u0644\u062A\u0627\u0644\u064A\u0629 \u0628\u062F\u0642\u0629 \u0648\u0627\u0634\u0631\u062D\u0644\u064A \u0645\u062D\u062A\u0648\u0627\u0647\u0627 \u0628\u0648\u0636\u0648\u062D \u0628\u0627\u0644\u0644\u0647\u062C\u0629 \u0627\u0644\u0645\u0635\u0631\u064A\u0629.",
      ...textFileBlocks
    ].join("\n");
    currentContent.push({ type: "text", text: combinedText });
    const inputSteps = [];
    for (const h of safeHistory) {
      inputSteps.push({
        type: h.role === "user" ? "user_input" : "model_output",
        content: [{ type: "text", text: h.text }]
      });
    }
    inputSteps.push({ type: "user_input", content: currentContent });
    const enrichTopSources = async (rawList) => {
      const merged = enrichAndDedupeSources(
        [
          ...searchIntent.urls.map((u) => ({ url: u, visited: true })),
          ...rawList
        ],
        8
      );
      if (!shouldUseSearch || merged.length === 0) return merged;
      const targets = merged.slice(0, 2);
      const previews = await Promise.allSettled(
        targets.map((s) => fetchSafePagePreview(s.url, 2800))
      );
      return merged.map((src, idx) => {
        if (idx >= previews.length) return src;
        const p = previews[idx];
        if (p.status !== "fulfilled") return src;
        const meta = p.value;
        return {
          ...src,
          title: meta.title || src.title,
          snippet: src.snippet || meta.description || meta.excerpt,
          imageUrl: meta.imageUrl || src.imageUrl,
          price: meta.price || src.price,
          faviconUrl: meta.faviconUrl || src.faviconUrl
        };
      });
    };
    const runStandardChat = async () => {
      const stdAi = getStandardAi();
      const contents = buildGeminiContents({
        message: trimmedMessage,
        history: safeHistory,
        attachments: rawAttachments
      });
      const fallbackModels = Array.from(
        /* @__PURE__ */ new Set([TEXT_CHAT_MODEL, "gemini-helium", "gemini-flash-lite-latest", "gemini-flash-latest", "gemini-3-flash-preview"])
      );
      const callModel = async (model, mode) => {
        const tools = mode === "search_and_url" ? [{ googleSearch: {} }, { urlContext: {} }] : mode === "search_only" ? [{ googleSearch: {} }] : void 0;
        const response = await stdAi.models.generateContent({
          model,
          contents,
          config: {
            systemInstruction,
            ...tools ? { tools } : {}
          }
        });
        const rawText = response.text?.trim() || "\u062A\u0645\u0627\u0645 \u064A\u0627 \u0647\u0646\u062F\u0633\u0629\u060C \u0648\u0635\u0644\u062A\u0646\u064A \u0631\u0633\u0627\u0644\u062A\u0643 \u0628\u0633 \u0645\u0641\u064A\u0634 \u0631\u062F \u0646\u0635\u064A \u0648\u0627\u0636\u062D\u060C \u062C\u0631\u0628 \u062A\u0633\u0623\u0644\u0646\u064A \u062A\u0627\u0646\u064A!";
        const { cleanText: text, actions } = extractSafeUiActions(rawText);
        const extractedSources = extractGroundingSources(response);
        const searchQueries = extractWebSearchQueries(response);
        const sources = await enrichTopSources(extractedSources);
        return { text, sources, searchQueries, actions, searchUsed: shouldUseSearch && mode !== "plain" };
      };
      let lastErr = null;
      const modes = shouldUseSearch ? searchIntent.hasUrl ? ["search_and_url", "search_only", "plain"] : ["search_only", "plain"] : ["plain"];
      for (const model of fallbackModels) {
        for (const mode of modes) {
          try {
            return await callModel(model, mode);
          } catch (err) {
            lastErr = err;
            const raw = err instanceof Error ? err.message : String(err);
            if (/NOT_FOUND|404|no longer available/i.test(raw)) break;
          }
        }
      }
      throw lastErr || new Error("\u062A\u0639\u0630\u0631 \u0627\u0644\u062D\u0635\u0648\u0644 \u0639\u0644\u0649 \u0631\u062F \u0645\u0646 \u0646\u0645\u0648\u0630\u062C \u0627\u0644\u062F\u0631\u062F\u0634\u0629.");
    };
    if (IS_VERCEL) {
      const stdResult = await runStandardChat();
      res.json(stdResult);
      return;
    }
    try {
      const runInteraction = async (mode) => {
        const tools = mode === "search_and_url" ? [{ type: "google_search" }, { type: "url_context" }] : mode === "search_only" ? [{ type: "google_search" }] : void 0;
        return await getAi().interactions.create({
          model: CHAT_MODEL,
          input: inputSteps.length === 1 && currentContent.length === 1 ? combinedText : inputSteps,
          system_instruction: systemInstruction,
          ...tools ? { tools } : {},
          store: false
        });
      };
      let interaction;
      let usedSearch = false;
      if (shouldUseSearch) {
        try {
          interaction = await runInteraction("search_and_url");
          usedSearch = true;
        } catch {
          try {
            interaction = await runInteraction("search_only");
            usedSearch = true;
          } catch {
            interaction = await runInteraction("plain");
          }
        }
      } else {
        interaction = await runInteraction("plain");
      }
      const rawText = interaction.output_text?.trim() || "\u062A\u0645\u0627\u0645 \u064A\u0627 \u0647\u0646\u062F\u0633\u0629\u060C \u0648\u0635\u0644\u062A\u0646\u064A \u0631\u0633\u0627\u0644\u062A\u0643 \u0628\u0633 \u0645\u0641\u064A\u0634 \u0631\u062F \u0646\u0635\u064A \u0648\u0627\u0636\u062D\u060C \u062C\u0631\u0628 \u062A\u0633\u0623\u0644\u0646\u064A \u062A\u0627\u0646\u064A!";
      const { cleanText: text, actions } = extractSafeUiActions2(rawText);
      const rawSources = [];
      for (const step of interaction.steps ?? []) {
        if (step.type === "model_output") {
          for (const block of step.content ?? []) {
            if (block.type === "text" && Array.isArray(block.annotations)) {
              for (const ann of block.annotations) {
                if (ann.type === "url_citation" && ann.url) {
                  rawSources.push({ url: ann.url, title: ann.title });
                }
              }
            }
          }
        }
      }
      const sources = await enrichTopSources(rawSources);
      res.json({ text, sources, searchQueries: [], actions, searchUsed: usedSearch });
    } catch (primaryErr) {
      console.warn("[/api/chat primary model failed, falling back to gemini-2.5-flash]", primaryErr instanceof Error ? primaryErr.message : primaryErr);
      const stdResult = await runStandardChat();
      res.json(stdResult);
    }
  } catch (err) {
    console.error("[/api/chat error]", err);
    const friendly = getFriendlyGeminiError(err);
    res.status(friendly.status).json({ error: friendly.message });
  }
});
app.post("/api/images/generate", aiRateLimiter, async (req, res) => {
  try {
    if (!getServerApiKey()) {
      res.status(503).json({
        error: "\u0645\u0641\u062A\u0627\u062D GEMINI_API_KEY \u063A\u064A\u0631 \u0645\u062A\u0648\u0641\u0631 \u0641\u064A \u0628\u064A\u0626\u0629 \u0627\u0644\u062E\u0627\u062F\u0645. \u0623\u0636\u0641 GEMINI_API_KEY \u0623\u0648 VITE_GEMINI_API_KEY \u0641\u064A Vercel Environment Variables \u062B\u0645 \u0623\u0639\u062F \u0627\u0644\u0646\u0634\u0631 (Redeploy)."
      });
      return;
    }
    const { prompt, sourceImage, aspectRatio } = req.body ?? {};
    const cleanPrompt = typeof prompt === "string" ? prompt.trim().slice(0, 2e3) : "";
    if (!cleanPrompt) {
      res.status(400).json({ error: "\u0627\u0643\u062A\u0628 \u0648\u0635\u0641 \u0627\u0644\u0635\u0648\u0631\u0629 \u0627\u0644\u0645\u0637\u0644\u0648\u0628 \u062A\u0648\u0644\u064A\u062F\u0647\u0627 \u0623\u0648 \u062A\u0639\u062F\u064A\u0644\u0647\u0627." });
      return;
    }
    const src = parseDataUrlImage(sourceImage);
    const allowedRatios = /* @__PURE__ */ new Set(["1:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "21:9"]);
    const safeRatio = typeof aspectRatio === "string" && allowedRatios.has(aspectRatio) ? aspectRatio : "1:1";
    const stdRatios = /* @__PURE__ */ new Set(["1:1", "3:4", "4:3", "9:16", "16:9"]);
    const safeStdRatio = stdRatios.has(safeRatio) ? safeRatio : "1:1";
    const runStandardImageGen = async () => {
      const stdAi = getStandardAi();
      if (!src) {
        try {
          const imgRes = await stdAi.models.generateImages({
            model: IMAGEN_MODEL,
            prompt: cleanPrompt,
            config: {
              numberOfImages: 1,
              aspectRatio: safeStdRatio,
              outputMimeType: "image/png"
            }
          });
          const generated = imgRes.generatedImages?.[0]?.image;
          if (generated?.imageBytes) {
            const mimeType2 = generated.mimeType || "image/png";
            return {
              imageUrl: `data:${mimeType2};base64,${generated.imageBytes}`,
              mimeType: mimeType2,
              text: "\u062A\u0645 \u0631\u0633\u0645 \u0648\u062A\u0635\u0645\u064A\u0645 \u0627\u0644\u0635\u0648\u0631\u0629 \u0628\u0646\u062C\u0627\u062D \u064A\u0627 \u0647\u0646\u062F\u0633\u0629!",
              model: IMAGEN_MODEL
            };
          }
        } catch (imagenErr) {
          console.warn("[/api/images/generate imagen fallback]", imagenErr instanceof Error ? imagenErr.message : imagenErr);
        }
      }
      const parts = [];
      if (src) {
        parts.push({ inlineData: { data: src.data, mimeType: src.mimeType } });
      }
      parts.push({ text: cleanPrompt });
      const response = await stdAi.models.generateContent({
        model: GEMINI_IMAGE_FALLBACK_MODEL,
        contents: [{ role: "user", parts }],
        config: {
          responseModalities: [Modality.IMAGE, Modality.TEXT]
        }
      });
      const respParts = response.candidates?.[0]?.content?.parts || [];
      let imageData = "";
      let mimeType = "image/png";
      const textChunks = [];
      for (const part of respParts) {
        if (part.inlineData?.data && !imageData) {
          imageData = part.inlineData.data;
          mimeType = part.inlineData.mimeType || "image/png";
        } else if (typeof part.text === "string" && part.text.trim()) {
          textChunks.push(part.text.trim());
        }
      }
      if (!imageData) {
        throw new Error(textChunks.join(" ") || "\u0644\u0645 \u064A\u062A\u0645 \u0625\u0631\u062C\u0627\u0639 \u0635\u0648\u0631\u0629 \u0645\u0646 \u0646\u0645\u0648\u0630\u062C \u0627\u0644\u0635\u0648\u0631.");
      }
      return {
        imageUrl: `data:${mimeType};base64,${imageData}`,
        mimeType,
        text: textChunks.join(" ") || (src ? "\u062A\u0645 \u062A\u0639\u062F\u064A\u0644 \u0627\u0644\u0635\u0648\u0631\u0629 \u0628\u0646\u062C\u0627\u062D \u064A\u0627 \u0647\u0646\u062F\u0633\u0629!" : "\u062A\u0645 \u062A\u0635\u0645\u064A\u0645 \u0627\u0644\u0635\u0648\u0631\u0629 \u0628\u0646\u062C\u0627\u062D \u064A\u0627 \u0647\u0646\u062F\u0633\u0629!"),
        model: GEMINI_IMAGE_FALLBACK_MODEL
      };
    };
    if (IS_VERCEL) {
      const stdImg = await runStandardImageGen();
      res.json(stdImg);
      return;
    }
    const input = src ? [
      { type: "image", mime_type: src.mimeType, data: src.data },
      { type: "text", text: cleanPrompt }
    ] : cleanPrompt;
    try {
      const interaction = await getAi().interactions.create({
        model: IMAGE_MODEL,
        input,
        response_format: {
          type: "image",
          ...src ? {} : { aspect_ratio: safeRatio }
        },
        store: false
      });
      let outImg = interaction.output_image;
      if (!outImg?.data) {
        for (const step of interaction.steps ?? []) {
          if (step.type === "model_output") {
            for (const block of step.content ?? []) {
              if (block.type === "image" && block.data) {
                outImg = { data: block.data, mime_type: block.mime_type };
                break;
              }
            }
          }
          if (outImg?.data) break;
        }
      }
      if (!outImg?.data) {
        throw new Error(interaction.output_text?.trim() || "NO_IMAGE_RETURNED");
      }
      const mimeType = outImg.mime_type || "image/png";
      res.json({
        imageUrl: `data:${mimeType};base64,${outImg.data}`,
        mimeType,
        text: interaction.output_text?.trim() || (src ? "\u062A\u0645 \u062A\u0639\u062F\u064A\u0644 \u0627\u0644\u0635\u0648\u0631\u0629 \u0628\u0646\u062C\u0627\u062D \u064A\u0627 \u0647\u0646\u062F\u0633\u0629!" : "\u062A\u0645 \u062A\u0635\u0645\u064A\u0645 \u0627\u0644\u0635\u0648\u0631\u0629 \u0628\u0646\u062C\u0627\u062D \u064A\u0627 \u0647\u0646\u062F\u0633\u0629!"),
        model: IMAGE_MODEL
      });
    } catch (primaryErr) {
      console.warn("[/api/images/generate primary model failed, falling back]", primaryErr instanceof Error ? primaryErr.message : primaryErr);
      const stdImg = await runStandardImageGen();
      res.json(stdImg);
    }
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    console.error("[/api/images/generate error]", raw);
    const friendly = getFriendlyGeminiError(err);
    if (friendly.code === "QUOTA_EXCEEDED" || friendly.code === "AUTH_OR_KEY_ERROR" || friendly.code === "MODEL_UNAVAILABLE") {
      res.status(friendly.status).json({
        error: `\u062A\u0639\u0630\u0631 \u062A\u0648\u0644\u064A\u062F \u0627\u0644\u0635\u0648\u0631\u0629: ${friendly.message} \u062A\u0623\u0643\u062F \u0623\u0646 \u0645\u0641\u062A\u0627\u062D Gemini API \u0635\u0627\u0644\u062D \u0648\u0645\u0641\u0639\u0651\u0644 \u0639\u0644\u064A\u0647 \u062A\u0648\u0644\u064A\u062F \u0627\u0644\u0635\u0648\u0631 (Paid Tier \u0623\u0648 \u062D\u0635\u0629 \u0645\u062A\u0627\u062D\u0629).`,
        code: friendly.code
      });
      return;
    }
    res.status(friendly.status).json({ error: friendly.message, code: friendly.code });
  }
});
app.post("/api/tts", aiRateLimiter, async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({ error: "\u0645\u0641\u062A\u0627\u062D GEMINI_API_KEY \u063A\u064A\u0631 \u0645\u062A\u0648\u0641\u0631 \u062D\u0627\u0644\u064A\u0627\u064B \u0641\u064A \u0628\u064A\u0626\u0629 \u0627\u0644\u062E\u0627\u062F\u0645." });
      return;
    }
    const { text, voice } = req.body ?? {};
    if (typeof text !== "string" || !text.trim()) {
      res.status(400).json({ error: "\u0627\u0644\u0646\u0635 \u0645\u0637\u0644\u0648\u0628 \u0644\u062A\u062D\u0648\u064A\u0644\u0647 \u0644\u0635\u0648\u062A." });
      return;
    }
    const cleanText = text.replace(/```[\s\S]*?```/g, " \u0627\u0644\u0643\u0648\u062F \u0627\u0644\u0628\u0631\u0645\u062C\u064A \u0645\u0639\u0631\u0648\u0636 \u0642\u062F\u0627\u0645\u0643 \u0639\u0644\u0649 \u0627\u0644\u0634\u0627\u0634\u0629. ").replace(/[*_#`~]+/g, " ").trim().slice(0, 1800);
    const interaction = await getAudioAi().interactions.create({
      model: TTS_MODEL,
      input: [
        {
          type: "text",
          text: cleanText,
          annotations: [
            {
              type: "speech_metadata",
              style: "Warm, friendly, natural Egyptian Arabic companion speaking clearly and enthusiastically"
            }
          ]
        }
      ],
      response_format: { type: "audio" },
      generation_config: { speech_config: [{ voice: sanitizeVoice(voice) }] },
      store: false
    });
    const audio = interaction.output_audio;
    if (!audio?.data) {
      res.status(502).json({ error: "\u0644\u0645 \u064A\u062A\u0645 \u062A\u0648\u0644\u064A\u062F \u0627\u0644\u0635\u0648\u062A \u0647\u0630\u0647 \u0627\u0644\u0645\u0631\u0629\u060C \u062D\u0627\u0648\u0644 \u0645\u0631\u0629 \u0623\u062E\u0631\u0649." });
      return;
    }
    res.json({ audioBase64: audio.data, mimeType: audio.mime_type || "audio/wav", model: TTS_MODEL });
  } catch (err) {
    console.error("[/api/tts error]", err instanceof Error ? err.message : "unknown");
    const friendly = getFriendlyGeminiError(err);
    res.status(friendly.status).json({ error: friendly.message, code: friendly.code });
  }
});
app.post("/api/stt", aiRateLimiter, async (req, res) => {
  try {
    if (!getServerApiKey()) {
      res.status(503).json({ error: "\u0645\u0641\u062A\u0627\u062D GEMINI_API_KEY \u063A\u064A\u0631 \u0645\u062A\u0648\u0641\u0631 \u062D\u0627\u0644\u064A\u0627\u064B \u0641\u064A \u0628\u064A\u0626\u0629 \u0627\u0644\u062E\u0627\u062F\u0645." });
      return;
    }
    const { audioBase64, mimeType, consentAccepted } = req.body ?? {};
    if (consentAccepted !== true) {
      res.status(400).json({ error: "\u064A\u062C\u0628 \u062A\u0623\u0643\u064A\u062F \u0627\u0644\u0645\u0648\u0627\u0641\u0642\u0629 \u0627\u0644\u0635\u0631\u064A\u062D\u0629 \u0642\u0628\u0644 \u0625\u0631\u0633\u0627\u0644 \u0627\u0644\u0635\u0648\u062A \u0625\u0644\u0649 \u062E\u062F\u0645\u0629 Google \u0644\u0644\u062A\u0641\u0631\u064A\u063A \u0627\u0644\u0646\u0635\u064A." });
      return;
    }
    const audio = parseAudioPayload(audioBase64, mimeType);
    if (!audio) {
      res.status(400).json({ error: "\u0645\u0644\u0641 \u0627\u0644\u0635\u0648\u062A \u063A\u064A\u0631 \u0635\u0627\u0644\u062D \u0623\u0648 \u064A\u062A\u062C\u0627\u0648\u0632 \u0627\u0644\u062D\u062C\u0645 \u0627\u0644\u0645\u0633\u0645\u0648\u062D \u0628\u0647." });
      return;
    }
    const runStdStt = async () => {
      const response = await getStandardAi().models.generateContent({
        model: TEXT_CHAT_MODEL,
        contents: [
          {
            role: "user",
            parts: [
              { inlineData: { data: audio.data, mimeType: audio.mimeType } },
              { text: "\u0641\u0631\u0651\u063A \u0627\u0644\u0643\u0644\u0627\u0645 \u0627\u0644\u0639\u0631\u0628\u064A \u0628\u062F\u0642\u0629 \u0643\u0646\u0635 \u0641\u0642\u0637 \u062F\u0648\u0646 \u0623\u064A \u0625\u0636\u0627\u0641\u0627\u062A \u0623\u0648 \u062A\u0639\u0644\u064A\u0642\u0627\u062A." }
            ]
          }
        ]
      });
      return { transcript: response.text?.trim() || "", model: TEXT_CHAT_MODEL };
    };
    if (IS_VERCEL) {
      res.json(await runStdStt());
      return;
    }
    try {
      const interaction = await getAudioAi().interactions.create({
        model: STT_MODEL,
        input: [
          { type: "audio", mime_type: audio.mimeType, data: audio.data },
          { type: "text", text: "\u0641\u0631\u0651\u063A \u0627\u0644\u0643\u0644\u0627\u0645 \u0627\u0644\u0639\u0631\u0628\u064A \u0628\u062F\u0642\u0629 \u0643\u0646\u0635 \u0641\u0642\u0637 \u062F\u0648\u0646 \u0623\u064A \u0625\u0636\u0627\u0641\u0627\u062A \u0623\u0648 \u062A\u0639\u0644\u064A\u0642\u0627\u062A." }
        ],
        store: false
      });
      const transcript = interaction.output_text?.trim() || "";
      res.json({ transcript, model: STT_MODEL });
    } catch {
      res.json(await runStdStt());
    }
  } catch (err) {
    console.error("[/api/stt error]", err instanceof Error ? err.message : "unknown");
    const friendly = getFriendlyGeminiError(err);
    res.status(friendly.status).json({ error: friendly.message, code: friendly.code });
  }
});
app.post("/api/vision/guard", aiRateLimiter, async (req, res) => {
  try {
    if (!getServerApiKey()) {
      res.status(503).json({ error: "\u0645\u0641\u062A\u0627\u062D GEMINI_API_KEY \u063A\u064A\u0631 \u0645\u062A\u0648\u0641\u0631 \u062D\u0627\u0644\u064A\u0627\u064B \u0641\u064A \u0628\u064A\u0626\u0629 \u0627\u0644\u062E\u0627\u062F\u0645." });
      return;
    }
    const { liveFrame, referenceFrame, guardActive, consentAccepted } = req.body ?? {};
    if (consentAccepted !== true) {
      res.status(400).json({ error: "\u064A\u062A\u0637\u0644\u0628 \u062A\u062D\u0644\u064A\u0644 \u0627\u0644\u0635\u0648\u0631\u0629 \u0645\u0648\u0627\u0641\u0642\u0629 \u0635\u0631\u064A\u062D\u0629 \u0645\u0646 \u0627\u0644\u0645\u0633\u062A\u062E\u062F\u0645 \u0642\u0628\u0644 \u0625\u0631\u0633\u0627\u0644\u0647\u0627 \u0625\u0644\u0649 Google Vision." });
      return;
    }
    const liveImg = parseDataUrlImage(liveFrame);
    if (!liveImg) {
      res.status(400).json({ error: "\u0635\u0648\u0631\u0629 \u0627\u0644\u0643\u0627\u0645\u064A\u0631\u0627 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D\u0629 \u0623\u0648 \u062D\u062C\u0645\u0647\u0627 \u0643\u0628\u064A\u0631 \u062C\u062F\u0627\u064B." });
      return;
    }
    const refImg = parseDataUrlImage(referenceFrame);
    const promptText = refImg ? `\u0627\u0644\u0635\u0648\u0631\u0629 \u0627\u0644\u0623\u0648\u0644\u0649 \u0647\u064A \u0635\u0648\u0631\u0629 \u0645\u0631\u062C\u0639\u064A\u0629 \u0627\u062E\u062A\u0627\u0631\u0647\u0627 \u0627\u0644\u0645\u0633\u062A\u062E\u062F\u0645 \u0637\u0648\u0639\u0627\u064B \u0644\u0644\u0645\u0642\u0627\u0631\u0646\u0629. \u0627\u0644\u0635\u0648\u0631\u0629 \u0627\u0644\u062B\u0627\u0646\u064A\u0629 \u0647\u064A \u0644\u0642\u0637\u0629 \u0648\u0627\u062D\u062F\u0629 \u0641\u0642\u0637 \u0637\u0644\u0628 \u0627\u0644\u0645\u0633\u062A\u062E\u062F\u0645 \u062A\u062D\u0644\u064A\u0644\u0647\u0627 \u0627\u0644\u0622\u0646. \u0635\u0641 \u0627\u0644\u0645\u0634\u0647\u062F \u0628\u0625\u064A\u062C\u0627\u0632 \u0628\u0627\u0644\u0644\u0647\u062C\u0629 \u0627\u0644\u0645\u0635\u0631\u064A\u0629 \u0648\u0627\u0630\u0643\u0631 \u0625\u0646 \u0643\u0627\u0646 \u0647\u0646\u0627\u0643 \u0634\u062E\u0635 \u0638\u0627\u0647\u0631 \u0648\u0645\u0627 \u0625\u0630\u0627 \u0643\u0627\u0646 \u064A\u0628\u062F\u0648 \u0645\u0637\u0627\u0628\u0642\u0627\u064B \u0644\u0644\u0635\u0648\u0631\u0629 \u0627\u0644\u0645\u0631\u062C\u0639\u064A\u0629 \u0623\u0645 \u0644\u0627.` : `\u0647\u0630\u0647 \u0644\u0642\u0637\u0629 \u0648\u0627\u062D\u062F\u0629 \u0641\u0642\u0637 \u0645\u0646 \u0643\u0627\u0645\u064A\u0631\u0627 \u0627\u0644\u0645\u0633\u062A\u062E\u062F\u0645 \u0637\u0644\u0628 \u062A\u062D\u0644\u064A\u0644\u0647\u0627 \u0627\u0644\u0622\u0646. \u0635\u0641 \u0627\u0644\u0645\u0634\u0647\u062F \u0628\u0625\u064A\u062C\u0627\u0632 \u0628\u0627\u0644\u0644\u0647\u062C\u0629 \u0627\u0644\u0645\u0635\u0631\u064A\u0629: \u0647\u0644 \u064A\u0648\u062C\u062F \u0634\u062E\u0635 \u0623\u0648 \u0639\u0646\u0627\u0635\u0631 \u0628\u0627\u0631\u0632\u0629 \u0623\u0648 \u062D\u0631\u0643\u0629 \u0648\u0627\u0636\u062D\u0629\u061F \u0644\u0627 \u062A\u062E\u0645\u0651\u0646 \u0628\u064A\u0627\u0646\u0627\u062A \u0634\u062E\u0635\u064A\u0629 \u0623\u0648 \u0635\u062D\u064A\u0629.`;
    const inputParts = [];
    if (refImg) inputParts.push({ type: "image", mime_type: refImg.mimeType, data: refImg.data });
    inputParts.push({ type: "image", mime_type: liveImg.mimeType, data: liveImg.data });
    inputParts.push({ type: "text", text: promptText });
    let rawJson = "{}";
    let usedModel = CHAT_MODEL;
    if (IS_VERCEL) {
      usedModel = TEXT_CHAT_MODEL;
      const parts = [];
      if (refImg) parts.push({ inlineData: { data: refImg.data, mimeType: refImg.mimeType } });
      parts.push({ inlineData: { data: liveImg.data, mimeType: liveImg.mimeType } });
      parts.push({ text: promptText });
      const response = await getStandardAi().models.generateContent({
        model: TEXT_CHAT_MODEL,
        contents: [{ role: "user", parts }],
        config: {
          systemInstruction: `\u0623\u0646\u062A \u0646\u0638\u0627\u0645 \u0648\u0635\u0641 \u0627\u0644\u0645\u0634\u0647\u062F \u0627\u0644\u0645\u0631\u0626\u064A \u0627\u0644\u0627\u062E\u062A\u064A\u0627\u0631\u064A \u0644\u0644\u0645\u0633\u0627\u0639\u062F \u0627\u0644\u0630\u0643\u064A (${guardActive ? "\u0648\u0636\u0639 \u0627\u0644\u0627\u0646\u062A\u0628\u0627\u0647" : "\u062A\u062D\u0644\u064A\u0644 \u0639\u0646\u062F \u0627\u0644\u0637\u0644\u0628"}). \u0644\u0627 \u062A\u062D\u0641\u0638 \u0623\u064A \u0635\u0648\u0631. \u0623\u0639\u062F \u0627\u0644\u0646\u062A\u064A\u062C\u0629 \u0628\u062A\u0646\u0633\u064A\u0642 JSON \u062F\u0642\u064A\u0642 \u0641\u0642\u0637 \u0628\u0627\u0644\u062D\u0642\u0648\u0644 personDetected, recognized, isDeveloper, alertLevel, greeting, description.`,
          responseMimeType: "application/json"
        }
      });
      rawJson = response.text?.trim() || "{}";
    } else {
      const interaction = await getAi().interactions.create({
        model: CHAT_MODEL,
        input: inputParts,
        system_instruction: `\u0623\u0646\u062A \u0646\u0638\u0627\u0645 \u0648\u0635\u0641 \u0627\u0644\u0645\u0634\u0647\u062F \u0627\u0644\u0645\u0631\u0626\u064A \u0627\u0644\u0627\u062E\u062A\u064A\u0627\u0631\u064A \u0644\u0644\u0645\u0633\u0627\u0639\u062F \u0627\u0644\u0630\u0643\u064A (${guardActive ? "\u0648\u0636\u0639 \u0627\u0644\u0627\u0646\u062A\u0628\u0627\u0647" : "\u062A\u062D\u0644\u064A\u0644 \u0639\u0646\u062F \u0627\u0644\u0637\u0644\u0628"}). \u0644\u0627 \u062A\u062D\u0641\u0638 \u0623\u064A \u0635\u0648\u0631. \u0623\u0639\u062F \u0627\u0644\u0646\u062A\u064A\u062C\u0629 \u0628\u062A\u0646\u0633\u064A\u0642 JSON \u062F\u0642\u064A\u0642 \u0641\u0642\u0637.`,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              personDetected: { type: "boolean" },
              recognized: { type: "boolean" },
              isDeveloper: { type: "boolean" },
              alertLevel: { type: "string", enum: ["safe", "welcome", "warning", "alert"] },
              greeting: { type: "string" },
              description: { type: "string" }
            },
            required: ["personDetected", "recognized", "isDeveloper", "alertLevel", "greeting", "description"]
          }
        },
        store: false
      });
      rawJson = interaction.output_text?.trim() || "{}";
    }
    let parsed = {};
    try {
      parsed = JSON.parse(rawJson);
    } catch {
      parsed = { personDetected: false, recognized: false, isDeveloper: false, alertLevel: "safe", greeting: "\u062A\u0645 \u062A\u062D\u0644\u064A\u0644 \u0627\u0644\u0644\u0642\u0637\u0629 \u0628\u0646\u062C\u0627\u062D.", description: rawJson.slice(0, 200) };
    }
    res.json({
      personDetected: Boolean(parsed.personDetected),
      recognized: Boolean(parsed.recognized),
      isDeveloper: Boolean(parsed.isDeveloper),
      alertLevel: parsed.alertLevel === "welcome" || parsed.alertLevel === "warning" || parsed.alertLevel === "alert" ? parsed.alertLevel : "safe",
      greeting: String(parsed.greeting || "\u062A\u0645 \u062A\u062D\u0644\u064A\u0644 \u0627\u0644\u0645\u0634\u0647\u062F \u0627\u0644\u0645\u0637\u0644\u0648\u0628 \u0628\u0646\u062C\u0627\u062D."),
      description: String(parsed.description || "\u0644\u0645 \u064A\u062A\u0645 \u062A\u062E\u0632\u064A\u0646 \u0627\u0644\u0635\u0648\u0631\u0629 \u0628\u0639\u062F \u0627\u0644\u062A\u062D\u0644\u064A\u0644."),
      model: usedModel
    });
  } catch (err) {
    console.error("[/api/vision/guard error]", err instanceof Error ? err.message : "unknown");
    const friendly = getFriendlyGeminiError(err);
    res.status(friendly.status).json({ error: friendly.message, code: friendly.code });
  }
});
app.post("/api/vision/describe", aiRateLimiter, async (req, res) => {
  try {
    if (!getServerApiKey()) {
      res.status(503).json({ error: "\u0645\u0641\u062A\u0627\u062D GEMINI_API_KEY \u063A\u064A\u0631 \u0645\u062A\u0648\u0641\u0631 \u062D\u0627\u0644\u064A\u0627\u064B \u0641\u064A \u0628\u064A\u0626\u0629 \u0627\u0644\u062E\u0627\u062F\u0645." });
      return;
    }
    const { liveFrame, knownFaces, question } = req.body ?? {};
    const liveImg = parseDataUrlImage(liveFrame);
    if (!liveImg) {
      res.status(400).json({ error: "\u0635\u0648\u0631\u0629 \u0627\u0644\u0643\u0627\u0645\u064A\u0631\u0627 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D\u0629 \u0623\u0648 \u062D\u062C\u0645\u0647\u0627 \u0643\u0628\u064A\u0631 \u062C\u062F\u0627\u064B." });
      return;
    }
    const safeKnown = [];
    if (Array.isArray(knownFaces)) {
      for (const item of knownFaces.slice(0, 6)) {
        if (!item || typeof item !== "object") continue;
        const name = String(item.name || "").trim().slice(0, 60);
        const relationRaw = item.relation;
        const relation = typeof relationRaw === "string" ? relationRaw.trim().slice(0, 60) : void 0;
        const parsed = parseDataUrlImage(item.photoDataUrl);
        if (!name || !parsed) continue;
        safeKnown.push({
          id: String(item.id || `kf_${safeKnown.length}`),
          name,
          relation,
          photoDataUrl: String(item.photoDataUrl),
          createdAt: Date.now(),
          parsed
        });
      }
    }
    const cleanQuestion = typeof question === "string" && question.trim() ? question.trim().slice(0, 400) : "\u062A\u0639\u0631\u0651\u0641 \u0639\u0644\u0649 \u0623\u064A \u0634\u062E\u0635 \u0638\u0627\u0647\u0631 \u0623\u0645\u0627\u0645 \u0627\u0644\u0643\u0627\u0645\u064A\u0631\u0627 \u0645\u0642\u0627\u0631\u0646\u0629 \u0628\u0627\u0644\u0635\u0648\u0631 \u0627\u0644\u0645\u0631\u062C\u0639\u064A\u0629 \u0625\u0646 \u0648\u062C\u062F\u062A\u060C \u0648\u0639\u062F\u0651\u062F \u0623\u0647\u0645 \u0627\u0644\u0623\u0634\u064A\u0627\u0621 \u0627\u0644\u062A\u064A \u062A\u0631\u0627\u0647\u0627 \u0641\u064A \u0627\u0644\u0645\u0643\u0627\u0646\u060C \u0648\u0623\u062C\u0628 \u0628\u0625\u064A\u062C\u0627\u0632 \u0628\u0627\u0644\u0644\u0647\u062C\u0629 \u0627\u0644\u0645\u0635\u0631\u064A\u0629.";
    const systemInstruction = buildVisionSystemPrompt(safeKnown);
    const interactionInput = [];
    const stdParts = [];
    for (let i = 0; i < safeKnown.length; i += 1) {
      const f = safeKnown[i];
      const label = `\u0627\u0644\u0635\u0648\u0631\u0629 \u0627\u0644\u0645\u0631\u062C\u0639\u064A\u0629 \u0631\u0642\u0645 ${i + 1}: ${f.name}${f.relation ? ` (${f.relation})` : ""}`;
      interactionInput.push({ type: "text", text: label });
      interactionInput.push({ type: "image", mime_type: f.parsed.mimeType, data: f.parsed.data });
      stdParts.push({ text: label });
      stdParts.push({ inlineData: { data: f.parsed.data, mimeType: f.parsed.mimeType } });
    }
    const liveLabel = `\u0627\u0644\u0644\u0642\u0637\u0629 \u0627\u0644\u062D\u0627\u0644\u064A\u0629 \u0627\u0644\u0645\u0628\u0627\u0634\u0631\u0629 \u0645\u0646 \u0627\u0644\u0643\u0627\u0645\u064A\u0631\u0627 \u2014 \u0633\u0624\u0627\u0644 \u0627\u0644\u0645\u0633\u062A\u062E\u062F\u0645: ${cleanQuestion}`;
    interactionInput.push({ type: "text", text: liveLabel });
    interactionInput.push({ type: "image", mime_type: liveImg.mimeType, data: liveImg.data });
    stdParts.push({ text: liveLabel });
    stdParts.push({ inlineData: { data: liveImg.data, mimeType: liveImg.mimeType } });
    const visionSchema = {
      type: "object",
      properties: {
        people: {
          type: "array",
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              matched: { type: "boolean" },
              confidence: { type: "string", enum: ["high", "medium", "low"] },
              position: { type: "string" }
            },
            required: ["name", "matched", "confidence"]
          }
        },
        objects: { type: "array", items: { type: "string" } },
        sceneDescription: { type: "string" },
        answer: { type: "string" },
        greeting: { type: "string" },
        alertLevel: { type: "string", enum: ["safe", "welcome", "warning", "alert"] }
      },
      required: ["people", "objects", "sceneDescription", "answer", "greeting", "alertLevel"]
    };
    const runStandardVision = async () => {
      const response = await getStandardAi().models.generateContent({
        model: TEXT_CHAT_MODEL,
        contents: [{ role: "user", parts: stdParts }],
        config: {
          systemInstruction,
          responseMimeType: "application/json"
        }
      });
      return { raw: response.text?.trim() || "{}", model: TEXT_CHAT_MODEL };
    };
    let rawJson = "{}";
    let usedModel = CHAT_MODEL;
    if (IS_VERCEL) {
      const std = await runStandardVision();
      rawJson = std.raw;
      usedModel = std.model;
    } else {
      try {
        const interaction = await getAi().interactions.create({
          model: CHAT_MODEL,
          input: interactionInput,
          system_instruction: systemInstruction,
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: visionSchema
          },
          store: false
        });
        rawJson = interaction.output_text?.trim() || "{}";
      } catch (primaryErr) {
        console.warn("[/api/vision/describe primary fallback]", primaryErr instanceof Error ? primaryErr.message : primaryErr);
        const std = await runStandardVision();
        rawJson = std.raw;
        usedModel = std.model;
      }
    }
    let parsedObj = {};
    try {
      parsedObj = JSON.parse(rawJson.replace(/^```json\s*/i, "").replace(/```\s*$/, "").trim());
    } catch {
      parsedObj = { sceneDescription: rawJson.slice(0, 400), answer: rawJson.slice(0, 500) };
    }
    const normalized = normalizeLiveVisionPayload({ ...parsedObj, model: usedModel });
    res.json({ ...normalized, updatedAt: Date.now() });
  } catch (err) {
    console.error("[/api/vision/describe error]", err instanceof Error ? err.message : "unknown");
    const friendly = getFriendlyGeminiError(err);
    res.status(friendly.status).json({ error: friendly.message, code: friendly.code });
  }
});
app.post("/api/diagnostics/live", diagRateLimiter, async (req, res) => {
  const { target, confirmedCostWarning } = req.body ?? {};
  if (confirmedCostWarning !== true) {
    res.status(400).json({ error: "\u064A\u062C\u0628 \u062A\u0623\u0643\u064A\u062F \u062A\u062D\u0630\u064A\u0631 \u0627\u0644\u062D\u0635\u0629 \u0648\u0627\u0644\u062A\u0643\u0644\u0641\u0629 \u0642\u0628\u0644 \u062A\u0634\u063A\u064A\u0644 \u0627\u0644\u0627\u062E\u062A\u0628\u0627\u0631 \u0627\u0644\u062D\u064A." });
    return;
  }
  const timestamp = (/* @__PURE__ */ new Date()).toISOString();
  if (!process.env.GEMINI_API_KEY) {
    res.status(503).json({
      ok: false,
      target: target === "tts" ? "tts" : "chat",
      model: target === "tts" ? TTS_MODEL : CHAT_MODEL,
      status: 503,
      latencyMs: 0,
      timestamp,
      summary: "\u0645\u0641\u062A\u0627\u062D GEMINI_API_KEY \u063A\u064A\u0631 \u0645\u062A\u0648\u0641\u0631 \u0641\u064A \u0628\u064A\u0626\u0629 \u0627\u0644\u062E\u0627\u062F\u0645.",
      suggestion: "\u0623\u0636\u0641 GEMINI_API_KEY \u0641\u064A Settings > Secrets \u0639\u0644\u0649 \u0627\u0644\u0645\u0646\u0635\u0629 \u0623\u0648 \u0645\u062A\u063A\u064A\u0631\u0627\u062A \u0628\u064A\u0626\u0629 Cloud Run."
    });
    return;
  }
  const started = Date.now();
  try {
    if (target === "tts") {
      const interaction2 = await getAudioAi().interactions.create({
        model: TTS_MODEL,
        input: [{ type: "text", text: "\u0627\u062E\u062A\u0628\u0627\u0631 \u0635\u0648\u062A\u064A \u0642\u0635\u064A\u0631" }],
        response_format: { type: "audio" },
        generation_config: { speech_config: [{ voice: "Puck" }] },
        store: false
      });
      const ok2 = Boolean(interaction2.output_audio?.data);
      res.json({
        ok: ok2,
        target: "tts",
        model: TTS_MODEL,
        status: ok2 ? 200 : 502,
        latencyMs: Date.now() - started,
        timestamp,
        summary: ok2 ? "\u062A\u0645 \u0627\u0633\u062A\u0644\u0627\u0645 \u0631\u062F \u0635\u0648\u062A\u064A \u0628\u0646\u062C\u0627\u062D \u0645\u0646 \u062E\u062F\u0645\u0629 Google TTS." : "\u0644\u0645 \u064A\u064F\u0639\u062F \u0627\u0644\u062E\u0627\u062F\u0645 \u0628\u064A\u0627\u0646\u0627\u062A \u0635\u0648\u062A\u064A\u0629.",
        suggestion: ok2 ? "\u0627\u0644\u062E\u062F\u0645\u0629 \u062C\u0627\u0647\u0632\u0629 \u0644\u0644\u0627\u0633\u062A\u062E\u062F\u0627\u0645." : "\u062A\u062D\u0642\u0642 \u0645\u0646 \u062A\u0641\u0639\u064A\u0644 \u0627\u0644\u0646\u0645\u0648\u0630\u062C \u0648\u062D\u0635\u0629 \u0627\u0644\u0645\u0634\u0631\u0648\u0639."
      });
      return;
    }
    if (IS_VERCEL) {
      const response = await getStandardAi().models.generateContent({
        model: TEXT_CHAT_MODEL,
        contents: "\u0623\u062C\u0628 \u0628\u0643\u0644\u0645\u0629 \u0648\u0627\u062D\u062F\u0629 \u0641\u0642\u0637: \u062C\u0627\u0647\u0632"
      });
      const ok2 = Boolean(response.text && response.text.trim().length > 0);
      res.json({
        ok: ok2,
        target: "chat",
        model: TEXT_CHAT_MODEL,
        status: ok2 ? 200 : 502,
        latencyMs: Date.now() - started,
        timestamp,
        summary: ok2 ? "\u062A\u0645 \u0627\u0644\u0627\u062A\u0635\u0627\u0644 \u0628\u0646\u0645\u0648\u0630\u062C Google Gemini \u0627\u0644\u0646\u0635\u064A \u0628\u0646\u062C\u0627\u062D." : "\u062A\u0645 \u0627\u0644\u0631\u062F \u0628\u062F\u0648\u0646 \u0646\u0635 \u0648\u0627\u0636\u062D.",
        suggestion: ok2 ? "\u0627\u0644\u062E\u062F\u0645\u0629 \u062C\u0627\u0647\u0632\u0629 \u0644\u0644\u0627\u0633\u062A\u062E\u062F\u0627\u0645." : "\u0631\u0627\u062C\u0639 \u0635\u0644\u0627\u062D\u064A\u0627\u062A \u0627\u0644\u0645\u0641\u062A\u0627\u062D \u0623\u0648 \u0627\u0644\u062D\u0635\u0629 \u0627\u0644\u0645\u062A\u0627\u062D\u0629."
      });
      return;
    }
    const interaction = await getAi().interactions.create({
      model: CHAT_MODEL,
      input: "\u0623\u062C\u0628 \u0628\u0643\u0644\u0645\u0629 \u0648\u0627\u062D\u062F\u0629 \u0641\u0642\u0637: \u062C\u0627\u0647\u0632",
      store: false
    });
    const ok = Boolean(interaction.output_text && interaction.output_text.trim().length > 0);
    res.json({
      ok,
      target: "chat",
      model: CHAT_MODEL,
      status: ok ? 200 : 502,
      latencyMs: Date.now() - started,
      timestamp,
      summary: ok ? "\u062A\u0645 \u0627\u0644\u0627\u062A\u0635\u0627\u0644 \u0628\u0646\u0645\u0648\u0630\u062C Google Gemini \u0627\u0644\u0646\u0635\u064A \u0628\u0646\u062C\u0627\u062D." : "\u062A\u0645 \u0627\u0644\u0631\u062F \u0628\u062F\u0648\u0646 \u0646\u0635 \u0648\u0627\u0636\u062D.",
      suggestion: ok ? "\u0627\u0644\u062E\u062F\u0645\u0629 \u062C\u0627\u0647\u0632\u0629 \u0644\u0644\u0627\u0633\u062A\u062E\u062F\u0627\u0645." : "\u0631\u0627\u062C\u0639 \u0635\u0644\u0627\u062D\u064A\u0627\u062A \u0627\u0644\u0645\u0641\u062A\u0627\u062D \u0623\u0648 \u0627\u0644\u062D\u0635\u0629 \u0627\u0644\u0645\u062A\u0627\u062D\u0629."
    });
  } catch (err) {
    const friendly = getFriendlyGeminiError(err);
    res.status(friendly.status).json({
      ok: false,
      target: target === "tts" ? "tts" : "chat",
      model: target === "tts" ? TTS_MODEL : CHAT_MODEL,
      status: friendly.status,
      latencyMs: Date.now() - started,
      timestamp,
      summary: friendly.message,
      suggestion: friendly.code === "QUOTA_EXCEEDED" ? "\u0627\u0646\u062A\u0638\u0631 \u0642\u0644\u064A\u0644\u0627\u064B \u0623\u0648 \u0631\u0627\u062C\u0639 \u062D\u062F\u0648\u062F \u0627\u0644\u0641\u0648\u062A\u0631\u0629 \u0648\u0627\u0644\u062D\u0635\u0629 (Billing / Quota) \u0641\u064A \u0645\u0634\u0631\u0648\u0639 Google Cloud." : friendly.code === "AUTH_OR_KEY_ERROR" ? "\u062A\u062D\u0642\u0642 \u0645\u0646 \u0635\u062D\u0629 \u0645\u0641\u062A\u0627\u062D GEMINI_API_KEY \u0648\u062A\u0641\u0639\u064A\u0644 Gemini API \u0639\u0644\u0649 \u0627\u0644\u0645\u0634\u0631\u0648\u0639." : "\u0623\u0639\u062F \u0627\u0644\u0645\u062D\u0627\u0648\u0644\u0629 \u0644\u0627\u062D\u0642\u0627\u064B \u0623\u0648 \u062A\u062D\u0642\u0642 \u0645\u0646 \u0627\u062A\u0635\u0627\u0644 \u0627\u0644\u062E\u0627\u062F\u0645."
    });
  }
});
app.all("/api/*", (_req, res) => {
  res.status(404).json({ error: "\u0645\u0633\u0627\u0631 \u0627\u0644\u062E\u062F\u0645\u0629 \u0627\u0644\u0645\u0637\u0644\u0648\u0628 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F." });
});
app.use((err, req, res, next) => {
  if (!req.path.startsWith("/api")) {
    next(err);
    return;
  }
  const e = err;
  const status = e?.status || e?.statusCode || 500;
  if (e?.type === "entity.too.large" || status === 413) {
    res.status(413).json({
      error: "\u062D\u062C\u0645 \u0627\u0644\u0635\u0648\u0631\u0629 \u0623\u0648 \u0627\u0644\u0645\u0644\u0641 \u0643\u0628\u064A\u0631 \u062C\u062F\u0627\u064B \u0639\u0644\u0649 \u0627\u0644\u062E\u0627\u062F\u0645. \u062C\u0631\u0651\u0628 \u0635\u0648\u0631\u0629 \u0623\u0635\u063A\u0631 \u0623\u0648 \u0641\u0639\u0651\u0644 VITE_GEMINI_API_KEY \u0639\u0644\u0649 Vercel \u0644\u0644\u062A\u0634\u063A\u064A\u0644 \u0627\u0644\u0645\u0628\u0627\u0634\u0631 \u0645\u0646 \u0627\u0644\u0645\u062A\u0635\u0641\u062D."
    });
    return;
  }
  if (e?.type === "entity.parse.failed") {
    res.status(400).json({ error: "\u0635\u064A\u063A\u0629 \u0627\u0644\u0637\u0644\u0628 \u0627\u0644\u0645\u0631\u0633\u0644\u0629 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D\u0629." });
    return;
  }
  console.error("[Express /api error]", e?.message || err);
  res.status(status >= 400 && status < 600 ? status : 500).json({
    error: "\u062D\u0635\u0644 \u062E\u0637\u0623 \u0641\u064A \u0627\u0644\u062E\u0627\u062F\u0645 \u0623\u062B\u0646\u0627\u0621 \u0645\u0639\u0627\u0644\u062C\u0629 \u0627\u0644\u0637\u0644\u0628. \u062D\u0627\u0648\u0644 \u0645\u0631\u0629 \u0623\u062E\u0631\u0649 \u0623\u0648 \u0631\u0627\u062C\u0639 \u0625\u0639\u062F\u0627\u062F\u0627\u062A \u0645\u0641\u0627\u062A\u064A\u062D Gemini."
  });
});
function setupWebSocketServer(server) {
  const wss = new WebSocketServer({
    server,
    path: "/ws/live",
    maxPayload: 2 * 1024 * 1024,
    verifyClient: ({ origin, req }) => isAllowedOrigin(origin, req.headers.host, req.headers["x-forwarded-host"])
  });
  wss.on("connection", (clientWs) => {
    let liveSession = null;
    let sessionReady = false;
    let closed = false;
    const safeSend = (payload) => {
      if (!closed && clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };
    const cleanupSession = async () => {
      sessionReady = false;
      const s = liveSession;
      liveSession = null;
      if (s) {
        try {
          s.close();
        } catch {
        }
      }
    };
    let latestDeviceContext = "";
    clientWs.on("message", async (rawData) => {
      if (closed) return;
      let msg;
      try {
        msg = JSON.parse(rawData.toString());
      } catch {
        safeSend({ type: "error", message: "\u0635\u064A\u063A\u0629 \u0627\u0644\u0631\u0633\u0627\u0644\u0629 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D\u0629." });
        return;
      }
      if (msg.type === "init") {
        if (!process.env.GEMINI_API_KEY) {
          safeSend({ type: "error", message: "\u0645\u0641\u062A\u0627\u062D GEMINI_API_KEY \u063A\u064A\u0631 \u0645\u062A\u0648\u0641\u0631 \u0641\u064A \u0628\u064A\u0626\u0629 \u0627\u0644\u062E\u0627\u062F\u0645." });
          return;
        }
        await cleanupSession();
        latestDeviceContext = typeof msg.deviceContext === "string" ? msg.deviceContext.slice(0, 2e3) : "";
        try {
          const systemInstruction = buildSaadounSystemPrompt({
            robotName: typeof msg.robotName === "string" ? msg.robotName.slice(0, 40) : void 0,
            userName: typeof msg.userName === "string" ? msg.userName.slice(0, 80) : void 0,
            memorySummary: typeof msg.memorySummary === "string" ? msg.memorySummary.slice(0, 2e3) : void 0,
            globalSystemPrompt: typeof msg.globalSystemPrompt === "string" ? msg.globalSystemPrompt.slice(0, 4e3) : void 0,
            userSystemPrompt: typeof msg.userSystemPrompt === "string" ? msg.userSystemPrompt.slice(0, 2e3) : void 0,
            deviceContext: latestDeviceContext,
            voiceMode: true
          });
          liveSession = await getLiveAi().live.connect({
            model: LIVE_MODEL,
            config: {
              responseModalities: [Modality.AUDIO],
              speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: sanitizeVoice(msg.voice) } } },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              systemInstruction,
              tools: buildLiveToolDeclarations(Type)
            },
            callbacks: {
              onopen: () => {
                sessionReady = true;
                safeSend({ type: "ready" });
              },
              onmessage: (message) => {
                if (message.toolCall?.functionCalls && message.toolCall.functionCalls.length > 0) {
                  const responses = [];
                  for (const fc of message.toolCall.functionCalls) {
                    const args = fc.args || {};
                    if (fc.name === "control_app") {
                      const parsed = parseControlAppToolCall(args);
                      if (parsed.button) {
                        safeSend({
                          type: "tool_call",
                          name: "control_app",
                          action: parsed.button.action,
                          target: parsed.button.target,
                          value: parsed.button.value
                        });
                      }
                      responses.push({
                        id: fc.id,
                        name: fc.name,
                        response: { result: parsed.resultMessage }
                      });
                    } else if (fc.name === "get_device_info") {
                      responses.push({
                        id: fc.id,
                        name: fc.name,
                        response: {
                          info: latestDeviceContext || "\u0645\u0639\u0644\u0648\u0645\u0627\u062A \u0627\u0644\u062C\u0647\u0627\u0632 \u063A\u064A\u0631 \u0645\u0631\u0633\u0644\u0629 \u062D\u0627\u0644\u064A\u0627\u064B."
                        }
                      });
                    }
                  }
                  if (responses.length > 0 && liveSession) {
                    try {
                      liveSession.sendToolResponse({ functionResponses: responses });
                    } catch {
                    }
                  }
                }
                const content = message.serverContent;
                if (!content) return;
                if (content.interrupted) safeSend({ type: "interrupted" });
                if (content.inputTranscription?.text) safeSend({ type: "input_transcript", text: content.inputTranscription.text });
                if (content.outputTranscription?.text) safeSend({ type: "output_transcript", text: content.outputTranscription.text });
                for (const part of content.modelTurn?.parts ?? []) {
                  if (part.inlineData?.data) safeSend({ type: "audio", data: part.inlineData.data });
                }
                if (content.turnComplete) safeSend({ type: "turn_complete" });
              },
              onerror: (err) => {
                console.error("[Gemini Live error]", err instanceof Error ? err.message : "unknown");
                safeSend({ type: "error", message: "\u0627\u0646\u0642\u0637\u0639 \u0627\u0644\u0627\u062A\u0635\u0627\u0644 \u0628\u0627\u0644\u0635\u0648\u062A \u0627\u0644\u062D\u064A \u0645\u0624\u0642\u062A\u0627\u064B. \u064A\u0645\u0643\u0646\u0643 \u0625\u0639\u0627\u062F\u0629 \u0627\u0644\u0645\u062D\u0627\u0648\u0644\u0629." });
              },
              onclose: () => {
                sessionReady = false;
                safeSend({ type: "closed" });
              }
            }
          });
        } catch (err) {
          console.error("[Gemini Live connect failed]", err instanceof Error ? err.message : "unknown");
          const friendly = getFriendlyGeminiError(err);
          safeSend({ type: "error", message: friendly.message });
        }
        return;
      }
      if (!liveSession || !sessionReady) return;
      if (msg.type === "audio" && typeof msg.data === "string" && msg.data.length > 0) {
        try {
          liveSession.sendRealtimeInput({ audio: { data: msg.data, mimeType: "audio/pcm;rate=16000" } });
        } catch {
        }
      } else if (msg.type === "video" && typeof msg.data === "string" && msg.data.length > 0) {
        try {
          liveSession.sendRealtimeInput({ video: { data: msg.data, mimeType: "image/jpeg" } });
        } catch {
        }
      } else if (msg.type === "text" && typeof msg.text === "string" && msg.text.trim().length > 0) {
        try {
          liveSession.sendRealtimeInput({ text: msg.text.trim().slice(0, 2e3) });
        } catch {
        }
      } else if (msg.type === "update_context") {
        if (typeof msg.deviceContext === "string") {
          latestDeviceContext = msg.deviceContext.slice(0, 2e3);
        }
        try {
          liveSession.sendContextUpdate({
            systemInstruction: buildSaadounSystemPrompt({
              robotName: typeof msg.robotName === "string" ? msg.robotName.slice(0, 40) : void 0,
              userName: typeof msg.userName === "string" ? msg.userName.slice(0, 80) : void 0,
              memorySummary: typeof msg.memorySummary === "string" ? msg.memorySummary.slice(0, 2e3) : void 0,
              globalSystemPrompt: typeof msg.globalSystemPrompt === "string" ? msg.globalSystemPrompt.slice(0, 4e3) : void 0,
              userSystemPrompt: typeof msg.userSystemPrompt === "string" ? msg.userSystemPrompt.slice(0, 2e3) : void 0,
              deviceContext: latestDeviceContext,
              voiceMode: true
            })
          });
        } catch {
        }
      } else if (msg.type === "stop") {
        await cleanupSession();
        safeSend({ type: "closed" });
      }
    });
    clientWs.on("close", () => {
      closed = true;
      void cleanupSession();
    });
    clientWs.on("error", () => {
      closed = true;
      void cleanupSession();
    });
  });
}
async function startServer() {
  const server = http.createServer(app);
  setupWebSocketServer(server);
  if (!IS_PROD && !IS_VERCEL) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === "false" ? void 0 : false
      },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    const staticDir = fs.existsSync(distDir) ? distDir : __dirname;
    app.use(
      express.static(staticDir, {
        setHeaders: (res, filePath) => {
          const base = path.basename(filePath);
          if (base === "index.html" || base === "sw.js") {
            res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
          }
        }
      })
    );
    app.get("*", (req, res, next) => {
      if (req.path.startsWith("/api/") || req.path.startsWith("/ws/")) {
        next();
        return;
      }
      res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
      res.sendFile(path.join(staticDir, "index.html"));
    });
  }
  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Saadoun server listening on http://localhost:${PORT} (${IS_PROD ? "production" : "development"})`);
  });
}
var isDirectExecution = (() => {
  try {
    const entry = process.argv[1];
    if (!entry) return false;
    return path.resolve(entry) === path.resolve(__filename);
  } catch {
    return false;
  }
})();
if (!IS_VERCEL && isDirectExecution) {
  startServer().catch((err) => {
    console.error("Failed to start server:", err);
    process.exit(1);
  });
}
var server_default = app;
export {
  app,
  server_default as default
};
