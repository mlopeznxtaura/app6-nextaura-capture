/**
 * app6.nextaura.fit — Dual-Feed runtime fixes (capture card / NearStream).
 * Audio: capture line-in ONLY — never merge laptop/webcam mic into instream.
 */
(function () {
  if (window.__app6CapturePatchV3) return;
  window.__app6CapturePatchV3 = true;

  const LOG = (...a) => console.log("[app6-capture-patch]", ...a);

  const BUILTIN_MIC =
    /realtek|microphone array|intel.*smart|built.?in|headset|airpods|jabra|logitech.*mic|default|communications|webcam.*mic/i;
  const CAPTURE_AUDIO =
    /nearstream|near stream|near hub|hdmi|line.?in|capture|elgato|avermedia|blackmagic|decklink|usb audio|digital audio|voicemeeter|virtual cable|game capture|aver cap|razer ripsaw/i;

  function cloneConstraints(c) {
    if (!c) return {};
    try {
      return structuredClone(c);
    } catch {
      return JSON.parse(JSON.stringify(c));
    }
  }

  function videoDeviceId(constraints) {
    const v = constraints?.video;
    if (!v) return "";
    if (typeof v === "string") return v;
    return v.deviceId?.exact || v.deviceId?.ideal || v.deviceId || "";
  }

  function labelKey(label) {
    return (label || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

  function isBuiltinMic(label) {
    return BUILTIN_MIC.test(label || "");
  }

  function isCaptureAudio(label) {
    if (!label || isBuiltinMic(label)) return false;
    return CAPTURE_AUDIO.test(label);
  }

  /** Only return audio input if it clearly belongs to the capture device — never default mic. */
  function pickPairedAudio(videoLabel, devices) {
    const inputs = devices.filter((d) => d.kind === "audioinput");
    const vl = videoLabel || "";

    if (/nearstream|near stream|near hub/i.test(vl)) {
      const m = inputs.find(
        (d) => /nearstream|near stream|near hub/i.test(d.label || "") && !isBuiltinMic(d.label),
      );
      return m || null;
    }

    const captureInputs = inputs.filter((d) => isCaptureAudio(d.label));
    const vk = labelKey(vl);
    const words = vk.split(" ").filter((w) => w.length > 3);
    const matched = captureInputs.find((d) => {
      const ak = labelKey(d.label);
      return words.some((w) => ak.includes(w));
    });
    return matched || null;
  }

  function stripMicTracks(stream) {
    if (!stream?.getAudioTracks) return;
    [...stream.getAudioTracks()].forEach((t) => {
      if (!isCaptureAudio(t.label)) {
        t.stop();
        stream.removeTrack(t);
        LOG("stripped non-capture audio", t.label || "(unlabeled)");
      }
    });
  }

  const audioRoutes = new WeakMap();

  function routeAudio(stream, videoEl) {
    const tracks = stream?.getAudioTracks?.().filter((t) => isCaptureAudio(t.label)) || [];
    if (!tracks.length || !videoEl || audioRoutes.has(videoEl)) return;

    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const mono = new MediaStream(tracks);
      const src = ctx.createMediaStreamSource(mono);
      src.connect(ctx.destination);
      audioRoutes.set(videoEl, { ctx, src });

      const resume = () => {
        if (ctx.state === "suspended") ctx.resume().catch(() => {});
      };
      resume();
      document.addEventListener("click", resume, { once: true, capture: true });
      LOG("Web Audio: capture line-in only", tracks.map((t) => t.label));
    } catch (err) {
      LOG("Web Audio failed", err);
    }
  }

  function wireVideo(videoEl) {
    if (!videoEl || videoEl.__app6Wired) return;
    videoEl.__app6Wired = true;

    const apply = () => {
      const stream = videoEl.srcObject;
      if (!stream) return;
      stripMicTracks(stream);
      const captureAudio = stream.getAudioTracks().filter((t) => isCaptureAudio(t.label));
      if (!captureAudio.length) return;
      videoEl.muted = false;
      videoEl.volume = 1;
      routeAudio(stream, videoEl);
      videoEl.play?.().catch(() => {});
    };

    videoEl.addEventListener("loadedmetadata", apply);
    videoEl.addEventListener("play", apply);
    apply();
  }

  function wireAllVideos() {
    document.querySelectorAll("video").forEach(wireVideo);
  }

  function fixLiveMirror() {
    document.querySelectorAll(".aspect-video").forEach((box) => {
      const canvas = box.querySelector("canvas");
      if (!canvas || canvas.style.display === "none") return;
      const cam = [...box.querySelectorAll("video")].find((v) => v.srcObject?.getVideoTracks?.().length);
      if (!cam) return;
      canvas.style.display = "none";
      cam.classList.remove("opacity-0", "pointer-events-none");
      cam.style.opacity = "1";
      cam.style.zIndex = "2";
      wireVideo(cam);
    });
  }

  function patchGetUserMedia() {
    if (!navigator.mediaDevices?.getUserMedia) return;
    const orig = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);

    navigator.mediaDevices.getUserMedia = async function (constraints) {
      const c = cloneConstraints(constraints);
      if (!c.video) return orig(c);

      const vid = videoDeviceId(c);
      const appWantsAudio = c.audio === true;

      // Never use audio:true — Chrome grabs the default laptop mic.
      const videoStream = await orig({ ...c, video: c.video, audio: false });

      if (!appWantsAudio) {
        return videoStream;
      }

      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const videoDev = devices.find((d) => d.kind === "videoinput" && d.deviceId === vid);
        const audioDev = pickPairedAudio(videoDev?.label || "", devices);

        if (!audioDev) {
          LOG("no capture-line-in found for", videoDev?.label, "— video only, mic NOT attached");
          return videoStream;
        }

        const audioStream = await orig({
          audio: {
            deviceId: { exact: audioDev.deviceId },
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
          },
          video: false,
        });

        audioStream.getAudioTracks().forEach((t) => {
          if (isCaptureAudio(t.label)) {
            videoStream.addTrack(t);
            LOG("merged capture audio", t.label);
          } else {
            t.stop();
            LOG("rejected audio track", t.label);
          }
        });
      } catch (err) {
        LOG("capture audio attach failed", err?.name || err);
      }

      stripMicTracks(videoStream);
      setTimeout(wireAllVideos, 100);
      return videoStream;
    };
  }

  function patchCanvasMirror() {
    const origGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, opts) {
      const ctx = origGetContext.call(this, type, opts);
      if (type !== "2d" || !ctx || ctx.__app6NoMirror) return ctx;
      ctx.__app6NoMirror = true;
      const origScale = ctx.scale.bind(ctx);
      ctx.scale = function (x, y) {
        if (x === -1 && y === 1) return;
        return origScale(x, y);
      };
      const origTranslate = ctx.translate.bind(ctx);
      ctx.translate = function (x, y) {
        if (y === 0 && x > 0) return;
        return origTranslate(x, y);
      };
      return ctx;
    };
  }

  patchGetUserMedia();
  patchCanvasMirror();

  const tick = () => {
    fixLiveMirror();
    wireAllVideos();
  };
  tick();
  setInterval(tick, 500);

  new MutationObserver(tick).observe(document.documentElement, { childList: true, subtree: true });

  LOG("v3 loaded — capture line-in only, mic stripped");
})();
