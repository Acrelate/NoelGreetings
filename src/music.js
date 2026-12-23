// 八音盒风格的《Jingle Bells》副歌 —— WebAudio 实时合成，不依赖任何外部音频文件。
// 浏览器自动播放限制：首次用户点击后才会真正出声（tryStart 会在 pointerdown 里重试）。

const BEAT = 0.28; // 每拍秒数（♩≈107）

// [midi(60=C4), 拍数]；null 表示休止 —— 副歌完整一遍
const SCORE = [
  // Jin-gle bells, jin-gle bells, jin-gle all the way
  [64, 1], [64, 1], [64, 2], [64, 1], [64, 1], [64, 2],
  [64, 1], [67, 1], [72, 1], [74, 1], [76, 3], [null, 1],
  // Oh what fun it is to ride in a one-horse o-pen sleigh
  [77, 1], [77, 1], [77, 1], [77, 1],
  [77, 1], [76, 1], [76, 1], [76, 1],
  [76, 1], [74, 1], [74, 1], [76, 1], [74, 2], [67, 2],
  // Jin-gle bells, jin-gle bells, jin-gle all the way
  [64, 1], [64, 1], [64, 2], [64, 1], [64, 1], [64, 2],
  [64, 1], [67, 1], [72, 1], [74, 1], [76, 3], [null, 1],
  // Oh what fun it is to ride in a one-horse open sleigh
  [79, 1.5], [79, .5], [77, 1], [74, 1], [72, 3], [null, 5],
];

// 《平安夜》乐谱（[midi, 拍数]，3/4 拍）移植自 webgl-christmas-tree 的 TUNE_DEFS[2]
// （PolyForm Noncommercial）。上游按 C 大调记谱、播放时移调 +2 至 D 大调，这里沿用。
const SILENT_NIGHT = [
  [67, 1.5], [69, 0.5], [67, 1], [64, 2], [67, 1.5], [69, 0.5], [67, 1], [64, 2],
  [74, 1.5], [74, 0.5], [71, 1], [72, 2], [72, 1.5], [72, 0.5], [67, 1], [69, 1.5],
  [69, 0.5], [72, 1], [71, 1.5], [69, 0.5], [67, 1], [64, 2],
  [74, 1.5], [74, 0.5], [77, 1], [74, 1.5], [71, 0.5], [67, 1],
  [72, 1], [76, 1], [72, 1], [67, 1], [64, 1], [67, 1], [65, 1], [62, 1], [60, 3],
];

// 曲目表：0 铃儿响叮当（本项目原谱）/ 1 平安夜（上游移植谱）
const TUNES = [
  { name: "铃儿响叮当", beat: BEAT, transpose: 0, notes: SCORE },
  { name: "平安夜", beat: 60 / 78, transpose: 2, notes: SILENT_NIGHT },
];

export function createMusic() {
  let ctx = null, master = null, timer = 0;
  let wanted = false, playing = false;
  let tuneIdx = 0, streamDst = null;

  function ensure() {
    if (ctx) return;
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain();
    master.gain.value = .15;
    master.connect(ctx.destination);
    // 轻回声，营造八音盒的空灵感
    const delay = ctx.createDelay(1); delay.delayTime.value = .31;
    const feedback = ctx.createGain(); feedback.gain.value = .28;
    const wet = ctx.createGain(); wet.gain.value = .3;
    master.connect(delay); delay.connect(feedback); feedback.connect(delay);
    delay.connect(wet); wet.connect(ctx.destination);
  }

  function bell(midi, at, dur) {
    const f = 440 * Math.pow(2, (midi - 69) / 12);
    for (const [mult, vol, decay] of [[1, 1, 1.9], [2, .14, 1], [4.16, .05, .7]]) {
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = f * mult;
      osc.detune.value = (Math.random() - .5) * 7;
      const peak = .3 * vol;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(peak, at + .012);
      gain.gain.exponentialRampToValueAtTime(.0001, at + Math.max(dur * 1.1, .9) * decay);
      osc.connect(gain); gain.connect(master);
      osc.start(at); osc.stop(at + 2.4);
    }
  }

  function scheduleLoop() {
    if (!playing) return;
    const tune = TUNES[tuneIdx];
    let t = ctx.currentTime + .1;
    for (const [midi, beats] of tune.notes) {
      if (midi !== null) bell(midi + tune.transpose, t, beats * tune.beat);
      t += beats * tune.beat;
    }
    timer = setTimeout(scheduleLoop, Math.max((t - ctx.currentTime) * 1000 - 500, 500));
  }

  // 换曲：正在播放时以新谱从头重启循环
  function setTune(i) {
    tuneIdx = Math.max(0, Math.min(TUNES.length - 1, i | 0));
    if (playing) { clearTimeout(timer); scheduleLoop(); }
    return tuneIdx;
  }

  // 录制短片用：把主输出接入一个 MediaStreamDestination，作为 MediaRecorder 的音轨
  function streamDest() {
    ensure();
    if (!streamDst) streamDst = ctx.createMediaStreamDestination();
    if (!streamDst.connected) { master.connect(streamDst); streamDst.connected = true; }
    return streamDst;
  }

  function tryStart() {
    wanted = true;
    ensure();
    if (ctx.state === "suspended") ctx.resume();
    if (ctx.state === "running" && !playing) { playing = true; scheduleLoop(); }
    return playing;
  }

  function stop() {
    wanted = false; playing = false;
    clearTimeout(timer);
  }

  function toggle() {
    if (wanted) { stop(); return false; }
    return tryStart();
  }

  // 一声轻响（信封翻开等小仪式时刻）：复用八音盒音色，不进入循环播放
  function chime() {
    ensure();
    if (ctx.state === "suspended") ctx.resume();
    const t = ctx.currentTime + .01;
    bell(88, t, .5);
    bell(93, t + .09, .7);
  }

  // 自动播放被拦截时，任何一次点击后自动恢复
  window.addEventListener("pointerdown", () => {
    if (wanted && !playing) tryStart();
  }, { passive: true });

  return {
    tryStart, toggle, stop, chime, setTune, streamDest,
    get playing() { return playing; },
    get tune() { return tuneIdx; },
    get tuneName() { return TUNES[tuneIdx].name; },
  };
}
