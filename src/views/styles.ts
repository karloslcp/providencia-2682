/**
 * The whole stylesheet, served at /styles.css. Large type (18 px) and high
 * contrast for older neighbours; every status carries a word and an icon,
 * never colour alone. Colours pass WCAG AA on their backgrounds.
 */
export const STYLES = `
*,*::before,*::after{box-sizing:border-box}
:root{
  --ground:#F7F6F2;--card:#FFFFFF;--line:#DDD9D0;--line-soft:#EEEBE4;--line-strong:#8A857B;
  --ink:#1A1A1A;--ink-2:#3D3A35;--muted:#555049;
  --brand:#0E5A60;--brand-dark:#08393D;--brand-tint:#EAF3F3;--on-brand:#D5ECEC;
  --ok:#1E6B3A;--ok-bg:#E3F1E8;--info:#1F4E99;--info-bg:#E6EDF8;--warn:#9A3A00;--warn-bg:#FCEBDD;
}
html{font-size:18px;-webkit-text-size-adjust:100%}
body{margin:0;background:var(--ground);color:var(--ink);font-family:'Atkinson Hyperlegible Next',system-ui,sans-serif;line-height:1.4}
a{color:var(--brand)}a:hover{color:var(--brand-dark)}
.wrap{max-width:640px;margin:0 auto}
.num{font-variant-numeric:tabular-nums}
.muted{color:var(--muted)}
.small{font-size:.85rem}
.skip{position:absolute;left:-999px}.skip:focus{left:8px;top:8px;background:#fff;padding:8px;z-index:9}
/* session bar (logged in) */
.session{background:#23201C;color:#F2EFE8;font-size:.78rem}
.session .wrap{padding:8px 20px;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}
.session a{color:#F2EFE8;min-height:32px;display:inline-flex;align-items:center}
.session a[aria-current=page]{font-weight:700}
.session-links{display:flex;gap:14px}
/* header */
.top{background:var(--brand);color:#fff}
.top .wrap{padding:24px 20px 0}
.top h1{margin:0;font-size:1.65rem;font-weight:700;letter-spacing:-.01em}
.top h1 a{color:#fff;text-decoration:none}
.top .sub{margin:4px 0 0;font-size:.9rem;color:var(--on-brand)}
.pill-admin{display:inline-block;margin-top:10px;padding:4px 12px;border-radius:999px;background:var(--brand-dark);font-size:.83rem}
nav.tabs{display:flex;gap:4px;margin-top:20px}
nav.tabs a{flex:1;text-align:center;padding:12px 0;font-size:1rem;color:#fff;text-decoration:none;border-radius:10px 10px 0 0}
nav.tabs a[aria-current=page]{background:var(--ground);color:var(--brand);font-weight:700}
.back{display:inline-flex;align-items:center;gap:6px;min-height:44px;color:var(--on-brand);font-size:.9rem;text-decoration:none}
.top.detail .wrap{padding:16px 20px 20px}
/* layout */
main{padding:20px;display:flex;flex-direction:column;gap:24px}
h2{margin:0;font-size:1.22rem;font-weight:700}
.card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:20px}
.card.tight{padding:16px}
.row{display:flex;justify-content:space-between;gap:12px;align-items:baseline}
.stack{display:flex;flex-direction:column;gap:12px}
/* month switcher */
.month{display:flex;align-items:center;justify-content:space-between;gap:8px}
.month .label{text-align:center}
.month .eyebrow{font-size:.78rem;color:var(--muted);text-transform:uppercase;letter-spacing:.06em}
.month .name{font-size:1.33rem;font-weight:700;margin:0}
.round{width:48px;height:48px;border-radius:24px;border:1px solid #C9C4B8;background:#fff;display:inline-flex;align-items:center;justify-content:center;font-size:1.2rem;color:var(--ink);text-decoration:none}
.round[aria-disabled=true]{visibility:hidden}
/* funds */
.big{font-size:2.45rem;font-weight:700;letter-spacing:-.02em;margin-top:2px}
dl.lines{margin:20px 0 0;display:flex;flex-direction:column;gap:10px;font-size:.9rem}
dl.lines div{display:flex;justify-content:space-between;gap:12px}
dl.lines dd{margin:0;font-variant-numeric:tabular-nums}
.plus{color:var(--ok);font-weight:600}.minus{color:var(--warn);font-weight:600}
.pending{border-top:1px dashed #C9C4B8;margin-top:16px;padding-top:14px;display:flex;flex-direction:column;gap:8px;font-size:.9rem;color:var(--ink-2)}
/* apartment list */
ul.list{list-style:none;margin:0;padding:0;background:var(--card);border:1px solid var(--line);border-radius:16px;overflow:hidden}
ul.list>li+li{border-top:1px solid var(--line-soft)}
.apt{display:flex;align-items:center;gap:10px;padding:14px 12px 14px 16px;min-height:48px;color:var(--ink);text-decoration:none}
.apt .who{width:4.4rem;flex:none;font-weight:700}
.apt .state{flex:1;min-width:0;display:flex;flex-direction:column;align-items:flex-start;gap:2px}
.apt .note{text-align:right;font-size:.83rem;color:var(--muted);flex:none}
.status{display:inline-flex;align-items:center;gap:5px;padding:4px 10px;border-radius:999px;font-size:.8rem;font-weight:600;white-space:nowrap}
.status.ok{background:var(--ok-bg);color:var(--ok)}
.status.info{background:var(--info-bg);color:var(--info)}
.status.warn{background:var(--warn-bg);color:var(--warn)}
.status.lg{font-size:1rem;padding:6px 14px}
.legend{display:flex;flex-wrap:wrap;gap:8px 16px;font-size:.78rem;color:var(--muted)}
/* bars */
.bar{height:10px;background:var(--line-soft);border-radius:5px;margin-top:6px}
.bar>span{display:block;height:10px;background:var(--brand);border-radius:5px}
.btn{display:flex;justify-content:center;align-items:center;min-height:48px;border-radius:12px;border:1px solid var(--brand);font-weight:600;text-decoration:none;padding:0 16px}
.callout{display:flex;gap:12px;background:var(--brand-tint);border-radius:16px;padding:16px}
.callout svg{flex:none;margin-top:2px;color:var(--brand)}
.callout h2{font-size:1rem}.callout p{margin:4px 0 0;font-size:.9rem}
footer{display:flex;justify-content:space-between;align-items:center;gap:12px;font-size:.83rem;color:var(--muted);padding:0 20px 24px}
footer a{display:inline-flex;align-items:center;min-height:44px;font-weight:600}
/* depto */
.months{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.months li{border-radius:12px;padding:10px 8px;text-align:center;border:1px solid var(--line);background:#fff}
.months .m{font-size:.9rem;font-weight:600}
.months .s{font-size:.78rem;margin-top:2px;display:flex;align-items:center;justify-content:center;gap:4px}
.months .paid .s{color:var(--ok)}
.months .pending{background:var(--info-bg);border:2px solid var(--info)}.months .pending .s{color:var(--info)}
.months .partial,.months .owed{background:var(--warn-bg);border:2px solid var(--warn)}.months .partial .s,.months .owed .s{color:var(--warn)}
.months .none{background:var(--line-soft);border-color:var(--line-soft)}.months .none .s{color:var(--muted)}
.payments li{padding:16px;display:flex;flex-direction:column;gap:4px}
/* gastos */
.chips{display:flex;flex-wrap:wrap;gap:8px}
.chips a{min-height:44px;padding:0 16px;border-radius:22px;border:1px solid #C9C4B8;background:#fff;color:var(--ink);display:inline-flex;align-items:center;font-size:.9rem;text-decoration:none}
.chips a[aria-current=true]{border:2px solid var(--brand);background:var(--brand);color:#fff;font-weight:600}
.expense{padding:14px 16px;display:flex;flex-direction:column;gap:4px}
.expense .meta{display:flex;justify-content:space-between;gap:12px;font-size:.83rem;color:var(--muted)}
.skips{border:1px dashed var(--line-strong);border-radius:16px;padding:14px 16px;display:flex;flex-direction:column;gap:10px;background:#fff}
.eyebrow{font-size:.83rem;font-weight:600;color:var(--muted);text-transform:uppercase;letter-spacing:.05em}
.empty{padding:20px 16px;color:var(--muted)}
/* forms and private views */
label.field{display:flex;flex-direction:column;gap:6px;font-weight:600}
input,select,textarea{font:inherit;color:var(--ink);background:#fff;border:1px solid var(--line-strong);border-radius:12px;min-height:52px;padding:0 14px;width:100%}
textarea{padding:12px 14px}
input[type=checkbox],input[type=radio]{width:22px;height:22px;min-height:0;accent-color:var(--brand)}
button.primary{min-height:52px;border:0;border-radius:14px;background:var(--brand);color:#fff;font:inherit;font-weight:700;padding:0 20px;cursor:pointer}
button.secondary{min-height:48px;border:1px solid var(--line-strong);border-radius:12px;background:#fff;color:var(--ink);font:inherit;padding:0 16px;cursor:pointer}
.grid2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.notice{border-radius:12px;padding:12px 14px;font-size:.9rem}
.notice.ok{background:var(--ok-bg);color:var(--ok)}.notice.err{background:var(--warn-bg);color:var(--warn)}
.who-name{font-size:.78rem;color:var(--muted);font-weight:400}
.kv{display:grid;grid-template-columns:auto 1fr;gap:6px 16px;margin:0;font-size:.95rem}.kv dt{color:var(--muted)}.kv dd{margin:0}
.files{display:flex;flex-direction:column;gap:10px}
.files img{max-width:100%;border-radius:12px;border:1px solid var(--line)}
.pdf-tile{display:flex;flex-direction:column;gap:4px;text-decoration:none;color:var(--ink)}
.pdf-face{height:180px;border-radius:12px;border:1px solid var(--line);background:var(--card);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;color:var(--brand)}
.pdf-tile iframe{width:100%;height:70vh;max-height:640px;border:1px solid var(--line);border-radius:12px;background:#fff;display:block}
.pdf-name{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
details.card summary{cursor:pointer;font-weight:700;min-height:32px}
label.choice{display:flex;align-items:center;gap:8px;min-height:52px;padding:0 10px;font-size:.92rem;white-space:nowrap;border:1px solid var(--line-strong);border-radius:12px;background:#fff;font-weight:600}
label.choice:has(input:checked){border:2px solid var(--brand);background:var(--brand-tint)}
label.choice.wrap{white-space:normal;min-height:56px;padding:8px 12px;width:100%;box-sizing:border-box;line-height:1.2}
label.choice input{flex:none;width:20px;height:20px;margin:0}
.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0;padding:0;margin:-1px}
label.pick{gap:8px;cursor:pointer;position:relative;white-space:nowrap;padding:0 10px;background:var(--brand);color:#fff;border-color:var(--brand);font-weight:700}
label.pick.secondary{background:#fff;color:var(--ink);border-color:var(--line-strong);font-weight:600}
label.pick:focus-within{outline:3px solid var(--brand-tint);outline-offset:2px}
.receipt-list{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:10px}
.receipt-list:empty{display:none}
.receipt-list li{position:relative;border:1px solid var(--line);border-radius:10px;overflow:hidden;background:var(--card)}
.receipt-list img,.receipt-list .doc{width:100%;height:96px;object-fit:cover;display:flex;align-items:center;justify-content:center;font-weight:700;color:var(--muted);background:var(--ground)}
.receipt-list .name{font-size:.75rem;padding:4px 6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--muted)}
.receipt-list button{position:absolute;top:4px;right:4px;width:32px;height:32px;border-radius:50%;border:0;background:rgba(0,0,0,.65);color:#fff;font-size:18px;line-height:1;cursor:pointer}
details.bill{padding:0}
details.bill>summary,article.bill{list-style:none;cursor:pointer;padding:16px}
article.bill{cursor:default}
details.bill>summary::-webkit-details-marker{display:none}
.bill-head{display:flex;justify-content:space-between;gap:12px;align-items:flex-start}
.bill-head .status{display:inline-block;margin-top:8px}
.bill-amount{display:flex;flex-direction:column;align-items:flex-end;gap:10px;white-space:nowrap}
.avisos h2,.avisos-invite h2{display:flex;align-items:center;gap:8px;margin:0;font-size:1.15rem}
.avisos p,.avisos-invite p{margin:0}
.avisos-invite{border:2px solid var(--brand);margin:20px 20px 0}
.actions{display:flex;flex-wrap:wrap;gap:12px;align-items:center}
details.more-items>summary{list-style:none;display:flex;justify-content:center;align-items:center;min-height:48px;border:1px solid var(--line-strong);border-radius:12px;background:#fff;font-weight:600;color:var(--brand);cursor:pointer;padding:0 16px}
details.more-items>summary::-webkit-details-marker{display:none}
details.more-items .when-open,details.more-items[open] .when-closed{display:none}
details.more-items[open] .when-open{display:inline}
details.more-items>ul{margin-top:12px}
/* Open, "Ver menos" moves below the extra items where browsers allow it; elsewhere it stays above them. */
details.more-items[open]{display:flex;flex-direction:column}
details.more-items[open]>summary{order:1;margin-top:12px}
.page-title h2{margin:0;font-size:1.6rem}
.page-title p{margin:4px 0 0}
.due-match{border:2px solid var(--brand);border-radius:12px;background:var(--brand-tint);padding:4px}
.due-match label.choice,.due-match label.choice:has(input:checked){border:0;background:transparent}
.bill-cta{display:flex;justify-content:center;align-items:center;gap:8px;margin-top:14px;min-height:48px;border-radius:12px;background:var(--brand);color:#fff;font-weight:700}
details.bill[open] .bill-cta{display:none}
details.bill[open]{border-color:var(--brand)}
.bill-body{padding:0 16px 16px;border-top:1px solid var(--line-soft);padding-top:16px}
details.omit>summary.button-like{list-style:none;display:flex;justify-content:center;align-items:center;min-height:48px;border:1px solid var(--line-strong);border-radius:12px;background:#fff;font-weight:600;cursor:pointer;padding:0 16px}
details.omit>summary::-webkit-details-marker{display:none}
details.omit[open]>summary.button-like{background:var(--ground);color:var(--muted)}
details.omit.danger>summary.button-like{color:var(--warn)}
details.omit.danger[open]>summary.button-like{color:var(--muted)}
fieldset.step{border:0;margin:0;padding:0;display:flex;flex-direction:column;gap:10px}
fieldset.step>legend{font-weight:700;font-size:1.05rem;margin-bottom:10px;padding:0}
fieldset.step[disabled] .payee-list{opacity:.45}
.link-button{background:none;border:0;color:var(--brand);font:inherit;font-weight:600;text-decoration:underline;padding:8px 0;cursor:pointer;align-self:flex-start;min-height:44px}
details.new-payee>summary.button-like{list-style:none;display:flex;gap:8px;justify-content:center;align-items:center;min-height:48px;border:1px dashed var(--brand);border-radius:12px;background:#fff;color:var(--brand);font-weight:700;cursor:pointer;padding:0 16px}
details.new-payee>summary::-webkit-details-marker,details.note>summary::-webkit-details-marker{display:none}
details.new-payee[open]>summary.button-like{border-style:solid;border-color:var(--line-strong);color:var(--ink);font-weight:600}
details.new-payee>summary .when-closed{display:inline-flex;gap:8px;align-items:center}
details.new-payee>summary .when-open,details.new-payee[open]>summary .when-closed{display:none}
details.new-payee[open]>summary .when-open{display:inline}
details.note>summary{list-style:none;cursor:pointer;color:var(--brand);font-weight:600;padding:8px 0}
.preview{margin:0;padding:12px 14px;border:1px dashed var(--line-strong);border-radius:12px;display:flex;flex-direction:column;gap:4px}
.plain-list{margin:0;padding:14px 16px 14px 34px;display:flex;flex-direction:column;gap:6px}
.receipt-badge{display:inline-flex;align-items:center;gap:4px}
.receipt-badge.open{color:var(--brand);font-weight:600}
.masked{display:flex;align-items:center;gap:8px;color:var(--muted);letter-spacing:.08em}
dd.masked{justify-content:flex-end;gap:6px}
a.unlock{display:flex;align-items:center;gap:8px;margin-top:14px;padding:10px 12px;border-radius:10px;background:var(--brand-tint);color:var(--brand);font-weight:600;text-decoration:none}
a.btn.primary-btn{background:var(--brand);color:#fff;border-color:var(--brand);font-weight:700}
a.btn.record-btn{min-height:56px;gap:10px;font-size:1.05rem;text-align:center}
a.btn.record-btn:hover{color:#fff;background:var(--brand-dark)}
.session-links a svg{margin-right:4px;vertical-align:-2px}
/* The whole row opens the record: the link stretches over its row, so the look stays the same. */
li:has(a.row-link){position:relative;cursor:pointer}
a.row-link::after{content:"";position:absolute;inset:0;border-radius:inherit}
li:has(a.row-link):active{background:var(--ground)}
.notice.locked{display:flex;gap:10px;align-items:flex-start;background:var(--ground);color:var(--ink);border:1px solid var(--line)}
.notice.locked svg{flex:none;margin-top:3px;color:var(--muted)}
a.repeat-link{display:inline-flex;align-items:center;gap:6px;align-self:flex-start;font-weight:600;padding:6px 0}
.upload-status{display:flex;flex-direction:column;gap:6px;font-weight:600;color:var(--brand)}
.upload-status progress{width:100%;height:12px;accent-color:var(--brand)}
.upload-status.failed{color:var(--warn)}
button:disabled{opacity:.5;cursor:not-allowed}
.receipt-list li.preparing .doc{color:var(--muted)}
.spinner{width:22px;height:22px;border:3px solid var(--line-strong);border-top-color:var(--brand);border-radius:50%;animation:spin .8s linear infinite;display:inline-block}
@keyframes spin{to{transform:rotate(360deg)}}
details.others>summary{cursor:pointer;font-weight:700;font-size:1.05rem;padding:10px 0;list-style:none}
details.others>summary::before{content:"▸ ";color:var(--muted)}
details.others[open]>summary::before{content:"▾ "}
details.others>summary::-webkit-details-marker{display:none}
[hidden]{display:none!important}
li.is-voided{opacity:.8}
li.is-voided a,li.is-voided span[style*="font-weight:600"],li.is-voided .meta{text-decoration:line-through}
.void-note{font-size:.85rem;color:var(--warn);font-weight:600}
.session a.attention{background:#FCEBDD;color:#9A3A00;border-radius:6px;padding:2px 8px;text-decoration:none;font-weight:700}
.bill label.choice{font-size:.85rem;padding:0 8px;gap:6px;min-height:48px}
.block{display:block;font-weight:400}
.bill.overdue{border:2px solid var(--warn)}
details.bill.overdue[open]{border-color:var(--warn)}
details>summary{cursor:pointer;padding:6px 0}
a.big-btn{min-height:104px;background:var(--brand);color:#fff;font-size:1.05rem;font-weight:700;border:0;white-space:nowrap;padding:12px 10px;flex-direction:column;gap:4px;text-decoration:none}
a.big-btn .small{font-weight:400;opacity:.85}
.menu-list{list-style:none;margin:0;padding:0;background:var(--card);border:1px solid var(--line);border-radius:16px;overflow:hidden}
.menu-list li+li{border-top:1px solid var(--line-soft)}
.menu-list a{display:flex;align-items:center;gap:14px;padding:12px 14px;min-height:64px;color:var(--ink);text-decoration:none}
.menu-list a>svg{color:var(--muted);flex:none}
.menu-icon{flex:none;width:40px;height:40px;border-radius:12px;background:var(--brand-tint);color:var(--brand);display:flex;align-items:center;justify-content:center}
.menu-icon.initial{font-weight:700;font-size:1.15rem}
.menu-text{flex:1;display:flex;flex-direction:column;gap:2px;min-width:0}
a.big-btn:hover{color:#fff;background:var(--brand-dark)}
a[aria-disabled=true]{pointer-events:none;opacity:.45}
.voided{text-decoration:line-through;color:var(--muted)}
@media (min-width:700px){main{padding:28px 20px}}
.site-foot{padding:8px 0 32px;text-align:center}
.install-link{display:inline-flex;align-items:center;gap:8px;min-height:48px;padding:0 18px;border-radius:999px;border:1px solid var(--line);background:var(--card);color:var(--brand);font-weight:600;text-decoration:none}
@media (display-mode:standalone){.site-foot{display:none}}
.install-intro{text-align:center;align-items:center}
.install-intro h2{margin:0;font-size:1.4rem}
.install-intro p{margin:0}
.install-icon svg{width:72px;height:72px;display:block}
.install-btn{width:100%;min-height:56px;font-size:1.1rem;cursor:pointer}
#instalar-ahora{width:100%}
.install-steps h3{margin:0 0 8px;font-size:1.15rem}
.install-steps ol{margin:0;padding-left:1.4em;display:flex;flex-direction:column;gap:12px;font-size:1.05rem;line-height:1.5}
.install-steps p{margin:12px 0 0}
.key{display:inline-flex;align-items:center;gap:5px;padding:1px 9px;border:1px solid var(--line-strong);border-radius:8px;background:var(--ground);font-weight:600;white-space:nowrap;line-height:1.6}
`;
