"""The page of the web remote, for a phone: one HTML file, its style and script inline, nothing loaded from elsewhere.

It is the phone portal's home too: « Depuis ce téléphone » lists, above the pad, the pages the other
plugins offer the phone now (MediaDeck's « Envoyer à la console », a step of GameDeck that waits…), read from
`/api/portal` once paired; each opens on its own port of the same host. Shown only when there is one.

Built like the console it drives (BC250 Nova): the ink of the console, its mint for the focus, a pad of physical-looking
keys. A held arrow is sent again only once the console has answered the one before: nothing is left to arrive after the
finger is up. The pairing code is typed in six keycaps; a code in the address (`#123456`, the QR code of the console) pairs at
once. The token stays in the phone's browser (localStorage); a 401 sends it back to the code. Added to the home screen
(`manifest`), the page opens from its icon, still paired.

What the console does now (the game that runs, « Quitter le jeu » after a question asked here, the downloads) is read
while the page is on screen; during a game it is read when the page is opened or touched, never on a timer. Every refusal
of the console is said in a sentence (`why`), by its command first (`launch_game`), then by its cause (`game`).
"""
import html
import json

from . import page_look
from .i18n import french, tr


def texts():
    return {
        'title': tr('Télécommande', 'Remote'),
        'pairTitle': tr('Code de la console', 'Console code'),
        'pairHint': tr('Sur la console : Paramètres de la console › Connexions › Télécommande › « Associer un téléphone ». Le code y reste affiché quelques minutes.', 'On the console: Console settings › Connections › Remote › “Pair a phone”. The code stays on screen for a few minutes.'),
        'pair': tr('Associer', 'Pair'),
        'badCode': tr('Ce code ne correspond pas', 'This code does not match'),
        'closed': tr('La console n’attend pas de téléphone. Y ouvrir « Associer un téléphone » : un nouveau code s’affiche.', 'The console is not waiting for a phone. Open “Pair a phone” on it: a new code shows up.'),
        'locked': tr('Trop d’essais : un nouveau code est affiché sur la console. Nouvel essai dans', 'Too many tries: a new code is shown on the console. Try again in'),
        'seconds': tr('s', 's'),
        'lost': tr('La console ne répond pas', 'The console does not answer'),
        'steam': 'Steam', 'qam': tr('Menu rapide', 'Quick menu'),
        'volume': tr('Volume', 'Volume'), 'mute': tr('Couper le son', 'Mute'),
        'rest': tr('Mettre en repos', 'Put to rest'), 'restHint': tr('Écran noir, son coupé ; la première touche la réveille', 'Black screen, sound off; the first press wakes it'),
        'resting': tr('Au repos', 'Resting'),
        'recent': tr('Derniers jeux', 'Recent games'), 'none': tr('Aucun jeu lancé récemment', 'No game played lately'),
        'play': tr('Lancer', 'Play'), 'started': tr('Lancement demandé', 'Launch requested'),
        'forget': tr('Oublier ce téléphone', 'Forget this phone'), 'unpaired': tr('Ce téléphone n’est plus associé à la console.', 'This phone is no longer paired with the console.'),
        'up': tr('Haut', 'Up'), 'down': tr('Bas', 'Down'), 'left': tr('Gauche', 'Left'), 'right': tr('Droite', 'Right'),
        'less': tr('Moins fort', 'Quieter'), 'more': tr('Plus fort', 'Louder'),
        'playing': tr('En jeu', 'Playing'), 'aGame': tr('Un jeu est en cours', 'A game is running'),
        'quit': tr('Quitter le jeu', 'Quit game'), 'cancel': tr('Annuler', 'Cancel'),
        'quitAsk': tr('Quitter le jeu ? Ce qui n’est pas sauvegardé sera perdu.', 'Quit the game? Anything unsaved will be lost.'),
        'quitting': tr('Fermeture du jeu demandée', 'Asked the game to quit'),
        'woke': tr('Console réveillée', 'Console awake'),
        'download': tr('Téléchargement', 'Downloading'), 'install': tr('Installation', 'Installing'), 'update': tr('Mise à jour', 'Updating'),
        'verify': tr('Vérification', 'Verifying'), 'queued': tr('En attente', 'Queued'), 'paused': tr('En pause', 'Paused'),
        'percent': tr('\u202f%', '%'), 'colon': tr('\u00a0: ', ': '),
        'write': tr('Écrire sur la console', 'Type on the console'), 'writeHint': tr('Pour le champ de texte ouvert à l’écran', 'For the text field open on the screen'),
        'field': tr('Champ', 'Field'), 'writeNote': tr('Remplace le contenu du champ. « Écrire et valider » appuie aussi sur Entrée : une recherche se lance.', 'Replaces what the field holds. “Type and enter” presses Enter too: a search starts.'),
        'send': tr('Écrire', 'Type'), 'sendEnter': tr('Écrire et valider', 'Type and enter'), 'close': tr('Fermer', 'Close'), 'written': tr('Texte écrit sur la console', 'Text written on the console'),
        'home': tr('Pour l’ouvrir d’un geste : menu du navigateur › « Ajouter à l’écran d’accueil ».', 'To open it in one tap: browser menu › “Add to Home screen”.'),
        'keep': tr('Ce téléphone reste associé s’il sert au moins une fois tous les 30 jours. La connexion n’est pas chiffrée : à garder pour le Wi-Fi de la maison.', 'This phone stays paired as long as it is used at least once every 30 days. The connection is not encrypted: keep it to your home Wi-Fi.'),
        'why': {
            'launch_game': tr('Un jeu est déjà en cours : le quitter, puis lancer celui-ci.', 'A game is already running: quit it, then launch this one.'),
            'rest_game': tr('Un jeu est en cours. Pour le repos pendant un jeu, allumer « Geler le jeu pendant le repos » dans les paramètres de la console.', 'A game is running. To rest during a game, turn on “Freeze the game during rest” in the console settings.'),
            'field_game': tr('Pas de texte pendant un jeu.', 'No typing during a game.'), 'text_game': tr('Pas de texte pendant un jeu.', 'No typing during a game.'),
            'game': tr('Un jeu est en cours.', 'A game is running.'),
            'press_game': tr('Un jeu est en cours : ouvrir d’abord le menu Steam ou le menu rapide.', 'A game is running: open the Steam menu or the Quick Access menu first.'),
            'saver': tr('L’économiseur d’écran ne s’est pas fermé. Réessayer, ou toucher une manette.', 'The screen saver did not close. Try again, or touch a controller.'),
            'steam': tr('Steam n’a pas répondu. Réessayer dans un instant.', 'Steam did not answer. Try again in a moment.'),
            'gone': tr('Ce jeu n’est plus dans la bibliothèque de la console.', 'This game is no longer in the console’s library.'),
            'no_game': tr('Aucun jeu en cours : il est déjà fermé.', 'No game is running: it is already closed.'),
            'other_game': tr('Un autre jeu est en cours : rien n’a été fermé.', 'Another game is running: nothing was closed.'),
            'no_field': tr('Aucun champ de texte ouvert à l’écran. En ouvrir un, puis réessayer.', 'No text field is open on the screen. Open one, then try again.'),
            'password': tr('Champ de mot de passe : à remplir sur la console, cette connexion n’est pas chiffrée.', 'Password field: fill it in on the console, this connection is not encrypted.'),
            'not_kept': tr('Le champ n’a pas gardé ce texte.', 'The field did not keep this text.'),
            'text_command': tr('Texte refusé : une seule ligne, 200 caractères au plus.', 'Text refused: a single line, 200 characters at most.'),
            'volume': tr('Le volume n’a pas pu être changé.', 'The volume could not be changed.'),
            'lan_only': tr('La console ne répond qu’à son réseau local.', 'The console only answers its local network.'),
            'host': tr('La console ne répond qu’à son réseau local.', 'The console only answers its local network.'),
            'console': tr('Les paramètres de la console n’ont pas répondu. Réessayer dans un instant.', 'The console settings did not answer. Try again in a moment.'),
            'other': tr('La console a refusé cette demande.', 'The console refused this request.'),
        },
        'vpnTitle': tr('Profil VPN', 'VPN profile'),
        'vpnHint': tr('Un fichier .conf (WireGuard) ou .ovpn (OpenVPN) de 64 Kio au plus. Il attend dans Paramètres de la console › Connexions › VPN, prêt à importer.', 'A .conf (WireGuard) or .ovpn (OpenVPN) file of 64 KiB at most. It waits in Console settings › Connections › VPN, ready to import.'),
        'vpnPick': tr('Envoyer un fichier', 'Send a file'),
        'vpnSending': tr('Envoi…', 'Sending…'),
        'vpnSent': tr('Reçu par la console', 'Received by the console'),
        'vpnRefused': tr('Fichier refusé : ce n’est pas un profil WireGuard ou OpenVPN complet', 'File refused: not a complete WireGuard or OpenVPN profile'),
        'vpnTooBig': tr('Fichier trop gros : 64 Kio au plus', 'File too large: 64 KiB at most'),
        'pagesTitle': tr('Depuis ce téléphone', 'From this phone'),
        'waiting': tr('En attente', 'Waiting'), 'until': tr('jusqu’à', 'until'),
        'vpnName': tr('Nom de fichier refusé : lettres, chiffres, espaces, . _ - ( ) + seulement, terminé par .conf ou .ovpn', 'File name refused: letters, digits, spaces, . _ - ( ) + only, ending in .conf or .ovpn'),
    }


