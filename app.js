import { firebaseConfig } from "./firebase-config.js";
import { CASES, VERDICTS } from "./cases.js";

const app = document.getElementById("app");
const SDK = "https://www.gstatic.com/firebasejs/13.4.0/firebase-";
let page = 0, stops = [], broken = false;

// Text goes in as text nodes, never HTML, so a comment cannot inject code.
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...kids.flat(Infinity).filter(x => x != null && x !== false));
  return el;
}
const read = k => { try { return localStorage.getItem(k); } catch { return null; } };
const save = (k, v) => { try { localStorage.setItem(k, v); } catch {} };

async function connect() {
  if (!firebaseConfig) return null;
  const [core, auth, db] = await Promise.all(["app", "auth", "database"].map(m => import(SDK + m + ".js")));
  const root = core.initializeApp(firebaseConfig);
  const { user } = await auth.signInAnonymously(auth.getAuth(root));
  return { db, store: db.getDatabase(root), uid: user.uid };
}
const ready = connect().catch(e => { console.error(e); broken = true; return null; });

function home() {
  return [h("div", { class: "pediment" }),
    h("div", { class: "hall" }, h("h1", {}, "Five cases. You are the jury."),
      h("p", {}, "Hear both sides, cast your vote, then see what the judge decided.")),
    h("h2", {}, "Today’s docket"),
    CASES.map(c => h("a", { class: "row", href: "#/case/" + c.id }, h("h3", {}, c.title), c.story))];
}

function casePage(c) {
  const turn = page, key = "vote-" + c.id;
  let mine = firebaseConfig ? null : read(key), counts = null, fresh = false;
  const jury = h("section"), ruling = h("section"), gallery = h("section"), trouble = h("p", { role: "alert" });
  const stampClass = "stamp " + (c.verdict === "GUILTY" ? "g" : c.verdict === "NOT GUILTY" ? "n" : "");

  function draw() {
    jury.replaceChildren(h("h2", {}, "You are the jury"),
      h("p", {}, mine ? `You voted ${mine}.` : "Vote to unseal the judge’s verdict."),
      h("div", { class: "votes" }, VERDICTS.map(v => h("button",
        { disabled: !!mine, class: v === mine && "mine", onclick: () => cast(v) },
        mine && counts ? `${v}: ${counts[v] || 0}` : v))), trouble);
    ruling.replaceChildren(...(mine ? [h("article", { class: "paper" + (fresh ? " fresh" : "") },
      h("h2", {}, "Judgment of the court"), h("span", { class: stampClass }, c.verdict),
      h("p", {}, c.reasoning), h("h3", {}, "Sentence"), h("p", {}, c.sentence))] : []));
  }
  async function cast(v) {
    const fb = await ready;
    fresh = true; trouble.textContent = "";
    try { if (fb) await fb.db.set(fb.db.ref(fb.store, `votes/${c.id}/${fb.uid}`), v); }
    catch { trouble.textContent = "Your vote was not saved. Check your connection and try again."; return; }
    mine = v; save(key, v); draw();
  }

  const nick = h("input", { maxlength: 30, required: true, placeholder: "Nickname", "aria-label": "Nickname" });
  const say = h("textarea", { maxlength: 300, required: true, placeholder: "Whose side are you on?", "aria-label": "Comment" });
  const problem = h("p", { role: "alert" }), feed = h("div");
  const form = h("form", { onsubmit: async e => {
    e.preventDefault();
    const fb = await ready, name = nick.value.trim(), text = say.value.trim();
    if (!name || !text) return;
    const id = fb.db.push(fb.db.ref(fb.store, "comments/" + c.id)).key, ts = fb.db.serverTimestamp();
    try {
      await fb.db.update(fb.db.ref(fb.store), {
        [`comments/${c.id}/${id}`]: { uid: fb.uid, name, text, ts },
        [`lastPost/${fb.uid}`]: { id, ts },
      });
      save("nick", name); say.value = ""; problem.textContent = "";
    } catch { problem.textContent = "Not posted. Wait 10 seconds between comments, then try again."; }
  } }, nick, say, h("button", { type: "submit" }, "Post comment"), problem);
  nick.value = read("nick") || "";

  ready.then(fb => {
    if (turn !== page) return;
    const title = h("h2", {}, "Public gallery");
    if (!fb) return gallery.replaceChildren(title, h("p", {}, broken
      ? "Could not reach Firebase. Check firebase-config.js and the setup steps."
      : "Comments and vote counts open once Firebase is connected."));
    gallery.replaceChildren(title, form, feed);
    const { db, store } = fb;
    stops.push(db.onValue(db.ref(store, "votes/" + c.id), snap => {
      const all = snap.val() || {};
      counts = {};
      Object.values(all).forEach(v => counts[v] = (counts[v] || 0) + 1);
      mine = all[fb.uid] || null; draw();
    }));
    stops.push(db.onValue(db.query(db.ref(store, "comments/" + c.id), db.limitToLast(100)), snap => {
      const items = Object.values(snap.val() || {}).sort((x, y) => y.ts - x.ts);
      feed.replaceChildren(...(items.length
        ? items.map(m => h("p", { class: "talk" }, h("b", {}, m.name + ": "), m.text))
        : [h("p", {}, "No one has spoken yet.")]));
    }));
  });

  draw();
  const share = async e => {
    try { await navigator.clipboard.writeText(location.href); e.target.textContent = "Link copied"; } catch {}
  };
  return [h("p", {}, h("a", { href: "#/" }, "Back to the docket")),
    h("article", { class: "paper" }, h("h1", {}, c.title), h("p", {}, c.story),
      h("h3", {}, c.a + " says"), h("p", {}, c.aSays), h("h3", {}, c.b + " says"), h("p", {}, c.bSays),
      h("h3", {}, "Evidence"), h("p", {}, c.evidence)),
    jury, ruling, h("p", {}, h("button", { onclick: share }, "Copy link to this case")), gallery];
}

function render() {
  page++; stops.forEach(stop => stop()); stops = [];
  const c = CASES.find(x => location.hash === "#/case/" + x.id);
  app.replaceChildren(...[c ? casePage(c) : home()].flat(Infinity));
  scrollTo(0, 0);
}
addEventListener("hashchange", render);
render();
