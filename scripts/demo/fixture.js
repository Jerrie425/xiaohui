// Installed by Playwright before React starts. No native bridge or real audio.
(() => {
  if (location.pathname !== "/") return;
  const studio = {
    installed: true, busy: false, voices: [], selection: {}, job: {stage: "idle"},
  };
  const id = "v_" + "a".repeat(32);
  const checks = window.demoChecks = {errors: [], previews: [], sent:0};
  let began=-2000, previewed="";
  const reject = op => {
    checks.errors.push(op);
    throw Error("Unmocked operation: " + op);
  };
  let profile;
  const progress = [28, 64, 98, 140];
  // Synthetic waveform. Use a few distinct phrases with short pauses.
  const peaks = Array.from({length: 96}, (_, i) => {
    const phrases = [[7, 4, 66], [16, 3, 53], [30, 4, 76], [40, 3, 39],
                     [56, 5, 82], [65, 2, 40], [80, 4, 70], [88, 3, 54]];
    const envelope = Math.max(...phrases.map(([at, width, level]) =>
      level * Math.exp(-.5 * ((i - at) / width) ** 2)));
    return Math.round(4 + envelope * (.36 + .64 * Math.abs(Math.sin(i * 13.7 + i * i * .24))));
  });
  window.__TAURI_INTERNALS__ = {
    async invoke(cmd, args) {
      if (cmd === "connect") return "58543 demo";
      if (cmd === "desktop") return;
      if (cmd !== "wechat") return reject(cmd);
      const data = JSON.parse(args.payload);
      switch (data.op) {
        case "studioPick":
          studio.selection = {
            count: 1, label: "雨后散步.wav", seconds: 87, peaks,
          };
          break;
        case "studioStart":
          if (!studio.selection.count || data.mode !== "tune" || data.consent !== "yes" || !data.name)
            return reject("invalid selection or consent");
          profile = {id, name: data.name, usable: true, mode: data.mode, clips: 10, seconds: 87, created: 1};
          studio.busy = true;
          studio.job = {stage: "preparing"};
          break;
        case "studioStatus":
          if (!studio.busy) break;
          if (progress.length) {
            studio.job = {stage: "training", done: progress.shift(), total: 140};
          } else {
            studio.busy = false;
            studio.selection = {};
            studio.voices = [profile];
            studio.job = {stage: "complete", id};
          }
          break;
        case "list":
          return JSON.stringify({items:[{id:"fictional",name:"周末散步队"}]});
        case "quickChoose":
          if(data.id!=="fictional")return reject("wrong mock recipient");
          return JSON.stringify({pin:"fixture",name:"周末散步队（3人）",direct:false});
        case "voiceStatus": return JSON.stringify({ready:true,qingyu:true,voices:studio.voices});
        case "warmVoice": return JSON.stringify({status:"ready"});
        case "voiceMeter":
          if(Date.now()-began<420)return "{}";
          return JSON.stringify({seconds:1.2,elapsed:(Date.now()-began-420)/1000,levels:peaks.slice(8,72)});
        case "quickPreview":
          if(data.pin!=="fixture"||data.voice!==id||!data.text)return reject("missing recipient or voice");
          began=Date.now();previewed=data.text;
          await new Promise(resolve=>setTimeout(resolve,1650));
          return JSON.stringify({ticket:"preview",status:"ok",levels:peaks.slice(8,72),seconds:1.2});
        case "quickVoice":
          if(data.pin!=="fixture"||data.ticket!=="preview"||data.voice!==id||data.text!==previewed||checks.sent++)return reject("wrong delivery");
          await new Promise(resolve=>setTimeout(resolve,400));
          return JSON.stringify({status:"confirmed",id:"fixture-only"});
        case "listenDemo":
          began=Date.now();
          if (data.voice !== id || !data.text) return reject("invalid preview");
          checks.previews.push([data.comparison, data.text]);
          await new Promise(resolve => setTimeout(resolve, 1650));
          return JSON.stringify({status:"ok",levels:peaks.slice(8,72),seconds:1.2});
        default:
          return reject(data.op);
      }
      return JSON.stringify(studio);
    },
  };
})();
