import type { ModeConfig } from "./types";

export function renderHtml(initialMode: ModeConfig): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>pxlpop</title>
    <style>
      :root {
        color-scheme: dark;
        --bg: ${initialMode.background};
        --glow: ${initialMode.glow};
        --pixel-size: ${initialMode.pixelSize}px;
        --cam-x: 0px;
        --cam-y: 0px;
      }

      * {
        box-sizing: border-box;
      }

      html,
      body {
        margin: 0;
        min-height: 100%;
      }

      body {
        min-height: 100vh;
        overflow: hidden;
        cursor: none;
        background:
          radial-gradient(circle at calc(50% + var(--cam-x)) calc(50% + var(--cam-y)), var(--glow), transparent 18vmin),
          radial-gradient(circle at calc(50% + var(--cam-x)) calc(50% + var(--cam-y)), #101010 0%, var(--bg) 55%);
      }

      .stage {
        position: relative;
        width: 100vw;
        height: 100vh;
        cursor: none;
        touch-action: none;
      }

      .ads {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        pointer-events: none;
      }

      .pixel {
        position: absolute;
        left: 50%;
        top: 50%;
        width: var(--pixel-size);
        height: var(--pixel-size);
        margin-left: calc(var(--pixel-size) / -2);
        margin-top: calc(var(--pixel-size) / -2);
        transform-origin: center;
        box-shadow:
          0 0 0 1px currentColor,
          0 0 10px 2px color-mix(in srgb, currentColor 55%, transparent),
          0 0 28px 10px color-mix(in srgb, currentColor 20%, transparent);
        animation: hum 3.2s ease-in-out infinite;
        image-rendering: pixelated;
      }

      .trail {
        position: absolute;
        left: 50%;
        top: 50%;
        width: var(--pixel-size);
        height: var(--pixel-size);
        margin-left: calc(var(--pixel-size) / -2);
        margin-top: calc(var(--pixel-size) / -2);
        pointer-events: none;
        opacity: var(--trail-opacity, 0.3);
        box-shadow:
          0 0 0 1px currentColor,
          0 0 8px 2px color-mix(in srgb, currentColor 45%, transparent);
        transform: scale(var(--trail-scale, 1));
        image-rendering: pixelated;
      }

      .pixel.self {
        z-index: 1;
      }

      @keyframes hum {
        0%,
        100% {
          transform: scale(1);
          opacity: 0.85;
        }

        50% {
          transform: scale(1.2);
          opacity: 1;
        }
      }
    </style>
  </head>
  <body>
    <main class="stage" aria-label="A field of player pixels">
      <canvas class="ads" aria-hidden="true"></canvas>
    </main>
    <script>
      const initialMode = ${JSON.stringify(initialMode)};
      const clamp = (value, min, max) => Math.min(Math.max(value, min), max);
      const arena = document.querySelector(".stage");
      const adsCanvas = document.querySelector(".ads");
      const adsContext = adsCanvas.getContext("2d");
      const tickRate = 16;
      const advertImages = new Map();
      const pixels = new Map();
      const playerStates = new Map();
      const advertStates = new Map();
      const trails = new Map();
      const pressedKeys = new Set();
      const activeCollisions = new Set();
      let selfId = null;
      let socket;
      let movementLoop = null;
      let trailAnimationFrame = null;
      let audioContext = null;
      let draggingPointerId = null;
      let panPointerId = null;
      let panStartX = 0;
      let panStartY = 0;
      let panStartCamX = 0;
      let panStartCamY = 0;
      let cameraX = 0;
      let cameraY = 0;
      let currentMode = initialMode;
      const controls = {
        down: ["ArrowDown", "KeyS"],
        left: ["ArrowLeft", "KeyA"],
        right: ["ArrowRight", "KeyD"],
        up: ["ArrowUp", "KeyW"]
      };

      const applyMode = (mode) => {
        if (currentMode && currentMode.id === mode.id) {
          return;
        }

        currentMode = mode;
        document.documentElement.style.setProperty("--bg", mode.background);
        document.documentElement.style.setProperty("--glow", mode.glow);
        document.documentElement.style.setProperty("--pixel-size", mode.pixelSize + "px");
        document.title = "pxlpop - " + mode.name;
        renderAds();
      };

      const fitAdsCanvas = () => {
        const rect = arena.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        adsCanvas.width = Math.max(1, Math.round(rect.width * dpr));
        adsCanvas.height = Math.max(1, Math.round(rect.height * dpr));
        adsContext.setTransform(dpr, 0, 0, dpr, 0, 0);
        renderAds();
      };

      // Cached removed Sets keyed by advert id — rebuilt only when the removed list changes.
      // Appearance animation: maps advert id → timestamp when it first appeared.
      const advertAppearTimes = new Map();
      const AD_APPEAR_DURATION = 500;
      const advertRemovedSets = new Map();

      const renderAds = () => {
        if (!adsContext) {
          return;
        }

        const width = arena.clientWidth;
        const height = arena.clientHeight;
        adsContext.clearRect(0, 0, width, height);

        for (const advert of advertStates.values()) {
          const cellSize = currentMode.pixelSize;
          const left = width / 2 + cameraX + advert.x;
          const top = height / 2 + cameraY + advert.y;
          const removed = advertRemovedSets.get(advert.id);
          const image = advertImages.get(advert.imagePath);

          const appearTime = advertAppearTimes.get(advert.id);
          const appearT = appearTime
            ? Math.min(1, (Date.now() - appearTime) / AD_APPEAR_DURATION)
            : 1;

          if (appearT < 1) {
            const scale = 0.6 + appearT * 0.4;
            const cx = left + advert.width / 2;
            const cy = top + advert.height / 2;
            adsContext.save();
            adsContext.globalAlpha = appearT;
            adsContext.translate(cx, cy);
            adsContext.scale(scale, scale);
            adsContext.translate(-cx, -cy);
          }

          if (image && image.complete && image.naturalWidth > 0) {
            adsContext.drawImage(image, left, top, advert.width, advert.height);
          } else {
            adsContext.fillStyle = advert.color;
            adsContext.fillRect(left, top, advert.width, advert.height);
          }

          if (appearT < 1) {
            adsContext.restore();
          }

          if (removed && appearT === 1 && removed.size > 0) {
            adsContext.fillStyle = "rgba(0, 0, 0, 0.75)";

            for (const key of removed) {
              const colonIndex = key.indexOf(":");
              const col = Number(key.slice(0, colonIndex));
              const row = Number(key.slice(colonIndex + 1));
              adsContext.fillRect(left + col * cellSize, top + row * cellSize, cellSize, cellSize);
            }
          }
        }

        // Off-screen advert edge indicators
        const margin = 40;

        for (const advert of advertStates.values()) {
          const left = width / 2 + cameraX + advert.x;
          const top = height / 2 + cameraY + advert.y;
          const right = left + advert.width;
          const bottom = top + advert.height;
          const offLeft = right < 0;
          const offRight = left > width;
          const offTop = bottom < 0;
          const offBottom = top > height;

          if (!offLeft && !offRight && !offTop && !offBottom) {
            continue;
          }

          const color = advert.color;
          const colorSolid = color.replace("0.85", "0.55");
          const colorFade = color.replace("0.85", "0");
          const cy = clamp((top + bottom) / 2, 0, height);
          const cx = clamp((left + right) / 2, 0, width);
          const radiusH = Math.max(20, advert.height / 2);
          const radiusW = Math.max(20, advert.width / 2);

          const drawSemicircle = (ox, oy, radius, startAngle, endAngle) => {
            const grad = adsContext.createRadialGradient(ox, oy, 0, ox, oy, radius);
            grad.addColorStop(0, colorSolid);
            grad.addColorStop(1, colorFade);
            adsContext.fillStyle = grad;
            adsContext.beginPath();
            adsContext.moveTo(ox, oy);
            adsContext.arc(ox, oy, radius, startAngle, endAngle);
            adsContext.closePath();
            adsContext.fill();
          };

          if (offLeft)   drawSemicircle(0,     cy, radiusH, -Math.PI / 2, Math.PI / 2);
          if (offRight)  drawSemicircle(width,  cy, radiusH,  Math.PI / 2, Math.PI * 1.5);
          if (offTop)    drawSemicircle(cx,     0,  radiusW,  0,           Math.PI);
          if (offBottom) drawSemicircle(cx, height,  radiusW, -Math.PI,    0);
        }
      };

      const ensureAdvertImage = (path) => {
        let image = advertImages.get(path);

        if (image) {
          return image;
        }

        image = new Image();
        image.addEventListener("load", renderAds);
        image.src = path;
        advertImages.set(path, image);
        return image;
      };

      const upsertPixel = (player) => {
        let pixel = pixels.get(player.id);
        let trailNodes = trails.get(player.id);

        if (!pixel) {
          pixel = document.createElement("div");
          pixel.className = "pixel";
          pixel.dataset.playerId = player.id;
          arena.appendChild(pixel);
          pixels.set(player.id, pixel);
        }

        if (!trailNodes) {
          trailNodes = [];
          for (let index = 0; index < 6; index += 1) {
            const trail = document.createElement("div");
            trail.className = "trail";
            trail.style.setProperty("--trail-opacity", String(Math.max(0.08, 0.42 - index * 0.06)));
            trail.style.setProperty("--trail-scale", String(Math.max(0.35, 1 - index * 0.08)));
            arena.appendChild(trail);
            trailNodes.push({
              element: trail,
              x: player.x,
              y: player.y
            });
          }
          trails.set(player.id, trailNodes);
        }

        for (const node of trailNodes) {
          node.element.style.color = player.color;
        }

        pixel.style.color = player.color;
        pixel.style.translate = (player.x + cameraX) + "px " + (player.y + cameraY) + "px";
        pixel.classList.toggle("self", player.id === selfId);
      };

      const syncAds = (ads) => {
        const liveIds = new Set(ads.map((advert) => advert.id));
        let adsChanged = false;

        for (const advert of ads) {
          const prev = advertStates.get(advert.id);
          const sameAd = prev && prev.imagePath === advert.imagePath;
          const prevRemovedSet = sameAd ? advertRemovedSets.get(advert.id) : null;
          const prevRemovedSize = prevRemovedSet ? prevRemovedSet.size : 0;
          const advertChanged = !sameAd || advert.removed.length !== prevRemovedSize;

          if (advertChanged) {
            adsChanged = true;
            advertRemovedSets.set(advert.id, new Set(advert.removed));

            if (!sameAd) {
              advertAppearTimes.set(advert.id, Date.now());
            }
          }

          advertStates.set(advert.id, advert);
          ensureAdvertImage(advert.imagePath);
        }

        for (const id of advertStates.keys()) {
          if (!liveIds.has(id)) {
            advertStates.delete(id);
            advertRemovedSets.delete(id);
            advertAppearTimes.delete(id);
            adsChanged = true;
          }
        }

        if (adsChanged) {
          renderAds();
        }
      };

      const syncPlayers = (players) => {
        const liveIds = new Set(players.map((player) => player.id));

        for (const player of players) {
          playerStates.set(player.id, player);
          upsertPixel(player);
        }

        for (const [id, pixel] of pixels) {
          if (!liveIds.has(id)) {
            pixel.remove();
            pixels.delete(id);
            playerStates.delete(id);
            const trailNodes = trails.get(id);
            if (trailNodes) {
              for (const node of trailNodes) {
                node.element.remove();
              }
              trails.delete(id);
            }
          }
        }

        syncCollisions(players);
      };

      const animateFrame = () => {
        // Trails
        for (const [id, trailNodes] of trails) {
          const player = playerStates.get(id);

          if (!player) {
            continue;
          }

          let previousX = player.x;
          let previousY = player.y;

          for (const node of trailNodes) {
            const nextX = node.x + (previousX - node.x) * currentMode.trailFollow;
            const nextY = node.y + (previousY - node.y) * currentMode.trailFollow;
            node.x = nextX;
            node.y = nextY;
            node.element.style.translate = (nextX + cameraX) + "px " + (nextY + cameraY) + "px";
            previousX = nextX;
            previousY = nextY;
          }
        }

        if (advertAppearTimes.size > 0) {
          const now = Date.now();
          let anyActive = false;

          for (const [id, appearTime] of advertAppearTimes) {
            if (now - appearTime < AD_APPEAR_DURATION) {
              anyActive = true;
            } else {
              advertAppearTimes.delete(id);
            }
          }

          if (anyActive) {
            renderAds();
          }
        }

        trailAnimationFrame = window.requestAnimationFrame(animateFrame);
      };

      const getAudioContext = () => {
        if (!audioContext) {
          const AudioContextClass = window.AudioContext || window.webkitAudioContext;
          if (!AudioContextClass) {
            return null;
          }
          audioContext = new AudioContextClass();
        }

        if (audioContext.state === "suspended") {
          audioContext.resume().catch(() => {});
        }

        return audioContext;
      };

      const playerTone = (id) => {
        let hash = 0;

        for (let index = 0; index < id.length; index += 1) {
          hash = (hash * 31 + id.charCodeAt(index)) >>> 0;
        }

        return 660 + (hash % 720);
      };

      const playChirp = (firstId, secondId) => {
        const context = getAudioContext();

        if (!context) {
          return;
        }

        const now = context.currentTime;
        const tones = [playerTone(firstId), playerTone(secondId)];

        for (const [index, tone] of tones.entries()) {
          const oscillator = context.createOscillator();
          const gain = context.createGain();
          const start = now + index * 0.012;
          const end = start + 0.085;

          oscillator.type = index === 0 ? "triangle" : "sine";
          oscillator.frequency.setValueAtTime(tone, start);
          oscillator.frequency.exponentialRampToValueAtTime(Math.max(220, tone * 0.82), end);

          gain.gain.setValueAtTime(0.0001, start);
          gain.gain.exponentialRampToValueAtTime(0.024, start + 0.01);
          gain.gain.exponentialRampToValueAtTime(0.0001, end);

          oscillator.connect(gain);
          gain.connect(context.destination);
          oscillator.start(start);
          oscillator.stop(end);
        }
      };

      const collisionKey = (firstId, secondId) => {
        return firstId < secondId ? firstId + ":" + secondId : secondId + ":" + firstId;
      };

      const syncCollisions = (players) => {
        const nextCollisions = new Set();

        for (let index = 0; index < players.length; index += 1) {
          const first = players[index];

          for (let inner = index + 1; inner < players.length; inner += 1) {
            const second = players[inner];
            const dx = first.x - second.x;
            const dy = first.y - second.y;

            if (Math.abs(dx) <= currentMode.collisionDistance && Math.abs(dy) <= currentMode.collisionDistance) {
              const key = collisionKey(first.id, second.id);
              nextCollisions.add(key);

              if (!activeCollisions.has(key)) {
                playChirp(first.id, second.id);
              }
            }
          }
        }

        activeCollisions.clear();
        for (const key of nextCollisions) {
          activeCollisions.add(key);
        }
      };

      const connect = () => {
        socket = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/websocket");

        socket.addEventListener("message", (event) => {
          let message;

          try {
            message = JSON.parse(event.data);
          } catch {
            return;
          }

          if (message.type === "welcome") {
            selfId = message.id;
            applyMode(message.mode);
            syncAds(message.ads);
            syncPlayers(message.players);
          } else if (message.type === "state") {
            applyMode(message.mode);
            syncAds(message.ads);
            syncPlayers(message.players);
          }
        });

        socket.addEventListener("close", () => {
          window.setTimeout(connect, 500);
        });
      };

      const sendMove = (dx, dy) => {
        if (!socket || socket.readyState !== WebSocket.OPEN) {
          return;
        }

        socket.send(JSON.stringify({ type: "move", dx, dy }));
      };

      const sendPosition = (x, y) => {
        if (!socket || socket.readyState !== WebSocket.OPEN) {
          return;
        }

        socket.send(JSON.stringify({ type: "position", x, y }));
      };

      const pointerToArenaPosition = (event) => {
        const rect = arena.getBoundingClientRect();
        return {
          x: Math.round(event.clientX - rect.left - rect.width / 2 - cameraX),
          y: Math.round(event.clientY - rect.top - rect.height / 2 - cameraY)
        };
      };

      const hasAnyKey = (codes) => {
        return codes.some((code) => pressedKeys.has(code));
      };

      const axis = (negativeCodes, positiveCodes) => {
        const negative = hasAnyKey(negativeCodes) ? -1 : 0;
        const positive = hasAnyKey(positiveCodes) ? 1 : 0;
        return negative + positive;
      };

      const tickMovement = () => {
        const keyDx = axis(controls.left, controls.right);
        const keyDy = axis(controls.up, controls.down);

        if (keyDx !== 0 || keyDy !== 0) {
          sendMove(keyDx * currentMode.step, keyDy * currentMode.step);
          return;
        }

        // No keys held — continue in the last server-confirmed direction (bounce physics).
        const self = selfId ? playerStates.get(selfId) : null;

        if (self && (self.lastDx !== 0 || self.lastDy !== 0)) {
          sendMove(self.lastDx, self.lastDy);
          return;
        }

        // Nothing to send — mouse control reset velocity, stop the loop.
        stopMovementLoop();
      };

      const startMovementLoop = () => {
        if (movementLoop !== null) {
          return;
        }

        tickMovement();
        movementLoop = window.setInterval(tickMovement, tickRate);
      };

      const stopMovementLoop = () => {
        if (movementLoop === null) {
          return;
        }

        // Keep the loop alive if the player still has velocity (bounce in progress).
        const self = selfId ? playerStates.get(selfId) : null;
        const hasVelocity = self !== null && self !== undefined && (self.lastDx !== 0 || self.lastDy !== 0);

        if (pressedKeys.size > 0 || hasVelocity) {
          return;
        }

        window.clearInterval(movementLoop);
        movementLoop = null;
      };

      window.addEventListener("keydown", (event) => {
        const key = event.code;

        if (
          key === "ArrowUp" ||
          key === "KeyW" ||
          key === "ArrowDown" ||
          key === "KeyS" ||
          key === "ArrowLeft" ||
          key === "KeyA" ||
          key === "ArrowRight" ||
          key === "KeyD"
        ) {
          event.preventDefault();
          pressedKeys.add(key);
          startMovementLoop();
        }
      });

      window.addEventListener("keyup", (event) => {
        const key = event.code;

        if (pressedKeys.has(key)) {
          pressedKeys.delete(key);
          stopMovementLoop();
        }
      });

      window.addEventListener("blur", () => {
        pressedKeys.clear();
        stopMovementLoop();
        draggingPointerId = null;
        panPointerId = null;
      });

      window.addEventListener("resize", fitAdsCanvas);

      arena.addEventListener("contextmenu", (event) => event.preventDefault());

      arena.addEventListener("pointerdown", (event) => {
        event.preventDefault();

        if (event.button === 2 || event.button === 1) {
          panPointerId = event.pointerId;
          panStartX = event.clientX;
          panStartY = event.clientY;
          panStartCamX = cameraX;
          panStartCamY = cameraY;
          arena.setPointerCapture(event.pointerId);
          arena.style.cursor = "grabbing";
          return;
        }

        draggingPointerId = event.pointerId;
        arena.setPointerCapture(event.pointerId);
        const position = pointerToArenaPosition(event);
        sendPosition(position.x, position.y);
      });

      arena.addEventListener("pointermove", (event) => {
        if (event.pointerId === panPointerId) {
          cameraX = clamp(panStartCamX + (event.clientX - panStartX), -960, 960);
          cameraY = clamp(panStartCamY + (event.clientY - panStartY), -540, 540);
          document.documentElement.style.setProperty("--cam-x", cameraX + "px");
          document.documentElement.style.setProperty("--cam-y", cameraY + "px");
          renderAds();
          for (const [id, pixel] of pixels) {
            const player = playerStates.get(id);
            if (player) {
              pixel.style.translate = (player.x + cameraX) + "px " + (player.y + cameraY) + "px";
            }
          }
          return;
        }

        if (event.pointerType === "mouse" || draggingPointerId === event.pointerId) {
          event.preventDefault();
          const position = pointerToArenaPosition(event);
          sendPosition(position.x, position.y);
        }
      });

      const stopDragging = (event) => {
        if (event.pointerId === panPointerId) {
          if (arena.hasPointerCapture(event.pointerId)) {
            arena.releasePointerCapture(event.pointerId);
          }
          panPointerId = null;
          arena.style.cursor = "";
          return;
        }

        if (draggingPointerId !== event.pointerId) {
          return;
        }

        if (arena.hasPointerCapture(event.pointerId)) {
          arena.releasePointerCapture(event.pointerId);
        }

        draggingPointerId = null;
      };

      arena.addEventListener("pointerup", stopDragging);
      arena.addEventListener("pointercancel", stopDragging);
      arena.addEventListener("lostpointercapture", (event) => {
        if (event.pointerId === panPointerId) {
          panPointerId = null;
        } else if (draggingPointerId === event.pointerId) {
          draggingPointerId = null;
        }
      });

      applyMode(initialMode);
      fitAdsCanvas();
      trailAnimationFrame = window.requestAnimationFrame(animateFrame);
      connect();
    </script>
  </body>
</html>`;
}
