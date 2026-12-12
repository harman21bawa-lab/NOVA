/* NOVA — Stage 1. Modules are plain objects so they can later be swapped for
   Kotlin/Capacitor plugins: Store, UI, Wave, Voice, Brain (placeholder), App. */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);

  /* ---------- Store: tiny localStorage wrapper that never throws ---------- */
  const Store = {
    get(k, d) { try { const v = localStorage.getItem('nova.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem('nova.' + k, JSON.stringify(v)); } catch { /* storage blocked */ } }
  };

  /* ---------- UI: status, messages, sheets ---------- */
  const STATUS = { ready: 'Ready', listening: 'Listening', thinking: 'Thinking', waiting: 'Waiting for approval', executing: 'Executing' };
  const UI = {
    state: 'ready',
    setState(s) { this.state = s; $('app').dataset.state = s; $('statusText').textContent = STATUS[s]; },
    add(text, cls) {
      const el = document.createElement('div');
      el.className = 'msg ' + cls; el.textContent = text;
      $('convo').appendChild(el); this.scroll(); return el;
    },
    scroll() { const c = $('convo'); c.scrollTop = c.scrollHeight; },
    greet() {
      const h = new Date().getHours();
      const part = h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
      const name = Store.get('name', '');
      $('greeting').textContent = name ? `${part}, ${name}` : part;
    },
    sheet(id, open) { const s = $(id); s.classList.toggle('open', open); s.setAttribute('aria-hidden', String(!open)); }
  };

  /* ---------- Wave: canvas waveform. Amplitude follows the app state.
     Stage 1 animates a simulated signal; Stage 2 will feed real mic levels. ---------- */
  const Wave = {
    cv: $('wave'), ctx: null, t: 0, amp: 0.04, target: 0.04,
    init() {
      this.ctx = this.cv.getContext('2d');
      const fit = () => {
        const r = this.cv.getBoundingClientRect(), d = window.devicePixelRatio || 1;
        this.cv.width = r.width * d; this.cv.height = r.height * d; this.d = d;
      };
      fit(); window.addEventListener('resize', fit);
      requestAnimationFrame(() => this.draw());
    },
    draw() {
      const { ctx, cv } = this, W = cv.width, H = cv.height;
      const targets = { ready: .04, listening: .34, thinking: .12, waiting: .03, executing: .2 };
      this.target = targets[UI.state] || .04;
      this.amp += (this.target - this.amp) * 0.06;
      this.t += UI.state === 'thinking' ? 0.04 : 0.07;
      ctx.clearRect(0, 0, W, H);
      const accent = getComputedStyle($('app')).getPropertyValue('--accent').trim() || '#3D7BFF';
      [[1, .9], [1.6, .45], [2.3, .25]].forEach(([f, a], i) => {
        ctx.beginPath();
        for (let x = 0; x <= W; x += 4) {
          const n = x / W, env = Math.sin(n * Math.PI);          // fade to zero at edges
          const y = H / 2 + Math.sin(n * 9 * f + this.t * (i + 1)) * env * H * this.amp * (1 - i * .25);
          x ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        }
        ctx.strokeStyle = accent; ctx.globalAlpha = a; ctx.lineWidth = 2 * this.d; ctx.stroke();
      });
      ctx.globalAlpha = 1;
      requestAnimationFrame(() => this.draw());
    }
  };

  /* ---------- Voice: Web Speech API where supported ---------- */
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const Voice = {
    rec: null,
    supported: !!SR,
    listen(onText, onFail) {
      if (!SR) return onFail('unsupported');
      this.rec = new SR();
      this.rec.lang = navigator.language || 'en-US';
      this.rec.interimResults = false;
      let got = false;
      this.rec.onresult = (e) => { got = true; onText(e.results[0][0].transcript); };
      this.rec.onerror = (e) => onFail(e.error);
      this.rec.onend = () => { if (!got) onFail('empty'); };
      try { this.rec.start(); } catch { onFail('error'); }
    },
    stopListening() { try { this.rec && this.rec.abort(); } catch { /* already stopped */ } },
    speak(text) {
      if (!('speechSynthesis' in window) || !Store.get('tts', true)) return;
      speechSynthesis.cancel();
      speechSynthesis.speak(new SpeechSynthesisUtterance(text));
    },
    stopSpeaking() { if ('speechSynthesis' in window) speechSynthesis.cancel(); },
    get speaking() { return 'speechSynthesis' in window && speechSynthesis.speaking; }
  };

  /* ---------- Brain: PLACEHOLDER. Stage 3 replaces this with a configurable LLM service. ---------- */
  const Brain = {
    reply(text) {
      const movie = /movie|film|watch/i.test(text);
      return movie
        ? { say: "That's a preview reply. Once the AI is connected, I'll suggest what to watch and ask before opening anything.",
            action: { label: 'NOVA wants to open Amazon Prime Video.', note: 'Demo only. No app will open.' } }
        : { say: "I heard you. Real answers arrive when the AI service is connected in Stage 3. Try saying “I want to watch a movie”." };
    }
  };

  /* ---------- App: conversation flow ---------- */
  const App = {
    busy: false,
    log(role, text) {
      const h = Store.get('history', []); h.push({ r: role, t: text, at: Date.now() });
      Store.set('history', h.slice(-100));
    },
    nova(text) { UI.add(text, 'nova'); this.log('nova', text); Voice.speak(text); },
    onMic() {
      if (Voice.speaking) { Voice.stopSpeaking(); return; }               // tap to interrupt speech
      if (UI.state === 'listening') { Voice.stopListening(); UI.setState('ready'); this.busy = false; return; }
      if (this.busy) return;
      this.busy = true; UI.setState('listening');
      Voice.listen((t) => this.handle(t), (err) => this.fail(err));
    },
    fail(err) {
      const msg = {
        'not-allowed': 'Microphone access is blocked. Allow it in your browser’s site settings, then tap the circle again.',
        'service-not-allowed': 'Microphone access is blocked. Allow it in your browser’s site settings, then tap the circle again.',
        'unsupported': 'This browser can’t do speech recognition. Open NOVA in Chrome on Android, or tap the circle again to try a demo phrase.',
        'no-speech': 'I didn’t hear anything. Tap the circle and try again.',
        'empty': 'I didn’t catch that. Tap the circle and try again.',
        'network': 'Speech recognition needs an internet connection. Check your network and try again.'
      }[err] || 'Something went wrong with the microphone. Tap the circle to try again.';
      UI.add(msg, 'note'); UI.setState('ready'); this.busy = false;
      if (err === 'unsupported') this.demo = true;                         // next tap runs a demo phrase
    },
    
async handle(text) {
  UI.add(text, 'user');
  this.log('user', text);
  UI.setState('thinking');

  try {
    const response = await fetch(
      'https://nova-api.harman21bawa.workers.dev/chat',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          message: text
        })
      }
    );

    if (!response.ok) {
      throw new Error('Backend request failed');
    }

    const data = await response.json();

    this.nova(data.reply || 'I received an empty response.');

  } catch (error) {
    console.error('NOVA API Error:', error);
    this.nova('I could not connect to my backend. Please try again.');
  } finally {
    UI.setState('ready');
    this.busy = false;
  }
},
     
    askApproval(a) {
      UI.setState('waiting');
      const card = document.createElement('div'); card.className = 'approval';
      card.innerHTML = '<p></p><small></small><div class="btns"><button class="btn-approve">Approve</button><button class="btn-cancel">Cancel</button></div>';
      card.querySelector('p').textContent = a.label; card.querySelector('small').textContent = a.note;
      $('convo').appendChild(card); UI.scroll();
      const done = (ok) => {
        card.remove();
        if (!ok) { this.nova('Cancelled. Nothing was opened.'); UI.setState('ready'); this.busy = false; return; }
        UI.setState('executing');
        setTimeout(() => { this.nova('Preview only. Opening apps arrives with native Android in Stage 6.'); UI.setState('ready'); this.busy = false; }, 1200);
      };
      card.querySelector('.btn-approve').onclick = () => done(true);
      card.querySelector('.btn-cancel').onclick = () => done(false);
    },
    renderHistory() {
      const list = $('historyList'), h = Store.get('history', []);
      list.innerHTML = '';
      if (!h.length) { list.innerHTML = '<p class="empty">No conversations yet. Tap the circle to start.</p>'; return; }
      h.forEach((m) => { const p = document.createElement('p'); p.className = m.r === 'user' ? 'u' : ''; p.textContent = m.t; list.appendChild(p); });
    },
    init() {
      UI.greet(); Wave.init(); UI.setState('ready');
      $('mic').onclick = () => {
        if (this.demo) { this.demo = false; this.busy = true; return this.handle('I want to watch a movie'); }
        this.onMic();
      };
      $('settingsBtn').onclick = () => { $('nameInput').value = Store.get('name', ''); $('ttsToggle').checked = Store.get('tts', true); UI.sheet('settingsSheet', true); };
      $('historyBtn').onclick = () => { this.renderHistory(); UI.sheet('historySheet', true); };
      document.querySelectorAll('[data-close]').forEach((b) => b.onclick = () => { UI.sheet('settingsSheet', false); UI.sheet('historySheet', false); });
      document.querySelectorAll('.sheet').forEach((s) => s.onclick = (e) => { if (e.target === s) UI.sheet(s.id, false); });
      $('nameInput').oninput = (e) => { Store.set('name', e.target.value.trim()); UI.greet(); };
      $('ttsToggle').onchange = (e) => { Store.set('tts', e.target.checked); if (!e.target.checked) Voice.stopSpeaking(); };
      $('clearHistory').onclick = () => { Store.set('history', []); this.renderHistory(); };
    }
  };
  App.init();
})();
