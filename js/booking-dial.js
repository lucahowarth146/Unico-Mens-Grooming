// The "Our services" section: the price list, and beside it the booking panel with the
// round time dial (shaped like the ring in the logo). Uses the same helpers as the rest of the site.
import { sb, $, $$, el, gbp, shopNow, addDays, dayOfWeek, hoursFor, prettyDate, fmtTime,
  fetchBusy, freeBarbers, availableTimes, notify, uuid } from "./lib.js";
import { BOOKING_DAYS_AHEAD, SLOT_STEP_MINUTES } from "./config.js";

let D = { settings: {}, services: [], barbers: [] }, live = false;
const st = { service: null, barber: "any", date: null, time: null, view: "when" };
const busy = {};                                        // date -> { ok, busy }
const svc = () => D.services.find(s => s.id === st.service);
const person = id => D.barbers.find(b => b.id === id);
const phone = () => D.settings.phone || "the shop";
const narrow = () => matchMedia("(max-width:960px)").matches;

/* ---------- the price list ---------- */
function list() {
  $("#bkList").replaceChildren(...[...new Set(D.services.map(x => x.category || "Other"))].flatMap(c => [el("h3", {}, c),
    ...D.services.filter(x => (x.category || "Other") === c).map(x => el("button", { class: "bk-svc", type: "button", "data-s": x.id, onclick: () => pick(x.id) },
      el("b", {}, x.name), el("small", {}, x.duration + " min"), el("span", { class: "pr" }, gbp(x.price)), x.description ? el("small", { class: "ds" }, x.description) : null))]));
  if (!D.services.length) $("#bkList").replaceChildren(el("p", { class: "bk-note" }, "Services will appear here soon."));
}

/* ---------- the appointment dial ----------
   The ring is one working day. The upper half is the first half of the day, the lower half the second,
   split by the same 45 degree cut as the ring in the logo. */
const GAP = 4.3, RAD = 120;
const angle = (m, h) => { const t = (m - h.open) / (h.close - h.open) * 2; return t <= 1 ? -45 + GAP + t * (180 - 2 * GAP) : 135 + GAP + (t - 1) * (180 - 2 * GAP); };
const at = (deg, r) => { const a = (deg - 90) * Math.PI / 180; return [(Math.cos(a) * r).toFixed(2), (Math.sin(a) * r).toFixed(2)]; };
const minuteAt = (deg, h) => {
  let d = ((deg + 45) % 360 + 360) % 360; const half = d < 180 ? 0 : 1; d -= half * 180;
  return h.open + (half + Math.min(1, Math.max(0, (d - GAP) / (180 - 2 * GAP)))) / 2 * (h.close - h.open);
};
const range = d => hoursFor(D.settings, d);
const times = d => {
  const s = svc(); if (!s || !d || !busy[d]) return [];
  return availableTimes({ settings: D.settings, dateStr: d, dur: s.duration, barbers: D.barbers, busy: busy[d].busy, wanted: st.barber });
};
async function load(d, force) {
  if (busy[d] && !force) return;
  busy[d] = live ? await fetchBusy(d) : { ok: true, busy: [] };
}
const usable = d => { const h = range(d), n = shopNow(); return h && (d > n.date || n.minutes + 30 + (svc()?.duration || 0) <= h.close); };
const nearest = (l, m) => l.reduce((a, b) => Math.abs(b - m) < Math.abs(a - m) ? b : a, l[0]);

let run = 0;
async function draw() {
  const mine = ++run, today = shopNow().date, days = Array.from({ length: BOOKING_DAYS_AHEAD }, (_, i) => addDays(today, i));
  if (!svc()) st.service = (D.services.find(s => s.name === "Skin Fade") || D.services[0])?.id;
  if (!st.date || !usable(st.date)) st.date = days.find(usable) || null;
  $$(".bk-svc").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.s === st.service)));
  $("#bkSeg").replaceChildren(...[{ id: "any", name: "First free" }, ...D.barbers].map(b => el("button", { type: "button", "aria-pressed": String(st.barber === b.id), onclick: () => { st.barber = b.id; draw(); keep("#bkSeg"); } }, b.name)));
  const strip = $("#bkDays"), x = strip.scrollLeft;
  strip.replaceChildren(...days.map((d, i) => { const n = Number(d.slice(8));
    return el("button", { type: "button", "aria-label": prettyDate(d), "aria-pressed": String(d === st.date), disabled: !usable(d), onclick: () => { st.date = d; draw(); keep("#bkDays"); } },
      el("small", {}, i ? DAY_NAMES[dayOfWeek(d)].slice(0, 3) : "Today"), el("b", {}, String(n))); }));
  strip.scrollLeft = x; if (st.date) $("#bkMon").textContent = MONTHS[Number(st.date.slice(5, 7)) - 1];
  if (st.date && !busy[st.date]) { await load(st.date); if (mine !== run) return; }
  const l = times(st.date);
  if (!l.length) st.time = null;
  else if (!l.includes(st.time)) st.time = nearest(l, st.time ?? l[0]);
  $("#bkTime").replaceChildren(...(l.length ? l.map(m => el("option", { value: m }, fmtTime(m))) : [el("option", {}, "Full")]));
  $("#bkTime").disabled = !l.length;
  ticks(l); dial();
}
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const keep = q => $(q + ' [aria-pressed="true"]')?.focus({ preventScroll: true });