PAGE = r'''<!doctype html><html lang="__LANG__"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="__INK__"><title>ConsoleDeck</title>
<link rel="manifest" href="/manifest.webmanifest"><link rel="icon" href="/icon-192.png"><link rel="apple-touch-icon" href="/icon-192.png">
<meta name="apple-mobile-web-app-title" content="ConsoleDeck">
<style>
__ROOT__
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
html,body{margin:0;background:var(--ink);color:var(--text);font:400 16px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
body{padding:calc(16px + env(safe-area-inset-top)) 16px calc(24px + env(safe-area-inset-bottom));max-width:480px;margin:0 auto;user-select:none}
header{display:flex;align-items:center;justify-content:space-between;height:40px;margin-bottom:16px}
.brand{font-weight:600;font-size:17px}.brand span{color:var(--dim);font-weight:400}
.dot{display:inline-flex;align-items:center;gap:8px;color:var(--dim);font-size:14px}
.dot i{width:8px;height:8px;border-radius:4px;background:var(--mint)}.dot[data-off] i{background:var(--warn)}
h2{font-size:15px;font-weight:500;color:var(--dim);margin:28px 0 12px}
p{margin:0;color:var(--dim);font-size:14px}
button{font:inherit;color:inherit;border:0;cursor:pointer;touch-action:manipulation}
.k{background:var(--key);border-radius:12px;box-shadow:inset 0 1px 0 rgba(255,255,255,.06),0 2px 0 rgba(0,0,0,.45);transition:transform .12s var(--ease),background-color .12s var(--ease)}
.k:active,.k[data-down]{transform:translateY(2px) scale(.97);background:var(--key2)}
.k:focus-visible,input:focus-visible{outline:2px solid var(--mint);outline-offset:2px}
.calm .k,.calm .k:active,.calm .k[data-down]{transition:none;transform:none}
@media (prefers-reduced-motion:reduce){.k{transition:none}.k:active,.k[data-down]{transform:none}}
#pair{padding-top:24px}
.caps{display:grid;grid-template-columns:repeat(6,1fr);gap:8px;margin:20px 0 16px;position:relative}
.cap{height:56px;border-radius:10px;background:var(--key);box-shadow:inset 0 1px 0 rgba(255,255,255,.06),0 2px 0 rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;font:500 24px/1 ui-monospace,"SF Mono",Menlo,monospace;font-variant-numeric:tabular-nums}
.cap[data-at]{box-shadow:inset 0 0 0 2px var(--mint),0 2px 0 rgba(0,0,0,.45)}
#code{position:absolute;inset:0;opacity:0;font-size:16px;width:100%}
.main{width:100%;height:52px;border-radius:12px;background:var(--mint);color:var(--on-mint);font-weight:600}
.main:disabled{opacity:.4}
.msg{min-height:20px;margin-top:12px;font-size:14px;color:var(--warn)}
.pad{display:grid;grid-template-columns:1fr 1fr;gap:16px;align-items:center;margin-top:8px}
.cross,.face{position:relative;width:100%;aspect-ratio:1;max-width:200px;justify-self:center}
.cross .k,.face .k{position:absolute;display:flex;align-items:center;justify-content:center}
.cross .k{width:34%;height:34%}
.cross .u{left:33%;top:0}.cross .d{left:33%;bottom:0}.cross .l{left:0;top:33%}.cross .r{right:0;top:33%}
.cross .hub{position:absolute;left:33%;top:33%;width:34%;height:34%;background:var(--key);border-radius:4px}
.face .k{width:36%;height:36%;border-radius:50%;font-weight:600;font-size:18px}
.face .y{left:32%;top:0}.face .a{left:32%;bottom:0}.face .x{left:0;top:32%}.face .b{right:0;top:32%}
.face .a{background:var(--mint);color:var(--on-mint)}.face .a:active,.face .a[data-down]{background:color-mix(in srgb,var(--mint) 82%,#000)}
svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round}
.row{display:grid;gap:12px;margin-top:16px}.row.two{grid-template-columns:1fr 1fr}.row.three{grid-template-columns:1fr 1fr 1fr}
.row .k{height:52px;display:flex;align-items:center;justify-content:center;gap:8px;font-weight:500;font-size:15px}
.rest{height:auto!important;padding:12px 16px;flex-direction:column;align-items:flex-start!important;text-align:left}
.rest small{color:var(--dim);font-weight:400;font-size:13px}
ul{list-style:none;margin:0;padding:0;border-top:1px solid var(--line)}
li{display:flex;align-items:center;gap:12px;height:56px;border-bottom:1px solid var(--line)}
li span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
li .k{height:36px;padding:0 16px;font-size:14px;font-weight:500}
.file{position:relative;height:52px;display:flex;align-items:center;justify-content:center;gap:8px;font-weight:500;font-size:15px;cursor:pointer}
.file input{position:absolute;inset:0;opacity:0;width:100%;cursor:pointer}
#vpnMsg{color:var(--dim)}#vpnMsg[data-bad]{color:var(--warn)}
.pages{border-top:0;margin-bottom:8px}.pages li{height:auto;border:0;margin-bottom:8px}
.pg{display:flex;align-items:center;gap:12px;width:100%;min-height:64px;padding:10px 12px;color:var(--text);text-decoration:none}
.pg .ic{flex:none;width:40px;height:40px;border-radius:10px;background:var(--ink);display:flex;align-items:center;justify-content:center;color:var(--mint)}
.pg .tx{flex:1;min-width:0}.pg .tx b{display:block;font-weight:500;font-size:15px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pg .tx small{display:block;color:var(--dim);font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pg .wait{flex:none;display:inline-flex;align-items:center;gap:6px;color:var(--mint);font-size:13px}.pg .wait i{width:8px;height:8px;border-radius:4px;background:var(--mint)}
.pg .go{flex:none;color:var(--mute)}
.now{background:var(--raise);border-radius:12px;padding:12px 16px;margin-bottom:20px}
.now>*+*{border-top:1px solid var(--line);margin-top:12px;padding-top:12px}
.now b{display:block;font-weight:500;font-size:16px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.now small,.note{display:block;color:var(--dim);font-size:13px}
.game{display:flex;align-items:center;gap:12px}.game .tx{flex:1;min-width:0}
.game .k,.ask .k{height:44px;padding:0 16px;font-size:15px;font-weight:500}
.ask p{color:var(--text);font-size:15px;margin-bottom:12px}.ask div{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.ask .yes{background:var(--warn);color:var(--ink);font-weight:600}
#downloads>*+*{margin-top:12px}
.bar{display:block;height:4px;border-radius:2px;background:var(--key2);margin-top:8px;overflow:hidden}.bar i{display:block;height:100%;background:var(--mint);border-radius:2px}
.panel{background:var(--raise);border-radius:12px;padding:16px;margin-top:16px}
.panel .top{display:flex;align-items:center;gap:12px;margin:-6px 0 4px}.panel .top button{background:none;color:var(--dim);font-size:14px;padding:8px 0 8px 12px}
.panel label{flex:1;min-width:0;font-size:14px;color:var(--dim);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.panel input{width:100%;height:48px;border:1px solid var(--line);border-radius:10px;background:var(--ink);color:var(--text);padding:0 12px;font:inherit;user-select:text}
.panel .note{margin:8px 0 12px}.panel .row{margin-top:0}.panel .main{height:48px}.panel .k{height:48px}.panel .k:disabled{opacity:.4}
#say{position:fixed;left:16px;right:16px;bottom:calc(16px + env(safe-area-inset-bottom));max-width:448px;margin:0 auto;padding:12px 16px;border-radius:12px;background:var(--key2);color:var(--text);font-size:15px;box-shadow:0 8px 24px rgba(0,0,0,.5)}
#say[data-bad]::before{content:"";display:inline-block;width:8px;height:8px;border-radius:4px;background:var(--warn);margin-right:10px;vertical-align:1px}
.foot{margin-top:32px;font-size:13px;line-height:1.5}.foot+.foot{margin-top:8px}
.forget{display:block;margin:32px auto 0;background:none;color:var(--mute);font-size:14px;padding:8px}
[hidden]{display:none!important}
</style></head><body class="__CALM__">
<header><div class="brand">ConsoleDeck <span>· __TITLE__</span></div><div class="dot" id="link" hidden><i></i><b id="linkText" style="font-weight:400"></b></div></header>
<section id="pair" hidden>
 <div style="font-size:22px;font-weight:500">__PAIRTITLE__</div><p style="margin-top:8px">__PAIRHINT__</p>
 <label class="caps" id="caps"><input id="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" aria-label="__PAIRTITLE__">
  <span class="cap"></span><span class="cap"></span><span class="cap"></span><span class="cap"></span><span class="cap"></span><span class="cap"></span></label>
 <button class="main" id="go" disabled>__PAIR__</button><div class="msg" id="pairMsg" role="status"></div>
</section>
<section id="remote" hidden>
 <div class="now" id="now" hidden>
  <div class="game" id="game" hidden><span class="tx"><small id="gameHead"></small><b id="gameName"></b></span><button class="k" id="quit">__QUIT__</button></div>
  <div class="ask" id="ask" role="alertdialog" aria-labelledby="askText" hidden><p id="askText">__QUITASK__</p><div><button class="k" id="quitNo">__CANCEL__</button><button class="k yes" id="quitYes">__QUIT__</button></div></div>
  <div id="downloads" hidden></div>
 </div>
 <div id="pages" hidden><h2 style="margin-top:4px">__PAGESTITLE__</h2><ul class="pages" id="pageList"></ul></div>
 <div class="pad">
  <div class="cross" role="group">
   <button class="k u" data-b="up" aria-label="T.up"><svg viewBox="0 0 24 24"><path d="M6 15l6-6 6 6"/></svg></button>
   <button class="k l" data-b="left" aria-label="T.left"><svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg></button>
   <span class="hub"></span>
   <button class="k r" data-b="right" aria-label="T.right"><svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg></button>
   <button class="k d" data-b="down" aria-label="T.down"><svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg></button>
  </div>
  <div class="face" role="group">
   <button class="k y" data-b="y">Y</button><button class="k x" data-b="x">X</button>
   <button class="k b" data-b="b">B</button><button class="k a" data-b="a">A</button>
  </div>
 </div>
 <div class="row two">
  <button class="k" data-b="steam"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3"/></svg>__STEAM__</button>
  <button class="k" data-b="qam"><svg viewBox="0 0 24 24"><circle cx="6" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="18" cy="12" r="1.2"/></svg>__QAM__</button>
 </div>
 <div class="row three" role="group" aria-label="__VOLUME__">
  <button class="k" data-v="down" aria-label="__LESS__"><svg viewBox="0 0 24 24"><path d="M4 10v4h4l5 4V6L8 10z"/><path d="M17 12h4"/></svg></button>
  <button class="k" data-v="mute" aria-label="__MUTE__"><svg viewBox="0 0 24 24"><path d="M4 10v4h4l5 4V6L8 10z"/><path d="M17 9l5 6M22 9l-5 6"/></svg></button>
  <button class="k" data-v="up" aria-label="__MORE__"><svg viewBox="0 0 24 24"><path d="M4 10v4h4l5 4V6L8 10z"/><path d="M17 12h4M19 10v4"/></svg></button>
 </div>
 <div class="row"><button class="k rest" id="write"><span>__WRITE__</span><small>__WRITEHINT__</small></button></div>
 <form class="panel" id="writer" autocomplete="off" hidden><div class="top"><label for="line" id="lineName"></label><button type="button" id="writeNo">__CLOSE__</button></div>
  <input id="line" type="text" maxlength="200" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="send">
  <span class="note">__WRITENOTE__</span><div class="row two"><button type="button" class="k" id="writeOnly" disabled>__SEND__</button><button class="main" id="writeYes" disabled>__SENDENTER__</button></div></form>
 <div class="row"><button class="k rest" id="rest"><span>__REST__</span><small>__RESTHINT__</small></button></div>
 <h2>__RECENT__</h2><ul id="games"></ul><p id="noGames" hidden>__NONE__</p>
 <h2>__VPNTITLE__</h2><p>__VPNHINT__</p>
 <div class="row"><label class="k file"><svg viewBox="0 0 24 24"><path d="M12 16V4M7 9l5-5 5 5"/><path d="M5 20h14"/></svg><span id="vpnPick">__VPNPICK__</span>
  <input type="file" id="vpnFile" accept=".conf,.ovpn"></label></div><div class="msg" id="vpnMsg" role="status"></div>
 <p class="foot" id="home">__HOME__</p><p class="foot">__KEEP__</p>
 <button class="forget" id="forget">__FORGET__</button>
</section>
<div id="say" role="status" hidden></div>
<script>
(function(){
var T=__TEXTS__,KEY='consoledeck-remote-token',token='';
try{token=localStorage.getItem(KEY)||''}catch(e){}
var $=function(id){return document.getElementById(id)};
document.querySelectorAll('[aria-label^="T."]').forEach(function(el){el.setAttribute('aria-label',T[el.getAttribute('aria-label').slice(2)])});
function show(paired){$('pair').hidden=paired;$('remote').hidden=!paired;$('link').hidden=!paired;if(!paired)setTimeout(function(){$('code').focus()},50)}
function link(ok,text){var l=$('link');if(ok)l.removeAttribute('data-off');else l.setAttribute('data-off','');$('linkText').textContent=text}
function call(path,body){
 var o={method:body?'POST':'GET',headers:{}};
 if(token)o.headers.Authorization='Bearer '+token;
 if(body){o.headers['Content-Type']='application/json';o.body=JSON.stringify(body)}
 return fetch(path,o).then(function(r){return r.json().catch(function(){return{}}).then(function(j){j.status=r.status;return j})});
}
function lost(){link(false,T.lost)}
/* a sentence at the foot of the page; `bad`: a refusal */
var saying=0;
function say(text,bad){var s=$('say');clearTimeout(saying);s.textContent=text;s.hidden=!text;if(bad)s.setAttribute('data-bad','');else s.removeAttribute('data-bad');
 if(text)saying=setTimeout(function(){s.hidden=true},bad?6000:2500)}
function why(what,r){return T.why[what+'_'+r.error]||T.why[r.error]||(what==='volume'?T.why.volume:T.why.other)}
var readAt=0,playing=false;
function cmd(body){
 return call('/api/cmd',body).then(function(r){
  if(r.status===401){forget();say(T.unpaired,true);return r}
  link(true,r.resting?T.resting:'');
  if(!r.ok)say(why(body.do,r),true);else if(r.woke)say(T.woke);
  if(playing&&Date.now()-readAt>15000)refresh();      /* a game is on: read when the page is touched, no timer */
  return r}).catch(function(){lost();say(T.lost,true);return{}});
}
function forget(){token='';try{localStorage.removeItem(KEY)}catch(e){}show(false)}
/* pairing */
var code=$('code'),caps=$('caps').querySelectorAll('.cap');
function draw(){var v=code.value.replace(/\D/g,'').slice(0,6);code.value=v;
 caps.forEach(function(c,i){c.textContent=v[i]||'';if(i===Math.min(v.length,5))c.setAttribute('data-at','');else c.removeAttribute('data-at')});
 $('go').disabled=v.length!==6}
code.addEventListener('input',function(){$('pairMsg').textContent='';draw();if(code.value.length===6)pair(code.value)});
$('go').addEventListener('click',function(){pair(code.value)});
function pair(v){
 $('go').disabled=true;
 call('/api/pair',{code:v}).then(function(r){
  if(r.token){token=r.token;try{localStorage.setItem(KEY,token)}catch(e){}code.value='';draw();show(true);refresh();return}
  code.value='';draw();
  $('pairMsg').textContent=r.error==='locked'?T.locked+' '+(r.retry||30)+' '+T.seconds:r.error==='closed'?T.closed:r.error==='code'?T.badCode:why('pair',r);
 }).catch(function(){$('pairMsg').textContent=T.lost;draw()});
}
/* keys: a tap is one press (the console presses and releases it); held, an arrow is sent again, marked as held */
var held=null;
function press(b,held){if(!held&&navigator.vibrate)try{navigator.vibrate(8)}catch(e){}return cmd(held?{do:'press',button:b,repeat:true}:{do:'press',button:b})}
function release(){if(held){clearTimeout(held.t);clearInterval(held.i);held.el.removeAttribute('data-down');held=null}}
document.querySelectorAll('[data-b]').forEach(function(el){
 var b=el.getAttribute('data-b'),arrow=['up','down','left','right'].indexOf(b)>=0;
 el.addEventListener('pointerdown',function(e){e.preventDefault();release();el.setAttribute('data-down','');
  var h=held={el:el,t:0,i:0,wait:false},send=function(again){if(h.wait)return;h.wait=true;press(b,again).then(function(){h.wait=false})};
  send(false);if(arrow)h.t=setTimeout(function(){h.i=setInterval(function(){send(true)},160)},420)});
 ['pointerup','pointercancel','pointerleave'].forEach(function(n){el.addEventListener(n,release)});
 el.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' '){e.preventDefault();press(b)}});
});
document.querySelectorAll('[data-v]').forEach(function(el){el.addEventListener('click',function(){cmd({do:'volume',step:el.getAttribute('data-v')})})});
$('rest').addEventListener('click',function(){cmd({do:'rest'})});
$('forget').addEventListener('click',function(){call('/api/forget',{}).catch(function(){});forget()});
/* what the console does now: the game that runs (quit after a question asked here), the downloads */
var current=0;
function now(r){
 var g=r.game,list=r.downloads||[],box=$('downloads');
 playing=!!g;$('now').hidden=!g&&!list.length;$('game').hidden=!g;
 if(!g||g.appid!==current)$('ask').hidden=true;
 current=g?g.appid:0;
 if(g){$('gameHead').textContent=T.playing;$('gameName').textContent=g.name||T.aGame;$('quit').hidden=!g.appid||!$('ask').hidden}
 box.hidden=!list.length;box.textContent='';
 list.forEach(function(d){
  var line=document.createElement('div'),head=document.createElement('small'),name=document.createElement('b');
  head.textContent=T[d.phase]+(d.percent===null?'':T.colon+d.percent+T.percent);name.textContent=d.name;
  line.appendChild(head);line.appendChild(name);
  if(d.percent!==null){var bar=document.createElement('span'),fill=document.createElement('i');bar.className='bar';fill.style.width=d.percent+'%';bar.appendChild(fill);line.appendChild(bar)}
  box.appendChild(line)});
}
function asking(on){$('ask').hidden=!on;$('quit').hidden=on||!current}
$('quit').addEventListener('click',function(){asking(true)});
$('quitNo').addEventListener('click',function(){asking(false)});
$('quitYes').addEventListener('click',function(){asking(false);
 cmd({do:'quit',appid:current}).then(function(r){if(r.ok){say(T.quitting);setTimeout(refresh,3000);setTimeout(refresh,8000)}else if(r.error)refresh()})});
/* a line typed here goes into the text field open on the console */
function writer(on){$('writer').hidden=!on;$('write').parentNode.hidden=on;$('line').value='';able()}
function able(off){$('writeYes').disabled=$('writeOnly').disabled=!!off||!$('line').value.trim()}
$('write').addEventListener('click',function(){cmd({do:'field'}).then(function(r){
 if(!r.ok||r.woke)return;$('lineName').textContent=T.field+(r.name?T.colon+r.name:'');writer(true);$('line').focus()})});
$('writeNo').addEventListener('click',function(){writer(false)});
$('line').addEventListener('input',function(){able()});
$('writeOnly').addEventListener('click',function(){send(false)});
$('writer').addEventListener('submit',function(e){e.preventDefault();send(true)});
function send(enter){
 var text=$('line').value.replace(/[\u00a0\u202f]/g,' ').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\ufeff]/g,'').slice(0,200);
 if(!text.trim())return;able(true);
 cmd(enter?{do:'text',text:text,enter:true}:{do:'text',text:text}).then(function(r){if(r.ok&&!r.woke){say(T.written);writer(false)}else able()})}
if(window.matchMedia&&matchMedia('(display-mode: standalone)').matches)$('home').hidden=true;
/* recent games */
function games(list){
 var ul=$('games');ul.textContent='';$('noGames').hidden=!!(list&&list.length);
 (list||[]).forEach(function(g){
  var li=document.createElement('li'),name=document.createElement('span'),go=document.createElement('button');
  name.textContent=g.name;go.className='k';go.textContent=T.play;
  go.addEventListener('click',function(){cmd({do:'launch',appid:g.appid}).then(function(r){if(r.ok){go.textContent=T.started;setTimeout(function(){go.textContent=T.play},2500);setTimeout(refresh,8000)}})});
  li.appendChild(name);li.appendChild(go);ul.appendChild(li);
 });
}
function refresh(){
 if(!token||document.hidden)return;
 readAt=Date.now();
 call('/api/state').then(function(r){if(r.status===401)return forget();link(true,r.resting?T.resting:'');games(r.recent);now(r)}).catch(lost);
 portal();
}
document.addEventListener('visibilitychange',refresh);
/* every 30 s, every 10 s while something downloads; never by itself during a game */
setInterval(function(){if(!playing&&Date.now()-readAt>=($('downloads').hidden?29000:9000))refresh()},10000);
/* the phone portal: the other plugins' pages for the phone, each on its own port of this same host */
var ICONS={cast:'<path d="M3 17a4 4 0 0 1 4 4M3 13a8 8 0 0 1 8 8M3 9V6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-6"/>',
 keyboard:'<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10h.01M11 10h.01M15 10h.01M7 14h10"/>',
 link:'<path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1"/><path d="M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1"/>',
 download:'<path d="M12 4v12M7 11l5 5 5-5"/><path d="M5 20h14"/>',
 shield:'<path d="M12 3l7 3v6c0 4-3 7.5-7 9-4-1.5-7-5-7-9V6z"/><path d="M9 12l2 2 4-4"/>',
 user:'<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
 remote:'<rect x="7" y="2" width="10" height="20" rx="3"/><path d="M12 7v.01M10 12h4"/>'};
var shown='';
function hhmm(t){var d=new Date(t*1000);return('0'+d.getHours()).slice(-2)+':'+('0'+d.getMinutes()).slice(-2)}
function pages(list){
 list=(list||[]).filter(function(p){return p&&+p.port>0&&/^\/(?!\/)/.test(p.path||'')});
 var key=JSON.stringify(list);if(key===shown)return;shown=key;
 var ul=$('pageList');ul.textContent='';$('pages').hidden=!list.length;
 list.forEach(function(p){
  var li=document.createElement('li'),a=document.createElement('a'),ic=document.createElement('span'),tx=document.createElement('span'),
   b=document.createElement('b'),sm=document.createElement('small');
  a.className='k pg';a.rel='noreferrer';a.setAttribute('href',location.protocol+'//'+location.hostname+':'+p.port+p.path);
  ic.className='ic';ic.innerHTML='<svg viewBox="0 0 24 24">'+(ICONS[p.icon]||ICONS.link)+'</svg>';
  tx.className='tx';b.textContent=p.name;sm.textContent=[p.from,p.expires?T.until+' '+hhmm(p.expires):p.hint].filter(Boolean).join(' · ');
  tx.appendChild(b);tx.appendChild(sm);a.appendChild(ic);a.appendChild(tx);
  if(p.waiting){var w=document.createElement('span');w.className='wait';w.innerHTML='<i></i>';w.appendChild(document.createTextNode(T.waiting));a.appendChild(w)}
  var go=document.createElement('span');go.className='go';go.innerHTML='<svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>';a.appendChild(go);
  li.appendChild(a);ul.appendChild(li);
 });
}
function portal(){
 if(!token||document.hidden)return;
 call('/api/portal').then(function(r){if(r.status===401)return forget();pages(r.pages)}).catch(function(){});
}
setInterval(function(){if(!playing)portal()},8000);
/* a VPN profile, sent once paired (64 KiB at most, as base64 in JSON) */
$('vpnFile').addEventListener('change',function(){
 var f=this.files&&this.files[0],msg=$('vpnMsg');this.value='';if(!f)return;
 function say(t,bad){msg.textContent=t;if(bad)msg.setAttribute('data-bad','');else msg.removeAttribute('data-bad')}
 if(!/^[A-Za-z0-9][A-Za-z0-9 ._()+-]{0,79}$/.test(f.name)||!/\.(conf|ovpn)$/i.test(f.name))return say(T.vpnName,true);
 if(f.size>65536)return say(T.vpnTooBig,true);
 var r=new FileReader();say(T.vpnSending);
 r.onload=function(){var b=new Uint8Array(r.result),s='';for(var i=0;i<b.length;i+=8192)s+=String.fromCharCode.apply(null,b.subarray(i,i+8192));
  call('/api/vpn-file',{name:f.name,data:btoa(s)}).then(function(x){if(x.status===401)return forget();say(x.ok?T.vpnSent+' · '+f.name:T.vpnRefused,!x.ok)}).catch(lost)};
 r.readAsArrayBuffer(f);
});
/* a code in the address (the QR code of the console) pairs at once */
var fromQr=(location.hash||'').replace(/\D/g,'');
if(fromQr.length===6){history.replaceState(null,'',location.pathname);
 var byCode=function(){show(false);code.value=fromQr;draw();pair(fromQr)};
 /* a phone the console has forgotten pairs again with the code it has just scanned */
 if(!token)byCode();else call('/api/state').then(function(r){if(r.status===401){forget();byCode()}else{show(true);refresh()}}).catch(function(){show(true);lost()})}
else{show(!!token);if(token)refresh()}
draw();
})();
</script></body></html>'''


