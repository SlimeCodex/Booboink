// The two counters, boinks and jiggles: reads the site's totals, shows them on the tags at the right edge, hears
// them change over one open stream, and sends this page's own in batches, with the buttons it used. Where no counter
// service answers (a download, python serve.py) the tags count this tab alone and nothing is sent.
const COUNTS = "api/counts", LIVE = "api/counts/live", SEND_EVERY_MS = 1000;
const SLIDE_MS = 450, POP_MS = 220, POP_PX = 8;

const tags = { boinks: document.getElementById("boinks"), jiggles: document.getElementById("jiggles") };
// known is the site's totals as shown. A batch is what goes to the site: boinks, of which touch were made by a
// finger and hard were hard ones, jiggles, and buttons. unsent is still filling; flying is on its way.
const empty = () => ({ boinks: 0, touch: 0, hard: 0, jiggles: 0, buttons: [] });
let known = null, unsent = empty(), flying = null;
const used = new Set();
// heard is the highest totals the stream has told. A total only rises, so the highest is the newest.
const heard = { boinks: 0, jiggles: 0 };
let stream = null, local = false;

function show() {
  if (!known) return;
  for (const name in tags) {
    const mine = unsent[name] + (flying?.[name] ?? 0);
    tags[name].firstElementChild.textContent = (known[name] + mine).toLocaleString("en-US");
  }
}

async function ask(options) {
  const reply = await fetch(COUNTS, options);
  // 404 means no service lives here. One that is down answers 502 through the web server.
  if (!reply.ok) throw Object.assign(new Error(`${COUNTS}: ${reply.status}`), { absent: reply.status === 404 });
  return reply.json();
}

function pop(tag) {
  tag.animate([{ transform: `translateX(-${POP_PX}px)` }, { transform: "none" }],
              { duration: POP_MS, easing: "ease-out" });
}

export function addBoink(hard, touch) {
  unsent.boinks++;
  if (hard) unsent.hard++;
  if (touch) unsent.touch++;
  show();
  pop(tags.boinks);
}

export function addJiggle() {
  unsent.jiggles++;
  show();
  pop(tags.jiggles);
}

// A button counts once per page, however often it is pressed. counter/stats.go lists the names it accepts.
export function addButton(name) {
  if (used.has(name)) return;
  used.add(name);
  unsent.buttons.push(name);
}

function nothingToSend() {
  return unsent.boinks + unsent.jiggles + unsent.buttons.length === 0;
}

function take() {
  const batch = unsent;
  unsent = empty();
  return batch;
}

// The newest of what the site has said, by reply or by stream.
function latest(told) {
  return { boinks: Math.max(told.boinks, heard.boinks), jiggles: Math.max(told.jiggles, heard.jiggles) };
}

async function send() {
  if (local || nothingToSend() || flying) return;
  flying = take();
  let told = known;
  try {
    told = await ask({ method: "POST", body: JSON.stringify(flying) });
  } catch {
    const { buttons, ...numbers } = flying;
    for (const key in numbers) unsent[key] += numbers[key];
    unsent.buttons.push(...buttons);
  }
  flying = null;
  known = latest(told);
  show();
}

function listen() {
  stream = new EventSource(LIVE);
  stream.onmessage = (e) => {
    Object.assign(heard, latest(JSON.parse(e.data)));
    // The site may already count a batch that is still flying here: wait for its reply, or it shows twice.
    if (flying) return;
    known = latest(known);
    show();
  };
}

function reveal(totals) {
  known = totals;
  show();
  for (const tag of Object.values(tags)) {
    tag.hidden = false;
    tag.animate([{ transform: "translateX(100%)" }, { transform: "none" }], { duration: SLIDE_MS, easing: "ease-out" });
  }
}

ask().then((totals) => {
  reveal(totals);
  listen();
}, (error) => {
  if (!error.absent) return;
  local = true;
  // The privacy card shows the text for a page that sends nothing.
  document.documentElement.dataset.counts = "local";
  reveal({ boinks: 0, jiggles: 0 });
});
setInterval(send, SEND_EVERY_MS);
addEventListener("visibilitychange", () => {
  if (local) return;
  if (document.visibilityState !== "hidden") {
    if (known && !stream) listen();
    return;
  }
  // A page in the background needs no stream. It may also never run again, and a beacon is the one request that
  // still leaves.
  stream?.close();
  stream = null;
  if (nothingToSend()) return;
  const batch = take();
  if (!navigator.sendBeacon(COUNTS, JSON.stringify(batch))) unsent = batch;
});