function ticks(l) {
  const h = st.date && range(st.date); if (!h) return $("#bkTicks").replaceChildren();
  const out = [], ns = (t, a, txt) => { const n = document.createElementNS("http://www.w3.org/2000/svg", t); for (const k in a) n.setAttribute(k, a[k]); if (txt) n.textContent = txt; return n; };
  const arc = (a, b, r) => { const [x1, y1] = at(a, r), [x2, y2] = at(b, r); return `M${x1} ${y1}A${r} ${r} 0 ${b - a > 180 ? 1 : 0} 1 ${x2} ${y2}`; };
  // parts of the ring with no free start are thinned out
  for (let m = h.open; m < h.close; m += SLOT_STEP_MINUTES) if (!l.includes(m)) out.push(ns("path", { class: "full", d: arc(angle(m + .01, h), angle(Math.min(m + SLOT_STEP_MINUTES, h.close), h) + .3, RAD + 4) }));
  for (let m = Math.ceil(h.open / 180) * 180; m < h.close; m += 180) { const [x, y] = at(angle(m, h), 148); out.push(ns("text", { class: "hr", x, y }, String(m / 60 % 12 || 12) + (m < 720 ? "am" : "pm"))); }
  $("#bkTicks").replaceChildren(...out);
}
function dial() {
  const s = svc(), h = st.date && range(st.date), ok = st.time != null && !!s, l = times(st.date), i = l.indexOf(st.time), g = $("#bkDial");
  $("#bkAppt").style.display = $("#bkDot").style.display = ok ? "" : "none";
  if (ok) {
    const a = angle(st.time + .01, h), b = angle(Math.min(st.time + s.duration, h.close), h), [x1, y1] = at(a, RAD), [x2, y2] = at(b, RAD);
    $("#bkAppt").setAttribute("d", `M${x1} ${y1}A${RAD} ${RAD} 0 ${b - a > 180 ? 1 : 0} 1 ${x2} ${y2}`); $("#bkDot").setAttribute("cx", x1); $("#bkDot").setAttribute("cy", y1);
    $("#bkTime").value = st.time;
    g.setAttribute("aria-valuemin", l[0]); g.setAttribute("aria-valuemax", l.at(-1)); g.setAttribute("aria-valuenow", st.time);
  }
  g.setAttribute("aria-valuetext", ok ? fmtTime(st.time) : "No free times");
  $("#bkMT").textContent = ok ? fmtTime(st.time) : "Full"; $("#bkMS").textContent = ok ? "to " + fmtTime(st.time + s.duration) : "Try another day";
  $("#bkLess").disabled = i <= 0; $("#bkMore").disabled = i < 0 || i >= l.length - 1; $("#bkNext").disabled = !ok;
  $("#bkSN").textContent = s ? `${s.name}, ${gbp(s.price)}` : ""; $("#bkSD").textContent = s && st.date ? `${prettyDate(st.date)}${ok ? ", " + fmtTime(st.time) : ""}` : "";
}
const move = n => { const l = times(st.date), i = l.indexOf(st.time) + n; if (l[i] != null) { st.time = l[i]; dial(); } };

/* ---------- booking steps ---------- */
function view(v) { st.view = v; for (const [k, id] of [["when", "#bkWhen"], ["who", "#bkWho"], ["done", "#bkDone"]]) $(id).hidden = k !== v; }
function toDesk() { $("#bkDesk").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: narrow() ? "start" : "center" }); }
function pick(id) { st.service = id; view("when"); draw(); if (narrow()) toDesk(); }
const when = () => `${prettyDate(st.date)} at ${fmtTime(st.time)}`;
const fail = t => { $("#bkErr").textContent = t; $("#bkErr").hidden = !t; };
function details() {
  if (st.time == null) return;
  $("#bkRecap").textContent = `${svc().name} with ${st.barber === "any" ? "the first free barber" : person(st.barber).name}, ${when()}. ${gbp(svc().price)}, pay in the shop.`;
  fail(""); view("who"); $("#bkName").focus({ preventScroll: true });
  if ($("#bkDesk").getBoundingClientRect().top < 0 || narrow()) toDesk();
}
function taken() { delete busy[st.date]; view("when"); draw(); $("#bkWNote").textContent = "Sorry, that time was just taken. We’ve moved you to the nearest free one."; }
function finish(s, who, extra) {
  $("#bkDH").textContent = "Booking request sent"; $("#bkDP").textContent = `${s.name} with ${who}, ${when()}.`; $("#bkDE").textContent = extra;
  $("#bkWho").reset(); st.time = null; view("done"); $("#bkDone").focus({ preventScroll: true });
}