def page(calm=False, look=None):
    """The page, in the language of Steam, as bytes. `calm`: the console's « Animations réduites »; `look`: the colours of
    the console's look (page_look.py), the default palette's when it gives none."""
    t = texts()
    colours = page_look.colours(look)
    out = PAGE.replace('__ROOT__', page_look.remote_root(colours)).replace('__INK__', colours['ink'])
    out = out.replace('__TEXTS__', json.dumps(t, ensure_ascii=False).replace('</', '<\\/'))
    out = out.replace('__LANG__', 'fr' if french() else 'en').replace('__CALM__', 'calm' if calm else '')
    for key in ('title', 'pairTitle', 'pairHint', 'pair', 'steam', 'qam', 'volume', 'mute', 'rest', 'restHint', 'recent',
                'none', 'forget', 'less', 'more', 'vpnTitle', 'vpnHint', 'vpnPick', 'pagesTitle',
                'quit', 'quitAsk', 'cancel', 'write', 'writeHint', 'writeNote', 'send', 'sendEnter', 'close', 'home', 'keep'):
        out = out.replace(f'__{key.upper()}__', html.escape(t[key]))
    return out.encode('utf-8')


def manifest(look=None):
    """The page's manifest: its name, its icon and its colours once added to the phone's home screen."""
    ink = page_look.colours(look)['ink']
    return json.dumps({
        'name': f"ConsoleDeck · {tr('Télécommande', 'Remote')}", 'short_name': 'ConsoleDeck', 'id': '/', 'start_url': '/', 'scope': '/',
        'display': 'standalone', 'orientation': 'portrait', 'background_color': ink, 'theme_color': ink, 'lang': 'fr' if french() else 'en',
        'icons': [{'src': path, 'sizes': f'{size}x{size}', 'type': 'image/png', 'purpose': 'any maskable'}
                  for path, size in (('/icon-192.png', 192), ('/icon-512.png', 512))],
    }, ensure_ascii=False).encode('utf-8')


__all__ = ['manifest', 'page', 'texts']
