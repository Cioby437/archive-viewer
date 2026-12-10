(() => {
  const $ = id => document.getElementById(id);
  const EMOTIONS = ["Angry", "Disgusted", "Fearful", "Happy", "Neutral", "Sad", "Surprised"];
  const picture = name => `${name}.${name === "Fearful" ? "jpg" : "png"}`;
  const worker = new Worker("worker.js");
  const camera = $("camera"), photo = $("photo"), status = $("status"), small = document.createElement("canvas");
  let stream = null, run = 0, recent = [], misses = 0;

  for (const name of EMOTIONS) new Image().src = picture(name);
  const bars = EMOTIONS.map(name => {
    const bar = document.createElement("i"), cell = document.createElement("div"), label = document.createElement("span");
    label.textContent = name;
    cell.append(bar, label);
    $("scores").append(cell);
    return { cell, bar };
  });

  function look(source, sw, sh) {
    const scale = Math.min(1, 360 / Math.max(sw, sh)), w = Math.round(sw * scale), h = Math.round(sh * scale);
    small.width = w; small.height = h;
    const pen = small.getContext("2d", { willReadFrequently: true });
    pen.drawImage(source, 0, 0, w, h);
    const { data } = pen.getImageData(0, 0, w, h);
    return new Promise(done => {
      worker.onmessage = ({ data: result }) => done({ ...result, w, h });
      worker.postMessage({ pixels: data, w, h }, [data.buffer]);
    });
  }
  function frame(face, w, h, mirrored) {
    const box = $("box");
    box.hidden = !face;
    if (!face) return;
    const view = $("view"), fit = Math.min(view.clientWidth / w, view.clientHeight / h);
    const left = (view.clientWidth - w * fit) / 2, top = (view.clientHeight - h * fit) / 2;
    const [x, y, s] = face;
    Object.assign(box.style, { width: `${s * fit}px`, height: `${s * fit}px`, top: `${top + y * fit}px`, left: `${left + (mirrored ? w - x - s : x) * fit}px` });
  }
  function match(scores) {
    const best = scores.indexOf(Math.max(...scores)), name = EMOTIONS[best];
    bars.forEach(({ cell, bar }, i) => {
      bar.style.height = `${4 + scores[i] * 100}px`;
      cell.className = i === best ? "top" : "";
      cell.title = `${EMOTIONS[i]}: ${Math.round(scores[i] * 100)}%`;
    });
    if ($("emotion").textContent === name) return;
    $("emotion").textContent = name;
    $("match").src = picture(name);
    $("match").alt = `${name} hamster`;
  }

  async function watch(turn) {
    while (turn === run) {
      const result = await look(camera, camera.videoWidth, camera.videoHeight);
      if (turn !== run) return;
      if (result.failed) return fail();
      if (result.face) {
        misses = 0;
        // Average the last few looks, so the hamster doesn't flicker.
        recent = [...recent.slice(-3), result.scores];
        match(EMOTIONS.map((_, i) => recent.reduce((sum, s) => sum + s[i], 0) / recent.length));
        frame(result.face, result.w, result.h, true);
        status.textContent = "The hamster is copying you. The video stays on this device.";
      } else if (++misses > 3) {
        recent = [];
        frame(null);
        status.textContent = "No face found. Look straight at the camera, with light on your face.";
      }
      await new Promise(next => setTimeout(next, 60));
    }
  }
  function fail() {
    stop();
    status.textContent = "The emotion model didn't load. Reload the page to try again.";
  }
  function stop() {
    run++;
    stream?.getTracks().forEach(track => track.stop());
    stream = null; recent = []; misses = 0;
    camera.hidden = photo.hidden = true;
    camera.srcObject = null;
    $("start").hidden = false;
    $("controls").hidden = true;
    frame(null);
    status.textContent = "Pull a face and the hamster copies you. The video stays on this device.";
  }

  $("turn-on").onclick = async () => {
    if (!navigator.mediaDevices?.getUserMedia) { status.textContent = "This browser can't use a camera here. Use a photo instead."; return; }
    status.textContent = "Allow the camera when your browser asks.";
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 640 } } });
    } catch (error) {
      status.textContent = error.name === "NotFoundError" ? "No camera found. Use a photo instead." : "The camera is blocked. Allow it in your browser's site settings, or use a photo.";
      return;
    }
    camera.srcObject = stream;
    await camera.play();
    camera.hidden = false;
    $("start").hidden = true;
    $("controls").hidden = false;
    status.textContent = "Loading the emotion model (9 MB, first time only).";
    watch(++run);
  };
  $("turn-off").onclick = stop;

  $("file").onchange = async event => {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    let image;
    try { image = await createImageBitmap(file); } catch { status.textContent = "This photo couldn't be opened. Try a JPG or PNG."; return; }
    stop();
    const turn = ++run;
    const scale = Math.min(1, 1200 / Math.max(image.width, image.height));
    photo.width = image.width * scale; photo.height = image.height * scale;
    photo.getContext("2d").drawImage(image, 0, 0, photo.width, photo.height);
    photo.hidden = false;
    $("start").hidden = true;
    $("controls").hidden = false;
    status.textContent = "Looking for a face.";
    const result = await look(photo, photo.width, photo.height);
    if (turn !== run) return;
    if (result.failed) return fail();
    frame(result.face, result.w, result.h, false);
    if (!result.face) { status.textContent = "No face found. Press Stop and try a photo that looks straight at the camera."; return; }
    match(result.scores);
    status.textContent = "Here's your hamster. Press Stop to try another photo.";
  };
})();