async function submit(e) {
  e.preventDefault(); fail("");
  const v = Object.fromEntries([["name", "#bkName"], ["email", "#bkEmail"], ["phone", "#bkPhone"], ["notes", "#bkNotes"]].map(([k, id]) => [k, $(id).value.trim()])), s = svc();
  const bad = (id, t) => { fail(t); $(id).focus(); };
  if (v.name.length < 2) return bad("#bkName", "Enter your name so we know who’s coming in.");
  if (!/^\S+@\S+\.\S+$/.test(v.email)) return bad("#bkEmail", "Enter a valid email address. Your confirmation is sent there.");
  if (v.phone.replace(/\D/g, "").length < 10) return bad("#bkPhone", "Enter a phone number with at least 10 digits.");
  if (!live) return fail(`Online booking isn’t available right now. Please call us on ${phone()}.`);
  const go = $("#bkSend"); go.disabled = true; go.textContent = "Booking…";
  try {
    await load(st.date, true);                          // check the slot again just before saving
    const b = busy[st.date], free = freeBarbers(D.barbers, b.busy, st.time, s.duration, st.barber);
    if (b.ok && !free.length) return taken();
    const barber = st.barber !== "any" ? st.barber : b.ok ? free[0] : null;
    const row = { id: uuid(), customer_name: v.name, customer_email: v.email, customer_phone: v.phone, service_id: s.id, barber_id: barber, booking_date: st.date, booking_time: fmtTime(st.time), notes: v.notes, status: "pending" };
    const { error } = await sb.from("bookings").insert(row);
    if (error) {
      const m = error.message || "";
      if (/slot_taken/i.test(m)) return taken();
      if (/too_many_bookings: this/i.test(m)) return fail(`You already have 3 upcoming bookings with us. Please call ${phone()} to book more.`);
      if (/too_many_bookings/i.test(m)) return fail("Lots of people are booking right now. Please try again in a few minutes.");
      if (/invalid_booking: (email|phone|name)/i.test(m)) return fail("Please check your name, email and phone number, then try again.");
      return fail(`The booking didn’t go through. Try again, or call us on ${phone()}.`);
    }
    const sent = await notify(row.id, "created");
    delete busy[st.date];
    finish(s, barber ? person(barber).name : "the first free barber", sent ? `A confirmation is on its way to ${v.email}. We’ll email you again when your barber accepts.` : `We’ve got your booking. If no email arrives, call us on ${phone()}.`);
  } catch { fail(`The booking didn’t go through. Check your connection and try again, or call us on ${phone()}.`); }
  finally { go.disabled = false; go.textContent = "Confirm booking"; }
}

/* ---------- wiring ---------- */
function wire() {
  $("#bkLess").onclick = () => move(-1); $("#bkMore").onclick = () => move(1);
  $("#bkTime").onchange = e => { st.time = Number(e.target.value); dial(); };
  $("#bkDial").onkeydown = e => { const n = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 4, PageDown: -4 }[e.key]; if (n) { e.preventDefault(); move(n); } };
  let held = null; const svg = $("#bkDial svg"), grab = $("#bkGrab");
  const minute = e => { const h = range(st.date), r = svg.getBoundingClientRect(); return minuteAt(Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2) * 180 / Math.PI + 90, h); };
  const to = e => { const l = times(st.date); if (!range(st.date) || !l.length) return; const m = nearest(l, minute(e) - (held ?? 0)); if (m !== st.time) { st.time = m; dial(); } };
  grab.onpointerdown = e => { // take hold of the arc where it was touched, or jump to the tapped time
    if (!st.date || !range(st.date)) return; const m = minute(e);
    held = st.time != null && m >= st.time && m <= st.time + svc().duration ? m - st.time : 0; grab.setPointerCapture(e.pointerId); to(e); };
  grab.onpointermove = e => { if (held != null) to(e); };
  grab.onpointerup = grab.onpointercancel = () => { held = null; };
  $("#bkNext").onclick = () => { $("#bkWNote").textContent = ""; details(); };
  $("#bkBack").onclick = () => { view("when"); draw(); };
  $("#bkAgain").onclick = () => { view("when"); draw(); };
  $("#bkWho").onsubmit = submit;
  // On short screens the panel is taller than the window: let it stick by its bottom edge so Continue stays in reach.
  const fit = () => { const d = $("#bkDesk"); d.style.top = Math.min(88, innerHeight - d.offsetHeight - 12) + "px"; };
  new ResizeObserver(fit).observe($("#bkDesk")); addEventListener("resize", fit);
}
wire();

/* ---------- used by the rest of the site ---------- */
export function setData(data, isLive) {
  const was = svc()?.name, who = person(st.barber)?.name;
  D = data; live = !!isLive;
  st.service = (D.services.find(s => s.name === was) || D.services.find(s => s.name === "Skin Fade") || D.services[0])?.id || null;
  st.barber = D.barbers.find(b => b.name === who)?.id || "any";
  for (const k in busy) delete busy[k];
  list(); draw();
}
// "Book now" / "Book with <barber>" elsewhere on the page land here.
export function bookWith({ service, barber } = {}) {
  if (service) st.service = service;
  if (barber) st.barber = barber;
  view("when"); draw(); toDesk();
}
