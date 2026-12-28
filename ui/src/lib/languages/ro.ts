// Written by scripts/languages.mjs. The words may be edited by hand; ui/src/lib/languages/README.md says how.
import type { LanguageFile } from "../language";

export const LINES: LanguageFile["LINES"] = {
  "app.rail.label": "Starea spațiului de lucru",
  "app.resize.label": "Redimensionați coloanele",
  "app.profile.label": "Profilul agentului",
  "app.profile.default": "Thread-urile noi folosesc acest profil",
  "app.tabClose.label": "Confirmați închiderea unei file",
  "app.tabClose.running":
    "{n, plural, one {O comandă a fost pornită în această filă și nu s-a terminat:} few {# comenzi au fost pornite în această filă și nu s-au terminat:} other {# de comenzi au fost pornite în această filă și nu s-au terminat:}}",
  "app.tabClose.conversation":
    "{n, plural, one {Un panou de aici arată o conversație.} few {# panouri de aici arată o conversație.} other {# de panouri de aici arată o conversație.}} Închiderea unuia nu oprește niciun agent și nu șterge niciun Thread.",
  "app.tabClose.endsInTmux":
    "tmux încheie ce rulează în ea. Ca să rămână pornită, detașați în schimb sesiunea din Conexiuni.",
  "tmux.new": "Sesiune nouă",
  "tmux.new.name": "Numele unei sesiuni tmux noi",
  "tmux.new.placeholder": "Nume, sau lăsați gol",
  "tmux.new.why":
    "Porniți o sesiune tmux pe acest Mac, în folderul panoului folosit, și deschideți-o ca file. Rulează în continuare când Tervin se închide.",
  "tmux.host": "Sesiuni tmux pe {host}",
  "tmux.host.button": "tmux",
  "tmux.host.button.why": "Listați sesiunile tmux de pe acest host, ca să deschideți una ca file.",
  "tmux.host.why":
    "Rulează tmux list-sessions pe {host} prin ssh, o dată la fiecare apăsare. Nu se pornește nimic acolo. Într-o sesiune pe care o deschideți, acel tmux păstrează un timp în jurnalul său de mesaje ce tastați, inclusiv o parolă.",
  "tmux.host.ask": "Întrebați {host}",
  "tmux.host.asking": "Se întreabă…",
  "tmux.host.none": "tmux de pe {host} nu are sesiuni.",
  "tmux.host.windows": "ferestre: {n}",
  "tmux.host.attached": "atașată",
  "tmux.host.ours": "Păstrată de Tervin: deschideți-o de pe cardul Task-ului sau din rândul shell-ului",
  "tmux.host.live": "{session} pe {host}, deschideți ca file",
  "tmux.host.lost": "Atașați din nou din Conexiuni, cu butonul tmux de lângă host.",
  "tmux.notTyped":
    "Tervin nu poate confirma că a ajuns ce ați tastat la un prompt ascuns în {session}: {reason}. Nu a fost trimis din nou, iar ce ați tastat imediat după nu a fost trimis. Apăsați Control-U ca să ștergeți linia, apoi tastați-o din nou.",
  "tmux.ended":
    "Tervin nu a încheiat nimic în sesiune. Dacă tmux încă o rulează, atașați din nou din Conexiuni.",
  "place.tab": "fila {tab}, panoul {pane}",
  "place.tabAlone": "fila {tab}",
  "place.float": "panoul flotant {pane} peste fila {tab}",
  "place.dock.left": "panoul {pane} andocat la stânga",
  "place.dock.right": "panoul {pane} andocat la dreapta",
  "place.dock.bottom": "panoul {pane} andocat jos",
  "place.inSpace": "{place}, în space-ul „{space}”",
  "space.strip": "Spaces",
  "space.named": "Space {n}",
  "space.rename": "Numele acestui space",
  "space.waiting": "{n} în așteptare",
  "space.help": "Dublu clic ca să redenumiți. Trageți o filă aici ca să o mutați în acest space.",
  "innerTabs.label": "Filele din această divizare",
  "innerTabs.columns": "Coloane",
  "innerTabs.new": "Filă nouă în această divizare",
  "innerTabs.toWaiting": "Mergeți la un panou de aici care vă așteaptă",
  "innerTabs.none": "Acest panou nu are alte file lângă el în divizarea sa.",
  "innerTabs.noNeighbour": "Nu există altă divizare în această filă la care să se alăture.",
  "space.none": "Există un singur space. „Space nou” face încă unul.",
  "space.taken": "Există deja un space numit „{name}”.",
  "space.tmux":
    "tmux aranjează această filă, deci un panou nu poate ieși din ea. Mutați întreaga filă în space.",
  "aside.float": "Flotant",
  "aside.dock": "Andocat",
  "aside.bar":
    "Trageți ca să îl mutați. La marginea din stânga, din dreapta sau de jos se andochează; peste numele unei file, intră în acea filă.",
  "aside.toFloat": "Faceți flotant",
  "aside.toDock": "Andocați la dreapta",
  "aside.back": "Puneți înapoi în filă",
  "aside.resize": "Redimensionați acest panou",
  "aside.onlyPane":
    "Acesta este singurul panou al filei sale, deci nu ar rămâne nimic sub el. Divizați mai întâi fila sau andocați panoul.",
  "aside.onlyTab":
    "Aceasta este singura filă de aici, deci nu ar rămâne nimic lângă panoul andocat. Deschideți o altă filă sau divizați-o mai întâi pe aceasta.",
  "aside.noOther": "Niciun panou nu este flotant sau andocat aici.",
  "app.notice.ctlSpaceRefused":
    "{actor} a cerut {verb}, ceea ce ar fi schimbat space-ul la care vă uitați. Nu s-a schimbat nimic.",
  "palette.space.go": "Mergeți la space: {name}",
  "palette.space.move": "Mutați fila în space: {name}",
  "palette.space.moveNew": "Mutați fila într-un space nou",
  "palette.space.rename": "Redenumiți acest space",
  "palette.space.prompt":
    "Space-ul primește acest nume. Return îl redenumește; Escape închide fără redenumire.",
  "palette.space.placeholder": "Nume nou pentru acest space",
  "layout.nothingToUndo": "Nu mai există divizare, mutare, redimensionare sau închidere de anulat.",
  "layout.nothingToRedo": "Nu există nicio schimbare de dispunere de refăcut.",
  "layout.changedSince":
    "Panourile s-au schimbat între timp, deci nu se poate trece la acea schimbare de dispunere și a fost abandonată.",
  "layout.closeIsGone":
    "Acea închidere nu poate fi anulată. Procesul s-a încheiat, iar ce arăta un panou închis se păstrează un minut, pentru ultimul închis.",
  "tmux.arranges":
    "tmux aranjează această filă, iar Tervin nu are cum să îi ceară asta. Divizarea, schimbul, zoomul, redimensionarea, închiderea și mutarea în altă filă a sesiunii funcționează aici.",
  "tmux.held": "{size}, stabilită de tmux",
  "tmux.held.why":
    "tmux ține această fereastră la {size}, pentru că o arată un alt client sau așa spune opțiunea window-size. Tervin o desenează la acea dimensiune și nu o micșorează pentru nimeni altcineva. Umple din nou fila după ce tmux îi permite.",
  "tmux.held.divider":
    "Nu s-a redimensionat nimic. tmux ține această fereastră la {size}, pentru că o arată un alt client sau așa spune opțiunea window-size.",
  "tmux.shared": "dimensiune partajată",
  "tmux.shared.why":
    "Și un alt client arată această fereastră, iar tmux nu o face acolo mai mare decât este desenată aici. Detașați sesiunea aici ca să îi dați drumul.",
  "tmux.unobserved": "tmux rulează acest panou, iar orice altceva atașat la el poate porni o comandă acolo.",
  "app.tabClose.ends": "Închiderea filei îi încheie shell-urile. Unul ținut de tmux nu este încheiat de ea.",
  "app.tabRename.help":
    "Return ca să redenumiți, Escape ca să renunțați. Un nume gol revine la titlul propriu al panoului.",
  "app.tabGroup.help":
    "Return ca să puneți fila în acest grup, Escape ca să renunțați. Un nume gol o scoate din grupul ei.",
  "app.tabTitle.typed": "Acest nume a fost tastat, deci niciun program din filă nu îl poate schimba.",
  "app.tabPicked": "Selectată",
  "app.tabPinned": "Fixată",
  "app.tabMuted": "fără sunet",
  "app.tabMuted.some": "parțial fără sunet",
  "app.tabMuted.tab":
    "Această filă este pe mut: fără banner macOS, sunet sau salt în Dock. Ce vă așteaptă este afișat în continuare.",
  "app.tabMuted.project":
    "Proiectul ei este pe mut: fără banner macOS, sunet sau salt în Dock. Ce vă așteaptă este afișat în continuare.",
  "app.tabMuted.some.why":
    "Un panou de aici este într-un proiect pus pe mut: de la el nu vine banner macOS, sunet sau salt în Dock.",
  "app.folderColour": "Culoarea folderului: {colour} ({folder})",
  "app.notice.tabPulls": "Comutatorul nu a fost salvat, deci rămâne cum era: {reason}",
  "app.notice.folderColour": "Culoarea folderului nu a fost salvată, deci nu s-a schimbat nimic: {reason}",
  "app.tabClose.confirm":
    "{n, plural, one {Închideți fila} few {Închideți # file} other {Închideți # de file}}",
  "app.tabClose.unobserved":
    "Nu s-a observat dacă încă mai rulează ceva în {n, plural, one {această filă} few {aceste file} other {aceste file}}.",
  "sideTab.search": "Căutați în file",
  "sideTab.shown": "{shown} din {n} file",
  "sideTab.hiddenWaiting":
    "{n, plural, one {# filă neafișată vă solicită} few {# file neafișate vă solicită} other {# de file neafișate vă solicită}}",
  "sideTab.old": "vechi",
  "sideTab.old.why": "Citit la {time} și de atunci nu: {reason}",
  "sideTab.readAt": "Citit la {time}.",
  "sideTab.unread": "git necitit",
  "sideTab.detached": "detașat",
  "sideTab.noBranch": "fără branch",
  "sideTab.clean": "fără modificări",
  "sideTab.files":
    "{n, plural, one {# fișier modificat} few {# fișiere modificate} other {# de fișiere modificate}}",
  "sideTab.lines": "{added} linii adăugate, {removed} eliminate",
  "sideTab.linesNotCounted": "Liniile nu au fost numărate.",
  "sideTab.moreAgents": "încă +{n}",
  "sideTab.pull.open": "deschis",
  "sideTab.pull.draft": "ciornă",
  "sideTab.pull.closed": "închis",
  "sideTab.pull.merged": "integrat",
  "sideTab.pull.unread": "pull request necitit",
  "sideTab.pull.old": "Necitit din nou: {reason}",
  "settings.label.sideTabs": "File laterale",
  "settings.sideTab.folder": "Folder",
  "settings.sideTab.branch": "Branch",
  "settings.sideTab.changes": "Linii modificate",
  "settings.sideTab.agent": "Agent",
  "settings.sideTab.pull": "Pull request",
  "settings.sideTab.pull.hint":
    "Acestea apar când Filele sunt la stânga sau la dreapta. „Pull request” întreabă github.com prin propriul dumneavoastră gh, cu numele repository-ului și al branch-ului. Este dezactivat până îl activați.",
  "settings.changes.name.sideTabFolder": "Folderul în filele laterale",
  "settings.changes.name.sideTabBranch": "Branch-ul în filele laterale",
  "settings.changes.name.sideTabChanges": "Liniile modificate în filele laterale",
  "settings.changes.name.sideTabAgent": "Agentul în filele laterale",
  "tabMenu.pin": "Fixați fila",
  "tabMenu.unpin": "Anulați fixarea filei",
  "tabMenu.pinSeveral": "Fixați {n} file",
  "tabMenu.unpinSeveral": "Anulați fixarea a {n} file",
  "tabMenu.mute": "Puneți fila pe mut",
  "tabMenu.unmute": "Reactivați sunetul filei",
  "tabMenu.muteSeveral": "Puneți {n} file pe mut",
  "tabMenu.unmuteSeveral": "Reactivați sunetul pentru {n} file",
  "tabMenu.groupSeveral": "Grupați {n} file…",
  "tabMenu.closeSeveral": "Închideți {n} file",
  "tabMenu.closeOthers": "Închideți celelalte file",
  "tabMenu.folder": "Culoare pentru {folder}…",
  "tabMenu.folderColour": "{folder}: {colour}",
  "tabMenu.folderNone": "{folder}: fără culoare",
  "settings.label.tabStripHidden": "Ascundeți bara de file",
  "settings.tabStripHidden.hint":
    "Bara laterală spune atunci câte file există și care vă solicită, iar meniul ei le listează și readuce bara.",
  "settings.label.tabCloseSide": "Butonul de închidere",
  "settings.tabCloseSide.left": "La stânga numelui",
  "settings.tabCloseSide.right": "La dreapta numelui",
  "hiddenTabs.count": "{n, plural, one {# filă} few {# file} other {# de file}}",
  "hiddenTabs.waiting": "{n} vă așteaptă",
  "hiddenTabs.ended": "{n} finalizate sau încheiate",
  "hiddenTabs.broadcast": "Difuzarea este activă",
  "hiddenTabs.tab.waiting": "vă așteaptă",
  "hiddenTabs.tab.running": "rulează o comandă",
  "hiddenTabs.tab.finished": "o comandă s-a terminat ({status})",
  "hiddenTabs.tab.ended": "un panou s-a închis",
  "hiddenTabs.tab.broadcast": "difuzarea ajunge la {panes}",
  "hiddenTabs.new": "Terminal nou",
  "hiddenTabs.show": "Afișați bara de file",
  "app.tabBroadcast": "difuzare",
  "app.tabBroadcast.why": "Ce tastați în orice panou al difuzării ajunge și la {panes}",
  "broadcast.addPane": "Difuzați și la {pane} în {at}, „{tab}”",
  "broadcast.addTab": "Difuzați și la {at}, „{tab}”: {panes}",
  "broadcast.added.one": "{names} a fost adăugat la difuzare: ce tastați în orice membru ajunge și la el.",
  "broadcast.added.many":
    "{names} au fost adăugate la difuzare: ce tastați în orice membru ajunge și la ele.",
  "broadcast.leftOut.files":
    "{n, plural, one {1 panou care arată un fișier a fost lăsat pe dinafară} few {# panouri care arată un fișier au fost lăsate pe dinafară} other {# de panouri care arată un fișier au fost lăsate pe dinafară}}: {names}.",
  "broadcast.leftOut.talks":
    "{n, plural, one {1 panou care arată o conversație a fost lăsat pe dinafară} few {# panouri care arată o conversație au fost lăsate pe dinafară} other {# de panouri care arată o conversație au fost lăsate pe dinafară}}: {names}.",
  "broadcast.leftOut.pages":
    "{n, plural, one {1 panou care arată o pagină web a fost lăsat pe dinafară} few {# panouri care arată o pagină web au fost lăsate pe dinafară} other {# de panouri care arată o pagină web au fost lăsate pe dinafară}}: {names}.",
  "broadcast.leftOut.unseen":
    "{n, plural, one {1 panou care nu se vede a fost lăsat pe dinafară} few {# panouri care nu se văd au fost lăsate pe dinafară} other {# de panouri care nu se văd au fost lăsate pe dinafară}}: {names}.",
  "broadcast.otherTabs": "Pentru un panou din altă filă, căutați în paletă „Difuzați și la”.",
  "settings.label.tabCycle": "Ctrl+Tab",
  "settings.tabCycle.recent": "Ultima folosită",
  "settings.tabCycle.position": "Poziție",
  "settings.tabCycle.recent.why":
    "Trece la fila în care ați fost înaintea acesteia. Țineți Ctrl apăsat ca să mergeți mai înapoi; Shift inversează sensul.",
  "settings.tabCycle.position.why": "Trece la următoarea filă din bară. Shift inversează sensul.",
  "app.tabBell": "Un panou din această filă a sunat clopoțelul sau a trimis o notificare",
  "app.tabThreadWaiting": "Un Thread din această filă vă așteaptă",
  "app.tabBellAndThread":
    "Un panou din această filă a sunat clopoțelul sau a trimis o notificare, iar un Thread din ea vă așteaptă",
  "pane.waiting": "vă așteaptă",
  "app.tabProgramBlocked": "Un program din această filă spune că așteaptă o intrare",
  "app.tabPassword": "O comandă din această filă cere o parolă",
  "app.notice.passwordAsked": "O comandă din {at} cere o parolă.",
  "pane.programWaiting": "un program de aici spune că așteaptă o intrare",
  "pane.head.externalStatus": "raportat de {actor}: {text}",
  "farshell.offer": "Arătați comenzile ca și carduri",
  "farshell.title": "Arătați ca și carduri ce rulează shell-ul de aici",
  "farshell.sends":
    "Tervin tastează această linie, toată așa cum o vedeți, și un Return în shell-ul din interior",
  "farshell.changes":
    "Schimbă acel shell până se încheie shell-ul și nu creează niciun fișier acolo. Funcționează în bash 5.1 sau mai nou și în zsh. A doua jumătate leagă o tastă acolo, pe care Tervin o apasă doar când deschideți completările.",
  "farshell.history.bash": "bash primește instrucțiunea să elimine linia din istoricul său.",
  "farshell.history.zsh":
    "zsh păstrează linia în istoricul său, pe care îl poate salva în fișierul de istoric de acolo, dacă HIST_IGNORE_SPACE nu este setat.",
  "farshell.history.unknown":
    "bash primește instrucțiunea să elimine linia din istoricul său. zsh o păstrează și o poate salva în fișierul de istoric de acolo, dacă HIST_IGNORE_SPACE nu este setat.",
  "farshell.word":
    "Cardurile arată atunci ce raportează acel shell. Tervin nu poate verifica asta și nu rulează pași acolo.",
  "farshell.send": "Trimiteți această linie",
  "farshell.again": "Încercați din nou",
  "farshell.close": "Închideți",
  "farshell.waiting": "Trimis. Se așteaptă până la {n} secunde ca shell-ul să răspundă.",
  "farshell.seeing": "carduri din shell-ul de aici",
  "farshell.asking": "Se întreabă shell-ul din interiorul `{command}`…",
  "farshell.completes":
    "Shell-ul din interiorul `{command}` le-a oferit pe acestea, pe mașina lui. Tervin nu le poate verifica. Întrebarea i-a trimis o singură tastă și nu a tastat nimic.",
  "farshell.none": "Shell-ul din interiorul `{command}` nu a oferit nimic pentru această linie.",
  "farshell.cut": "Sunt mai multe decât citește Tervin, deci unele lipsesc.",
  "farshell.left":
    "{n, plural, one {# nume are nevoie de ghilimele și nu este} few {# nume au nevoie de ghilimele și nu sunt} other {# de nume au nevoie de ghilimele și nu sunt}} afișate. Tab-ul propriu al acelui shell le poate tasta.",
  "farshell.reports":
    "Cardurile din acest panou sunt ce raportează shell-ul din interiorul `{command}`. Tervin nu le poate verifica.",
  "pane.zoomed":
    "mărit, {n, plural, one {# alt panou ascuns} few {# alte panouri ascunse} other {# de alte panouri ascunse}}",
  "program.status.idle": "inactiv",
  "program.status.working": "lucrează",
  "program.status.done": "gata",
  "program.status.blocked": "blocat",
  "program.status.error": "eroare",
  "program.reportedBy": "raportat de program",
  "pane.agentPaused": "[=] pus pe pauză de Tervin",
  "pane.agentPaused.title":
    "Nimeni nu a folosit acest agent de o vreme, așa că Tervin l-a pus pe pauză. Continuă când faceți clic aici sau tastați.",
  "app.keyHints.hide": "Ascundeți indiciile de tastatură. Setări, la Aspect, le readuce.",
  "board.view.tasks": "Task-uri",
  "board.view.specs": "Spec-uri",
  "board.view.label": "Ce arată Board-ul",
  "board.handoff.tests":
    "Predare pregătită: către {role}, pentru că testele au trecut în Block-ul {block} la {time}",
  "board.handoff.ended":
    "Predare pregătită: către {role}, pentru că ultima tură a Thread-ului s-a încheiat la {time}",
  "board.handoff.launch": "Lansați predarea",
  "launch.runsOn": "Rulează pe {runtime} {version} la {path}",
  "launch.handoff.title": "Predați acest Task",
  "launch.handoff.lanes":
    "Un agent preia Task-ul. Cu doi sau mai mulți, fiecare lucrează în propriul checkout din același pachet, iar dumneavoastră alegeți unul în Review.",
  "checks.title": "Verificări, conform stivei",
  "checks.run": "Rulați Ponytail",
  "checks.asking": "Se cer lui Claude plugin-urile",
  "checks.with": "Rulați {name}",
  "checks.running": "{name} rulează ca Thread în acest checkout. Constatările ajung aici când se încheie.",
  "checks.notStarted": "Verificarea nu a pornit: {reason}",
  "checks.empty":
    "Nicio constatare de la o verificare nu este păstrată pentru acest set de modificări. Rulați una mai sus.",
  "checks.sends":
    "Pornește Claude Code sub {profile}, cu argumentele și contul propriu al acelui profil, și îi trimite acest mesaj. Fișiere modificate în el: {count}. Este o rulare de agent plătită.",
  "checks.held":
    "În {cwd}, pornit fără instrumentele proprii ale Claude Code de a edita, de a rula o comandă sau de a porni alt agent. Poate citi fișiere, iar instrumentele unui server MCP nu sunt excluse: Tervin Rules decide asupra acelora doar cât timp hook-ul său este instalat, ceea ce Thread-ul spune.",
  "checks.held.ponytail":
    "Ponytail a fost găsit în lista de plugin-uri dată de `claude`, nu căutat sub un profil cu setări proprii.",
  "checks.held.tool":
    "Agentului i se spune să apeleze {tool}, iar acel server poate trimite setul de modificări în altă parte. Tervin nu îl apelează și nu știe dacă acest profil îl are. O constatare este păstrată doar acolo unde Tervin a văzut instrumentul răspunzând și este relatarea agentului despre acel răspuns.",
  "checks.files": "Fișiere trimise",
  "checks.send": "Rulați",
  "checks.cancel": "Anulați",
  "clarify.ask": "Clarificați acest spec",
  "clarify.reading": "Se citește ce i s-ar trimite agentului",
  "clarify.sends": "Trimite mesajul de mai jos către {profile}, model {model}, și îl pornește.",
  "clarify.profile": "Profil",
  "clarify.sent": "Mesaj trimis agentului",
  "clarify.send": "Trimiteți și porniți",
  "clarify.cancel": "Anulați",
  "clarify.starting": "Se pornește agentul.",
  "clarify.started":
    "Clarificarea rulează ca Thread. Întrebările ei sunt listate pe funcționalitate când se încheie.",
  "clarify.notStarted": "Clarificarea nu a pornit: {reason}",
  "clarify.asked": "Întrebat de o clarificare a acestei funcționalități",
  "clarify.raw": "restul răspunsului clarificării, așa cum a fost scris",
  "judge.ask": "Cereți un judecător",
  "judge.asking": "Se citește ce i s-ar trimite unui judecător",
  "judge.title": "Cereți unui judecător părerea despre lane-uri",
  "judge.sends":
    "Pornește Claude Code sub {profile}, model {model}, cu contul și setările proprii ale acelui profil și fără argumentele lui suplimentare, și îi trimite mesajul de mai jos. Este o rulare de agent plătită.",
  "judge.model.own": "cel pe care profilul îl folosește de la sine",
  "judge.held":
    "Nu primește instrumente: Tervin nu îi oferă niciunul și refuză orice apel pe care îl face. Pornește într-un director gol, nu în acest proiect sau într-un lane.",
  "judge.beside":
    "Claude Code adaugă propriul system prompt și ce adaugă setările dumneavoastră pentru el: CLAUDE.md de la nivel de utilizator și output-ul hook-urilor. Tervin nu le citește și nu le arată aici.",
  "judge.opinion": "Răspunsul lui este o părere. Nu alege niciun lane și nu înregistrează niciun verdict.",
  "judge.profile": "Profilul judecătorului",
  "judge.lanes": "Lane-uri trimise",
  "judge.lane.files":
    "Lane {letter} la {tip}: {n, plural, one {# fișier din commit-uri} few {# fișiere din commit-uri} other {# de fișiere din commit-uri}}, {files}",
  "judge.lane.out": "Lane {letter}: netrimis, pentru că {why}",
  "judge.lane.uncommitted":
    "{n, plural, one {# fișier fără commit acolo nu este trimis} few {# fișiere fără commit acolo nu sunt trimise} other {# de fișiere fără commit acolo nu sunt trimise}}",
  "judge.lane.unread": "nu s-a putut citi dacă există ceva fără commit acolo",
  "judge.sent": "Mesaj trimis judecătorului",
  "judge.send": "Trimiteți și porniți judecătorul",
  "judge.cancel": "Anulați",
  "judge.starting": "Se pornește judecătorul.",
  "judge.running":
    "Un judecător rulează ca Thread. Răspunsul lui ajunge aici când se încheie. O alegere nu îl așteaptă, iar un verdict dat în această fereastră îl oprește. Dacă Tervin se închide înainte, răspunsul lui nu se păstrează.",
  "judge.notStarted": "Judecătorul nu a pornit: {reason}",
  "judge.by": "Părerea lui {profile}, model {model}",
  "judge.shown": "I s-au trimis {lanes}. O părere nu alege nimic și nu înregistrează niciun verdict.",
  "judge.shown.lane": "Lane {letter} la {tip}",
  "judge.moved": "Lane {letter} are acum alte commit-uri decât cele care i-au fost trimise.",
  "judge.unread":
    "Branch-ul lane-ului {letter} nu a putut fi citit, deci nu se știe dacă s-a schimbat de atunci.",
  "criterion.passed":
    "{text}: testul {test} a fost văzut trecând aici, în {command} la {time}. Modificările ulterioare nu sunt verificate față de el.",
  "criterion.failed":
    "{text}: testul {test} a fost văzut eșuând aici, în {command} la {time}. Modificările ulterioare nu sunt verificate față de el.",
  "criterion.notSeen":
    "{text}: niciun rezultat al testului {test} nu a fost văzut aici în cel mai nou output de teste",
  "criterion.noTest": "{text}: nu numește niciun test, deci nu s-a căutat nimic",
  "partner.review": "Review de la un partener",
  "partner.hand": "Predați unui partener",
  "partner.title.review": "Review de la un partener, prin stack-partner",
  "partner.title.implement": "Predați unui partener, prin stack-partner",
  "partner.agent": "Partener",
  "partner.base": "Bază",
  "partner.spec": "Fișierul de brief",
  "partner.scope": "Domeniu (glob-uri, separate prin spații)",
  "partner.model": "Model",
  "partner.effort": "Efort",
  "partner.timeout": "Limită de timp (secunde)",
  "partner.optional": "Opțional; transmis doar când este tastat.",
  "partner.reading": "Se întreabă stack-partner check…",
  "partner.command": "Comandă",
  "partner.sendsTo": "Trimite către",
  "partner.sends": "Trimite",
  "partner.allowedBy": "Permis de",
  "partner.requested": "Cerut partenerului",
  "partner.confirm": "Trimiteți partenerului",
  "partner.launching": "Se pornește stack-partner…",
  "partner.cancel": "Anulați",
  "partner.close": "Închideți",
  "partner.stop": "Opriți",
  "partner.running": "{agent} rulează prin stack-partner de {elapsed}.",
  "partner.printed": "stack-partner a afișat",
  "partner.observed": "Observat de Tervin",
  "partner.selfReported": "{agent}, prin stack-partner (autoraportat): {text}",
  "partner.noAnswer": "Partenerul nu a lăsat niciun răspuns structurat.",
  "partner.saidLast": "Ultima linie de eroare a lui {agent}: {line}",
  "partner.invalid": "last.json nu respectă schema {schema} a lui stack-partner: {violation}",
  "partner.stateDir":
    "Fișiere: {path} (packet.md, events.jsonl, stderr.log; Tervin a citit last.json și sfârșitul lui stderr.log când last.json lipsea)",
  "partner.looked": "Directorul de stare al stack-partner nu a fost găsit; Tervin a căutat la {path}.",
  "partner.sent": "Trimis către: {to}",
  "settings.stack.title": "Stiva",
  "settings.stack.reading": "Se citește stiva…",
  "settings.stack.graph": "Graf de cod, conform stack-graph",
  "settings.stack.tools": "Instrumentele pe care le folosește stiva",
  "settings.stack.health": "Starea stivei",
  "settings.stack.doctor": "Rulați stack-doctor",
  "settings.stack.doctoring": "stack-doctor rulează…",
  "settings.stack.doctorNote":
    "stack-doctor citește configurația Claude, configurația git și PATH-ul. Nu schimbă nimic, după propria descriere; Tervin nu a verificat asta.",
  "settings.stack.per": "conform stack-doctor, stiva {version}",
  "settings.stack.exit": "cod de ieșire {code}, observat",
  "settings.stack.noExit": "oprit la limita de timp a Tervin; nu s-a observat niciun cod de ieșire",
  "settings.stack.fill": "Umpleți un panou",
  "settings.stack.partners": "Parteneri",
  "settings.stack.partial": "configurat și permis, încă neobservat din Tervin",
  "settings.stack.observedOn": "a fost observat funcționând din Tervin, pe {day}",
  "settings.stack.muse":
    "Răspunsurile Muse nu au fost observate din Tervin cu un Muse real; stack-partner îi parsează generic răspunsul final.",
  "settings.stack.notListed":
    "stack-partner face parte din plugin-ul stack, pe care niciun host nu îl listează",
  "board.view.scf": "SCF",
  "scf.read.board": "Board",
  "scf.read.approvals": "Aprobări",
  "scf.read.specs": "Spec-uri",
  "scf.read.runs": "Run",
  "scf.read.label": "Ce se citește din SCF",
  "scf.project": "Proiect SCF",
  "scf.runId": "ID-ul rulării SCF",
  "scf.reading": "Se întreabă {cli}…",
  "scf.provenance": "De la SCF de pe {server}, citit la {at}, prin {cli}. Observat, nu al lui Tervin.",
  "scf.none": "SCF a răspuns fără niciun rând.",
  "scf.raw": "JSON brut de la SCF",
  "scf.approval.open": "Deschideți",
  "scf.approval.close": "Închideți",
  "scf.approval.reading": "Se cere de la SCF această aprobare…",
  "scf.approval.from": "Aprobarea {gate} a SCF, {status}. De pe {server}, citită la {at}.",
  "scf.approval.missing":
    "SCF nu are lucrul la care se referă această aprobare, deci „Aprobați” nu este oferit: {why}",
  "scf.approval.runHeld": "SCF spune că niciun agent nu ar putea rula nici după aprobare: {why}",
  "scf.approval.cannot": "SCF nu a acceptat răspunsul dumneavoastră: {why}",
  "scf.approval.needsToken":
    "Doar în citire. Țineți un token de decizie mai sus ca să răspundeți aici, sau răspundeți în SCF.",
  "scf.approval.whose":
    "Acest gate este al SCF, nu al lui Tervin. Răspunsul dumneavoastră este trimis la SCF, care îl înregistrează și decide ce schimbă.",
  "scf.approval.note": "Notă, trimisă la SCF împreună cu răspunsul (opțional)",
  "scf.approval.sending": "Se trimite la SCF…",
  "scf.approval.closed": "Aprobarea SCF {id}: {words}",
  "scf.approval.again": "Citiți din nou",
  "scf.action.approve": "Aprobați în SCF",
  "scf.action.reject": "Respingeți în SCF",
  "scf.action.request_changes": "Cereți modificări în SCF",
  "scf.action.escalate": "Escaladați în SCF",
  "scf.part.requirements": "Cerințe",
  "scf.part.diff": "Modificare",
  "scf.part.verification": "Verificare",
  "scf.part.traceability": "Criterii",
  "scf.part.knowledge_refs": "Faptele pe care se bazează",
  "scf.part.confidence": "Încredere, așa cum o declară SCF",
  "scf.part.risk_flags": "Riscuri",
  "scf.part.precedents": "Decizii anterioare",
  "scf.deciding.label": "Token de decizie pentru {server}",
  "scf.deciding.hold": "Țineți-l până se închide Tervin",
  "scf.deciding.forget": "Uitați-l",
  "scf.deciding.held": "Tervin ține un token de decizie pentru {server} până se închide.",
  "scf.deciding.why":
    "Pentru a răspunde e nevoie de un token emis de SCF pentru decizii, pentru suprafața tervin. Tervin îl ține în memorie doar pentru acest server și nu îl scrie nicăieri. Nu îl puneți într-o variabilă: orice agent dintr-un panou l-ar putea citi și ar putea răspunde la propriul gate.",
  "scf.noRunList": "forge-cli nu are o comandă care listează rulările. Dați ID-ul unei rulări.",
  "scf.follow": "Urmăriți această rulare ca Thread",
  "scf.following": "Se urmărește rularea SCF {id} în Agents.",
  "scf.unfollow": "Opriți urmărirea",
  "scf.start.row": "Porniți în SCF",
  "scf.start.follow": "Urmăriți rularea SCF",
  "scf.start.title": "Porniți {key} în SCF",
  "scf.start.what":
    "Aceasta este tot ce se trimite, numai la SCF: niciun fișier, diff, output de terminal sau mediu. Rularea este a SCF, iar acest Task nu se mută odată cu ea.",
  "scf.start.before":
    "SCF a primit deja o cerere de rulare de la acest Task: {id}. O nouă pornire pune aici rularea nouă în locul ei și nu o oprește și nu o schimbă pe aceea în SCF.",
  "scf.start.beforeUnseen":
    "SCF a primit deja o pornire de la acest Task, iar răspunsul nu a fost văzut. Verificați în SCF înainte să trimiteți alta.",
  "scf.start.server": "Server SCF",
  "scf.start.repo": "Repository",
  "scf.start.objective": "Obiectiv",
  "scf.start.description": "Descriere",
  "scf.start.criteria": "Criterii de acceptare",
  "scf.start.needsTask":
    "SCF își rulează gate-urile pe un task din propriul board, iar un token care pornește rulări nu are voie să creeze unul. Alegeți task-ul SCF pentru care este această rulare; dacă nu există, creați-l mai întâi în SCF. Se trimite și ID-ul lui.",
  "scf.start.readBoard": "Citiți board-ul SCF",
  "scf.start.pick": "Task-uri de pe board-ul SCF",
  "scf.start.taskId": "ID task SCF",
  "scf.start.press": "Trimiteți și porniți în SCF",
  "scf.start.close": "Închideți",
  "scf.card": "Rularea SCF {id} pe {server}, cerută la {at}. Este a SCF, nu starea acestui Task.",
  "scf.card.unseen": "SCF a primit o pornire la {at}, iar răspunsul nu a fost văzut.",
  "scf.steer": "Această rulare este a SCF. Ghidați-o în SCF.",
  "scf.runner.label": "Rulați pe acest Mac",
  "scf.runner.what":
    "SCF poate preda unui runner o rulare care nu a început. Tervin preia una doar când apăsați pentru asta, câte una, și doar dintr-un repository pe care acest proiect îl are ca remote.",
  "scf.runner.token":
    "Înregistrarea cere un token emis de SCF cu start_runs și register_runners. SCF primește numele Tervin și nimic despre acest Mac.",
  "scf.runner.register": "Înregistrați la {server}",
  "scf.runner.registered": "Înregistrat la {server} ca runner {id}.",
  "scf.runner.holding":
    "Tervin ține rularea SCF {id}. Trimiteți-o sau dați-o înapoi din Task-ul ei înainte să preluați alta.",
  "scf.runner.runId": "ID-ul rulării SCF de preluat",
  "scf.runner.asking": "Se întreabă SCF…",
  "scf.runner.look": "Vedeți această rulare",
  "scf.runner.says": "SCF spune",
  "scf.runner.once":
    "SCF închiriază o rulare o singură dată. Dacă Tervin se închide sau închirierea se pierde, SCF marchează rularea ca eșuată. Ea devine aici un Task pe care îl lansați, iar ce face agentul este raportat la SCF ca nume de instrumente, decizii și numere, fără niciun text.",
  "scf.runner.lease": "Închiriați-o și creați un Task",
  "scf.result.row": "Rularea și rezultatul SCF",
  "scf.result.title": "{key} pentru SCF",
  "scf.result.what":
    "„Trimiteți la SCF” trimite aceste commit-uri și ce este listat aici. SCF le verifică și le livrează singur. „Dați înapoi” încheie rularea în SCF ca eșuată, nu trimite nicio lucrare și o lasă în worktree.",
  "scf.result.commits": "Commit-uri",
  "scf.result.range": "{n} de la {base}, trimise ca {branch}",
  "scf.result.each":
    "Fiecare commit pleacă împreună cu propria modificare, inclusiv ce a eliminat unul ulterior",
  "scf.result.commit": "{id} de {author}",
  "scf.result.committed": "{id} de {author}, commit făcut de {committer}",
  "scf.result.summary": "Rezumat",
  "scf.result.model": "Model",
  "scf.result.isolation": "Izolare",
  "scf.result.tools": "Instrumente folosite",
  "scf.result.notObserved": "Neobservat, deci nepretins",
  "scf.result.notText": "Nu este text.",
  "scf.result.ask": "Întrebați SCF",
  "scf.result.giveBack": "Dați înapoi",
  "scf.result.send": "Trimiteți la SCF",
  "scf.lease.card": "Rularea SCF {id}: {words}",
  "integrations.scf": "Swarm Code Factory (SCF)",
  "integrations.scf.url": "Server SCF",
  "integrations.scf.tokenEnv": "Variabila tokenului",
  "integrations.scf.tokenLine": "Tervin păstrează numele și citește valoarea când se conectează.",
  "integrations.scf.mcp":
    "Serverul MCP al SCF vorbește HTTP, iar Tervin dă un server HTTP unui agent ACP care declară că îl suportă. Salvarea de aici nu adaugă niciunul: scrieți-l în {file} ca tip http, cu url și bearerTokenEnv care numește această variabilă.",
  "integrations.scf.sends":
    "Trimite doar la apăsare: o citire prin scf-cli sau forge-cli, citirea unei aprobări sau răspunsul dumneavoastră la ea, textul unui Task când îl porniți în SCF, sau fluxul de evenimente al unei rulări cât timp o urmăriți. Dacă preluați o rulare SCF pe acest Mac, trimite și reînnoiri ale închirierii și numele instrumentelor, deciziile și numerele agentului până se termină închirierea, iar commit-urile când apăsați „Trimiteți la SCF”. Un token pleacă doar ca acea variabilă sau ca antet bearer.",
  "grill.row": "Puneți acest Task la întrebări (Grill)",
  "grill.noSpec": "Grill are nevoie de un Spec de care să-și agațe întrebările",
  "grill.assumed": "presupus",
  "grill.assumed.line": "Grill-ul pentru {task} a răspuns singur la asta: {option}. {reason}",
  "grill.overturn": "Răsturnați",
  "grill.overturn.why":
    "Îl înregistrează ca întrebare deschisă. Nicio lansare sau rulare de implementare nu pornește sub acest Spec până nu primește răspuns.",
  "grill.overturned": "Înregistrată ca întrebare deschisă.",
  "grill.busy": "Altceva pe acest Spec încă rulează.",
  "grill.raw": "restul răspunsului Grill-ului, așa cum a fost scris",
  "grill.whole": "tot răspunsul",
  "grill.asked": "Întrebat de Grill-ul pentru {task}",
  "grill.asked.gone": "Întrebat de un Grill al unui Task șters între timp",
  "grill.recommends": "Recomandă {option}: {reason}",
  "grill.evidence": "Numește: {evidence}",
  "grill.proof": "Răspunsul devine și un criteriu neîndeplinit al Task-ului.",
  "grill.unread":
    "Nu toate întrebările de aici au putut fi citite așa cum au fost puse, deci opțiunile lor nu sunt afișate.",
  "orbit.run": "Rulați cu Orbit",
  "orbit.resume": "Reluați rularea Orbit",
  "orbit.card": "Rularea Orbit {id}. Clic ca să selectați acest Task.",
  "orbit.pill.running": "Rulează",
  "orbit.pill.waiting_on_you": "Vă așteaptă",
  "orbit.pill.paused": "Pe pauză",
  "orbit.pill.failed": "Eșuată",
  "orbit.cost": "${amount}",
  "orbit.name": "Orbit",
  "orbit.check": "Verificați Orbit",
  "orbit.check.why":
    "Rulați orbit doctor ca să verificați acest repository și să vedeți remedierile sugerate. Unde repository-ul are .orbit/config.yaml, verificați Orbit din foaia „Rulați cu Orbit” a unui Task, după ce citiți fișierul.",
  "orbit.check.sheet": "Doctor rulează furnizorii numiți de acest fișier; rulează doar la această apăsare.",
  "orbit.config": ".orbit/config.yaml, așa cum îl va citi Orbit",
  "orbit.tests": "teste:",
  "orbit.checking": "Se verifică Orbit…",
  "orbit.version": "Orbit {version}",
  "orbit.mode": "Mod",
  "orbit.mode.supervised": "supravegheat",
  "orbit.mode.autonomous": "autonom",
  "orbit.detach": "Detașați",
  "orbit.goal": "Scop",
  "orbit.spec": "Spec",
  "orbit.command": "Linia de comandă",
  "orbit.install": "Comanda de instalare",
  "orbit.checks": "Verificări",
  "orbit.digest": "SHA-256 pentru .orbit/config.yaml",
  "orbit.leaves": "Ce pleacă de pe această mașină",
  "orbit.reading": "Se citește previzualizarea Orbit…",
  "orbit.retry": "Citiți din nou previzualizarea",
  "orbit.launch": "Lansați cu Orbit",
  "orbit.launching": "Se lansează cu Orbit…",
  "orbit.cancel": "Anulați",
  "orbit.question.since": "Rularea Orbit {id}, BLOCKED de la {time}",
  "orbit.question.blocked": "Rularea Orbit {id}, BLOCKED",
  "orbit.question.note": "Rulare Orbit, parcată până răspundeți; nu rulează nimic",
  "orbit.question.specs": "Deschideți Spec-urile",
  "orbit.question.answer": "Răspundeți aici; orbit decide îl înregistrează pentru rularea {id}.",
  "orbit.question.recorded": "Înregistrat de orbit ca {id}.",
  "orbit.trace": "Urma lui {id}, așa cum o raportează orbit",
  "orbit.criterion":
    "{text} · orbit: {status}, {n, plural, one {# artefact} few {# artefacte} other {# de artefacte}}",
  "orbit.own":
    "Orbit a adăugat {n, plural, one {# criteriu propriu} few {# criterii proprii} other {# de criterii proprii}}",
  "orbit.range": "Modificări în intervalul {range}",
  "orbit.cut":
    "„Aprobați și faceți merge” taie branch-ul {branch} la candidatul {candidate} al Orbit, îl comasează (squash) în {target} și șterge acel branch. Unde o altă aprobare așteaptă sau {target} a avansat, așteaptă în coada de merge într-un checkout propriu.",
  "orbit.cut.delivered":
    "Orbit a lăsat aceleași fișiere pe branch-ul {branch}. Acel branch este al Orbit și se păstrează.",
  "orbit.cut.kept": "Worktree-ul anterior al Task-ului, {path}, nu este cel integrat și se păstrează.",
  "orbit.cut.done":
    "Candidatul {candidate} al Orbit a fost integrat ca un singur commit comasat; branch-ul {branch} a fost șters.",
  "orbit.report.loading": "Se așteaptă raportul Orbit despre această rulare",
  "orbit.diff.title": "Candidatul Orbit",
  "orbit.diff.loading": "Se așteaptă diff-ul candidatului Orbit",
  "orbit.diff.failed": "Diff-ul candidatului Orbit nu a putut fi citit: {why}",
  "orbit.diff.again": "Citiți din nou diff-ul candidatului",
  "orbit.diff.below":
    "Diff-ul de mai jos este candidatul Orbit față de commit-ul de la care a pornit rularea: ceea ce comasează „Aprobați și faceți merge”. Lucrul fără commit din acest checkout nu este inclus.",
  "orbit.diff.not":
    "Diff-ul de mai jos sunt modificările din arborele de lucru și din index ale acestui checkout, nu candidatul Orbit.",
  "orbit.verify": "Verificați cu Orbit",
  "orbit.verifying": "Se așteaptă verificarea Orbit",
  "orbit.recording": "Se înregistrează verdictul",
  "orbit.override": "Motivul aprobării peste verificarea Orbit",
  "orbit.override.required": "Scrieți un motiv ca să aprobați peste verificarea Orbit.",
  "history.view.runs": "Run-uri",
  "history.view.decisions": "Decizii",
  "history.view.label": "Ce arată Istoricul",
  "nav.places": "Locuri",
  "nav.search": "Căutare",
  "nav.more": "Mai mult",
  "nav.more.on": "Mai mult, pe {place}",
  "nav.surface": "Suprafață",
  "waiting.label": "Vă așteaptă",
  "waiting.none": "Nimic nu vă așteaptă",
  "waiting.agents":
    "{n, plural, one {# agent vă așteaptă} few {# agenți vă așteaptă} other {# de agenți vă așteaptă}}",
  "waiting.commands":
    "{n, plural, one {# comandă vă așteaptă} few {# comenzi vă așteaptă} other {# de comenzi vă așteaptă}}",
  "waiting.command": "O comandă pe care ați rulat-o",
  "waiting.kind.approval": "aprobare",
  "waiting.kind.question": "întrebare",
  "waiting.kind.plan": "plan",
  "waiting.kind.review": "review",
  "waiting.kind.waiting": "în așteptare",
  "problem.count": "{n, plural, one {# problemă} few {# probleme} other {# de probleme}}",
  "problem.daemonLost":
    "Tervin nu poate ajunge la daemonul care ține aceste panouri: {reason}. Nu poate spune dacă comenzile lor încă rulează.",
  "problem.deliveryFailed": "O notificare {channel} nu a ajuns: {outcome}",
  "problem.logErrors":
    "{n, plural, one {# eroare înregistrată} few {# erori înregistrate} other {# de erori înregistrate}} de când ați deschis ultima dată Diagnosticare",
  "problem.remoteEnded": "Sesiunea către {host} s-a încheiat",
  "app.notice.planReady":
    "Un plan este gata pentru decizia dumneavoastră. Este listat în partea de sus a barei laterale și la Spec-uri în Board.",
  "app.waiting.title": "Deschide suprafața Agents.",
  "app.trigger.suppressed":
    "Un trigger se potrivește cu output-ul mai repede decât raportează Tervin potrivirile. Unele potriviri nu au fost afișate.",
  "app.rail.agents":
    "Thread-uri care lucrează și Thread-uri oprite care vă așteaptă. Suprafața Agents le listează.",
  "app.rail.tasks": "Lucrări de fundal pornite de Tervin, inclusiv cele terminate.",
  "app.rail.mode":
    "Modul în care această sesiune raportează că se află. Nu a listat nicio descriere pentru el.",
  "app.rail.back": "Revine la suprafața, Thread-ul și panoul de unde ați venit.",
  "app.rail.decisions": "{n, plural, one {# decizie} few {# decizii} other {# de decizii}}",
  "app.remote.ended": "Sesiunea de pe acest host s-a încheiat. „Reconectați” din panou pornește una nouă.",
  "app.remote.pending": "Tervin a cerut o sesiune pe acest host și nu a primit răspuns.",
  "app.remote.other": "Acest panou rulează pe altă mașină.",
  "app.remote.noHost":
    "Niciun alt host nu a fost raportat pentru acest panou. Un ssh pornit de un script sau de un shell din interiorul acestuia nu este văzut, deci contează ca această mașină.",
  "clipboardRead.ask":
    "Un program din {at}, pe {where}, cere să citească clipboardul: {bytes, plural, one {# octet} few {# octeți} other {# de octeți}} de text. Dacă îl predați, programul îl primește în întregime.",
  "clipboardRead.offer":
    "Un program din {at} a cerut să citească clipboardul și a fost refuzat: este pe {where}, care nu are voie să ceară. Dacă îl lăsați să ceară, tot răspundeți de fiecare dată.",
  "clipboardRead.refuse": "Refuzați",
  "clipboardRead.handOver": "Predați",
  "clipboardRead.keepRefusing": "Refuzați în continuare",
  "clipboardRead.mayAsk": "Lăsați acel host să ceară",
  "clipboardRead.refused": "Un program din {at} a cerut să citească clipboardul. Nu s-a predat nimic: {why}",
  "clipboardRead.why.not-in-front": "această fereastră nu era în față.",
  "clipboardRead.why.no-place-to-ask":
    "Tervin nu poate întreba despre un panou ținut de tmux sau despre terminalul rapid.",
  "clipboardRead.why.unknown-host": "este pe o mașină pe care Tervin nu o poate numi.",
  "clipboardRead.why.no-command": "shell-ul lui nu îi spune lui Tervin ce comandă a cerut.",
  "clipboardRead.why.bad-request": "a numit un clipboard care nu există.",
  "clipboardRead.why.no-text": "clipboardul nu conține text.",
  "clipboardRead.why.too-large": "textul este mai mare de 256 KB.",
  "clipboardRead.why.timed-out": "nimeni nu a răspuns în 30 de secunde.",
  "clipboardRead.why.program-gone": "programul s-a încheiat.",
  "clipboardRead.why.clipboard-changed": "clipboardul s-a schimbat după întrebare.",
  "app.notice.noPaneToClose": "Niciun panou nu are focusul, deci nu este niciunul de închis.",
  "app.notice.noTabToClose": "Nicio filă nu este deschisă, deci nu este niciuna de închis.",
  "app.notice.nothingToReopen": "Nu s-a închis nimic în ultimul minut, deci nu este nimic de redeschis.",
  "app.notice.noPaneForText": "Niciun panou nu are focusul, deci nu există unde să trimit textul.",
  "app.notice.noShellForText":
    "Panoul cu focus nu are un shell la care această fereastră să ajungă, deci nu s-a trimis nimic.",
  "app.notice.notOneLine":
    "Comanda are mai mult de o linie, iar un panou rulează fiecare linie încheiată de un salt de linie, deci nu s-a tastat nimic și nu s-a rulat nimic.",
  "app.notice.controlCharacter":
    "Textul conține un caracter de control, pe care un shell îl citește ca apăsare de tastă și dintre care unele rulează linia, deci nu s-a tastat nimic și nu s-a rulat nimic.",
  "app.notice.completionDoesNotExtend":
    "Această completare nu începe cu cuvântul de la prompt, deci tastarea ei ar însemna ștergerea acelui cuvânt mai întâi, iar ce șterge Backspace este decis de legăturile de taste ale shell-ului, pe care Tervin nu le poate vedea. Nu s-a tastat nimic și nu s-a rulat nimic.",
  "app.notice.dropNoShell":
    "Panoul pe care au fost lăsate fișierele nu are un shell la care această fereastră să ajungă, deci nu s-a tastat nimic.",
  "app.notice.storedCommandNoShell":
    "Panoul în care a fost restaurată această comandă nu are un shell la care această fereastră să ajungă, deci nu a fost tastată.",
  "app.toast.storedCommand":
    "„{title}” are o comandă în așteptare. „Tastați-o” o pune la promptul panoului. Nu se trimite niciun Return odată cu ea; se aplică legăturile de taste ale shell-ului. Comanda: {command}",
  "app.toast.storedCommand.type": "Tastați-o",
  "app.toast.resumeAgent":
    "În „{title}” a fost văzută o sesiune Claude Code înainte ca Tervin să repornească. „Tastați-o” pune comanda care o continuă la promptul panoului. Nu se trimite niciun Return odată cu ea; se aplică legăturile de taste ale shell-ului. Rularea ei poate consuma tokeni. Comanda: {command}",
  "app.toast.heldCommand":
    "„{title}” a fost deschis cu o comandă care poate porni un agent, deci Tervin nu a pornit-o de la sine. „Tastați-o” o pune la promptul panoului. Nu se trimite niciun Return odată cu ea; se aplică legăturile de taste ale shell-ului. Rularea ei poate consuma tokeni. Comanda: {command}",
  "app.notice.noThreadToInterrupt": "Niciun Thread nu este selectat, deci nu există o tură de întrerupt.",
  "app.notice.noPaneToClear": "Niciun panou nu are focusul, deci nu există un terminal de golit.",
  "app.notice.directoryGone": "{gone} nu este acolo, deci acest shell a pornit în {root}.",
  "app.notice.noPaneWaiting": "Niciun alt panou nu vă așteaptă.",
  "app.notice.nothingToArrange": "Nimic de aranjat: această filă are un singur panou.",
  "app.notice.programNotification": "Un program dintr-un panou: {text}",
  "app.notice.programNotificationEmpty": "Un program dintr-un panou a trimis o notificare.",
  "app.notice.ctlActed": "{actor} a făcut {verb} prin control extern.",
  "app.notice.ctlSplitRefused":
    "Nu s-a deschis niciun panou: {actor} a cerut {verb} într-o filă aranjată de tmux. tmux o divizează pe aceea.",
  "app.notice.ctlCloseRefused":
    "Nu s-a închis nimic: {actor} a cerut {verb}, iar ceva a început să ruleze sau fila s-a schimbat după ce Tervin s-a uitat.",
  "app.notice.noPaneToSelect":
    "Niciun panou nu are focusul, deci nu există un terminal în care să selectați.",
  "app.notice.noPaneForBlocks":
    "Niciun panou nu are focusul, deci nu există limite de comenzi între care să vă mutați.",
  "app.notice.noBlockBoundaries":
    "Nu s-au înregistrat încă limite de comenzi în acest panou, deci nu există între ce să vă mutați.",
  "menu.label": "Meniul aplicației",
  "menu.title": "Tervin: această versiune și unde sunt setările, tastatura, jurnalul și documentația ei.",
  "menu.heading": "Tervin",
  "menu.version": "Versiunea {version}",
  "menu.newer": "Tervin {latest} este publicat",
  "menu.settings": "Setări",
  "menu.settings.title": "Deschide Setări peste suprafața pe care vă aflați.",
  "menu.keyboard": "Scurtături de tastatură",
  "menu.welcome": "Bun venit în Tervin",
  "welcome.title": "Bun venit în Tervin",
  "welcome.close": "Am înțeles",
  "menu.keyboard.title": "Deschide referința de tastatură: fiecare legătură, așa cum este legată acum.",
  "menu.log": "Jurnal de depanare",
  "menu.log.title":
    "Deschide Debug: liniile pe care această fereastră le-a ținut în memorie. Evenimentele în sine sunt pe disc.",
  "menu.docs": "Documentație",
  "menu.releases": "Note de versiune",
  "menu.issues": "Raportați o problemă",
  "menu.external.title": "Deschide {url} în browserul dumneavoastră sau în aplicația aleasă pentru el.",
  "menu.external.none":
    "Această versiune nu are un deschizător, deci un link nu poate fi predat browserului.",
  "inspector.label": "Inspectorul de context",
  "inspector.noThread": "Niciun Thread",
  "inspector.tierUnknown": "Nivel necunoscut",
  "inspector.pin.unpinHeld":
    "Urmăriți din nou Thread-ul cu focus. Întrebarea mutată aici îl ține în vedere pe acesta până primește răspuns.",
  "inspector.pin.unpin": "Urmăriți din nou Thread-ul cu focus",
  "inspector.pin.pinHeld":
    "Păstrați acest Thread în inspector după ce întrebarea mutată aici primește răspuns",
  "inspector.pin.pin": "Păstrați acest Thread în inspector când focusul se mută",
  "inspector.pin.on": "Anulați fixarea",
  "inspector.pin.off": "Fixați",
  "inspector.close": "Închideți inspectorul",
  "inspector.close.label": "Închideți",
  "inspector.risk": "risc {level}",
  "inspector.observed": "observat",
  "inspector.observed.why":
    "Tervin a clasificat și a înregistrat această acțiune și poate opri întregul Thread, dar alegând „Refuzați” aici nu împiedicați această acțiune anume.",
  "inspector.deny": "Refuzați",
  "inspector.approve": "Aprobați o dată",
  "inspector.acknowledge": "Confirmați că ați văzut",
  "inspector.deciding": "Se înregistrează decizia…",
  "inspector.allDecisions": "Toate deciziile",
  "inspector.allDecisions.why": "Cererea completă: o comandă editabilă și domeniile mai largi.",
  "inspector.activity": "Activitate",
  "inspector.changedFiles": "Fișiere modificate",
  "inspector.noGitStatus": "Nicio stare git.",
  "inspector.noChanges": "Nicio modificare fără commit.",
  "inspector.openFile": "Deschideți {path} în Review",
  "inspector.openDirectory": "Tot ce este neurmărit sub {path}, în Review",
  "inspector.moreFiles": "încă {n} în Review",
  "inspector.allFiles": "Fiecare fișier modificat, cu diff-ul lui",
  "inspector.state.waitingForPermission":
    "Așteaptă permisiune. Tervin nu are o cerere pentru acest Thread, deci întrebarea nu poate fi arătată de acest panou.",
  "inspector.state.awaitingInput":
    "Agentul a pus o întrebare. I se răspunde în caseta de mesaj de pe suprafața Agents.",
  "inspector.state.reviewRequired": "Terminat și așteaptă un review al modificărilor.",
  "inspector.state.completed": "Terminat. Nimic nu vă așteaptă.",
  "inspector.state.failed": "Eșuat. Cronologia de pe suprafața Agents arată motivul.",
  "inspector.state.interrupted": "Oprit. Nimic nu vă așteaptă.",
  "inspector.state.disconnected": "Tervin nu mai este conectat la această sesiune. Nimic nu vă așteaptă.",
  "inspector.state.unknown": "Tervin nu a primit nimic de la acest Thread.",
  "inspector.state.idle": "Inactiv. Nimic nu vă așteaptă.",
  "inspector.state.derived": "{label}. Nimic nu vă așteaptă.",
  "inspector.block.label": "Block",
  "inspector.block.note": "Notă",
  "inspector.block.clear": "Goliți",
  "inspector.block.clear.why": "Nu mai arătați acest Block. Panoul revine la Thread-ul cu focus.",
  "inspector.block.output": "Output",
  "inspector.block.reading": "Previzualizarea stocată, cât timp se citește output-ul complet.",
  "inspector.block.full": "Tot output-ul, așa cum a fost stocat când s-a încheiat comanda.",
  "inspector.block.unreadable":
    "Output-ul complet nu a putut fi citit: {reason}. Mai sus este previzualizarea stocată.",
  "inspector.block.empty": "Această comandă nu a produs output.",
  "workspace.label": "Directorul proiectului",
  "workspace.header.at": ".tervin/ în {root}",
  "workspace.header.reading": "Se citește .tervin/…",
  "workspace.close": "Închideți",
  "workspace.truncated":
    "Descoperirea s-a oprit la limita ei, deci aceasta este o parte din ce există acolo, nu totul.",
  "workspace.member.workflow": "Workflow",
  "workspace.member.notebook": "Notebook",
  "workspace.member.savedCommands": "Comenzi salvate",
  "workspace.member.layout": "Configurație de lansare",
  "workspace.member.triggers": "Triggere",
  "workspace.member.sidecars": "Sidecar-uri",
  "workspace.member.routing": "Reguli de rutare",
  "workspace.member.policy": "Reguli pentru Tervin Rules",
  "workspace.policy.rules": "{n, plural, one {# regulă} few {# reguli} other {# de reguli}}",
  "settings.section.sidecars":
    "Programe pe care .tervin/sidecars.toml din acest proiect cere lui Tervin să le țină pornite.",
  "settings.section.extensions":
    "Palete, workflow-uri, comenzi salvate și programe instalate de dumneavoastră dintr-un folder sau de la o adresă Git.",
  "extensions.about":
    "O extensie este un folder de fișiere pe care Tervin îl copiază și îl păstrează pentru dumneavoastră, oricare ar fi proiectul deschis. Una poate și să ruleze un program, care pornește doar când apăsați „Porniți”. Un workflow dintr-una este pornit de dumneavoastră, iar fiecare pas trece prin Tervin Rules.",
  "extensions.heading.installed": "Instalate",
  "extensions.heading.notUsed": "Tervin nu le folosește",
  "extensions.heading.add": "Adăugați o extensie",
  "extensions.loading": "Se citește ce extensii sunt instalate.",
  "extensions.none": "Nu este instalată nicio extensie.",
  "extensions.unread":
    "Tervin nu a putut citi ce extensii sunt instalate, deci o listă de aici poate fi una mai veche.",
  "extensions.unread.again": "Citiți din nou lista",
  "extensions.switch": "Folosiți {id}",
  "extensions.switchedOff": "{id} este dezactivată. Nimic din ea nu este oferit sau pornit.",
  "extensions.stillNotUsed": "{id} nu este în uz. {why}",
  "extensions.busy": "Tervin încă face ce ați apăsat înaintea acesteia. Apăsați din nou când se termină.",
  "extensions.switchedOn": "{id} este activată. Nu s-a pornit nimic.",
  "extensions.pick": "Instalați dintr-un folder",
  "extensions.git.address": "Adresa Git",
  "extensions.git.revision": "Commit, branch sau tag",
  "extensions.git.pick": "Instalați de la o adresă Git",
  "extensions.git.about":
    "Tervin contactează acea adresă doar când apăsați butonul. Nu trimite nicio autentificare. Pentru o adresă github.com cere și de la api.github.com numărul repository-ului, după proprietar și nume, ca o verificare ulterioară să poată spune când numele aparține altui repository. Nu caută un commit mai nou până nu apăsați „Căutați o actualizare”.",
  "extensions.git.reading": "Se citește {address}",
  "extensions.fromUnknown": "Tervin nu are nicio înregistrare de unde sunt aceste fișiere.",
  "extensions.fromSource": "Instalată din {source}, {when}.",
  "extensions.update.check": "Căutați o actualizare",
  "extensions.update.check.label": "Căutați o actualizare pentru {id}",
  "extensions.update.revision": "Commit, branch sau tag pentru {id}",
  "extensions.update.none":
    "{id}: niciun fișier nu diferă. Fișierele de la {source} sunt cele pe care le aveți.",
  "extensions.update.title": "Actualizați {id} de la {was} la {now}?",
  "extensions.update.take": "Actualizați",
  "extensions.update.leave": "Lăsați-o cum este",
  "extensions.update.until":
    "Versiunea {version} rămâne instalată până apăsați „Actualizați”. Tervin o păstrează apoi, ca să puteți reveni la ea.",
  "extensions.update.untilSame":
    "Versiunea {version} rămâne instalată până apăsați „Actualizați”. Fișierele sunt aceleași, deci se schimbă de unde spune Tervin că provin și nu se păstrează nimic la care să reveniți.",
  "extensions.update.untilProgram":
    "Programul ei este lăsat cum este până atunci. „Actualizați” îl oprește întâi și nu pornește nimic.",
  "extensions.update.anotherRepository":
    "Acesta este alt repository decât cel din care ați instalat. Numărul lui GitHub era {was} și acum este {now}, deci tratați-l ca pe un editor nou: citiți tot ce conține, ca prima dată.",
  "extensions.update.elsewhere":
    "Aceste fișiere nu sunt de unde sunt cele instalate. Acelea veneau din {source}. Tratați-l ca pe un editor nou: citiți tot ce conține, ca prima dată.",
  "extensions.update.sameRepository": "Numărul GitHub al repository-ului este în continuare {now}.",
  "extensions.update.notKnown": "Nu se știe dacă acesta este încă același editor.",
  "extensions.update.wider": "Ar ajunge la mai mult decât versiunea pe care o aveți:",
  "extensions.update.asks": "Cere acum în plus de la Tervin:",
  "extensions.update.off": "Ați dezactivat asta înainte și rămâne dezactivată.",
  "extensions.update.dropped": "Nu mai cere:",
  "extensions.update.program.new": "Versiunea {version} nu avea niciun program. Aceasta rulează un program:",
  "extensions.update.program.gone": "Nu mai rulează un program. Aceasta era comanda lui:",
  "extensions.update.program.was": "Comanda lui s-a schimbat. Era:",
  "extensions.update.program.now": "Ar fi:",
  "extensions.update.nothingNew": "Nu cere nimic nou de la Tervin, iar comanda ei este aceeași.",
  "extensions.update.noFile": "Niciun fișier nu diferă de versiunea {version}.",
  "extensions.update.files":
    "{n, plural, one {# fișier diferă} few {# fișiere diferă} other {# de fișiere diferă}} de versiunea {version}.",
  "extensions.update.everything": "Tot ce este în versiunea {version}",
  "extensions.update.differs": "Ce diferă de versiunea {version}",
  "extensions.update.added": "Fișier nou.",
  "extensions.update.gone": "Eliminat.",
  "extensions.update.madeExecutable": "Acum poate fi rulat ca program.",
  "extensions.update.notExecutable": "Nu mai poate fi rulat ca program.",
  "extensions.update.sameBytes": "Conținutul este același.",
  "extensions.update.notText": "Nu este text, deci Tervin nu poate arăta ce s-a schimbat în el.",
  "extensions.update.tooLong": "Neafișat: această diferență depășește ce desenează Tervin pe o pagină.",
  "extensions.update.notCompared": "Neafișat: Tervin nu a putut compara textul.",
  "extensions.update.failed": "Tervin nu a putut compara textul fișierelor. {why}",
  "extensions.update.hash.was": "SHA-256 înainte: {hash}",
  "extensions.update.hash.now": "SHA-256 acum: {hash}",
  "extensions.previous":
    "Tervin păstrează versiunea dinaintea acesteia, {version}, din {source}. SHA-256 {digest}.",
  "extensions.previous.back": "Reveniți la {version}",
  "extensions.previous.back.label": "Reveniți la versiunea {version} a {id}",
  "extensions.previous.done": "{id} este din nou la {version}. Nu s-a pornit nimic.",
  "extensions.source.git": "{address} la commit-ul {commit}",
  "extensions.source.folder": "folderul {folder}",
  "extensions.source.unknown": "un loc despre care Tervin nu are nicio înregistrare",
  "extensions.dataOnly": "Doar date",
  "extensions.runsProgram": "Rulează un program",
  "extensions.kindUnknown": "Nu se știe dacă rulează un program",
  "extensions.program.warning":
    "Rulează un program în numele dumneavoastră. Tervin nu oprește ce face acel program de la sine.",
  "extensions.program.confined":
    "macOS ține acest program departe de fișierele dumneavoastră și de rețea. Tervin a verificat asta pe acest Mac când a pornit. Programul își poate citi propriul folder și pe cele ale macOS, Xcode și Homebrew și poate scrie într-un folder propriu.",
  "extensions.program.confined.network":
    "Poate folosi rețeaua, inclusiv serverele de pe acest Mac. macOS îl ține departe de fișierele dumneavoastră.",
  "extensions.program.confined.unchecked":
    "Rulează un program care trebuie ținut de macOS departe de fișierele dumneavoastră și de rețea. Tervin verifică asta pe acest Mac înainte să pornească programul și nu îl pornește dacă verificarea eșuează.",
  "extensions.program.confined.network.unchecked":
    "Rulează un program care poate folosi rețeaua, inclusiv serverele de pe acest Mac, și trebuie ținut de macOS departe de fișierele dumneavoastră. Tervin verifică asta pe acest Mac înainte să pornească programul și nu îl pornește dacă verificarea eșuează.",
  "extensions.program.network.asked": "Cere să folosească rețeaua, inclusiv serverele de pe acest Mac.",
  "extensions.program.starts":
    "Instalarea nu îl pornește. Îl porniți aici, în Setări, iar Tervin Rules decid asupra acestei comenzi de fiecare dată. Eliminarea extensiei îl oprește, dar Tervin nu știe ce a scris în altă parte.",
  "extensions.program.asks": "Ce poate cere de la Tervin:",
  "extensions.program.asksNothing": "Nu cere nimic de la Tervin.",
  "extensions.program.switches":
    "Ce poate cere de la Tervin. Ce dezactivați este refuzat de la următorul apel. Un comutator nu schimbă ce face programul de la sine.",
  "extensions.program.switch": "{ask}, pentru {id}",
  "extensions.program.reason": "Motivul autorului:",
  "extensions.program.start.label": "Porniți programul lui {id}",
  "extensions.program.stop.label": "Opriți programul lui {id}",
  "extensions.program.log.label": "Jurnalul lui {id}",
  "extensions.program.loading": "Se citește starea programului.",
  "extensions.program.unread": "Tervin nu a putut citi starea programului: {why}",
  "extensions.executable": "Poate fi rulat ca program",
  "extensions.summary":
    "{palettes, plural, one {# paletă} few {# palete} other {# de palete}}, {workflows, plural, one {# workflow} few {# workflow-uri} other {# de workflow-uri}}, {commands, plural, one {# comandă salvată} few {# comenzi salvate} other {# de comenzi salvate}}.",
  "extensions.notUsed": "Nu este în uz.",
  "extensions.again": "Citiți-i fișierele",
  "extensions.again.label": "Citiți din nou fișierele lui {id}",
  "extensions.remove": "Eliminați",
  "extensions.remove.label": "Eliminați {id}",
  "extensions.installed": "Instalată: {id}.",
  "extensions.removed":
    "Eliminată: {id}. Tervin a șters copia sa, versiunea mai veche dacă a păstrat una, și orice folder privat creat pentru ea, și nimic altceva.",
  "extensions.bytes": "{n, plural, one {# octet} few {# octeți} other {# de octeți}}",
  "extensions.adds.manifest": "Numește extensia.",
  "extensions.adds.program": "Programul pe care îl rulează.",
  "extensions.adds.palette": "Paletă de terminal:",
  "extensions.adds.workflow":
    "{n, plural, one {Workflow cu # comandă:} few {Workflow cu # comenzi:} other {Workflow cu # de comenzi:}}",
  "extensions.adds.commands":
    "{n, plural, one {# comandă salvată.} few {# comenzi salvate.} other {# de comenzi salvate.}}",
  "extensions.adds.nothing": "Nu adaugă nimic. Este copiat împreună cu restul.",
  "extensions.sheet.title": "Instalați {id} {version}?",
  "extensions.sheet.adds": "Ce adaugă",
  "extensions.sheet.program": "Programul ei",
  "extensions.sheet.noProgram": "Manifestul ei nu numește niciun program.",
  "extensions.sheet.files": "Fișierele ei",
  "extensions.sheet.off": "Ați dezactivat {id}. Rămâne dezactivată până o activați.",
  "extensions.file.hash": "SHA-256 {hash}",
  "extensions.sheet.what":
    "{n, plural, one {Acesta este singurul fișier (#)} few {Acestea sunt toate cele # fișiere} other {Acestea sunt toate cele # de fișiere}} din folder. Tervin le copiază și nimeni nu le-a revizuit pentru dumneavoastră. Dacă una dintre copii se schimbă ulterior, Tervin nu mai folosește extensia și vă întreabă din nou.",
  "extensions.sheet.from": "Din {address} la commit-ul {commit}.",
  "extensions.sheet.whatGit":
    "{n, plural, one {Acesta este singurul fișier (#)} few {Acestea sunt toate cele # fișiere} other {Acestea sunt toate cele # de fișiere}} de la acel commit. Tervin le copiază și nimeni nu le-a revizuit pentru dumneavoastră. Dacă una dintre copii se schimbă ulterior, Tervin nu mai folosește extensia și vă întreabă din nou.",
  "extensions.sheet.replaces":
    "Aveți deja {id}, iar acea copie nu este în uz, deci Tervin nu compară aceste fișiere cu ea. Instalarea o înlocuiește.",
  "extensions.sheet.digest":
    "SHA-256 peste fiecare nume, fiecare octet și care fișiere pot fi rulate: {digest}",
  "extensions.sheet.install": "Instalați",
  "extensions.sheet.cancel": "Anulați",
  "extensions.sheet.listed":
    "Listată de catalogul de la {address}. Fișierele se potrivesc cu hash-urile catalogului. Nimeni nu a revizuit codul pentru dumneavoastră.",
  "extensions.revoked":
    "Catalogul de la {by} a revocat aceste fișiere, așa cum l-a citit Tervin pe {when}. Motivul pe care îl dă:",
  "extensions.revoked.on": "Ați activat-o din nou.",
  "extensions.turnOn": "Activați din nou",
  "extensions.turnOn.label": "Activați din nou {id}",
  "extensions.turnedOn":
    "{id} a fost activată din nou. Un motiv nou de la un catalog o dezactivează iar. Programul ei, dacă are unul, nu a fost pornit.",
  "catalogues.title": "Cataloage",
  "catalogues.about":
    "Un catalog este o listă semnată de extensii pe care cineva o ține într-un repository Git public. Tervin nu vine cu niciunul. Contactează o adresă doar când apăsați un buton aici, deci ce revocă un catalog ajunge la dumneavoastră doar când îl citiți din nou.",
  "catalogues.loading": "Se citește ce cataloage ați adăugat.",
  "catalogues.none": "Nu este listat niciun catalog.",
  "catalogues.unread": "Tervin nu a putut citi ce cataloage ați adăugat.",
  "catalogues.address": "Adresa catalogului",
  "catalogues.look": "Citiți un catalog ca să îl adăugați",
  "catalogues.read": "Citiți din nou",
  "catalogues.read.label": "Citiți din nou {address}",
  "catalogues.read.when":
    "Citit ultima dată pe {when}. Lista lui are numărul {number}, cu {n, plural, one {# extensie} few {# extensii} other {# de extensii}}.",
  "catalogues.stopped": "Citirea de pe {when} a fost oprită, iar ce s-a citit înainte se păstrează.",
  "catalogues.key": "Semnat cu {key}",
  "catalogues.search": "Căutați în nume și descrieri",
  "catalogues.listed":
    "Listat nu înseamnă revizuit: un catalog spune unde sunt fișierele unei extensii și nimeni nu a revizuit codul pentru dumneavoastră. Lista nu spune ce rulează un program; pagina pe care o vedeți înainte de instalare spune.",
  "catalogues.found": "{n, plural, one {# extensie.} few {# extensii.} other {# de extensii.}}",
  "catalogues.found.first": "Sunt afișate primele {n}.",
  "catalogues.more": "Afișați încă {n}",
  "catalogues.entry.from": "Din {repository}, listată de {address}",
  "catalogues.install": "Instalați",
  "catalogues.install.label": "Instalați {id} {version} din {address}",
  "catalogues.sheet.title": "Adăugați acest catalog?",
  "catalogues.sheet.key": "Lista este semnată cu cheia care are această amprentă:",
  "catalogues.sheet.means":
    "Comparați-o cu cea pe care o publică în altă parte cel care îl întreține. Tervin nu știe a cui este cheia. De acum înainte oprește o citire care găsește altă cheie.",
  "catalogues.sheet.lists":
    "Lista are numărul {number}, cu {n, plural, one {# extensie} few {# extensii} other {# de extensii}}.",
  "catalogues.sheet.add": "Adăugați",
  "extensions.from": "din {id}",
  "extensions.planChanged":
    "Fișierele lui {id} s-au schimbat după ce au fost listate aceste linii. Nu s-a rulat nimic. Acestea sunt liniile lui acum.",
  "extensions.notice": "Extensia {id} nu este în uz. {why} O găsiți în Setări, Avansat, Extensii.",
  "sidecars.unread": "Tervin nu a putut citi sidecar-urile acestui proiect: {why}",
  "sidecars.none": "{project} nu declară niciun sidecar.",
  "sidecars.held": "Tervin Rules a întrebat despre pornirea lui {name}. Răspundeți pe foaia de aprobare.",
  "sidecars.cwd": "Rulează în {cwd}",
  "sidecars.file": "{path}, un fișier din acest repository, SHA-256 {sha}…",
  "sidecars.start": "Porniți",
  "sidecars.stop": "Opriți",
  "sidecars.log": "Jurnal",
  "sidecars.log.whose": "Cuvintele lui {name}, așa cum le-a afișat:",
  "sidecars.log.none": "Tervin nu l-a pornit.",
  "contributions.title": "De la sidecar-uri",
  "contributions.none": "Niciun sidecar nu a contribuit cu nimic.",
  "contributions.from": "De la sidecar-ul {name}",
  "contributions.badge": "De la sidecar-ul {name}, despre {target}",
  "contributions.extension.title": "Ce arată",
  "contributions.extension.from": "De la extensia {name}",
  "contributions.extension.badge": "De la extensia {name}, despre {target}",
  "contributions.said": "{from}: {text}",
  "contributions.said.warn": "{from}, ca avertisment: {text}",
  "contributions.more": "încă {n} în Setări, Sidecar-uri",
  "contributions.answer": "Răspundeți la întrebarea lui {name}: {title}",
  "form.asks": "{name} întreabă",
  "form.no_password": "Nu tastați o parolă aici. Aceasta ajunge la {name}.",
  "form.send": "Trimiteți către {name}",
  "form.decline": "Refuzați",
  "form.choose": "Nealeasă",
  "form.required": "{label} are nevoie de un răspuns înainte de trimitere.",
  "form.requiredMark": "(are nevoie de răspuns)",
  "form.whole": "{label} acceptă un număr întreg.",
  "form.number": "{label} acceptă un număr.",
  "workspace.entry.panes": " · {n, plural, one {# panou} few {# panouri} other {# de panouri}}",
  "workspace.tag.notRunning": "nu rulează",
  "workspace.tag.notRunning.why": "Acest trigger nu rulează, deci nu se potrivește cu nimic.",
  "workspace.tag.offInFile": "dezactivat în fișier",
  "workspace.tag.offInFile.why":
    "Fișierul din commit-uri a dezactivat acest trigger. Nu se potrivește cu nimic.",
  "workspace.tag.outputAttached": "output atașat",
  "workspace.tag.outputAttached.why":
    "Acest trigger cere ca output-ul comenzii în care s-a potrivit să fie trimis împreună cu acel prompt.",
  "workspace.tag.noOutputAttached": "fără output atașat",
  "workspace.tag.noOutputAttached.why":
    "Nu a cerut atașarea output-ului comenzii potrivite, iar acea acțiune nu face nimic fără el.",
  "workspace.tag.enabled": "activat",
  "workspace.tag.enabled.why": "Acoperit de răspunsul înregistrat mai jos.",
  "workspace.tag.notEnabled": "neactivat",
  "workspace.tag.notEnabled.why":
    "Tervin a găsit asta și nu i s-a spus că poate fi folosit. Trigger-ul se potrivește în continuare; această acțiune nu are loc.",
  "workspace.tag.found": "găsit · neactivat",
  "workspace.tag.found.why": "Tervin a găsit acest fișier și nu i s-a spus că poate fi folosit.",
  "workspace.tag.matchingNow": "se potrivește acum",
  "workspace.tag.matchingNow.why":
    "Compilat la deschiderea proiectului și se potrivește cu output-ul acestui proiect. Ce decide răspunsul de mai jos este pe fiecare acțiune.",
  "workspace.tag.unreadable": "nu a putut fi citit",
  "workspace.tag.unreadable.why": "Tervin nu a putut citi acest fișier, deci nu este nimic de activat aici.",
  "workspace.action.runs": "Rulează",
  "workspace.action.startsThread": "Pornește un Thread",
  "workspace.action.highlight": "Marchează linia",
  "workspace.action.notify": "Anunță",
  "workspace.action.capture": "Notează pe Block",
  "workspace.active.highlight":
    "Nu se execută: nimic din această versiune nu marchează o linie într-un panou. Urma pe care o lasă o potrivire este nota de pe Block-ul ei.",
  "workspace.active.notify":
    "Deja activă: o linie în șina de notificări cu numele acestui trigger din acest fișier. Nu rulează nimic și nu trimite nimic.",
  "workspace.active.capture": "Deja activă: aceasta nu rulează nimic și nu trimite nimic.",
  "workspace.reach.notebook.prose": "Doar proză: acest notebook nu are celule de comandă.",
  "workspace.reach.notebook.cells": "Celule de comandă, rulate pe rând din panoul Notebooks.",
  "workspace.reach.savedCommands":
    "Listate aici, dar neadoptate: „Comenzi salvate” le oferă pe cele salvate de dumneavoastră pe această mașină. Activarea nu le adaugă pe acestea.",
  "workspace.reach.layout":
    "Se deschide doar de aici, prin „Verificați”: listează directorul și comanda fiecărui panou și renunță la orice numește fișierul de rulat, înainte să se deschidă ceva, și nimic nu se deschide până nu apăsați „Deschideți” acolo. Citirea lui cere ca acest director să fie activat. Conexiuni → Configurații de lansare le oferă doar pe cele stocate pe această mașină.",
  "workspace.layout.review": "Verificați",
  "workspace.reach.sidecars":
    "Programe pe care acest proiect cere lui Tervin să le țină pornite. Activarea nu pornește niciunul: fiecare pornește doar când apăsați „Porniți” în Setări, Avansat, Sidecar-uri, cu controlul extern activat, iar linia lui de comandă ajunge tot la Tervin Rules. Ce trimite un sidecar prin rețea este al lui, iar Tervin nu urmărește asta.",
  "workspace.reach.routing":
    "Reguli care propun la ce agent merge un Task. Activarea lasă regulile pornite să aleagă agentul înaintea alor dumneavoastră, dintre profilurile dumneavoastră; o regulă numește un runtime și nimic altceva și nu rulează nimic.",
  "workspace.reach.policy":
    "Nu este acoperit de activarea acestui director. Setări, Aprobări spune care dintre aceste reguli sunt în vigoare și acolo se aprobă o regulă care permite.",
  "workspace.reach.policy.allows":
    "{n, plural, one {# dintre ele permite și este} few {# dintre ele permit și sunt} other {# dintre ele permit și sunt}} în vigoare doar cât timp ați aprobat acolo exact octeții acestui fișier.",
  "workspace.routing.keywords": "când Task-ul spune",
  "workspace.routing.categories": "sau pentru categoria",
  "workspace.routing.off.why": "Fișierul din commit-uri a dezactivat această regulă. Nu alege nimic.",
  "workspace.routing.always": "niciodată de la sine: niciun cuvânt-cheie sau categorie",
  "workspace.decision.rules":
    "{lines} și {n, plural, one {# regulă de rutare} few {# reguli de rutare} other {# de reguli de rutare}}",
  "workspace.reach.triggers":
    "Acestea se potrivesc acum cu output-ul acestui proiect. Activarea acoperă doar cele două acțiuni care ies din panou: rularea unei comenzi și pornirea unui Thread cu output-ul comenzii potrivite atașat. O comandă rulată de un trigger ajunge tot la Tervin Rules, ca una tastată de dumneavoastră.",
  "workspace.stale":
    "Aceste fișiere s-au schimbat de când le-ați activat pe {when}, deci acel răspuns nu mai acoperă ce este mai sus. Nimic de aici nu rulează și nu pornește până nu este citit din nou.",
  "workspace.stale.matching":
    " {n, plural, one {# trigger al lor încă se potrivește} few {# triggere ale lor încă se potrivesc} other {# de triggere ale lor încă se potrivesc}} cu output-ul acestui proiect, ceea ce nu rulează nimic.",
  "workspace.unattended.lead": "Ce pornește activarea fără dumneavoastră: ",
  "workspace.unattended.runs":
    "{n, plural, one {# comandă} few {# comenzi} other {# de comenzi}} pe care o rulează un trigger de aici",
  "workspace.unattended.threads":
    "{n, plural, one {# Thread} few {# Thread-uri} other {# de Thread-uri}} pe care îl pornește un trigger de aici",
  "workspace.unattended.and": ", și ",
  "workspace.unattended.rules":
    ". Un trigger se declanșează când un tipar se potrivește cu output-ul acestui proiect, fără nimeni de față. O comandă pe care o rulează este supusă Tervin Rules ca oricare alta: ele opresc ce numește o regulă și ce clasificatorul numește riscant și permit restul fără să întrebe.",
  "workspace.unattended.output":
    " Un Thread care cere și atașarea output-ului comenzii potrivite trimite acel output oricărui agent care îl rulează; acesta este singurul lucru din acest director care pleacă de pe această mașină.",
  "workspace.decision.lines":
    "{n, plural, one {această # linie de comandă} few {aceste # linii de comandă} other {aceste # de linii de comandă}}",
  "workspace.decision.above": "ce este mai sus",
  "workspace.decision.notPolicy": "{lines}, nu policy.yaml",
  "workspace.decision.given":
    "Activat pe {when}, pentru exact {lines}. Orice modificare la oricare dintre ele întreabă din nou.",
  "workspace.decision.pending":
    "Activarea înregistrează că ați citit {lines}. Un workflow, o celulă de notebook și o configurație de lansare sunt în continuare pornite manual, iar fiecare pas al uneia ajunge la Tervin Rules; o modificare la oricare dintre aceste fișiere întreabă din nou, fără să moștenească acest răspuns.",
  "workspace.decision.withdraw": "Retrageți",
  "workspace.decision.enable": "Activați pentru acest proiect",
  "keymap.scope.global": "Peste tot",
  "keymap.scope.global.hint":
    "În vigoare oriunde este tastatura, inclusiv într-un panou. O combinație de aici nu ajunge niciodată la terminal.",
  "keymap.scope.terminal": "Într-un panou de terminal",
  "keymap.scope.terminal.hint":
    "Potrivite înaintea legăturilor globale cât timp un panou are focusul, deci o legătură de aici umbrește una globală de aceeași formă în loc să intre în conflict cu ea.",
  "keymap.scope.overlay": "Cât timp este deschis un strat suprapus",
  "keymap.scope.overlay.hint":
    "Paleta, căutarea, Setările și restul. Acestea țin deja tastatura, deci Escape este o legătură aici, iar o literă singură tot nu este.",
  "keymap.scope.composer": "În caseta de mesaj a unui agent",
  "keymap.scope.composer.hint": "Caseta de prompt de pe suprafața Agents.",
  "keymap.scope.approval": "Într-un panou care arată o aprobare",
  "keymap.scope.approval.hint":
    "Un panou al cărui agent așteaptă o cerere pe care Tervin încă o poate opri. Tastele terminalului funcționează și aici. Doar un refuz este legat: permiterea cere o apăsare pe card.",
  "keymap.none.searchNext":
    "Nimic nu o declanșează. Trecerea prin potriviri există doar în stratul de căutare, pe Enter și ⇧Enter.",
  "keymap.none.searchPrev": "Nimic nu o declanșează. ⇧Enter merge înapoi în stratul de căutare.",
  "keymap.none.agentMode":
    "Nimic nu o declanșează și nu există un mod agent de comutat: un Thread rulează sub un profil de agent, pe care îl deschide ⇧⌘P.",
  "keymap.component.composerSend":
    "Gestionată de însăși caseta de mesaj a Thread-ului; relegarea de aici nu o mută. ⌘⏎ și ⌃⏎ trimit amândouă.",
  "keymap.component.agentInterrupt":
    "Gestionată de însăși caseta de mesaj a Thread-ului; relegarea de aici nu o mută. Escape întrerupe tura doar în modul nativ de editare a promptului și doar unde runtime-ul spune că o tură poate fi întreruptă; în modurile vim și emacs o face ⌘.",
  "keymap.component.composerRoute":
    "Gestionată de însăși caseta de mesaj a Thread-ului; relegarea de aici nu o mută. ⌘I și ⌃I comută ruta, iar controlul Agent | Terminal de pe casetă este același comutator, prin clic.",
  "keymap.sendText.empty": "Nu este nimic de trimis. Scrieți textul, cu secvențele escape.",
  "keymap.sendText.controlChar":
    "Textul conține un caracter de control literal, pe care eticheta legăturii nu îl poate arăta. Scrieți-l în schimb ca \\r, \n, \\t sau \\xHH.",
  "keymap.tabGoto.hint": "Poziția filei în bară, numărată de la 1.",
  "keymap.tabGoto.refusal": "Argumentul este o poziție de filă: un număr întreg, numărat de la 1.",
  "keymap.hotkey.modifierOnly":
    "Acesta este doar un modificator, adică începutul unei combinații, nu o combinație.",
  "keymap.hotkey.noModifier":
    "O scurtătură globală fără modificator este ținută de sistemul de operare pentru toate aplicațiile, deci tasta nu ar mai ajunge la ce tastați. {advice}",
  "keymap.hotkey.unnameable":
    "Tervin nu poate numi acea tastă sistemului de operare. Folosiți o literă, o cifră, o tastă funcțională, o săgeată sau o tastă de punctuație.",
  "keymap.advice.apple": "Adăugați Command, Control sau Option.",
  "keymap.advice.other": "Adăugați Control sau Alt.",
  "keymap.terminal.tab": "Tab completează un cuvânt în zsh și fish.",
  "keymap.terminal.escape": "Escape este o apăsare de care depind vim și readline.",
  "keymap.terminal.enter": "Enter rulează comanda.",
  "keymap.terminal.backspace": "Backspace editează linia de comandă.",
  "disclosure.note.guided": "O singură frază în limbaj simplu sub o comandă și nicio a doua.",
  "disclosure.note.standard": "Implicit. Explicații acolo unde o suprafață are de dat una.",
  "disclosure.note.expert":
    "Fără text explicativ și fără confirmări care nu țin de siguranță. Confirmările de siguranță rămân: niciun nivel din Tervin nu elimină vreuna.",
  "disclosure.readsToday":
    "O singură suprafață citește nivelul: în Guided, un Block are o frază sub comandă acolo unde clasificatorul Tervin are una și niciuna unde nu are. Deocamdată nu se schimbă altceva. Expert nu elimină niciun text și niciun nivel nu elimină o confirmare de siguranță.",
  "ledger.unread":
    "Ledger-ul nu a putut fi citit: această fereastră nu a putut întreba, ceea ce nu spune nimic despre ce a rulat. {detail}",
  "ledger.reading": "Se citește Ledger-ul…",
  "ledger.actor.you": "Dumneavoastră, la un prompt de pe această mașină.",
  "ledger.actor.agent": "O tură de agent. Runtime-ul s-a numit {id}.",
  "ledger.actor.trigger": "Un trigger configurat de dumneavoastră, numit {name}.",
  "ledger.actor.external":
    "Ceva din afara Tervin care s-a numit {tool}. Un socket nu poate dovedi cine s-a conectat la el.",
  "ledger.actor.sidecar":
    "Sidecar-ul {name} din .tervin/ al acestui proiect, pornit de Tervin: cererea avea nonce-ul dat de Tervin. Un proces care rulează în numele dumneavoastră și citește mediul sidecar-ului ar avea același nonce.",
  "ledger.actor.extension":
    "Programul extensiei {id}, pe care ați cerut să îl porniți. Tervin Rules a decis asta, iar Tervin nu oprește ce face programul de la sine.",
  "ledger.actor.unresolved":
    "Tervin nu a putut spune cine a rulat asta. A rulat într-un panou deschis pentru un Thread și nicio expediere văzută de Tervin nu a fost asociată cu ea.",
  "ledger.actor.unreadable":
    "Un actor pe care această versiune nu îl poate citi. Aici nu se știe cine a rulat asta.",
  "ledger.gate.unreadable":
    "Un gate pe care această versiune nu îl poate citi. Nimic de aici nu spune dacă ar fi putut opri asta.",
  "ledger.gate.held": "Tervin a ținut asta înainte să ruleze și a așteptat un răspuns.",
  "ledger.gate.observed": "Tervin a văzut asta și nu a putut să o oprească. Este înregistrată, nu aprobată.",
  "ledger.gate.ungated":
    "Nicio regulă nu a întrebat despre aceasta, deci nimic nu a ținut-o. Asta nu este același lucru cu a o permite.",
  "ledger.column.stoppable": "Dacă Tervin a ținut asta înainte să ruleze sau doar a văzut-o trecând.",
  "ledger.when.unrecorded": "Tervin nu a înregistrat când a început asta.",
  "ledger.filter.notYou": "Agenți, triggere și orice din afara Tervin.",
  "ledger.filter.couldntStop": "Tervin le-a văzut trecând și nu le-ar fi putut preveni.",
  "ledger.filter.stopped": "Refuzat înainte să ruleze sau oprit pe parcurs.",
  "ledger.controls.label": "Restrângeți Ledger-ul",
  "ledger.search.label": "Restrângeți Ledger-ul după text",
  "ledger.search.placeholder": "restrângeți după comandă, cine a rulat-o sau director",
  "ledger.count": "{shown} din {loaded} afișate · cele mai noi primele",
  "ledger.count.paged":
    "{shown} din {loaded} afișate · cele mai noi primele · cele mai noi {limit}, atât cât ajunge această listă",
  "ledger.thread.open": "Thread",
  "ledger.thread.why":
    "Deschideți înregistrarea Tervin a sesiunii de agent sub care este trecută această rulare: prompturile ei, ce a schimbat și ce a fost refuzat.",
  "ledger.thread.gone":
    "Acel Thread nu mai este în acest spațiu de lucru. Retenția curăță istoricul agenților, iar un rând din Ledger supraviețuiește lucrului pe care îl numește.",
  "ledger.back": "Înapoi la Ledger",
  "ledger.seal.check": "Verificați sigiliul",
  "ledger.seal.checking": "Se verifică…",
  "ledger.seal.checkRunning": "parcurgerea rulează",
  "ledger.seal.export": "Exportați Ledger-ul",
  "ledger.seal.exportRefused":
    "Nicio cale nu exportă Ledger-ul în întregime; o urmă poate fi copiată în Run-uri, ca Markdown sau ca declarație in-toto nesemnată.",
  "ledger.seal.state.checking": "sigiliul se verifică",
  "ledger.seal.detail.checking": "se parcurge fiecare rând",
  "ledger.seal.why.checking": "Nimic nu este verificat până nu se termină parcurgerea.",
  "ledger.seal.state.unchecked": "sigiliu neverificat",
  "ledger.seal.detail.unchecked": "nimic nu l-a parcurs",
  "ledger.seal.why.unchecked":
    "Nimic nu a verificat acest fișier în această fereastră. Un sigiliu neverificat nu este unul intact.",
  "ledger.seal.state.intact": "sigiliu verificat",
  "ledger.seal.detail.empty": "Ledger-ul este gol",
  "ledger.seal.detail.walked":
    "{n, plural, one {# rând parcurs} few {# rânduri parcurse} other {# de rânduri parcurse}}",
  "ledger.seal.why.intact": "Sigiliul fiecărui rând se potrivește cu rândul dinaintea lui.",
  "ledger.seal.state.broken": "sigiliu rupt",
  "ledger.seal.detail.broken": "rândul {seq} nu corespunde",
  "ledger.seal.why.broken": "Un rând nu se potrivește cu propriul sigiliu.",
  "ledger.seal.state.unsealable": "sigiliu nedecidabil",
  "ledger.seal.detail.unsealable": "rândul {seq} nu poate fi sigilat",
  "ledger.seal.why.unsealable":
    "Un rând conține octetul cu care sigiliul separă câmpurile, deci nimic nu poate spune dacă a fost modificat.",
  "ledger.seal.state.unreadable": "sigiliu ilizibil",
  "ledger.seal.detail.unreadable": "rândul {seq} nu poate fi citit",
  "ledger.seal.why.unreadable":
    "Un rând conține un gate, un rezultat sau un actor pe care această versiune nu îl poate citi, deci sigiliul lui nu poate fi verificat aici.",
  "ledger.unreadable": "ilizibil",
  "ledger.seal.state.endMismatch": "sfârșitul nu corespunde",
  "ledger.seal.detail.endMismatch": "ultimul rând nu este sfârșitul înregistrat",
  "ledger.seal.why.endMismatch":
    "Fiecare rând prezent se potrivește cu cel dinaintea lui, iar înregistrarea Ledger-ului despre ultimul său rând lipsește sau numește alt sfârșit.",
  "ledger.endMismatch.empty": "Sfârșitul nu corespunde: {detail}.",
  "ledger.endMismatch":
    "Sfârșitul nu corespunde: {detail}. {n, plural, one {Rândul prezent (#) se verifică.} few {Cele # rânduri prezente se verifică.} other {Cele # de rânduri prezente se verifică.}}",
  "ledger.intact.empty": "Nu există rânduri. Un Ledger gol este intact.",
  "ledger.intact.walked":
    "{n, plural, one {S-a parcurs # rulare. Sigiliul ei corespunde.} few {S-au parcurs toate cele # rulări. Fiecare sigiliu corespunde cu rândul dinaintea lui.} other {S-au parcurs toate cele # de rulări. Fiecare sigiliu corespunde cu rândul dinaintea lui.}}",
  "ledger.row.seal": "Rândul {seq}, sigiliu {hash}",
  "ledger.intact.head":
    "Ultimul rând parcurs este rândul {seq}, sigiliu {hash}. Rândurile tăiate de la sfârșit împreună cu înregistrarea Ledger-ului despre sfârșitul său nu ar putea fi observate de aici.",
  "ledger.broken":
    "Rândul {seq} nu corespunde: {detail} {n, plural, one {Rândul dinaintea lui (#) se verifică.} few {Cele # rânduri dinaintea lui se verifică.} other {Cele # de rânduri dinaintea lui se verifică.}}",
  "ledger.unsealable":
    "Rândul {seq} nu poate fi sigilat: {detail} {n, plural, one {Rândul dinaintea lui (#) se verifică.} few {Cele # rânduri dinaintea lui se verifică.} other {Cele # de rânduri dinaintea lui se verifică.}}",
  "ledger.row.refusal": "{by}: {detail}",
  "ledger.row.refusal.why": "Ce spune jurnalul de audit despre acest refuz. Sigiliul nu îl acoperă.",
  "ledger.row.does":
    "Tastează asta la promptul panoului cu focus. Nu se trimite niciun Return odată cu ea; se aplică legăturile de taste ale shell-ului.",
  "ledger.fill.noPane": "Niciun panou nu are focusul, deci nu există unde să se pună comanda.",
  "ledger.fill.noShell":
    "Panoul cu focus nu are un shell la care această fereastră să ajungă, deci nu s-a tastat nimic.",
  "ledger.nomatch.lead": "Nicio rulare nu se potrivește.",
  "ledger.nomatch.way":
    "{n, plural, one {Singurul rând încărcat de această fereastră nu este cel căutat.} few {Niciunul dintre cele # rânduri încărcate de această fereastră nu este cel căutat.} other {Niciunul dintre cele # de rânduri încărcate de această fereastră nu este cel căutat.}}",
  "ledger.nomatch.clear": "Goliți căutarea și filtrele",
  "history.list.commands": "Istoric",
  "history.list.prompts": "Prompturi",
  "history.controls.label": "Căutați și restrângeți istoricul",
  "history.count.noMatches": "Nicio potrivire",
  "history.count.nothingCaptured": "Nimic capturat încă",
  "history.count.blocks": "{n, plural, one {# Block} few {# Block-uri} other {# de Block-uri}}",
  "history.count.shownOf": "{shown} din {matched} Block-uri",
  "history.count.running": "{n} în rulare",
  "history.count.searches": "caută în textul comenzilor, output și note",
  "history.count.capped":
    "cele mai noi {n} potriviri; interogarea se oprește acolo, deci pot exista altele mai vechi dincolo de ele",
  "history.filter.all": "Toate",
  "history.filter.all.hint":
    "Fiecare comandă returnată de această interogare, fără niciun filtru care să o restrângă",
  "history.filter.failed": "Eșuate",
  "history.filter.failed.hint": "Doar comenzile încheiate cu cod nenul sau care au produs erori",
  "history.filter.slow": "Lente",
  "history.filter.slow.hint":
    "Doar comenzile care au durat o secundă sau mai mult, adică de unde durata de pe rând încetează să fie în milisecunde",
  "history.filter.noted": "Cu notă",
  "history.filter.noted.hint": "Doar comenzile pe care ați scris o notă",
  "history.filter.bookmarked": "Marcate",
  "history.filter.bookmarked.hint": "Comenzile pe care le-ați păstrat intenționat",
  "history.filter.thisProject": "Acest proiect",
  "history.filter.thisProject.hint": "Doar comenzile rulate în proiectul deschis acum",
  "history.filter.tag": "Arătați doar Block-urile etichetate {name}",
  "history.filter.host": "Host",
  "history.filter.host.hint":
    "Doar comenzile înregistrate pe o mașină. Un Block al cărui host nu a fost raportat este listat ca necunoscut și nu poate fi ales aici.",
  "history.filter.host.all": "Toate host-urile",
  "history.search.placeholder": "Căutați în comenzi, output și note",
  "history.search.label": "Căutați în istoric",
  "history.stat.blocks": "Block-uri",
  "history.stat.failures": "Eșecuri",
  "history.stat.withTests": "Cu rezultate de teste",
  "history.stat.outputStored": "Output stocat",
  "history.stat.truncated": "Trunchiate",
  "history.stat.truncated.hint":
    "Output-ul a depășit limita inline și a fost scris pe disc. Extinderea unui rând îl aduce întreg.",
  "history.notes":
    "Se caută și în note. Deschideți un Block și scrieți una, iar cuvintele alese de dumneavoastră îl găsesc mai târziu chiar când nimic din output nu le conține.",
  "history.about.show": "Arătați ce însumează aceste rezultate",
  "history.about.hide": "Ascundeți ce însumează aceste rezultate",
  "history.group.today": "Astăzi",
  "history.group.yesterday": "Ieri",
  "history.group.noProject": "niciun proiect înregistrat",
  "history.group.why":
    "Un panou, pe un branch, într-o zi. O comandă rulată în altă parte sau după miezul nopții începe grupul următor.",
  "history.view.commands": "Comenzi",
  "history.view.commands.hint": "Fiecare comandă pe care ați rulat-o, căutabilă după output",
  "history.view.prompts": "Prompturi",
  "history.view.prompts.hint": "Tot ce ați cerut unui agent și ce a răspuns",
  "history.detail.narrow": "Fereastra este prea îngustă pentru inspector, deci un rând se deschide în listă.",
  "history.detail.closed": "Inspectorul este închis, deci un rând se deschide în listă.",
  "history.detail.request": "Inspectorul ține o cerere de permisiune, deci un rând se deschide în listă.",
  "block.noCommand": "(nicio comandă înregistrată)",
  "block.noExitStatus": "niciun cod de ieșire raportat",
  "block.noExitStatus.why": "Runtime-ul a raportat rezultatul, dar nu și un cod de ieșire",
  "block.truncated.shell": "output trunchiat la limita de captură",
  "block.truncated.agent": "doar fragment: un eșantion limitat de la runtime, nu jurnalul complet",
  "host.unknown": "o mașină pe care Tervin nu o poate numi",
  "block.host.recorded": "Înregistrat pe {host}",
  "block.host.unknown":
    "Nu s-a înregistrat niciun host pentru acest Block. Tervin nu știe pe ce mașină a rulat și nu presupune că pe aceasta.",
  "gate.stoppable": "poate fi oprită",
  "gate.unstoppable": "nu poate fi oprită",
  "inbox.label": "Decizii care vă așteaptă",
  "inbox.count":
    "{n, plural, one {# decizie vă așteaptă} few {# decizii vă așteaptă} other {# de decizii vă așteaptă}}",
  "inbox.order": "ordonate după cât de departe ajung",
  "inbox.held": "așteaptă de {age}",
  "inbox.gate.stoppable.why": "Tervin ține această acțiune și nu o va rula până nu răspundeți.",
  "inbox.gate.unstoppable.why":
    "Tervin a văzut această acțiune și nu o poate ține. Răspunsul dumneavoastră este înregistrat lângă ea.",
  "inbox.reach.named":
    "{n, plural, one {# cale numită, cea mai largă} few {# căi numite, cele mai largi} other {# de căi numite, cele mai largi}}",
  "inbox.reach.none": "Tervin nu a găsit aici nicio cale, deci nu se știe unde ajunge.",
  "inbox.reach.none.why":
    "blast_radius citește o linie de comandă după căile pe care le numește. Această cerere nu conține niciuna pe care să o poată citi.",
  "inbox.observed": "Tervin nu ar fi putut opri asta; răspunsul înregistrează ce ați decis.",
  "inbox.tooLate":
    "Agentul nu o mai așteaptă. Răspunsul dumneavoastră este totuși înregistrat și creează în continuare orice permisiune alegeți.",
  "inbox.detail": "Detalii",
  "inbox.detail.why": "Categorii de risc, efecte secundare, fiecare cale pe care o numește și ce urmează.",
  "inbox.detail.elsewhere": "Foaia răspunde cererii care a fost pusă prima, nu acesteia. Răspundeți-i aici.",
  "approval.notConfirmed.reEvaluate":
    "Cererea inițială a fost refuzată. Doar un workflow, notebook sau trigger în rulare poate rula varianta editată, și trebuie să treacă mai întâi de Tervin Rules.",
  "approval.notConfirmed.unknown": "Nu mai este în așteptare: altceva i-a răspuns. Aici nu s-a decis nimic.",
  "approval.notConfirmed.unconfirmed":
    "Touch ID nu a confirmat asta, deci nu s-a decis nimic. Acțiunea nu a rulat și cererea încă așteaptă. Apăsați același răspuns din nou ca să reîncercați.",
  "approval.notConfirmed.notNow":
    "Nu s-a putut răspunde acum, deci nu s-a decis nimic. Acțiunea nu a rulat și agentul încă așteaptă. Notificarea spune de ce.",
  "approval.notConfirmed.unavailable":
    "Tervin nu a putut cere o amprentă, deci nu s-a decis nimic. Acțiunea nu a rulat și cererea încă așteaptă. Setări → macOS → Securitate și sistem spune ce a raportat acest Mac, iar dezactivarea „Cereți o amprentă” acolo face ca acestea să primească iar răspuns în foaie.",
  "approval.notConfirmed.undelivered":
    "Agentul nu mai aștepta acest răspuns, deci nu l-a primit și nimic nu a rulat pe baza lui.",
  "approval.notConfirmed.onceOnly":
    "Tervin nu a preluat acel răspuns, deci nu s-a decis nimic, iar cererea încă așteaptă.",
  "approval.onceOnly":
    "Acest agent acționează direct după răspunsul lui Tervin, deci această unică cerere poate fi permisă o dată sau refuzată, și nu se creează din ea nimic permanent.",
  "approval.where.inspector": "inspector",
  "approval.where.queue": "coada",
  "approval.risk": "risc {level}",
  "approval.position": "1 din {n}",
  "approval.heading.required": "Este necesară aprobarea",
  "approval.heading.observed": "Acțiune observată",
  "approval.held": "Este ținută până răspundeți. Refuzul refuză cu adevărat.",
  "approval.heldPast": "A fost ținută până răspundeți, iar termenul ei a trecut.",
  "approval.observed": "Tervin nu ar fi putut opri asta, iar răspunsul nu o anulează.",
  "approval.action.label": "linia care va fi rulată",
  "approval.action.claim": "așa cum va rula: o variabilă apare ca atare, niciodată ca valoare",
  "approval.action.writtenOut": "Scrisă în întregime, fiecare caracter invizibil numit:",
  "approval.external.who": "instrument extern",
  "inbox.attach.sheetOnly":
    "O citire a unei previzualizări se atașează doar pe foaia de aprobare, care arată adresa de unde a fost luată.",
  "inbox.external.sheetOnly":
    "O comandă din exterior este permisă doar pe foaia de aprobare, unde fiecare caracter din ea este scris în întregime.",
  "approval.external.claim":
    "Numele este cel cu care se prezintă instrumentul prin socketul de control; Tervin nu îl poate verifica.",
  "approval.external.onceOnly":
    "O comandă din exterior rulează doar la răspunsul dumneavoastră aici: o dată, exact cum este afișată, sau deloc. Nu se creează din ea nimic permanent.",
  "approval.section.why": "De ce sunteți întrebat",
  "approval.section.affects": "Ce afectează",
  "approval.section.sideEffects": "Efecte secundare așteptate",
  "approval.section.pointed": "Încotro este îndreptată",
  "approval.leavesWorktree": "Aceasta ajunge în afara copiei repository-ului dată acestui Thread.",
  "approval.tooLate.lead": "Agentul nu o mai așteaptă.",
  "approval.tooLate.rest":
    "Răspunsul înregistrează totuși decizia și creează orice permisiune alegeți, dar nu poate opri acțiunea care a fost deja lăsată să treacă.",
  "approval.cannotStop.lead": "Tervin nu poate opri această acțiune.",
  "approval.cannotStop.rest":
    "Runtime-ul agentului o rulează și își decide propriile permisiuni. Tervin a clasificat-o și a înregistrat-o și poate opri întregul Thread, dar refuzul de aici nu o oprește pe aceasta. Acesta nu este un sandbox.",
  "approval.matchedRule": "Regula potrivită: {rule}",
  "approval.deciding": "Se înregistrează decizia…",
  "approval.answerable.label": "Se poate răspunde din",
  "approval.answerable.window": "această fereastră",
  "approval.answerable.socket":
    "această fereastră și tervin ctl answer, care o poate doar refuza (controlul extern este activat)",
  "approval.refusedVia": "Refuzată prin {tool}.",
  "approval.refusedVia.audit": "Audit",
  "approval.defer.held":
    "Nu s-a decis nimic. Cererea rămâne în așteptare și acțiunea rămâne blocată; îi răspundeți în {where}.",
  "approval.defer.observed":
    "Nu s-a decis nimic. Cererea rămâne în așteptare și trece în {where}. Tervin nu ar fi putut opri această acțiune oricum.",
  "approval.defer.label": "Răspundeți în {where}",
  "approval.edit.why":
    "Refuză linia inițială. Doar un workflow, notebook sau trigger în rulare poate rula varianta editată, și trebuie să treacă mai întâi de Tervin Rules. Cererea unui agent nu poate fi editată: runtime-ul lui nu are cum să primească o altă comandă.",
  "approval.edit.label": "Rulați linia editată dacă Tervin Rules o permit",
  "approval.allowOnce": "Permiteți o dată",
  "approval.attachOnce": "Atașați o dată",
  "approval.refuseAttach": "Refuzați",
  "approval.acknowledge": "Confirmați că ați văzut",
  "approval.allowTask": "Permiteți pentru acest Task",
  "approval.acknowledgeTask": "Confirmați pentru acest Task",
  "approval.allowWorkspace": "Permiteți pentru acest spațiu de lucru",
  "approval.acknowledgeWorkspace": "Confirmați pentru acest spațiu de lucru",
  "approval.workspace.why": "Se aplică doar exact acestei acțiuni, nu și celor asemănătoare",
  "approval.dontRun": "Nu o rulați",
  "approval.recordRefusal": "Înregistrați un refuz",
  "approval.alwaysDeny": "Refuzați mereu asta",
  "approval.alwaysDeny.why":
    "Refuză asta și adaugă o regulă care refuză de acum linia aceasta, oricum ar fi spațiată și oricine ar cere-o. O puteți elimina în Setări.",
  "approval.alwaysDeny.name": "Mereu refuzată dintr-o aprobare",
  "approval.alwaysDeny.reason": "Utilizatorul refuză mereu asta.",
  "deck.group.waiting": "Vă așteaptă",
  "deck.group.working": "Lucrează",
  "deck.group.failed": "Eșuate",
  "deck.group.done": "Gata",
  "deck.group.idle": "Inactive sau necunoscute",
  "deck.group.heading": "{heading} · {n}",
  "deck.background.label": "Ce face Tervin însuși",
  "deck.background.heading": "În fundal · {n}",
  "deck.background.line": "Nimic din acestea nu este un agent și nimic nu vă așteaptă.",
  "deck.heading.reading": "Se citește ce a rulat acest proiect",
  "deck.heading.unread": "Nu s-a putut citi ce a rulat acest proiect",
  "deck.heading.none": "Niciun agent încă",
  "deck.heading.waiting":
    "{waiting} din {total, plural, one {# agent} few {# agenți} other {# de agenți}} {waiting, plural, one {are} few {au} other {au}} nevoie de dumneavoastră",
  "deck.heading.calm":
    "{n, plural, one {# agent, niciunul nu vă așteaptă} few {# agenți, niciunul nu vă așteaptă} other {# de agenți, niciunul nu vă așteaptă}}",
  "deck.newThread.why": "Porniți un Thread, lăsând orice Thread în rulare să continue",
  "deck.newThread.whyChord": "Porniți un Thread, lăsând orice Thread în rulare să continue ({chord})",
  "deck.forgetAll": "Ștergeți istoricul",
  "deck.forgetAll.why": "Uitați fiecare Thread înregistrat. Block-urile nu sunt atinse.",
  "deck.forgetAll.confirm":
    "{n, plural, one {Uitați # Thread înregistrat? Cronologia lui dispare; Block-urile produse de el rămân.} few {Uitați # Thread-uri înregistrate? Cronologiile lor dispar; Block-urile produse de ele rămân.} other {Uitați # de Thread-uri înregistrate? Cronologiile lor dispar; Block-urile produse de ele rămân.}}",
  "deck.forgetAll.confirmAtLeast":
    "Uitați fiecare Thread înregistrat, {n} sau mai multe? Cronologiile lor dispar; Block-urile produse de ele rămân.",
  "deck.forgetAll.do": "Uitați-le",
  "deck.forgetAll.cancel": "Anulați",
  "deck.filter.placeholder": "Filtrați după titlu, runtime sau director",
  "deck.filter.label": "Filtrați Thread-urile",
  "deck.filter.count": "{shown} din {total}",
  "deck.filter.clear": "Goliți",
  "deck.filter.clear.why": "Arătați din nou fiecare Thread",
  "deck.decisions": "{n, plural, one {# decizie} few {# decizii} other {# de decizii}}",
  "deck.decisions.why":
    "{decisions, plural, one {# decizie} few {# decizii} other {# de decizii}} în {threads, plural, one {# Thread în așteptare} few {# Thread-uri în așteptare} other {# de Thread-uri în așteptare}}, inclusiv cele care nu aparțin niciunui Thread",
  "deck.rename": "Redenumiți",
  "deck.rename.label": "Redenumiți {title}",
  "deck.rename.why": "Dați lui „{title}” un nume al dumneavoastră",
  "deck.title.why": "{title}\nDublu clic ca să redenumiți",
  "deck.age.why": "De la ultimul eveniment al acestui Thread",
  "deck.interrupted": "nu a supraviețuit repornirii · era {doing}",
  "deck.interrupted.why":
    "Acest Thread nu a supraviețuit repornirii. Agentul rula ca proces copil al ferestrei care s-a închis, deci nu a rămas la ce să se reatașeze. Era {doing}{where}.",
  "deck.interrupted.in": " în {cwd}",
  "deck.providerGated": "gate la furnizor",
  "deck.gate.why": "Tervin ține acțiunile acestui Thread și așteaptă un răspuns înainte să ruleze.",
  "deck.cost.why": "Cât a raportat acest runtime că a cheltuit până acum.",
  "deck.cost.none": "neraportat",
  "deck.cost.none.why":
    "Nu a sosit nicio captură de cost. Un runtime care nu își evaluează turele nu trimite niciuna, iar un Thread stocat nu are evenimente până nu este deschis.",
  "deck.plan": "Plan",
  "deck.plan.why": "Deschideți planul acestui Thread",
  "deck.forget": "Uitați",
  "deck.forget.why": "Uitați „{title}”: cronologia dispare, Block-urile lui rămân",
  "agents.role.none": "niciun Role",
  "agents.role.why": "Role-ul dat Task-ului care a lansat acest Thread, așa cum era la lansare.",
  "agents.role.level.why":
    "Role-ul sub care a fost lansat acest Thread și nivelul lui de permisiune, fixat la lansare. Nivelul este mai strict decât regulile dumneavoastră, niciodată mai lax, și acoperă acțiunile despre care acest agent întreabă Tervin.",
  "agents.role.none.why":
    "Acest Thread nu a fost lansat dintr-un Task cu un Role, deci nu este numit niciunul. Un profil numește o configurație, iar un ID de runtime un program, și niciunul nu este un Role.",
  "agents.spec.none": "niciun spec",
  "agents.spec.none.why":
    "Nimic din această versiune nu scrie un spec, deci niciun Thread nu are unul la care să trimită. Suprafața Spec-uri completează asta în faza 3.",
  "agents.duration.why":
    "Între primul lucru pe care acest Thread a fost văzut făcându-l și ultimul. Ultimul lucru al unui Thread în rulare nu s-a terminat, deci numără în continuare.",
  "agents.duration.none.why":
    "Nu s-a observat nimic pe acest Thread, deci nu există două capete între care să se măsoare. Un Thread citit din baza de date nu are evenimente până nu este deschis.",
  "agents.isolation.worktree": "Worktree",
  "agents.isolation.container": "Container",
  "agents.isolation.gvisor": "gVisor",
  "agents.isolation.shared": "Partajat",
  "agents.absent": "neînregistrat",
  "agents.isolation.none.why":
    "Tervin nu a plasat acest Thread, deci unde ajung editările lui nu este ceva ce Tervin a văzut decizându-se.",
  "agents.kebab.terminal": "Deschideți în Terminal",
  "agents.timeline.close": "Toți agenții",
  "agents.timeline.close.why":
    "Arătați din nou fiecare agent. „{title}” rulează în continuare, rămâne selectat, iar caseta de mesaj de mai jos trimite tot către el.",
  "agents.inbox.way": "Răspunsurile dumneavoastră sunt înregistrate în Istoric.",
  "agents.start": "Porniți un agent",
  "agents.group.waiting": "Vă așteaptă",
  "agents.group.running": "În rulare",
  "agents.group.finished": "Terminate",
  "agents.flagged": "Semnalat pentru că {reason}",
  "agents.openTerminal": "Deschideți în terminal",
  "agents.openPane": "Deschideți-i panoul",
  "agents.answerTerminal": "Răspundeți în terminal",
  "agents.open": "Deschideți",
  "agents.stop": "Opriți",
  "agents.running.for": "rulează de {span}",
  "agents.pinned.label": "Agenți, fixați lângă terminal",
  "agents.pinned.title": "Agenți",
  "agents.pinned.word": "Fixat",
  "agents.pinned.close": "Închideți panoul Agents fixat",
  "agents.pinned.narrow":
    "Panoul Agents este fixat și nu este desenat: lângă el terminalul ar avea mai puțin de 80 de coloane. Lărgiți fereastra ca să îl vedeți.",
  "agents.pinned.none": "Niciun Thread de agent încă.",
  "agents.stop.why": "Opriți tura în desfășurare. Sesiunea rămâne deschisă.",
  "agents.reviewChanges": "Verificați modificările",
  "agents.reviewChanges.why": "Tervin a dat acestui agent un worktree propriu; Review îl citește.",
  "agents.terminal": "Deschideți terminalul",
  "agents.terminal.why":
    "Un shell al dumneavoastră în worktree-ul acestui agent. Ce rulați acolo este al dumneavoastră și nu se pune în seama agentului.",
  "agents.outside": "Nepornit de Tervin",
  "agents.outside.note":
    "Tervin poate vedea comenzile acestui agent, dar nu le poate pune pe pauză sau opri.",
  "agents.observedAt": "observat {time}",
  "agents.question.absent":
    "Tervin nu are nicio întrebare deschisă de la acest agent, deci nu poate desena răspunsurile aici. Dacă întreabă, întrebarea este în terminalul lui.",
  "agents.question.mayEnd": "Până începeți o întrebare, {agent} o poate închide fără răspuns.",
  "agents.question.pickSeveral": "Se pot alege mai multe și se trimit împreună.",
  "agents.question.send": "Trimiteți răspunsul",
  "agents.question.sent": "Ales: {answer}. {agent} nu a confirmat încă.",
  "agents.question.together": "Întrebările puse împreună primesc răspuns împreună, după ce fiecare are unul.",
  "agents.question.timedOut": "expirată, fără răspuns",
  "agents.approval.elsewhere":
    "Tervin nu ține această cerere, deci nu i se poate răspunde aici. Agentul întreabă în terminalul său.",
  "agents.review.elsewhere": "Agentul a cerut un review. Terminalul lui spune al cui.",
  "agents.rebuild": "Reconstruiți indexul",
  "agents.rebuild.why":
    "Parcurgeți din nou proiectul. Rândul adăugat dedesubt spune ce a găsit parcurgerea sau de ce s-a oprit.",
  "thread.profile.shadowed":
    "Două profiluri sunt salvate sub ID-ul „{id}”, iar tot ce rezolvă un profil îl ia pe primul, deci acest rând nu poate fi selectat sau pornit. Dați unuia alt ID.",
  "thread.profile.shadowedIn":
    "Două profiluri sunt salvate sub ID-ul „{id}”, iar tot ce rezolvă un profil îl ia pe primul, deci acest rând nu poate fi selectat sau pornit. Dați unuia alt ID în {path}.",
  "thread.fill.multiline":
    "Textul are mai multe linii, iar un panou rulează fiecare linie încheiată de un salt de linie, deci nu s-a umplut nimic și nu s-a rulat nimic. Trimiteți-l în schimb unui agent: ⌘I comută ruta.",
  "thread.fill.noPane": "Niciun panou nu are focusul, deci nu există unde să se umple.",
  "thread.fill.noShell":
    "Panoul cu focus nu are un shell la care această fereastră să ajungă, deci nu s-a umplut nimic.",
  "thread.turnLimit.unstated":
    "Acest runtime raportează o tură deja în desfășurare. Nu a spus de ce o a doua este refuzată.",
  "thread.turnLimit.held":
    "{reason} Tervin ține următorul dumneavoastră prompt și îl trimite când se termină această tură.",
  "thread.held.overCap":
    "Tervin nu a putut păstra {count, plural, one {# eveniment care a sosit} few {# evenimente care au sosit} other {# de evenimente care au sosit}} pentru „{title}” înainte ca această fereastră să fi înregistrat Thread-ul. Din cronologia lui de aici lipsesc.",
  "thread.held.evicted":
    "Au sosit evenimente pentru mai mult de {max} Thread-uri pe care această fereastră nu le înregistrase încă, iar cel mai vechi a fost aruncat ca să facă loc. Din cronologia acelui Thread de aici lipsesc.",
  "thread.return.why": "Revine la suprafața, Thread-ul și panoul de unde ați venit.",
  "thread.interrupt": "Întrerupeți",
  "thread.interrupt.why": "Opriți tura în desfășurare. Sesiunea rămâne deschisă și poate primi alt prompt.",
  "thread.interrupt.failed": "Tura nu a fost întreruptă, deci rulează în continuare: {reason}",
  "thread.route.line": "Rută: {rule} · {runtime} · profil {profile}",
  "thread.route.good": "Bine",
  "thread.route.wrongAgent": "Agent greșit",
  "thread.route.failed": "Eșuat",
  "thread.route.rateFailed": "Evaluarea nu a fost salvată: {reason}",
  "thread.none": "Niciun Thread în rulare",
  "thread.timeline.label": "Cronologia Thread-ului",
  "thread.earlier.count.one": "1 eveniment mai vechi nu este afișat.",
  "thread.earlier.count": "{n} evenimente mai vechi nu sunt afișate.",
  "thread.earlier.show": "Arătați evenimentele mai vechi",
  "thread.earlier.asking": "Se citesc evenimentele mai vechi",
  "thread.earlier.none": "Nu există evenimente mai vechi.",
  "thread.earlier.unreadable.one": "1 eveniment stocat nu a putut fi citit.",
  "thread.earlier.unreadable": "{n} evenimente stocate nu au putut fi citite.",
  "thread.perms.tervin": "Tervin Rules controlează acest Thread",
  "thread.perms.provider": "Aprobări native ale furnizorului",
  "thread.protocol.acp": "Vorbește ACP v{version}, cum a răspuns agentul la pornirea acestei sesiuni.",
  "thread.route.label": "Trimiteți către",
  "thread.route.agent": "Agent",
  "thread.route.terminal": "Terminal",
  "thread.route.agent.why": "Trimiteți textul agentului ca prompt. ⌘I comută ruta.",
  "thread.route.terminal.why":
    "Tastează textul la promptul panoului cu focus. Nu se trimite niciun Return odată cu el; se aplică legăturile de taste ale shell-ului. ⌘I comută ruta.",
  "thread.profile.label": "Profilul agentului",
  "thread.profile.why": "Ce agent și ce cont să folosiți",
  "thread.profile.shadowedTag": " · al doilea profil sub acest ID",
  "thread.profile.sensitive": "Acest profil folosește un cont de serviciu sau partajat",
  "thread.profile.badge": "cont {badge}",
  "thread.profile.badge.shared": "partajat",
  "thread.profile.none": "Niciun profil de agent configurat",
  "thread.share": "Partajați directorul proiectului",
  "thread.share.why":
    "Un Thread primește implicit un git worktree propriu, care ține agenții departe de fișierele celorlalți. Partajarea îl îndreaptă spre directorul în care lucrați, unde se află lucrul fără commit.",
  "thread.appliesToNext": " Se aplică următorului Thread, nu celui în rulare.",
  "thread.vim.why": "Escape pentru modul normal, i ca să inserați",
  "thread.vim.normal": "NORMAL",
  "thread.vim.insert": "INSERARE",
  "thread.reasoning.show": "Arătați raționamentul",
  "thread.reasoning.hide": "Ascundeți raționamentul",
  "thread.reasoning.why": "Raționamentul este ținut implicit restrâns",
  "thread.reasoning.measured":
    "Încă niciun text de raționament în acest Thread. A sosit un număr al lui, afișat deasupra casetei de mesaj cât timp rulează o tură.",
  "thread.reasoning.absent": "Niciun raționament în acest Thread: nu a sosit nici textul, nici un număr.",
  "thread.reasoning.meter": "Raționament · ",
  "thread.reasoning.tokens": "~{n} tokeni",
  "thread.composer.terminal":
    "Scrieți o linie. ⌘⏎ o tastează la promptul panoului fără Return; se aplică legăturile de taste ale shell-ului.",
  "thread.composer.reply": "Răspundeți agentului… @ atașează un fișier sau se adresează unui Thread activ",
  "thread.composer.steer": "Ghidați tura în desfășurare. ⌘⏎ trimite asta în ea.",
  "thread.composer.joins": "Agentul lucrează. ⌘⏎ trimite asta în aceeași conversație fără să oprească tura.",
  "thread.composer.start":
    "Descrieți o sarcină. @ atașează un fișier sau se adresează unui Thread activ, ⌘⏎ trimite.",
  "thread.composer.label": "Prompt",
  "thread.composer.restReply": "Scrieți lui {handle}",
  "thread.composer.restStart": "Descrieți o sarcină pentru un agent nou",
  "thread.composer.restTerminal": "Scrieți o linie pentru promptul acestui panou",
  "thread.composer.sends": "ca să trimiteți",
  "thread.composer.interrupts": "ca să întrerupeți",
  "thread.attachments.clear": "Goliți",
  "thread.attachments.lead":
    "{n, plural, one {# atașament pleacă odată cu acest prompt} few {# atașamente pleacă odată cu acest prompt} other {# de atașamente pleacă odată cu acest prompt}}",
  "thread.attachments.remove": "Eliminați",
  "thread.held":
    "{n, plural, one {Ținut de Tervin. Se trimite când se termină această tură.} few {Ținute de Tervin. Se trimit în ordine, câte unul pe tură, începând când se termină această tură. # în așteptare.} other {Ținute de Tervin. Se trimit în ordine, câte unul pe tură, începând când se termină această tură. # în așteptare.}}",
  "thread.held.attachments": "{n, plural, one {# atașament} few {# atașamente} other {# de atașamente}}",
  "thread.held.cancel": "Anulați",
  "thread.held.cancel.why": "Renunțați la acest prompt. Nu s-a trimis nimic, deci nu se întrerupe nimic.",
  "thread.held.stopped":
    "Ținute de Tervin. Primul nu a fost trimis și nimic de aici nu pleacă până nu îl trimiteți din nou sau îl anulați.",
  "thread.held.unsent": "Trimiterea a eșuat: {reason}",
  "thread.held.ended": "Sesiunea s-a încheiat înainte să poată fi trimis.",
  "thread.held.again": "Trimiteți din nou",
  "thread.held.drop.why": "Eliminați acest prompt și ce este atașat la el.",
  "thread.send.type": "Tastați în panou",
  "thread.send.working": "Lucrează…",
  "thread.send.hold": "Țineți",
  "thread.send.send": "Trimiteți",
  "thread.send.start": "Porniți Thread-ul",
  "thread.send.stop": "Opriți",
  "threads.column.label": "Thread-uri",
  "threads.feedLost":
    "Această fereastră nu primește actualizări despre Thread-uri, deci ce arată poate fi învechit.",
  "threads.feedLost.reload": "Reîncărcați",
  "threads.rate": "{rate} tok/s",
  "threads.rate.why":
    "Măsurată între ultimele două capturi de utilizare trimise de acest runtime. Nu este o medie a rulării.",
  "threads.deadline.open": "așteaptă răspunsul dumneavoastră",
  "threads.deadline.open.why": "Agentul așteaptă cât vă ia.",
  "threads.deadline.hook": "ținut circa {n} secunde",
  "threads.deadline.hook.why":
    "Un hook Claude Code: ținut circa {n} secunde, apoi apelul instrumentului este refuzat. Cererea rămâne aici, iar răspunsul dumneavoastră este în continuare înregistrat.",
  "threads.deadline.passed": "fără răspuns la timp",
  "threads.kebab.pause": "Puneți pe pauză",
  "threads.kebab.kill": "Terminați forțat",
  "threads.kebab.cleanup": "Curățați worktree-ul",
  "threads.kebab.bundle": "Copiați pachetul de context",
  "threads.kebab.window": "Deschideți într-o fereastră nouă",
  "threads.kebab.split": "Deschideți într-o divizare",
  "threads.kebab.resume": "Reluați",
  "threads.kept.back":
    "{n, plural, one {# agent a continuat cât Tervin a fost închis. Ce a întrebat între timp nu a primit răspuns și este întrebat acum.} few {# agenți au continuat cât Tervin a fost închis. Ce au întrebat între timp nu a primit răspuns și este întrebat acum.} other {# de agenți au continuat cât Tervin a fost închis. Ce au întrebat între timp nu a primit răspuns și este întrebat acum.}}",
  "threads.kept.unread":
    "Tervin nu a putut căuta agenții lăsați să ruleze cât era închis, deci unul poate încă rula: {reason}",
  "threads.resume.offer":
    "„Reluați” din meniul lui îl pornește din nou cu reluarea proprie a runtime-ului, unde a rulat, sub profilul, modul, Role-ul și limita de tokeni din înregistrarea lui. Tervin nu îi trimite niciun prompt, iar tura în care era nu este continuată de Tervin.",
  "threads.resume.unrecorded":
    "Tervin nu are nicio înregistrare a modului în care a fost lansat acest Thread, deci nu îl poate relua: a fost pornit înainte ca Tervin să păstreze una, văzut într-un panou, rulat într-un container sau oprit.",
  "threads.resume.noSession":
    "{runtime} nu a raportat niciun ID de sesiune pentru acest Thread, deci nu este nimic de reluat.",
  "threads.resume.done":
    "Tervin a pornit „{title}” din nou cu ID-ul de sesiune salvat și nu i-a trimis niciun prompt. Dacă runtime-ul a preluat sesiunea se vede când răspunde.",
  "threads.kebab.fork": "Ramificați într-un worktree nou",
  "threads.fork.ask":
    "Îl ramificați? Un Thread nou primește o copie a conversației și un worktree propriu, tăiat de la ultimul commit de aici. Modificările fără commit nu sunt preluate. Nu se trimite niciun prompt, iar Tervin nu schimbă nimic în acest Thread.",
  "threads.fork.confirm": "Ramificați",
  "threads.fork.done":
    "S-a pornit o ramificație a lui „{title}” în propriul worktree. Modificările fără commit nu au fost preluate și nu s-a trimis niciun prompt.",
  "threads.fork.from": "Ramificat din „{title}”",
  "threads.fork.fromForgotten": "Ramificat dintr-un Thread pe care această fereastră nu îl listează",
  "threads.fork.off": "Ramificarea este indisponibilă: {why}",
  "threads.fork.busy": "o tură este în desfășurare. Ramificați acest Thread când se termină.",
  "threads.fork.task":
    "acest Thread lucrează la un Task, iar un singur agent ține un Task la un moment dat. „Copiați pachetul de context”, apoi lipiți-l într-un Thread nou.",
  "threads.fork.unrecorded":
    "Tervin nu are nicio înregistrare a unei conversații pe care să o poată copia pentru acest Thread. „Copiați pachetul de context”, apoi lipiți-l într-un Thread nou.",
  "threads.fork.unseen":
    "Tervin nu a văzut acest runtime copiind o conversație. „Copiați pachetul de context”, apoi lipiți-l într-un Thread nou.",
  "threads.kebab.compact": "Scurtați conversația",
  "threads.compact.ask":
    "Cereți agentului să o scurteze? Înlocuiește partea mai veche din ce își amintește cu un rezumat scris de el. Se pot pierde detalii, nu se poate anula aici și consumă tokeni. Această cronologie rămâne întreagă.",
  "threads.compact.confirm": "Scurtați",
  "threads.compact.off": "Scurtarea este indisponibilă: {why}",
  "threads.compact.busy": "o tură este în desfășurare. Scurtați conversația când se termină.",
  "threads.compact.none": "Tervin nu ține nicio sesiune a acestui Thread pe care să o întrebe.",
  "threads.compact.unseen": "Tervin nu știe nicio cale prin care acest runtime să facă asta.",
  "threads.kebab.reason.record":
    "Tervin nu ține nicio sesiune pentru acest Thread, deci nu este nimic de pus pe pauză sau de încheiat. Tervin nu are nici o comandă care deschide o a doua fereastră pe un Thread.",
  "threads.kebab.reason.window":
    "Tervin nu are nicio comandă care deschide o a doua fereastră pe un Thread, deci „Deschideți într-o fereastră nouă” nu face încă nimic.",
  "threads.pause.none":
    "Nicio tură nu mai era în desfășurare când s-a apăsat „Puneți pe pauză”, deci nu s-a pus nimic pe pauză.",
  "threads.kebab.reason.idle":
    "Nicio tură nu este în desfășurare, deci nu este nimic de pus pe pauză. Tervin nu are nici o comandă care deschide o a doua fereastră pe un Thread.",
  "threads.kebab.reason.both":
    "Acest runtime nu a raportat că o tură poate fi întreruptă, iar Tervin nu are nicio comandă care deschide o a doua fereastră pe un Thread.",
  "threads.bundle.copied":
    "Briefing-ul este în clipboard. Nu s-a trimis nimic: lipiți-l unde vreți să fie citit.",
  "threads.bundle.refused":
    "Briefing-ul a fost construit, iar clipboardul l-a refuzat, deci nu s-a copiat nimic.",
  "thread.model.label": "Model",
  "thread.model.why": "Cu ce model pornește un Thread.{scope}",
  "thread.effort.label": "Efort",
  "thread.effort.why": "Cât raționament să se folosească.{scope}",
  "thread.effort.perModel":
    "Acest runtime publică niveluri de raționament pe model. Alegeți un model ca să vedeți ce acceptă.",
  "thread.startMode.label": "Mod de pornire",
  "thread.startMode.why": "În ce mod pornește un Thread.{scope}",
  "thread.startMode.default": "Mod de pornire: implicit",
  "thread.nextThread": "următorul Thread",
  "thread.nextThread.why": "Acestea se aplică la pornirea următorului Thread",
  "thread.cwd.pinned.why": "Fixat. Următorul Thread pornește aici.",
  "thread.cwd.following.why": "Urmează panoul cu focus. Clic ca să tastați alt director.",
  "thread.cwd.pinnedPrefix": "fixat · ",
  "thread.cwd.unpin": "anulați fixarea",
  "thread.cwd.unpin.why": "Reveniți la urmărirea panoului cu focus",
  "thread.cwd.label": "Directorul pentru următorul Thread",
  "thread.destination.running": "Acest prompt ajunge la Thread-ul care lucrează în {cwd}.",
  "thread.destination.runningUnknown":
    "Acest prompt ajunge la Thread-ul în rulare, care nu a raportat în ce director lucrează.",
  "thread.destination.projectRoot":
    "Următorul Thread este îndreptat spre rădăcina proiectului. Tervin nu a citit încă ce director este acela.",
  "thread.destination.shared": "Următorul Thread este îndreptat spre {cwd} și editează chiar acel director.",
  "thread.destination.own":
    "Următorul Thread este îndreptat spre {cwd}. Dacă editează acel director sau propria copie se spune la pornire.",
  "thread.destination.addressed":
    "{handle} se adresează Thread-ului „{name}”. Acest prompt ajunge acolo, nu la Thread-ul selectat, iar Tervin comută la el.",
  "thread.mention.lead": "Adresați-vă unui Thread activ",
  "thread.mention.label": "Thread-uri active",
  "thread.subagent.noun": "subagent",
  "thread.subagent.tools": "{n, plural, one {# instrument} few {# instrumente} other {# de instrumente}}",
  "thread.subagent.tokens": "{n, plural, one {# token} few {# tokeni} other {# de tokeni}}",
  "thread.subagent.tokensK": "{n}k tokeni",
  "thread.subagent.stats": "{tools} · {tokens} · {seconds}s",
  "thread.mode.label": "Mod",
  "thread.mode.unnamed": "Mod",
  "thread.mode.busy": "Se așteaptă ca agentul să accepte modul nou.",
  "thread.mode.noProcess":
    "Nu există un proces în rulare pe care să se seteze un mod. Selectorul de lângă acesta setează modul în care pornește următorul Thread.",
  "thread.mode.why": "Cum gestionează acest agent permisiunile",
  "thread.mode.inert": "niciun proces în rulare pe care să se seteze",
  "thread.mode.refused": "{modes} nu se oferă",
  "thread.mode.refused.why":
    "Tervin nu oferă un mod care oprește dintr-odată toate verificările de permisiune, pentru că un produs care vă spune că acțiunile dumneavoastră pot fi verificate nu vă poate da și un clic care oprește verificarea lor.",
  "thread.end": "Încheiați Thread-ul",
  "thread.end.why": "Opriți această sesiune și decideți ce se întâmplă cu worktree-ul ei",
  "thread.end.confirm": "Îl încheiați? Lucrul fără commit din worktree-ul lui se păstrează.",
  "thread.end.ending": "Se încheie…",
  "thread.end.cancel": "Anulați",
  "thread.worktree.none": "Thread încheiat. Nu avea un worktree propriu, deci nu s-a eliminat nimic.",
  "thread.worktree.removed":
    "Thread încheiat. Worktree-ul lui era curat, deci {path} și branch-ul {branch} au dispărut.",
  "thread.worktree.branchKept":
    "Thread încheiat. {path} a fost eliminat; branch-ul {branch} a fost păstrat pentru că git nu a vrut să îl șteargă ({reason}).",
  "thread.worktree.kept":
    "Thread încheiat. Worktree-ul lui, {path}, a fost păstrat întreg pe branch-ul {branch}: {reason}",
  "thread.worktree.keptDirty":
    "Thread încheiat. Worktree-ul lui, {path}, a fost păstrat întreg pe branch-ul {branch} cu {n, plural, one {# fișier fără commit} few {# fișiere fără commit} other {# de fișiere fără commit}}: {reason}",
  "thread.refusedBy.rules": "oprită de Tervin Rules",
  "thread.refusedBy.role": "refuzată sub Role-ul sub care lucra",
  "thread.refusedBy.runtime": "refuzată de runtime-ul care lucra la ea",
  "thread.refusedBy.unattributed": "oprită de un gate pe care briefing-ul nu l-a numit",
  "thread.briefing.chip": "briefing",
  "thread.briefing.chip.why":
    "Textul de mai jos este un briefing construit din înregistrarea altui Thread. Încă nu s-a partajat nimic.",
  "thread.briefing.source": "Din „{title}” · {origin}",
  "thread.briefing.source.why": "Luat din Thread-ul „{title}”, care rula sub {origin}.",
  "thread.briefing.hop": ", care îl avea de la {who}",
  "thread.briefing.edited": "editat",
  "thread.briefing.edited.why":
    "Briefing-ul a fost modificat de când a fost pregătit. Tot ce spune această bandă se referă la înregistrarea din care a fost construit, care nu s-a schimbat.",
  "thread.briefing.summary":
    "{summary}, copiat din înregistrarea proprie a acelui Thread, nu rezumat. Încă nu s-a partajat nimic.",
  "thread.briefing.tests":
    "Rulări de teste: {observed} observate de Tervin, {reported} așa cum le-a raportat agentul.",
  "thread.briefing.testsForeign":
    "Rulări de teste: {observed} observate de Tervin, {reported} așa cum le-a raportat agentul, {foreign} rulate de alt instrument și aduse în pachetul lui.",
  "thread.briefing.refusals":
    "{n, plural, one {O acțiune a fost oprită și călătorește cu briefing-ul:} few {# acțiuni au fost oprite și călătoresc cu briefing-ul:} other {# de acțiuni au fost oprite și călătoresc cu briefing-ul:}}",
  "thread.briefing.refusalsRefused":
    "{n, plural, one {O acțiune a fost refuzată și călătorește cu briefing-ul:} few {# acțiuni au fost refuzate și călătoresc cu briefing-ul:} other {# de acțiuni au fost refuzate și călătoresc cu briefing-ul:}}",
  "thread.briefing.refusalTo": ", pentru {who} înaintea acestui Thread",
  "thread.briefing.undrawn": "încă {n}, listate în briefing-ul de mai jos.",
  "thread.briefing.notPredictive":
    "Nimic din acestea nu spune că și următorul agent va fi oprit; briefing-ul îi cere să nu le reîncerce fără să vă întrebe.",
  "thread.briefing.omissions": "Neincluse: {list}.",
  "thread.briefing.carried":
    " {n, plural, one {Un refuz} few {# refuzuri} other {# de refuzuri}} din el au venit de la {who}, înaintea acestui Thread.",
  "thread.briefing.carriedAgents": "{n} agenți care l-au ținut înainte",
  "thread.handoff": "Predați",
  "thread.handoff.preparing": "Se pregătește…",
  "thread.handoff.why":
    "Deschideți înregistrarea acestui Thread ca pachet pentru alt agent, ca să îl citiți, să îl editați și să îl trimiteți. Nu se trimite nimic până nu apăsați „Trimiteți” sau „Lansați”.",
  "thread.hook.failed": "eșuat (cod {code})",
  "thread.hook.failedWith": "eșuat (cod {code}): {message}",
  "thread.hook.times": "de {n} ori",
  "thread.hook.ran":
    "{n, plural, one {# rulare de hook încheiată} few {# rulări de hook încheiate} other {# de rulări de hook încheiate}}",
  "thread.hook.events": "Hook-ul Tervin",
  "thread.hook.event.fired": "declanșat",
  "thread.hook.event.registered": "înregistrat, încă neconsultat",
  "thread.hook.blocked": "{n} au blocat o acțiune",
  "thread.diagnostics.undrawn":
    "{n, plural, one {Încă # problemă raportată de acest runtime.} few {Încă # probleme raportate de acest runtime.} other {Încă # de probleme raportate de acest runtime.}}",
  "thread.diagnostics.quiet":
    "{n, plural, one {# altă linie de la acest runtime} few {# alte linii de la acest runtime} other {# de alte linii de la acest runtime}}",
  "thread.capability.label": "{name}: {level}",
  "thread.capability.labelNote": "{name}: {level}. {note}",
  "thread.event.repeated":
    "Asta s-a întâmplat de {n} ori la rând. Marcajul de timp afișat este cel al primei dăți.",
  "thread.event.receipt.unedited": "un pachet construit de Tervin și predat needitat",
  "handoff.title": "Predare",
  "handoff.text": "Pachetul, exact cum va fi trimis",
  "handoff.target": "Trimiteți-l către",
  "handoff.target.launch": "Un Thread nou pe {name}",
  "handoff.target.thread": "{title}, deja în rulare",
  "handoff.ask": "Ce i se cere următorului",
  "handoff.askBlank": "Scrieți o instrucțiune pentru următorul agent.",
  "handoff.leftOut":
    "Lăsate pe dinafară: câte unul pe linie, după orice pas găsit de Tervin încă în desfășurare",
  "handoff.preparing": "Se pregătește pachetul din nou cu modificările dumneavoastră.",
  "handoff.rebuildFailed": "Pachetul nu conține modificările dumneavoastră, deci nu poate fi trimis.",
  "handoff.prepareAgain": "Pregătiți din nou",
  "handoff.lockedByEdit":
    "Textul a fost editat, deci schimbați cererea și ce a fost lăsat pe dinafară chiar în text.",
  "handoff.launch": "Lansați",
  "handoff.send": "Trimiteți",
  "handoff.cancel": "Anulați",
  "handoff.close": "Închideți",
  "handoff.sendingTo": "Se trimite către {where}",
  "handoff.destinationGone": "Thread-ul ales nu mai acceptă prompturi. Alegeți din nou unde să îl trimiteți.",
  "handoff.prepareSuperseded":
    "Pachetul de la {title} a fost gata după ce se deschisese altă fereastră de predare, deci nu a fost afișat peste ea. Apăsați din nou „Predați” pe {title} ca să îl deschideți.",
  "handoff.sendingNote":
    "Se trimite. Închiderea acestei ferestre nu oprește trimiterea; răspunsul va apărea ca notificare.",
  "handoff.sending": "Trimiterea încă nu s-a întors.",
  "handoff.empty":
    "Caseta este goală, deci nu este nimic de trimis. Închideți-o ca pachetul să rămână netrimis.",
  "handoff.usedUp":
    "Acest pachet a fost consumat. Închideți-l și apăsați din nou „Predați” ca să pregătiți unul nou.",
  "handoff.noDestination":
    "Niciun profil de agent nu este configurat și niciun Thread în rulare nu poate primi un prompt.",
  "handoff.estimate": "circa {n} tokeni din 2.000",
  "handoff.estimate.cut": "circa {n} tokeni din 2.000; tăiate: {cuts}",
  "handoff.over":
    "peste plafon cu circa {n} tokeni; refuzurile, testele, istoricul preluat, ce a fost lăsat pe dinafară și cererea pentru următorul nu sunt tăiate niciodată",
  "handoff.newThread": "un Thread nou",
  "handoff.thatThread": "acel Thread",
  "handoff.sent.unedited":
    "Pachetul a fost predat la {where}, needitat. Dacă l-a citit, asta o raportează agentul.",
  "handoff.sent.edited":
    "Pachetul a fost predat la {where}, editat înainte de trimitere. Dacă l-a citit, asta o raportează agentul.",
  "handoff.sent.queued": "Pachetul a fost pus în coadă pentru {where}. Tervin nu poate confirma că a ajuns.",
  "thread.event.receipt.edited": "un pachet construit de Tervin, editat înainte de trimitere",
  "thread.event.risk.why": "De ce a fost semnalat",
  "thread.event.observed": "Tervin a observat această acțiune, dar nu a putut să o prevină.",
  "thread.attachment.selection": "selecție · {n} caractere",
  "thread.attachment.block": "Block · {command}",
  "thread.attachment.image": "imagine {kind}",
  "staged.selection": "Output selectat din terminal",
  "staged.secrets":
    "{n, plural, one {# valoare din acest text seamănă} few {# valori din acest text seamănă} other {# de valori din acest text seamănă}} cu o cheie, un token sau o parolă. Se trimite așa cum este. Tervin găsește doar formele pe care le cunoaște.",
  "staged.path":
    "Se trimite doar calea unui fișier, iar agentul îl deschide singur, dacă poate. Unui Thread cu o copie proprie a proiectului i se trimite calea fișierului de acolo.",
  "staged.picture": "Imaginea se trimite întreagă, cu tot ce se poate citi în ea.",
  "picture.alt": "Imaginea, {size}",
  "picture.kind": "Tervin atașează un PNG sau un JPEG, iar această imagine nu este niciunul.",
  "picture.large": "Imaginea este mai mare de {most} MB.",
  "picture.refused": "Acestui agent nu i se trimite o imagine: {reason}",
  "picture.unknown": "Tervin nu știe dacă acest agent primește imagini, deci nu îi trimite niciuna.",
  "picture.pathInstead": "A fost scrisă în schimb calea.",
  "picture.terminal": "Ruta Terminal tastează text la un prompt. Alegeți Agent ca să atașați o imagine.",
  "picture.noPane": "Acest panou nu are un shell în rulare, deci nu s-a tastat nimic.",
  "picture.unseen":
    "Imaginea este un fișier pe acest Mac. Dacă programul din acest panou rulează pe altă mașină, nu poate deschide acea cale.",
  "picture.title": "Copiați această imagine pe {alias}?",
  "picture.to": "Host",
  "picture.hostKeys": "Cheia host-ului",
  "picture.file": "Fișier nou",
  "picture.size": "Dimensiune",
  "picture.runs": "Rulează acolo",
  "picture.host.known":
    "Acest panou a ajuns la host-ul lui prin ssh și numele {alias}, iar host-ul de mai sus este ce face configurația dumneavoastră ssh din acel nume acum. Dacă configurația s-a schimbat de atunci, este altă mașină. Tervin nici nu vede dacă programul rulează mai departe, pe o a treia mașină sau într-un container.",
  "picture.then":
    "Apoi calea este tastată în acest panou. Nu se trimite niciun Return odată cu ea; se aplică legăturile de taste ale shell-ului.",
  "picture.left": "Acest panou nu mai este pe acel host, deci nu s-a tastat nimic.",
  "picture.damaged": "Imaginea este deteriorată și nu poate fi desenată, deci nu se trimite.",
  "picture.moved":
    "Ați trecut la alt Thread cât se citea imaginea, deci nu a fost atașată. Atașați-o din nou.",
  "picture.copy": "Copiați pe {alias}",
  "picture.copying": "Se copiază pe {alias}. Are la dispoziție două minute.",
  "picture.copied": "Imaginea este pe {alias} la {path}.",
  "thread.slash.lead": "Comenzi raportate de {agent}. Alegerea uneia umple caseta; nu se trimite nimic.",
  "thread.slash.label": "Comenzile proprii ale agentului",
  "thread.slash.more": "încă {n}. Continuați să tastați ca să le restrângeți.",
  "thread.slash.unfit": "{n} nelistate: numele ascunde un caracter sau un spațiu.",
  "thread.at.lead": "Atașați. Vedeți textul și dimensiunea lui înainte să îl trimiteți.",
  "thread.at.label": "Comenzi, conversații, commit-uri și workflow-uri",
  "thread.at.commands": "comenzi",
  "thread.at.conversations": "conversații",
  "thread.at.commits": "commit-uri",
  "thread.at.workflows": "workflow-uri",
  "thread.at.older": "Comenzile pe care această fereastră nu le-a văzut pornind sunt în Istoric.",
  "thread.at.reading": "Se citește",
  "thread.at.unread": "Nu s-a putut citi {kind}: {reason}",
  "thread.at.staged": "{label} · {name} · {size}",
  "thread.at.show": "Arătați textul exact care va fi trimis",
  "thread.tasks.line": "Lista de sarcini a agentului, raportată la {at}: {count}.",
  "thread.tasks.ended": "Agentul nu lucrează acum, deci nu actualizează această listă.",
  "thread.tasks.prompted": "Neactualizată de la ultimul dumneavoastră prompt.",
  "thread.tasks.unstated": "fără stare",
  "thread.export.copy": "Copiați ca Markdown",
  "thread.export.save": "Salvați ca Markdown",
  "thread.export.why":
    "Ce a înregistrat Tervin din această conversație. Lasă pe dinafară raționamentul, ce au returnat comenzile și instrumentele și textul atașat; primele rânduri spun asta.",
  "thread.export.copied": "S-au copiat {n} octeți. Primele rânduri spun ce este lăsat pe dinafară.",
  "thread.export.saved": "S-au scris {n} octeți în {path}. Primele rânduri spun ce este lăsat pe dinafară.",
  "thread.export.refused": "Clipboardul a refuzat textul, deci nu s-a copiat nimic.",
  "thread.export.failed": "Conversația nu a putut fi exportată: {reason}",
  "thread.observed.chip": "într-un panou",
  "thread.observed.chip.why": "Tervin nu a pornit această sesiune",
  "thread.observed.line":
    "{agent} rulează într-un panou de terminal. Tervin înregistrează ce se întâmplă, dar nu poate trimite un prompt și nu poate răspunde la o cerere de permisiune pentru o sesiune pe care nu a pornit-o. Tastați în panoul însuși.",
  "thread.observed.show": "Arătați panoul",
  "thread.observed.show.why":
    "Pune focusul pe acel panou și arată terminalul. Șina de acolo oferă calea de întoarcere la acest Thread.",
  "debug.title": "Flux de evenimente în direct",
  "debug.jump": "Săriți la final",
  "debug.jump.label": "Săriți la final, {behind}",
  "debug.match": "Potrivire",
  "debug.match.label": "Text de potrivit",
  "debug.counts": "{n, plural, one {# linie} few {# linii} other {# de linii}}",
  "debug.counts.hidden": " · {n} ascunse de filtru",
  "debug.source.thread": "Thread",
  "debug.source.thread.hint":
    "Doar fluxul de evenimente al agentului, inclusiv evenimentele pe care Tervin le-a înregistrat și nu le-a putut citi",
  "debug.source.adapter": "adaptor",
  "debug.source.adapter.hint": "Doar ce a raportat un adaptor despre sine",
  "debug.source.pty": "pty",
  "debug.source.pty.hint": "Doar panourile care pornesc și se opresc",
  "debug.filter.all": "Toate",
  "debug.filter.all.why":
    "Fiecare linie, oricare ar fi severitatea și de oriunde ar veni. Golește și câmpul de potrivire.",
  "debug.filter.severity.why":
    "Doar liniile {severity}. Severitatea se potrivește exact, nu ca prag, deci ascunde celelalte trei.",
  "debug.filter.source.why": "{hint}. Se oferă doar sursele care au produs o linie.",
  "debug.line.title": "{at} · {source} · {text}",
  "debug.line.rawKept.why":
    "Tervin a păstrat corpul acestui eveniment în loc să ghicească; nimic de pe această suprafață nu îl deschide.",
  "debug.dock.groupedBySeverity": "grupate după severitate",
  "debug.dock.ports": "porturi {ports}",
  "debug.dock.ports.more": "porturi {ports} · încă {rest}",
  "debug.dock.ports.why":
    "Porturi afișate de aceste comenzi, citite din output-ul lor. Tervin nu a întrebat sistemul ce ascultă pe ele acum.",
  "debug.dock.scope": "citit din {n, plural, one {# comandă} few {# comenzi} other {# de comenzi}}",
  "debug.dock.scope.capped":
    "citit din {n} din {reporting} {n, plural, one {comandă} few {comenzi} other {de comenzi}} care au raportat una",
  "debug.dock.group.show": "Arătați {what}",
  "debug.dock.group.hide": "Ascundeți {what}",
  "debug.diagnostic.open": "Deschideți {path} în Review. Review arată diff-ul fișierului, nu linia {line}.",
  "debug.diagnostic.noRoute": "{where}. Tervin nu a văzut această cale pe disc, deci nu are unde să meargă.",
  "debug.diagnostic.from": "{message}, din {command}",
  "debug.diagnostic.route.opens": "Parserul a văzut acest fișier pe disc când s-a terminat comanda.",
  "debug.diagnostic.route.dead": "O cale care nu se rezolvă nu este același fapt cu una care se rezolvă.",
  "debug.diagnostic.route.none":
    "Parserul nu a raportat niciun fișier pentru aceasta, deci nu există o cale de rezolvat.",
  "palette.label": "Paleta de comenzi",
  "palette.placeholder": "Tastați o comandă sau căutați",
  "palette.results": "Rezultate",
  "palette.limit": "Doar",
  "palette.limit.short": "Textul din fișiere se caută de la trei caractere în sus.",
  "palette.limit.empty":
    "Niciun rând de tip {kind} nu se potrivește cu „{words}”. Se caută doar acel tip cât timp numele lui și două puncte încep câmpul.",
  "windowMove.tab.new": "Mutați fila într-o fereastră nouă",
  "windowMove.tabs.new": "Mutați {n} file într-o fereastră nouă",
  "windowMove.tab.to": "Mutați fila în {window}",
  "windowMove.tabs.to": "Mutați {n} file în {window}",
  "windowMove.pane.new": "Mutați panoul într-o fereastră nouă",
  "windowMove.pane.to": "Mutați panoul în {window}",
  "windowMove.window": "fereastra {n}",
  "windowMove.window.in": "fereastra {n} ({folders})",
  "windowMove.fileEditedThere":
    "Acea fereastră are propriul text nesalvat al lui {path}. Salvați sau renunțați mai întâi la unul dintre cele două.",
  "windowMove.typedSince":
    "Textul tastat în {path} în timpul mutării este păstrat în această fereastră. Deschideți fișierul aici ca să îl vedeți.",
  "windowMove.sending":
    "Un mesaj către acest Thread este pe drum sau ținut, iar această fereastră este cea care îl trimite. Mutați panoul după ce pleacă.",
  "windowMove.typedThere":
    "Acea fereastră are un mesaj propriu către acest Thread care nu este trimis. Trimiteți sau goliți mai întâi unul dintre cele două.",
  "windowMove.attached":
    "Ceva este atașat la următorul mesaj al acestei conversații și nu poate merge cu ea. Trimiteți-l sau scoateți-l mai întâi.",
  "windowMove.unsentKept":
    "Această fereastră rămâne deschisă: în ea este păstrat un mesaj netrimis. Deschideți-i Thread-ul aici ca să îl vedeți.",
  "windowMove.nothing": "Nu este niciun terminal aici de mutat.",
  "windowMove.only":
    "Nimic de mutat: aceasta este singura filă de aici, deci o fereastră nouă ar arăta la fel ca aceasta.",
  "windowMove.tmux":
    "O filă tmux rămâne în fereastra care a atașat-o. Deschideți sesiunea în cealaltă fereastră din Conexiuni; continuă să ruleze în tmux.",
  "windowMove.lost":
    "Tervin nu poate ajunge la sesiunea acestui panou, deci nu poate fi mutat. Căutați din nou sesiunea mai întâi.",
  "windowMove.starting": "Această filă nu a terminat de deschis. Arătați-o o dată, apoi mutați-o.",
  "windowMove.ended": "Ce rula aici s-a încheiat, deci nu rulează nimic de mutat.",
  "windowMove.busy": "Acest panou a afișat mai mult decât a putut citi Tervin la timp.",
  "windowMove.changed": "Fila s-a schimbat în timp ce era mutată.",
  "windowMove.closed": "Fila a fost închisă în cealaltă fereastră înainte să ajungă.",
  "windowMove.notDrawn": "Cealaltă fereastră nu a desenat-o la timp.",
  "windowMove.failed": "Nu a fost mutată; continuă aici. {why}",
  "palette.savedPrompts": "Prompturi salvate",
  "webpage.label": "Atașați o pagină web",
  "webpage.address": "Adresa paginii",
  "webpage.fetch": "Preluați",
  "webpage.fetching": "Se preia pagina…",
  "webpage.attach": "Atașați la prompt",
  "webpage.before":
    "„Preluați” cere site-ului această pagină prin https, fără cookie-uri și fără cont. Site-ul vede adresa de internet a acestui Mac. Nu se atașează nimic până nu ați văzut textul.",
  "webpage.shown":
    "Acesta este exact ce se atașează. Agentului i se spune că este un citat și nu instrucțiuni, ceea ce poate totuși să citească greșit.",
  "webpage.size": "{size} citiți",
  "webpage.cut": "tăiat: pagina este mai lungă decât atașează Tervin",
  "webpage.text": "Textul paginii",
  "webpage.close": "Închideți",
  "agentsmd.ask": "Cereți un prim AGENTS.md",
  "agentsmd.exists":
    "Acest proiect are deja un AGENTS.md la rădăcină, deci nu s-a pus nimic în caseta de mesaj.",
  "agentsmd.note": "Pune o cerere în caseta de mesaj. O citiți și o trimiteți.",
  "letters.label": "Mesaje de la alți agenți",
  "letters.from": "Scris de {author}, nu de dumneavoastră",
  "letters.elsewhere":
    "Pentru {to}, în alt proiect. Deschideți acel proiect ca să îl citiți deasupra casetei lui de mesaj și să îl trimiteți.",
  "letters.unsure":
    "O trimitere anterioară a eșuat pe drum, iar agentul s-ar putea să îl aibă deja. Uitați-vă la cronologia lui înainte să îl trimiteți din nou.",
  "letters.queued": "Propriul dumneavoastră prompt așteaptă să fie trimis acestui agent. El pleacă primul.",
  "letters.note":
    "„Trimiteți” îl dă acestui agent, marcat drept cuvintele altui agent. Ciorna dumneavoastră rămâne cum este.",
  "letters.send": "Trimiteți",
  "letters.sending": "Se trimite…",
  "letters.discard": "Renunțați",
  "letters.others": "Un mesaj așteaptă și pentru",
  "assistant.label": "Asistent",
  "assistant.none": "Niciun Thread nu este asistentul.",
  "assistant.what":
    "Un Thread care vede fiecare agent în rulare și propune un mesaj, o divizare sau o oprire. Răspundeți la fiecare.",
  "assistant.is":
    "{name} este asistentul. Citește ce face și ce așteaptă fiecare agent și propune. Răspundeți la fiecare propunere.",
  "assistant.choose": "Alegeți un asistent",
  "assistant.stop": "Încetați să fie asistentul",
  "assistant.sheet.title": "Faceți dintr-un Thread asistentul",
  "assistant.sheet.sees":
    "Poate citi, pentru fiecare agent care rulează în orice proiect: numele și modelul, titlul, starea, folderul, branch-ul și numerele, că a pus o întrebare și, integral, ce vă cere să aprobați. O cerere poate conține un secret. Ce citește ajunge la furnizorul propriu al acelui Thread. Primește și ID-ul și folderul fiecărui panou deschis, și niciodată ce arată un panou.",
  "assistant.sheet.does":
    "Poate propune un mesaj către un agent, o divizare lângă un panou sau oprirea turei unui agent. Fiecare vă așteaptă. Tervin nu îi dă nicio cale de a răspunde la cererea altui agent.",
  "assistant.sheet.until": "Durează până îl opriți, se încheie Thread-ul sau se închide Tervin.",
  "assistant.sheet.legend": "Alegeți un Thread în rulare",
  "assistant.sheet.empty": "Niciun Thread pornit de Tervin nu rulează. Porniți unul mai întâi.",
  "assistant.sheet.cancel": "Anulați",
  "assistant.sheet.start": "Faceți-l asistentul",
  "assistant.sheet.starting": "Se pornește…",
  "assistant.unsent":
    "Caseta lui de mesaj avea deja o ciornă, deci Tervin nu a pus acolo primul prompt al asistentului.",
  "palette.variables": "Terminal nou cu {name}",
  "argument.choices": "Variante pentru {name}",
  "argument.offer": "Listați variantele",
  "argument.again": "Listați-le din nou",
  "argument.folder": "Rulează în",
  "argument.allowed": "Tervin Rules permite această comandă. Rulează când apăsați „Rulați-o”.",
  "argument.refused":
    "Tervin Rules nu permite această comandă aici, deci nu se rulează. {reason} Puteți tasta singur o valoare.",
  "argument.run": "Rulați-o",
  "argument.running": "Se rulează…",
  "argument.cancel": "Anulați",
  "argument.listed":
    "{n, plural, one {# variantă listată.} few {# variante listate.} other {# de variante listate.}}",
  "argument.leftOut":
    "{n, plural, one {Încă # a fost lăsată pe dinafară: este prea lungă sau are un caracter pe care nu l-ați vedea.} few {Încă # au fost lăsate pe dinafară: fiecare este prea lungă sau are un caracter pe care nu l-ați vedea.} other {Încă # au fost lăsate pe dinafară: fiecare este prea lungă sau are un caracter pe care nu l-ați vedea.}}",
  "argument.truncated": "Erau mai multe. Sunt listate doar primele.",
  "argument.flag": "Această valoare începe cu -, deci o comandă o poate citi ca opțiune.",
  "argument.shell":
    "Această valoare are un spațiu sau un caracter pe care shell-ul îl interpretează și nu este între ghilimele. Citiți comanda pe următorul ecran.",
  "prompts.label": "Prompturi salvate",
  "prompts.toFill": "{n} de completat",
  "prompts.note": "Un prompt intră în caseta de mesaj din Agents. Nu este trimis.",
  "prompts.fill.note":
    "Intră în caseta de mesaj după ce este acolo și nu este trimis. O parte lăsată goală își ia valoarea implicită sau rămâne cum este scrisă.",
  "prompts.compose": "Puneți în caseta de mesaj",
  "prompts.edit": "Editați",
  "prompts.edit.named": "Editați {name}",
  "prompts.forget": "Uitați",
  "prompts.forget.named": "Uitați {name}",
  "prompts.back": "Înapoi",
  "prompts.close": "Închideți",
  "prompts.name": "Nume",
  "prompts.text": "Text. O parte care se schimbă se scrie {{name}} sau {{name:default}}",
  "prompts.description": "Descriere",
  "prompts.choices": "Variante, câte una pe linie",
  "prompts.command": "Sau o comandă care le afișează. Rulează doar când apăsați pentru ea",
  "prompts.save": "Salvați",
  "prompts.save.needs": "Un prompt are nevoie de un nume și de un text.",
  "palette.workflows": "Workflow-uri: secvențe de comenzi din commit-uri",
  "palette.notebooks": "Notebook-uri: proză și comenzi din commit-uri",
  "palette.pasteHistory": "Istoric de lipire: ce s-a copiat și lipit în Tervin",
  "palette.broadcast.start": "Difuzați intrarea către panourile acestei file",
  "palette.broadcast.stop": "Opriți difuzarea intrării",
  "palette.threadInSplit": "Deschideți într-o divizare, {title}",
  "palette.openInSplit": "Deschideți într-o divizare: {path}",
  "palette.broadcast.add": "Adăugați acest panou la difuzare",
  "palette.group.new": "Grupați această filă…",
  "palette.group.join": "Mutați această filă în grupul: {group}",
  "palette.group.leave": "Părăsiți grupul",
  "palette.group.collapse": "Restrângeți grupul: {group}",
  "palette.group.expand": "Extindeți grupul: {group}",
  "palette.group.collapseOthers": "Restrângeți celelalte grupuri",
  "palette.tab.pin": "Fixați această filă",
  "palette.tab.unpin": "Anulați fixarea acestei file",
  "palette.tab.mute": "Puneți notificările acestei file pe mut",
  "palette.tab.unmute": "Reactivați notificările acestei file",
  "palette.notices.past": "Notificări anterioare, în Setări",
  "palette.notices.mute": "Puneți pe mut notificările de la {project}",
  "palette.notices.unmute": "Reactivați notificările de la {project}",
  "palette.tab.closePicked": "Închideți cele {n} file selectate",
  "palette.tab.groupPicked": "Grupați cele {n} file selectate…",
  "palette.tab.closeOthers": "Închideți celelalte file",
  "palette.tab.folderColour": "Colorați folderul {folder}: {colour}",
  "palette.tab.folderNone": "Scoateți culoarea de pe folderul {folder}",
  "palette.group.goto": "Mergeți la grupul: {group}",
  "palette.group.prompt":
    "Această filă intră în grupul cu acel nume sau începe unul. Return o grupează; Escape închide fără să o schimbe.",
  "palette.group.placeholder": "Numele grupului",
  "palette.makeTask": "Creați un Task din ultimul Block al acestui panou",
  "maketask.notice": "Creați un Task",
  "maketask.unfinished":
    "Acel Block nu s-a terminat, deci nu este încă nimic înregistrat din care să se creeze un Task.",
  "maketask.none": "Acest panou nu are un Block terminat din care să se creeze un Task.",
  "maketask.unread": "Block-ul nu a putut fi citit, deci nu s-a început niciun Task: {reason}",
  "palette.fill.noPane": "Nu există niciun panou cu focus în care să se pună „{text}”.",
  "palette.fill.noShell":
    "Panoul cu focus nu are un shell la care această fereastră să ajungă, deci „{text}” nu a fost trimis.",
  "search.label": "Căutați peste tot",
  "search.placeholder": "Căutați în terminale, Block-uri, prompturi, fișiere, textul lor și commit-uri",
  "search.kind.scrollback": "Scrollback",
  "search.kind.scrollback.hint": "Ce țin acum panourile deschise",
  "search.kind.blocks": "Block-uri",
  "search.kind.blocks.hint": "Comenzile pe care le-ați rulat, cu output-ul și codurile lor de ieșire",
  "search.kind.prompts": "Prompturi",
  "search.kind.prompts.hint": "Ce ați cerut agenților și ce au răspuns",
  "search.kind.files": "Fișiere",
  "search.kind.files.hint": "Căi din indexul proiectului deschis",
  "search.kind.text": "Text în fișiere",
  "search.kind.text.hint": "Linii din fișierele proiectului deschis, așa cum sunt acum",
  "search.kind.commits": "Commit-uri",
  "search.kind.commits.hint": "Istoricul recent al acestui repository",
  "search.filter.failed": "Eșuate",
  "search.filter.failed.hint": "Doar Block-urile încheiate cu cod nenul",
  "search.filter.errors": "Erori",
  "search.filter.errors.hint":
    "Doar Block-urile al căror output conținea cel puțin o eroare, inclusiv cele încheiate totuși cu zero",
  "search.filter.thisProject": "Acest proiect",
  "search.filter.thisProject.hint": "Doar rezultatele înregistrate în {project}, proiectul deschis acum",
  "search.filter.branch": "Branch",
  "search.filter.branch.all": "Orice branch",
  "search.filter.branch.hint":
    "Branch-ul activ când a rulat comanda. Branch-urile vin din ce s-a înregistrat, deci unul șters între timp este încă aici.",
  "search.filter.agent": "Agent",
  "search.filter.agent.all": "Orice agent",
  "search.filter.agent.hint":
    "Doar ce au produs Thread-urile unui agent. O comandă tastată într-un panou simplu nu are Thread și nu este aici.",
  "search.filter.host": "Host",
  "search.filter.host.all": "Orice host",
  "search.filter.host.hint":
    "Doar comenzile înregistrate pe o mașină. Host-ul unui Block este ce a raportat ultima dată OSC 7 în panoul lui.",
  "search.filter.tag": "Etichetă",
  "search.filter.tag.all": "Orice etichetă",
  "search.filter.tag.hint": "Doar Block-urile cu o anumită etichetă",
  "search.filter.within": "În ultimele",
  "search.filter.within.hint":
    "Cât de departe în urmă să se caute. Block-urile și prompturile sunt filtrate după momentul înregistrării; un commit după momentul în care a fost făcut.",
  "search.row.search": "Căutare",
  "search.row.narrow": "Restrângeți",
  "search.kind.suffix": "{hint}. Fără nimic ales, se caută în fiecare tip.",
  "search.mode.case": "Potrivire majuscule",
  "search.mode.case.hint": "Potriviți majusculele, în textul fișierelor și al terminalelor",
  "search.mode.regex": "Expresie regulată",
  "search.mode.regex.hint": "Căutați în textul fișierelor cu o expresie regulată",
  "search.mode.stores":
    "Block-urile, prompturile, numele de fișiere și commit-urile nu sunt căutate cât timp „Potrivire majuscule” sau „Expresie regulată” este activă.",
  "search.stop": "Opriți",
  "search.stop.hint": "Încheiați această căutare și păstrați ce a găsit",
  "search.stopped": "Ați oprit această căutare, deci restul nu a fost citit.",
  "search.text.heading": "Text în fișiere",
  "search.text.none": "Nicio linie din fișierele citite nu se potrivește cu „{query}”.",
  "search.text.none.yet": "Încă nicio potrivire.",
  "search.text.reading":
    "{n, plural, one {# fișier citit} few {# fișiere citite} other {# de fișiere citite}} până acum.",
  "search.text.read": "{n, plural, one {# fișier citit} few {# fișiere citite} other {# de fișiere citite}}.",
  "search.text.scope": "Fișierele ignorate de git și fișierele ascunse, cum ar fi .env, nu sunt căutate.",
  "search.text.matches": "S-a oprit la {n} potriviri. Alegeți doar „Text în fișiere” pentru până la {most}.",
  "search.text.matches.all": "S-a oprit la {n} potriviri, deci pot exista mai multe.",
  "search.text.time": "I s-a terminat timpul după 20 de secunde, deci restul nu a fost citit.",
  "search.text.cut":
    "{n, plural, one {# fișier are} few {# fișiere au} other {# de fișiere au}} mai multe linii potrivite decât sunt afișate.",
  "search.text.left": "Lăsate pe dinafară: {left}.",
  "search.text.left.large": "{n, plural, one {# fișier} few {# fișiere} other {# de fișiere}} peste 4 MB",
  "search.text.left.binary":
    "{n, plural, one {# fișier care nu este} few {# fișiere care nu sunt} other {# de fișiere care nu sunt}} text UTF-8",
  "search.text.left.unreadable":
    "{n, plural, one {# fișier sau folder care nu a putut fi citit} few {# fișiere sau foldere care nu au putut fi citite} other {# de fișiere sau foldere care nu au putut fi citite}}",
  "search.text.left.deep":
    "ce este în {n, plural, one {# folder} few {# foldere} other {# de foldere}} aflate la 24 de niveluri adâncime",
  "search.text.left.lines": "{n, plural, one {# linie} few {# linii} other {# de linii}} peste 64 KB",
  "search.text.filtered":
    "Necăutat: textul unui fișier nu spune nimic despre cine l-a scris, unde sau când. {named} {n, plural, one {este setat} few {sunt setate} other {sunt setate}}. Scoateți ca să căutați din nou în fișiere.",
  "search.scrollback.bound":
    "{panes, plural, one {# panou căutat} few {# panouri căutate} other {# de panouri căutate}}, linia cea mai nouă prima, cu cel mult {rows} linii potrivite pe panou. O filă pe care nu ați deschis-o nu are un terminal de căutat. {find}",
  "search.scrollback.secret":
    "{n, plural, one {# panou citește o intrare pe care nu o arată, cum ar fi o parolă, și nu a fost căutat} few {# panouri citesc intrări pe care nu le arată, cum ar fi o parolă, și nu au fost căutate} other {# de panouri citesc intrări pe care nu le arată, cum ar fi o parolă, și nu au fost căutate}}.",
  "search.scrollback.inPart":
    "{n, plural, one {# comandă lungă a fost căutată} few {# comenzi lungi au fost căutate} other {# de comenzi lungi au fost căutate}} parțial. Block-urile caută în ce au afișat.",
  "search.scrollback.regex":
    "Necăutat: în terminalele deschise se caută doar text simplu, pentru că o expresie regulată ar putea bloca fereastra. {find}",
  "search.scrollback.filtered":
    "Necăutat: un panou ține text și nimic despre proveniența lui (niciun branch, nicio mașină, niciun cod de ieșire, niciun agent). {named} {n, plural, one {este setat} few {sunt setate} other {sunt setate}}. Scoateți ca să căutați din nou în panourile deschise.",
  "search.scrollback.heading": "Scrollback din toate panourile",
  "search.scrollback.none":
    "Niciun panou nu are încă un terminal, deci nu există scrollback de căutat. O filă care nu a fost niciodată pe ecran nu a pornit un shell.",
  "search.scrollback.empty":
    "Nicio linie citită în terminalele deschise nu se potrivește cu „{query}”. Ce a afișat o comandă într-un panou închis se află la Block-uri.",
  "search.scrollback.covered":
    "Linia aceea este în cardul unei comenzi terminate, care nu se vede cât timp ce rulează ocupă tot panoul.",
  "search.scrollback.closed": "Panoul acela s-a închis, deci scrollback-ul lui nu mai este acolo.",
  "search.scrollback.gone":
    "Linia aceea nu mai este în panou: a fost ștearsă sau a ieșit din ce păstrează panoul.",
  "search.scrollback.find": "{chord} caută în panoul din fața dumneavoastră și în tot ce are.",
  "search.scrollback.findUnbound":
    "„Căutare în terminal” caută în panoul din fața dumneavoastră și în tot ce are.",
  "search.prompt.noThread": "Aceasta a fost înregistrată fără un Thread, deci nu există niciunul de deschis.",
  "keys.label": "Referința de tastatură",
  "keys.title": "Taste",
  "keys.filter": "Filtrați după acțiune sau taste",
  "keys.filter.label": "Filtrați scurtăturile de tastatură",
  "keys.line": "Unde nimic nu răspunde la o apăsare, rândul spune de ce.",
  "keys.notBound": "Nelegată",
  "keys.unbound": "Dezlegată în Setări, la Tastatură. Resetați rândul acolo ca să reveniți la implicit.",
  "keys.unreadable":
    "Stocată cu taste pe care această versiune nu le poate citi. Setări, la Tastatură, o listează.",
  "keys.footer":
    "Combinațiile în vigoare pentru dumneavoastră, inclusiv cele implicite. O combinație la care Tervin nu răspunde ajunge neatinsă la programul din panou.",
  "keys.settings": "Deschideți Setări",
  "keys.close": "Închideți",
  "explorer.label": "Fișiere",
  "explorer.root.none": "Niciun director",
  "explorer.dotfiles.show": "Fișiere cu punct",
  "explorer.dotfiles.hide": "Ascundeți fișierele cu punct",
  "explorer.dotfiles.show.why": "Arătați fișierele cu punct",
  "explorer.dotfiles.hide.why": "Ascundeți fișierele cu punct",
  "explorer.ignored.show": "Ignorate",
  "explorer.ignored.hide": "Ascundeți ignoratele",
  "explorer.ignored.show.why": "Arătați intrările ignorate de git",
  "explorer.ignored.hide.why": "Ascundeți intrările ignorate de git",
  "explorer.ignored.mark": "ignorat",
  "explorer.reveal": "Arătați în Finder",
  "explorer.reveal.why": "Arătați {name} în Finder",
  "explorer.reveal.outside": "{reason} Apăsați din nou ca să îl arătați oricum.",
  "explorer.refresh": "Reîmprospătați",
  "explorer.refresh.why": "Recitiți fiecare director deschis",
  "explorer.refresh.notice":
    "Fiecare director deschis a fost recitit. Fără un urmăritor, deci recitește și la focus.",
  "explorer.reading": "Se citește…",
  "explorer.symlink": "{path} (link simbolic)",
  "explorer.search.placeholder": "Căutați fișiere",
  "explorer.search.label": "Căutați fișiere după nume și fișierele deschise după conținut",
  "explorer.search.clear": "Goliți",
  "explorer.search.clear.why": "Goliți căutarea și arătați din nou arborele",
  "explorer.search.searching": "Se caută…",
  "explorer.search.paths": "Căi",
  "explorer.search.content": "În fișierele deschise",
  "explorer.search.paths.none":
    "Nicio cale nu se potrivește, în {count} {n, plural, one {fișier indexat} few {fișiere indexate} other {de fișiere indexate}}.",
  "explorer.search.paths.unindexed":
    "Nicio cale nu se potrivește. Indexul de fișiere nu a fost construit pentru acest director.",
  "explorer.search.truncated":
    "Indexul a fost limitat la {count} intrări și nu a ajuns la fiecare fișier. Reconstruiți-l din Task-uri.",
  "explorer.search.content.none":
    "Niciun text nu se potrivește, în {n, plural, one {# fișier deschis} few {# fișiere deschise} other {# de fișiere deschise}}.",
  "explorer.search.content.empty":
    "Niciun fișier nu este deschis, deci nu există text de căutat. Deschiderea unui fișier îl adaugă aici.",
  "explorer.search.content.refused": "{name} nu a fost căutat. {reason}",
  "explorer.search.content.line": "linia {line}",
  "explorer.search.content.more":
    "{n, plural, one {încă # potrivire în acest fișier} few {încă # potriviri în acest fișier} other {încă # de potriviri în acest fișier}}",
  "pane.copy.refused":
    "Clipboardul a refuzat scrierea, deci nu s-a copiat nimic. Selecția este încă acolo, iar Command-C o copiază.",
  "pane.paste.elsewhere": "Nu s-a lipit nimic: panoul era în alt loc când s-a citit clipboardul.",
  "pane.paste.refused": "Clipboardul nu a putut fi citit, deci nu s-a lipit nimic. Command-V îl lipește.",
  "pane.copy.joined": "Copiați cu liniile unite",
  "pane.copy.joined.done":
    "{n, plural, one {S-a copiat, cu # salt de linie scos.} few {S-a copiat, cu # salturi de linie scoase.} other {S-a copiat, cu # de salturi de linie scoase.}}",
  "pane.copy.joined.none":
    "Nu s-a copiat nimic: nicio linie selectată nu era ruptă la marginea panoului. Command-C copiază selecția așa cum este.",
  "cover.word": "[acoperit]",
  "cover.spoken": "acoperit",
  "cover.press": "Valoare acoperită. Apăsați ca să o arătați 10 secunde.",
  "cover.none": "Nu există nicio valoare acoperită pe ecranul acestui panou.",
  "cover.copy.title": "Copiați o valoare acoperită?",
  "cover.copy.body":
    "Ce copiați sau salvați conține o valoare acoperită pe ecran sau o linie pe care tiparele dumneavoastră nu au citit-o. Este scrisă așa cum a afișat-o programul, unde alte programe o pot citi.",
  "cover.copy.yes": "Copiați",
  "cover.copy.no": "Nu copiați",
  "cover.pattern.invalid":
    "Tiparul {pattern} nu este o expresie regulată pe care Tervin să o poată citi, deci nu acoperă nimic.",
  "cover.pattern.stopped":
    "Tiparul {pattern} a durat mai mult de 2 secunde și a fost oprit. Nu acoperă nimic până nu îl schimbați sau nu reporniți Tervin.",
  "cover.pattern.unavailable":
    "Tiparul {pattern} nu a putut fi rulat, deci nu acoperă nimic până nu îl schimbați sau nu reporniți Tervin.",
  "cover.settings.switch": "Acoperiți cheile, tokenii și parolele",
  "cover.settings.switch.hint":
    "În terminal, programe pe ecran complet, carduri de comandă, Istoric, căutare și text copiat. O apăsare arată una 10 secunde, iar copierea uneia întreabă mai întâi.",
  "cover.settings.hint":
    "Aceasta schimbă ce este desenat și nimic altceva. Programul chiar a afișat valoarea, ea este în continuare înregistrată în Istoric, iar agenții și scripturile o citesc ca înainte. O valoare este găsită după forma ei, deci un tipar poate rata una. Aprobările, Thread-urile de agent, Review și editorul de fișiere nu sunt acoperite.",
  "cover.settings.patterns":
    "Tiparele dumneavoastră · o expresie regulată pe linie, păstrată ca text simplu, deci scrieți forma unei valori, nu valoarea",
  "dictation.off":
    "Dictarea este dezactivată, deci microfonul nu a fost deschis. Activați-o în Setări, Aspect, Dictare.",
  "dictation.nowhere": "Dictați de pe suprafața Terminal, în caseta de mesaj sau la promptul unui panou.",
  "dictation.noPrompt":
    "Acest panou nu este la un prompt pe care Tervin să îl vadă, iar un program citește cuvintele ca taste, deci nu s-a tastat nimic. Dictați în caseta de mesaj, citiți, apoi apăsați „Tastați”.",
  "dictation.password":
    "Acest panou citește ceva ce nu arată, cum ar fi o parolă. Microfonul este oprit și nu s-a tastat nimic.",
  "dictation.gone": "Nu este nimic acolo în care să dictați, deci nu s-a tastat nimic.",
  "dictation.paneGone":
    "Panoul în care ați dictat s-a încheiat. Microfonul este oprit, iar cuvintele nu au fost păstrate.",
  "dictation.limit": "Microfonul se închide după două minute. Apăsați din nou ca să continuați.",
  "dictation.microphone": "Microfonul s-a oprit singur, ca atunci când se scoate o cască.",
  "dictation.failed": "macOS a încetat să asculte: {reason}",
  "dictation.nothing": "Nu s-a auzit niciun cuvânt.",
  "dictation.unheard":
    "Această fereastră nu a putut auzi răspunsurile recunoașterii, deci microfonul nu a fost deschis.",
  "dictation.stillOn":
    "Tervin nu a putut închide microfonul: {reason}. Se închide singur la două minute după deschidere.",
  "dictation.mark.asking": "Se deschide microfonul",
  "dictation.mark.on": "Microfon pornit",
  "dictation.mark.closing": "Microfon oprit, ultimele cuvinte",
  "dictation.mark.composer": "pentru caseta de mesaj",
  "dictation.mark.pane": "pentru promptul acestui panou",
  "dictation.mark.stop": "Opriți",
  "dictation.mark.discard": "Renunțați",
  "dictation.mark.cancel": "Anulați",
  "dictation.button": "Dictați",
  "dictation.button.stop": "Opriți dictarea",
  "dictation.settings": "Dictare",
  "dictation.settings.hint":
    "macOS vă transformă vorbirea în text pe acest Mac. O limbă pe care o poate recunoaște doar trimițând sunetul la Apple este refuzată. Tervin nu păstrează niciun sunet și nu descarcă nimic.",
  "dictation.settings.programs":
    "macOS vă întreabă de două ori prima dată. După ce îi permite lui Tervin să folosească microfonul, și un program dintr-un panou, inclusiv un agent, îl poate folosi, iar macOS nu mai întreabă.",
  "dictation.settings.switch": "Oferiți dictarea",
  "dictation.settings.switch.hint":
    "O apăsare deschide microfonul, iar o a doua apăsare, Escape sau două minute îl închid. Cuvintele așteaptă în caseta de mesaj sau la prompt și nu sunt trimise.",
  "dictation.settings.language": "Limba de dictare",
  "dictation.settings.language.why":
    "Doar limbile pe care macOS le recunoaște pe acest Mac. Adăugați una în Configurări sistem, Tastatură, Dictare.",
  "dictation.settings.own": "Limba acestui Mac",
  "dictation.settings.absent": "{language} (nu este pe acest Mac)",
  "dictation.settings.elsewhere":
    "{n, plural, one {Încă o limbă este lăsată pe dinafară, pentru că macOS ar trimite sunetul la Apple.} few {Încă # limbi sunt lăsate pe dinafară, pentru că macOS ar trimite sunetul la Apple.} other {Încă # de limbi sunt lăsate pe dinafară, pentru că macOS ar trimite sunetul la Apple.}}",
  "pane.mouse.keep": "Țineți mausul departe de programele de aici",
  "pane.mouse.give": "Lăsați programele de aici să folosească mausul",
  "pane.mouse.kept": "Programele din acest panou nu mai primesc mausul: o tragere selectează text.",
  "pane.mouse.given": "Programele din acest panou primesc din nou mausul când îl cer.",
  "pane.mouse.none": "Nu există aici un terminal al cărui maus să poată fi schimbat.",
  "pane.duplicate.noCommand":
    "Nu s-a duplicat nimic. Tervin nu mai are o comandă care să ajungă la host-ul acestui panou, iar un shell de aici ar fi pe această mașină.",
  "pane.link.remoteFile":
    "Fișierul acela este pe host-ul panoului. Tervin nu a deschis nimic, pentru că aceeași cale pe această mașină este alt fișier.",
  "pane.attachScreen": "Lăsați un agent să citească sau să urmărească ecranul o dată",
  "pane.attachScreen.noTerminal": "Acest panou nu are un terminal activ de citit.",
  "pane.attachScreen.done":
    "În cinci minute, un agent poate lua acest ecran o dată cu tervin ctl read-screen sau poate urmări panoul o dată după un text cu wait-text, căruia i se spune doar da sau nu.",
  "pane.watchScreen.began":
    "Un agent urmărește un panou pe care l-ați atașat, după un text. Meniul lui are „Luați înapoi acest ecran”.",
  "pane.takeScreenBack": "Luați înapoi acest ecran",
  "pane.takeScreenBack.done": "Niciun agent nu mai poate citi sau urmări acel ecran acum.",
  "pane.takeScreenBack.late":
    "Nu era nimic de luat înapoi: un agent îl folosise deja sau trecuseră cinci minute.",
  "explorer.copyPath": "Copiați calea",
  "explorer.menu.label": "Acțiuni pentru {name}",
  "explorer.menu.open": "Deschideți",
  "explorer.menu.insert": "Inserați calea în terminal",
  "explorer.menu.agent": "Atașați la un prompt de agent",
  "explorer.menu.file": "Fișier nou",
  "explorer.menu.folder": "Folder nou",
  "explorer.menu.rename": "Redenumiți",
  "explorer.menu.trash": "Mutați în Coș",
  "explorer.new": "Nou",
  "explorer.new.why": "Creați un fișier sau un folder în {name}.",
  "explorer.change.name": "Nume",
  "explorer.change.cancel": "Anulați",
  "explorer.change.keep": "Păstrați-l",
  "explorer.change.file.title": "Fișier nou în",
  "explorer.change.file.go": "Creați fișierul",
  "explorer.change.folder.title": "Folder nou în",
  "explorer.change.folder.go": "Creați folderul",
  "explorer.change.rename.title": "Redenumiți",
  "explorer.change.rename.go": "Redenumiți",
  "explorer.change.trash.title": "Mutați în Coș:",
  "explorer.change.trash.go": "Mutați în Coș",
  "explorer.change.trash.folder": "și tot ce este în el.",
  "explorer.change.trash.unsaved":
    "{n, plural, one {Există o editare nesalvată aici, și dispare și ea. Nu este în niciun fișier, deci Tervin nu o poate aduce înapoi.} few {Există # editări nesalvate aici, și dispar și ele. Nu sunt în niciun fișier, deci Tervin nu le poate aduce înapoi.} other {Există # de editări nesalvate aici, și dispar și ele. Nu sunt în niciun fișier, deci Tervin nu le poate aduce înapoi.}}",
  "explorer.change.rename.unsaved":
    "{n, plural, one {Există o editare nesalvată aici. Trece la numele nou odată cu fișierul și tot nu este salvată.} few {Există # editări nesalvate aici. Trec la numele nou odată cu fișierele lor și tot nu sunt salvate.} other {Există # de editări nesalvate aici. Trec la numele nou odată cu fișierele lor și tot nu sunt salvate.}}",
  "explorer.change.busy": "Cerut, se așteaptă răspunsul.",
  "explorer.change.needsName": "Tastați mai întâi un nume nou.",
  "explorer.change.reads": "Numele conține un caracter ascuns:",
  "explorer.change.editLeft":
    "Tervin încă ține o editare nesalvată sub {path}, unde acum nu există niciun fișier. Creați un fișier cu acel nume și deschideți-l ca să recuperați editarea.",
  "explorer.change.editThere":
    "Nu s-a redenumit nimic. Tervin încă ține o editare nesalvată sub acel nume, iar aceasta ar înlocui-o.",
  "explorer.menu.insert.nopane": "Niciun panou nu este deschis, deci nu există unde să se scrie calea.",
  "explorer.copyPath.why": "Copiați calea către {name}.",
  "explorer.copyPath.done": "S-a copiat {path}.",
  "explorer.copyPath.refused":
    "Clipboardul a refuzat scrierea, deci nu s-a copiat nimic. Calea este în indiciul acestui rând.",
  "explorer.footer.click":
    "Un clic deschide fișierul într-un panou: markdown redat, o imagine sau un PDF afișat, orice altceva ca text propriu, editabil unde Tervin îl poate scrie.",
  "explorer.footer.menu":
    "Clic dreapta pe un rând sau apăsați Shift-F10 ca să deschideți, copiați, inserați, arătați în Finder, creați, redenumiți sau mutați în Coș. Inserarea tastează calea la prompt fără Return.",
  "viewer.document": "Document",
  "viewer.file": "Fișier",
  "viewer.picture": "Imagine",
  "viewer.bytes": " · {n} octeți",
  "viewer.back": "Înapoi",
  "viewer.split": "Deschideți într-o divizare",
  "viewer.split.why":
    "Arătați acest fișier într-un panou lângă cel cu focus. O editare nesalvată merge cu el.",
  "viewer.save.otherView": "este deschis de două ori aici, iar serverul de limbaj lucrează cu celălalt",
  "threadPane.name": "Conversație",
  "threadPane.reading": "Se citește acest Thread…",
  "threadPane.missing":
    "Acest Thread nu este aici. A fost uitat, a ieșit din istoric din cauza vechimii sau a fost înregistrat de altă copie a Tervin. Panoul este păstrat: închideți-l când ați terminat cu el.",
  "threadPane.unread": "Acest Thread nu a putut fi citit: {reason}",
  "threadPane.again": "Citiți din nou",
  "threadPane.deaf":
    "Acest Thread nu primește acum mesaje: agentul lui nu rulează. Ce tastați este păstrat aici și nu se trimite nimic.",
  "threadPane.astray":
    "Aceasta se adresează lui „{title}”, iar acest panou trimite doar la propriul Thread. Trimiteți-o din caseta de sub terminale sau scoateți @numele.",
  "threadPane.notTerminal":
    "Acest panou arată conversația unui agent, nu un terminal. Puneți mai întâi focusul pe un terminal.",
  "threadPane.noFind":
    "Căutarea funcționează într-un terminal sau într-un fișier, iar acest panou arată o conversație.",
  "pagePane.name": "Pagină web",
  "pagePane.bar": "Această pagină",
  "pagePane.back": "Înapoi",
  "pagePane.forward": "Înainte",
  "pagePane.reload": "Reîncărcați",
  "pagePane.stop": "Opriți încărcarea",
  "pagePane.opening": "Se deschide…",
  "pagePane.local": "Pagină web pe acest Mac",
  "pagePane.internet": "Pagină de internet",
  "pagePane.keys": "Tastele merg la pagină. ⌘L le aduce înapoi",
  "pagePane.hidden":
    "Pagina este ascunsă cât ceva este peste ea sau o parte din acest panou nu se vede. Apăsați Return aici ca să tastați în ea după ce revine.",
  "pagePane.gone": "Pagina s-a închis. Nu s-a păstrat nimic din ea.",
  "pagePane.again": "Deschideți-o din nou",
  "pagePane.notKept":
    "Tervin nu notează unde ați fost pe internet, deci adresa acestei pagini nu mai este aici. Introduceți-o ca să deschideți pagina din nou.",
  "pagePane.address": "Adresă",
  "pagePane.open": "Deschideți",
  "pagePane.notTerminal":
    "Acest panou arată o pagină web, nu un terminal. Puneți mai întâi focusul pe un terminal.",
  "pagePane.noFind":
    "Căutarea funcționează într-un terminal sau într-un fișier, iar acest panou arată o pagină web.",
  "previews.split": "Deschideți într-o divizare",
  "previews.split.why":
    "Deschideți din nou această adresă într-un panou lângă cel cu focus. Această fereastră rămâne.",
  "filePane.unsaved": "Nesalvat",
  "filePane.kept":
    "Textul nesalvat al lui {path} este păstrat în această fereastră până se închide Tervin. Deschideți din nou fișierul ca să îl salvați.",
  "filePane.notTerminal":
    "Acest panou arată un fișier, nu un terminal. Puneți mai întâi focusul pe un terminal.",
  "filePane.noFind": "Acest fișier nu este deschis într-un editor, deci nu este nimic de căutat aici.",
  "viewer.closeAll": "{n, plural, one {Închideți} few {Închideți toate #} other {Închideți toate cele #}}",
  "viewer.tabs.label": "Fișiere deschise în acest panou",
  "viewer.tabs.close": "Închideți {name}",
  "viewer.changed.reloaded": "Acest fișier s-a schimbat pe disc, iar panoul l-a reîncărcat.",
  "viewer.changed.goneClean": "Acest fișier nu mai este pe disc. Acesta este conținutul pe care îl avea.",
  "viewer.changed.gone": "Acest fișier nu mai este pe disc. Editarea dumneavoastră este încă aici.",
  "viewer.changed.conflict": "Acest fișier s-a schimbat pe disc în timp ce îl editați.",
  "viewer.changed.counts":
    "{added, plural, one {# linie} few {# linii} other {# de linii}} adăugate și {removed, plural, one {# eliminată} few {# eliminate} other {# eliminate}} pe disc.",
  "viewer.changed.reading": "Se citește versiunea de pe disc…",
  "viewer.changed.others":
    "{n, plural, one {# alt fișier deschis s-a schimbat pe disc} few {# alte fișiere deschise s-au schimbat pe disc} other {# de alte fișiere deschise s-au schimbat pe disc}}: {names}.",
  "viewer.changed.notWatched":
    "Tervin nu urmărește acest fișier, deci nu vă poate spune dacă se schimbă: {reason} O salvare compară totuși întregul fișier și refuză în continuare să scrie peste editarea altcuiva.",
  "viewer.keepMine": "Păstrați-o pe a mea",
  "viewer.keepMine.why":
    "Păstrează editarea dumneavoastră și face din versiunea de pe disc cea pe care o salvare ar înlocui-o. Nu se scrie nimic până nu apăsați „Salvați”.",
  "viewer.takeTheirs": "Luați-o pe a lor",
  "viewer.takeTheirs.why":
    "Înlocuiește editarea dumneavoastră cu versiunea de pe disc; vi se va cere confirmarea",
  "viewer.takeTheirs.ask":
    "Luați versiunea de pe disc? Editarea dumneavoastră dispare, iar Tervin nu o poate aduce înapoi.",
  "viewer.takeTheirs.confirm": "Luați-o pe a lor",
  "viewer.takeTheirs.cancel": "Păstrați-o pe a mea",
  "viewer.compare": "Comparați",
  "viewer.compare.close": "Înapoi la fișier",
  "viewer.compare.why":
    "Arată alături editarea dumneavoastră și versiunea de pe disc. Niciuna nu este scrisă.",
  "viewer.compare.mine": "Editarea dumneavoastră",
  "viewer.compare.theirs": "Pe disc",
  "viewer.reading": "Se citește…",
  "viewer.mode.label": "Cum este arătat acest fișier",
  "viewer.mode.edit": "Editare",
  "viewer.mode.edit.why": "Caracterele din fișier, într-o casetă în care puteți tasta",
  "viewer.mode.preview": "Previzualizare",
  "viewer.mode.preview.why":
    "Documentul pe care îl formează acele caractere, inclusiv editarea dumneavoastră nesalvată",
  "viewer.discard.ask": "Renunțați la această editare? Tervin nu o poate aduce înapoi.",
  "viewer.discard.confirm": "Renunțați",
  "viewer.discard.cancel": "Păstrați-o",
  "viewer.discard": "Renunțați la editare",
  "viewer.discard.why": "Aruncă această editare; vi se va cere confirmarea",
  "viewer.state.edited": "Această editare nu este încă în fișier.",
  "viewer.state.saved": "Fișierul corespunde cu ce este pe ecran.",
  "viewer.save": "Salvați",
  "viewer.saving": "Se salvează…",
  "viewer.save.why": "Scrieți acest conținut înapoi în {path}, înlocuind ce este acolo",
  "viewer.save.nothing": "Încă nu s-a modificat nimic",
  "viewer.save.unformatted": "Nu a fost formatat: {why}",
  "viewer.autosave.done": "Salvat de la sine.",
  "viewer.autosave.held":
    "Nu se salvează de la sine, pentru că fișierul nu este cel de la care a pornit această editare sau ultima salvare a fost refuzată. Apăsați „Salvați” ca să încercați.",
  "viewer.picture.damaged":
    "Imaginea este deteriorată sau este de un tip pe care această fereastră nu îl poate desena.",
  "viewer.pdf.page": "Pagina {page} din {pages}",
  "viewer.pdf.previous": "Pagina anterioară",
  "viewer.pdf.next": "Pagina următoare",
  "viewer.code.prompt": "Puneți la prompt",
  "viewer.code.prompt.why":
    "Tastează asta la promptul panoului cu focus și închide acest panou. Nu se trimite niciun Return odată cu ea; se aplică legăturile de taste ale shell-ului.",
  "viewer.code.noPane": "Nu există niciun panou în care să se tasteze asta.",
  "viewer.code.password":
    "Panoul cu focus citește o intrare pe care nu o afișează, cum ar fi o parolă, deci nu s-a tastat nimic acolo.",
  "viewer.code.noPrompt":
    "Tervin nu vede niciun prompt în panoul cu focus: un program ar putea citi acolo sau shell-ul lui nu spune unde îi este promptul. Nu s-a tastat nimic.",
  "viewer.code.lines":
    "Acest bloc are mai mult de o linie, iar un shell rulează fiecare linie încheiată de un salt de linie, deci nu s-a tastat nimic. Selectați linia dorită și copiați-o.",
  "viewer.diagram.alt": "O diagramă desenată din textul Mermaid din acest fișier, pe care îl arată „Editare”",
  "viewer.diagram.broken": "Nedesenată, deci i se arată textul. {why}",
  "viewer.editable.label": "{name}, editabil",
  "viewer.refused.copyPath": "Copiați calea",
  "viewer.refused.copyPath.why": "Copiază {path} ca să îl puteți deschide în altă parte",
  "viewer.find": "Căutare",
  "viewer.vim.missing":
    "Tastele Vim sunt activate în Setări și nu s-au încărcat, deci acest editor nu le are.",
  "viewer.find.why": "Căutați și înlocuiți în acest fișier",
  "viewer.language.none": "Text simplu",
  "viewer.language.none.why":
    "Tervin nu are o gramatică pentru acest tip de fișier, deci nu este colorat. Fișierul este neschimbat în orice caz.",
  "viewer.language.why":
    "Parsat ca {name}, ales după numele fișierului. Culoarea este acea parsare și nimic altceva nu a fost verificat.",
  "viewer.footer.editor":
    "O editare nesalvată se păstrează cât vă uitați la alte fișiere și cât acest panou este închis și revine odată cu fișierul. Culoarea este o parsare: numele fișierului alege o gramatică dintr-un tabel fix, un nume care nu este în niciuna dintre intrări nu este colorat, iar Tervin nu verifică dacă fișierul compilează. Ce spune un server de limbaj pe care l-ați activat este în bara de mai sus.",
  "viewer.footer.editor.press": "Nu se scrie nimic până nu apăsați „Salvați”.",
  "viewer.footer.editor.autosave":
    "O editare se scrie la o secundă după ce vă opriți din tastat, cât acest fișier este pe ecran. Nu se scrie unde fișierul s-a schimbat pe disc.",
  "viewer.footer.picture":
    "Citit când a fost deschis. O modificare a fișierului apare când îl deschideți din nou.",
  "viewer.footer.svg":
    "Imaginea pe care o desenează acest text. Niciun script din ea nu rulează și nimic din ce numește nu este preluat.",
  "viewer.footer.pdf":
    "Fiecare pagină este desenată ca imagine. Linkurile, notele și câmpurile de formular nu sunt desenate, nimic din fișier nu rulează, iar textul nu poate fi selectat aici.",
  "viewer.footer.rendered.edit": "editarea dumneavoastră nesalvată",
  "viewer.footer.rendered.file": "textul propriu al fișierului",
  "viewer.footer.rendered":
    "Redat din {from}. HTML este arătat așa cum e scris, nu desenat, imaginile sunt numite, nu preluate, iar un link se deschide prin Tervin (în browser, în editor sau aici) și niciodată în această fereastră.",
  "viewer.footer.plain":
    "Nimic nu este colorat după limbaj: limbajul unui fișier ar fi o presupunere după numele lui, iar Tervin nu colorează o presupunere.",
  "viewer.footer.noEditor":
    " Nu există un editor aici: scrierea în acest fișier nu a fost posibilă, iar motivul este mai sus.",
  "viewer.noNewline": "Fără salt de linie la sfârșitul fișierului.",
  "lsp.label": "Server de limbaj",
  "lsp.off":
    "Erorile, informațiile la trecerea cursorului și „mergeți la definiție” de la {server} sunt dezactivate pentru acest proiect.",
  "lsp.absent": "Fără erori, informații sau definiții aici: {why}",
  "lsp.idle": "{server} este activat pentru acest proiect și nu rulează.",
  "lsp.starting": "{server} pornește.",
  "lsp.stopped": "{server} s-a oprit, deci nimic nu verifică acest fișier: {why}",
  "lsp.waiting": "{server} rulează și încă nu a răspuns despre acest text.",
  "lsp.busy": "Încă lucrează: {what}.",
  "lsp.nothing": "{server} nu a raportat nimic despre acest text.",
  "lsp.nothingYet": "{server} nu a raportat nimic despre acest text până acum.",
  "lsp.counts":
    "{server}: {errors, plural, one {# eroare} few {# erori} other {# de erori}}, {warnings, plural, one {# avertisment} few {# avertismente} other {# de avertismente}}, {notes, plural, one {# notă} few {# note} other {# de note}} în acest text.",
  "lsp.unnumbered": "Nu spune despre ce editare sunt rapoartele lui, deci pot fi despre una anterioară.",
  "lsp.notRead": "Serverul de limbaj nu a citit încă acest text. Încercați din nou într-o clipă.",
  "lsp.moved": "Textul s-a schimbat în timp ce serverul de limbaj răspundea.",
  "lsp.said": "{server} spune: {words}",
  "lsp.refused": "{server} a cerut lui Tervin să {what}. Tervin a refuzat.",
  "lsp.severity.error": "Eroare",
  "lsp.severity.warning": "Avertisment",
  "lsp.severity.information": "Notă",
  "lsp.severity.hint": "Sugestie",
  "lsp.list.show": "Arătați lista",
  "lsp.list.hide": "Ascundeți lista",
  "lsp.list.more":
    "{n, plural, one {Încă # nu este listată.} few {Încă # nu sunt listate.} other {Încă # nu sunt listate.}}",
  "lsp.describe": "Descrieți",
  "lsp.describe.why": "Ce spune serverul de limbaj despre numele de la cursor",
  "lsp.describe.none": "Serverul de limbaj nu are nimic de spus despre acest loc.",
  "lsp.define": "Mergeți la definiție",
  "lsp.define.why": "Deschide unde este definit numele de la cursor ({key} în editor)",
  "lsp.define.none": "Serverul de limbaj nu a găsit nicio definiție pentru acest loc.",
  "lsp.define.closed": "Nu s-a deschis: {why}",
  "lsp.format.none": "Tervin nu are un server de limbaj pentru acest tip de fișier.",
  "lsp.format.notRunning": "{server} nu rulează pentru acest proiect.",
  "lsp.format.cannot": "{server} spune că nu formatează.",
  "lsp.format.notYet": "Tervin nu a căutat încă serverul de limbaj al acestui fișier.",
  "lsp.format.outside": "{server} a cerut să modifice linii pe care acest fișier nu le are.",
  "lsp.format.large": "Formatat, ar fi mai mare decât salvează acest panou.",
  "lsp.format.slow": "{server} nu a răspuns la timp.",
  "lsp.look": "Verificați din nou",
  "lsp.turnOn": "Activați…",
  "lsp.turnOff": "Dezactivați",
  "lsp.turnOff.why": "Îl oprește și uită acordul dumneavoastră pentru acest proiect",
  "lsp.again": "Porniți din nou",
  "lsp.consent.what":
    "Porniți {server} pentru acest proiect? Tervin îl pornește acum și de fiecare dată când deschideți aici un fișier pe care îl citește, până îl dezactivați.",
  "lsp.consent.program": "Program",
  "lsp.consent.real": "Care este",
  "lsp.consent.args": "Argumente",
  "lsp.consent.noArgs": "niciunul",
  "lsp.consent.folder": "Folder",
  "lsp.consent.can":
    "Rulează cu drepturile dumneavoastră: poate rula codul acestui proiect și folosi rețeaua, iar Tervin nu urmărește și nu oprește asta. Primește textul fișierelor pe care le deschideți aici, inclusiv editările nesalvate.",
  "lsp.consent.yes": "Porniți-l pentru acest proiect",
  "lsp.consent.no": "Nu acum",
  "viewer.link.external": "Deschide {url} în browserul dumneavoastră sau în aplicația aleasă pentru el",
  "viewer.link.here": "Deschide {path} aici",
  "viewer.link.anchor": "Trece la acel loc din acest document",
  "viewer.link.noOpener": "{url} nu a putut fi deschis: această versiune nu are un deschizător.",
  "review.count":
    "{n, plural, one {# set de modificări} few {# seturi de modificări} other {# de seturi de modificări}}",
  "review.files": "{n, plural, one {# fișier} few {# fișiere} other {# de fișiere}}",
  "review.filesChanged":
    "{n, plural, one {# fișier modificat} few {# fișiere modificate} other {# de fișiere modificate}}",
  "review.position": "Fișierul {i} din {n}",
  "review.more":
    "{n, plural, one {Arătați încă # fișier} few {Arătați încă # fișiere} other {Arătați încă # de fișiere}}",
  "review.scopeWord.uncommitted": "Fără commit",
  "review.refresh": "Reîmprospătați",
  "review.refresh.busy": "Se reîmprospătează",
  "review.checkout.project": "Directorul dumneavoastră de proiect",
  "review.notice.noChangeInScope": "{path} nu are nicio modificare fără commit. Review arată ce are.",
  "review.notice.worktreeGone":
    "Copia proprie a repository-ului a acelui agent nu mai este deschisă. Review arată directorul proiectului.",
  "review.changedBy": "modificat de {who}",
  "review.changedBy.none": "niciun agent nu a raportat că l-a modificat",
  "review.empty.worktree":
    "Nicio modificare fără commit în {branch}. Lucrul din commit-urile acelui agent pe branch nu este arătat aici.",
  "review.empty.committed":
    "Nicio modificare fără commit în {branch}. Ce are branch-ul în commit-uri este mai sus.",
  "review.empty.project":
    "Nicio copie a repository-ului listată aici nu are nimic. Copia unui Task nu este în această listă: se arată după ce Task-ul este în review și este ales mai sus. Tervin nu face niciodată commit în numele dumneavoastră.",
  "review.acceptFile": "Acceptați fișierul",
  "review.rejectFile": "Refuzați fișierul",
  "review.acceptHunk": "Acceptați hunk-ul",
  "review.rejectHunk": "Refuzați hunk-ul",
  "review.reject.hunk.confirm":
    "Renunțați la acest hunk din {path}? Nu este în niciun commit și nici în index, deci Tervin nu îl poate aduce înapoi.",
  "review.acceptAll":
    "{n, plural, one {Acceptați # fișier} few {Acceptați toate # fișierele} other {Acceptați toate cele # de fișiere}}",
  "review.rejectAll": "Refuzați tot",
  "review.reject.file.confirm":
    "Renunțați la modificările neacceptate din {path}? Nu sunt în niciun commit și nici în index, deci Tervin nu le poate aduce înapoi.",
  "review.reject.all.confirm":
    "Renunțați la modificările neacceptate din {n, plural, one {# fișier} few {# fișiere} other {# de fișiere}}? Nu sunt în niciun commit și nici în index, deci Tervin nu le poate aduce înapoi.",
  "review.reject.do": "Renunțați",
  "review.reject.cancel": "Anulați",
  "review.applying": "Se aplică",
  "review.applied": "{done} din {n, plural, one {# fișier} few {# fișiere} other {# de fișiere}} aplicate.",
  "review.failed": "{path} nu a fost aplicat: {reason}",
  "review.changedSince":
    "s-a schimbat după ce l-a citit Review. Uitați-vă din nou la el înainte să îl acceptați sau să îl refuzați.",
  "review.nothingToAccept":
    "Nu este nimic de acceptat aici: fiecare modificare este pusă în index sau este într-un fișier pe care Tervin nu îl poate pune în index.",
  "review.accepted": "Fiecare modificare a acestui fișier este pusă în index.",
  "review.cannot.untracked":
    "git nu urmărește încă acest fișier, deci Tervin nu îl poate pune în index sau renunța la el. Folosiți git add, sau ștergeți-l, într-un shell.",
  "review.cannot.outside":
    "Tervin nu a creat această copie a repository-ului, deci nu pune în index și nu renunță la nimic din ea. Folosiți git într-un shell.",
  "review.cannot.binary":
    "Tervin nu poate pune în index sau renunța la un fișier binar. Folosiți git într-un shell.",
  "review.cannot.unmerged": "Acest fișier are un conflict de merge. Rezolvați-l la Conflicte, mai sus.",
  "review.binary": "{path} este un fișier binar. Tervin arată că s-a schimbat, nu cum.",
  "review.tests": "Teste: {passed} trecute, {failed} eșuate",
  "review.tests.skipped": ", {n} omise",
  "review.tests.from": "ultima rulare înregistrată de acest agent: {command}",
  "review.tests.show": "Arătați testul eșuat",
  "review.attribution.noMerge": "Tervin nu face merge între acestea.",
  "review.attribution.fileLevel":
    "Atribuirea este la nivel de fișier: evenimentele numesc fișierul care s-a schimbat, nu liniile.",
  "review.attribution.fileLevel.overlap":
    "Atribuirea este la nivel de fișier: evenimentele numesc fișierul care s-a schimbat, nu liniile, deci acesta este același fișier și nu neapărat aceeași zonă.",
  "connections.forwards.idle":
    "„Porniți” deschide o singură conexiune ssh care poartă fiecare redirecționare declarată mai sus.",
  "connections.shortcut.palette": "Conexiuni în paleta de comenzi",
  "palette.id.fixed": "Fix: este numele fișierului și ce stochează spațiul de lucru.",
  "palette.id.new": "Numele de fișier pe care îl scrie un export și ce stochează spațiul de lucru.",
  "settings.acp.addedRunner":
    "S-a adăugat {name}. {runner} a fost găsit; adăugarea acestui profil nu a rulat {package}.",
  "settings.acp.replaces":
    "Aveți deja un profil căruia îi aparține acest nume, {name}. „Adăugați” îl înlocuiește, cu comanda, mediul și setările lui.",
  "settings.acp.thePackage": "pachetul pe care îl numește",
  "settings.acp.unconfirmed": "Tervin nu a putut confirma că această comandă rulează.",
  "settings.binding.noChord":
    "Înregistrați mai întâi o combinație sau o secvență: legătura nu are pe ce să se declanșeze.",
  "settings.binding.pressChord": "Apăsați combinația. Escape anulează.",
  "settings.binding.pressFirst": "Apăsați prima combinație a secvenței. Escape anulează.",
  "settings.composer.emacs": "Emacs / readline",
  "settings.composer.emacs.note":
    "Tastele nerecunoscute ajung în continuare la platformă, deci tastele moarte și introducerea IME funcționează.",
  "settings.composer.emacs.why": "C-a, C-e, C-k, C-u, C-w, C-y, M-b, M-f: ce face shell-ul dumneavoastră.",
  "settings.composer.native": "Nativ",
  "settings.composer.native.note":
    "Nu sunt revendicate legături. Alegeți un mod dacă mâinile vă sunt obișnuite cu unul.",
  "settings.composer.native.why": "Exact ce face orice alt câmp de text de pe acest sistem.",
  "settings.composer.vim": "Vim",
  "settings.composer.vim.note":
    "Escape iese din modul de inserare. Caseta de mesaj arată NORMAL sau INSERARE, pentru că o stare modală invizibilă este mai rea decât lipsa editării modale.",
  "settings.composer.vim.why": "Modurile normal și de inserare, cu mișcările și operatorii care contează.",
  "settings.discovered.found": "Găsit",
  "settings.discovered.runnerFound": "{runner} găsit",
  "settings.discovered.runnerFound.why":
    "Tervin a găsit {runner}, care aduce și rulează {name}. Nu a verificat că poate.",
  "settings.discovered.runnerAbsent.why":
    "Tervin nu a găsit {runner}, care aduce și rulează {name}. Nota de mai jos spune ce s-a căutat.",
  "settings.tools.runner": "{runner}, pentru {name}",
  "settings.discovered.foundNotReady": "Găsit, nepregătit",
  "settings.discovered.notFound": "Negăsit",
  "settings.discovered.unproven": "Nu a putut fi verificat",
  "settings.discovered.checked": "Verificat la {time}",
  "settings.label.announcing": "Anunțarea output-ului din terminal",
  "settings.label.notAnnouncing": "Output-ul terminalului nu este anunțat",
  "settings.notice.fallbackCleared":
    "Înregistrarea de fallback a fost ștearsă. Panourile deschise de acum încearcă din nou WebGL; cele deja deschise păstrează renderer-ul atașat.",
  "settings.notice.pasteHistoryEmptied": "Istoricul de lipire a fost golit. Nu se va mai păstra nimic.",
  "settings.notice.rendererAutomatic":
    "Alegerea renderer-ului a revenit la automat și orice înregistrare a unei coborâri anterioare a fost ștearsă.",
  "session.unread":
    "Tervin nu a putut citi ultima sesiune. Este păstrată așa cum este, iar filele acestei ferestre nu sunt salvate peste ea. Ca să renunțați la ea și să salvați din nou, dezactivați „Redeschideți ultima sesiune” în Setări, ceea ce șterge sesiunea salvată a fiecărei ferestre, apoi activați-o.",
  "settings.notice.sessionDeleted": "Dispunerea salvată și output-ul din terminal au fost șterse.",
  "settings.notice.sessionNotDeleted":
    "Dispunerea salvată și output-ul din terminal nu au fost toate șterse, deci unele pot fi încă pe acest Mac. Tervin încearcă din nou de câte ori ar fi salvat. Motivul: {reason}",
  "settings.notice.reopenNotStored":
    "„Redeschideți ultima sesiune” nu a putut fi salvată, deci următoarea lansare s-ar putea ghida după setarea anterioară. Dacă aceea era dezactivată, lansarea șterge dispunerea salvată și output-ul din terminal. Comutați-o din nou ca să reîncercați. Motivul: {reason}",
  "settings.profile.loginShell": "shell-ul dumneavoastră de login",
  "settings.profile.needsName": "Un profil de terminal are nevoie de un nume. Este ce arată selectorul.",
  "settings.profile.unreadable":
    "Tervin nu a putut citi profilurile de terminal. Motivul este în șina de notificări; nimic de aici nu a fost schimbat.",
  "settings.renderer.auto": "Automat",
  "settings.renderer.auto.why": "WebGL, coborând singur dacă o rulare nu îl supraviețuiește.",
  "settings.renderer.dom.why":
    "Renderer-ul încorporat al xterm. Cel mai lent dintre cele două și cel fără GPU pe traseu.",
  "settings.renderer.none": "Niciun panou nu a atașat încă un renderer, deci nu este nimic de raportat.",
  "settings.renderer.webgl.why": "Cel mai rapid și cel care poate doborî fereastra cu el.",
  "settings.newTab.terminal": "Terminal",
  "settings.newTab.worktree": "Git worktree",
  "settings.newTab.gone": "o dispunere care nu mai există",
  "settings.newTab.why":
    "Ce deschide „Filă nouă”. „Terminal nou” și butonul + deschid mereu un terminal. O dispunere din această listă este una salvată de dumneavoastră; comenzile ei sunt tastate sau vi se arată mai întâi, ca atunci când o deschideți singur.",
  "settings.folder.default": "Implicit",
  "settings.folder.focused": "Unde lucrați",
  "settings.folder.project": "Proiectul deschis",
  "settings.folder.home": "Folderul dumneavoastră personal",
  "settings.folder.choose": "Alegeți un folder…",
  "settings.folder.why":
    "Implicit este folderul profilului de terminal implicit. Fără unul, o filă și un panou pornesc unde lucrați, iar o fereastră în proiectul deschis. Dacă un folder ales aici nu mai există, terminalul pornește în proiectul deschis.",
  "settings.label.newTabOpens": "„Filă nouă” deschide",
  "settings.label.newWindowFolder": "„Fereastră nouă” pornește în",
  "settings.label.newTabFolder": "„Filă nouă” pornește în",
  "settings.label.newPaneFolder": "Panoul nou pornește în",
  "settings.newTerminal.tab": "Butonul + și „Terminal nou” deschid o filă nouă cu un shell în ea.",
  "settings.newTerminal.pane": "Butonul + și „Terminal nou” divizează panoul cu focus.",
  "settings.newTerminal.window": "Butonul + și „Terminal nou” deschid altă fereastră cu un shell în ea.",
  "settings.title.useAsDefault": "Folosiți ca implicit",
  "triggers.consent.given": ".tervin/ al acestui proiect este aprobat.",
  "triggers.consent.none": ".tervin/ al acestui proiect nu a fost aprobat.",
  "triggers.consent.otherFiles":
    ".tervin/ al acestui proiect este aprobat, iar aceste triggere au fost citite din alte fișiere decât cele aprobate.",
  "triggers.consent.stale":
    ".tervin/ al acestui proiect a fost aprobat și s-a schimbat de atunci, deci răspunsul nu îl mai acoperă.",
  "triggers.notOffered.highlight":
    "Marcarea liniei potrivite în panou nu se execută nicăieri în această versiune. Urma pe care o lasă o potrivire este firul subțire de deasupra notei de pe Block, adică acțiunea de mai sus.",
  "connections.field.arrangementName": "Numele aranjamentului",
  "connections.field.connectionName": "Numele conexiunii",
  "connections.field.workingDirectory": "Director de lucru",
  "connections.label.launchConfigurations": "Configurații de lansare",
  "connections.label.savedConnections": "Conexiuni salvate",
  "connections.label.shells": "Shell-uri",
  "connections.label.sshHosts": "Host-uri SSH",
  "connections.label.tmux": "tmux",
  "connections.label.wsl": "WSL",
  "connections.placeholder.commandToTypeHere": "Comandă de tastat aici (opțional)",
  "connections.placeholder.name": "Nume",
  "connections.title.attachAsTabs":
    "Atașați în modul de control: o filă pentru fiecare fereastră tmux, o divizare pentru fiecare panou. Nota de mai sus spune ce acoperă.",
  "connections.title.check": "Verificați dacă acest host răspunde pe portul SSH",
  "connections.title.connectTime":
    "Timpul de deschidere a unei conexiuni TCP către portul SSH, nu timpul dus-întors SSH, pe care SSH nu îl raportează",
  "connections.title.detach":
    "Detașați conexiunea în modul de control a acestei ferestre. Sesiunea și tot ce este în ea rulează în continuare sub tmux.",
  "connections.title.forgetArrangement": "Uitați acest aranjament. Nimic deschis nu este afectat.",
  "connections.title.forgetConnection": "Uitați această conexiune salvată. Host-ul însuși nu este atins.",
  "connections.title.launchArrangement": "Deschideți acest aranjament lângă ce este deja deschis",
  "connections.title.name": "Dați acestei conexiuni un nume al dumneavoastră, păstrat de Tervin",
  "connections.title.noAnswer":
    "Niciun răspuns. Blocat de firewall, adormit sau dispărut: de aici nu se poate distinge",
  "connections.title.refused": "Host-ul a răspuns, dar nimic nu ascultă pe acel port",
  "connections.title.rename": "Schimbați numele acestei conexiuni",
  "connections.title.unresolved": "Numele host-ului nu s-a rezolvat",
  "host.lost": "Neconectat la {host}. Tervin nu poate vedea acel shell acum.",
  "host.lost.heard": "Neconectat la {host}. Ultimul semn la {at}. Tervin nu poate vedea acel shell acum.",
  "host.lost.task": "„Reconectați” este pe cardul Task-ului, în Board.",
  "host.here.files": "Acestea sunt fișiere de pe acest Mac. Acest panou este pe {host}.",
  "host.here.git": "Acesta este Git de pe acest Mac. Panoul cu focus este pe {host}.",
  "host.here.review":
    "Review citește checkout-ul acestui Mac. Preluați un branch de pe {host} ca să îl verificați aici.",
  "hostRead.open.files": "Citiți fișierele de pe {host}",
  "hostRead.open.git": "Citiți Git pe {host}",
  "hostRead.open.review": "Arătați ce s-a schimbat pe {host}",
  "hostRead.sheet": "Citire pe {host}",
  "hostRead.sheet.asking": "Se citește configurația ssh…",
  "hostRead.folder": "Folderul de acolo",
  "hostRead.start": "Fiecare script începe cu",
  "hostRead.agree":
    "Încă nu s-a trimis nimic. Apăsând „De acord” lăsați fiecare apăsare de aici să trimită unul dintre acestea la {host}, până se închide Tervin.",
  "hostRead.press": "De acord, citiți",
  "hostRead.back": "Arătați acest Mac",
  "hostRead.files": "Fișiere",
  "hostRead.changes": "Modificări",
  "hostRead.search": "Căutare",
  "hostRead.says": "Ce a răspuns {host} la {at}. Nimic de acolo nu este urmărit.",
  "hostRead.asking": "Se întreabă {host}…",
  "hostRead.busy": "Tervin încă citește de pe {host}. Apăsați din nou după ce primește răspunsul.",
  "hostRead.again": "Citiți din nou",
  "hostRead.readFolder": "Citiți folderul",
  "hostRead.readStatus": "Citiți starea Git",
  "hostRead.emptyFolder": "Acest folder este gol.",
  "hostRead.clean": "Git de acolo nu raportează niciun fișier modificat.",
  "hostRead.unopened": "nu este un fișier pe care Tervin să îl citească",
  "hostRead.link": "link",
  "hostRead.words": "Căutați pe {host}",
  "hostRead.inText": "În text",
  "hostRead.inNames": "În nume",
  "hostRead.none": "Nu s-a găsit nimic pe {host}, în folderul în care a fost deschis acest shell.",
  "hostRead.untrackedFolder": "Git de acolo nu urmărește acest folder. Deschideți-l la Fișiere.",
  "hostRead.outside":
    "Acest fișier este în afara {folder}, unde a fost deschis acest shell, iar Git de acolo nu îl urmărește. Folosiți shell-ul ca să îl citiți.",
  "hostRead.close": "Închideți",
  "hostRead.emptyFile": "Acest fișier este gol.",
  "hostRead.noDiff": "Git de acolo nu raportează nicio modificare în textul acestui fișier.",
  "hostRead.binary": "{path} nu este text, deci nu sunt linii de desenat.",
  "hostRead.unmerged": "{path} este într-un conflict de merge. Rezolvați-l în shell-ul de acolo.",
  "host.link.localhost":
    "În acest panou, localhost este {host}, nu acest Mac, deci nu s-a deschis nimic. Redirecționați portul din Conexiuni.",
  "host.reconnect": "Reconectați",
  "host.reconnecting": "Se conectează…",
  "keptShell.label": "Shell-uri care rămân pe un host",
  "keptShell.hint":
    "Păstrate de tmux-ul propriu al host-ului, deci supraviețuiesc conexiunii și lui Tervin. Nu se ajunge la nimic până nu apăsați „Reconectați” sau „Încheiați”. Acel tmux păstrează un timp în jurnalul său de mesaje ce tastați, inclusiv o parolă.",
  "connections.mosh": "Deschideți cu mosh",
  "tailscale.label": "Tailscale",
  "tailscale.hint":
    "Citit cu tailscale-ul dumneavoastră când apăsați, nu înainte. O mașină se deschide prin ssh, ca orice host.",
  "tailscale.ask": "Listați mașinile",
  "tailscale.asking": "Se întreabă tailscale…",
  "tailscale.online": "Tailscale spune: online",
  "tailscale.offline": "Tailscale spune: offline",
  "tailscale.unsaid": "Tailscale nu a spus dacă este online",
  "tailscale.byAddress": "Deschideți după adresă",
  "tailscale.byAddress.why": "ssh la {ip}, pentru când acest Mac nu folosește DNS-ul Tailscale",
  "tailscale.none": "Tailscale nu cunoaște nicio altă mașină în tailnet-ul dumneavoastră.",
  "tailscale.unreadable": "Nelistate, pentru că numele și adresa lor nu au putut fi citite: {n}",
  "hostCopy.open": "Copiați fișiere",
  "hostCopy.open.why": "Arată mai întâi comanda. Return îl apăsați dumneavoastră pe ea.",
  "hostCopy.sheet": "Copiați fișiere: {host}",
  "hostCopy.from": "Fișier de pe {host}",
  "hostCopy.folder": "Folder de pe {host}",
  "hostCopy.to": "Către {host}",
  "hostCopy.remote.from":
    "Fișier pe {host}, câte unul. Fără / la început pornește din folderul dumneavoastră personal de acolo.",
  "hostCopy.remote.folder":
    "Folder pe {host}. Fără / la început pornește din folderul dumneavoastră personal de acolo.",
  "hostCopy.leaveOut": "Lăsați pe dinafară linkurile și alte lucruri care nu sunt fișiere sau foldere",
  "hostCopy.asks": "„Arătați comanda” cere lui {host} numele din acel folder. Încă nu se copiază nimic.",
  "hostCopy.asking": "Se cer numele de la {host}…",
  "hostCopy.names": "{n, plural, one {Un nume} few {# nume} other {# de nume}} de copiat",
  "hostCopy.leftOut":
    "{n, plural, one {Un nume lăsat pe dinafară} few {# nume lăsate pe dinafară} other {# de nume lăsate pe dinafară}}",
  "hostCopy.remote.to":
    "Unde ajunge pe {host}: un folder sau un nume nou. Gol înseamnă folderul dumneavoastră personal de acolo.",
  "hostCopy.local.into": "Unde pe acest Mac ajunge folderul nou",
  "hostCopy.local.what": "Fișier sau folder de pe acest Mac",
  "hostCopy.name": "Numele folderului nou în care ajunge. Gol îl numește după ce se copiază și după host.",
  "hostCopy.pick.file": "Alegeți un fișier",
  "hostCopy.pick.folder": "Alegeți un folder",
  "hostCopy.show": "Arătați comanda",
  "hostCopy.agree":
    "Deschide un panou cu această comandă în așteptare. Nu se copiază nimic până nu apăsați Return acolo.",
  "hostCopy.press": "Deschideți un panou cu ea",
  "hostCopy.pane": "Copiere · {host}",
  "hostCopy.shell":
    "Shell-ul dumneavoastră citește un ghilimel, o bară oblică inversă sau && în felul lui, deci Tervin nu poate scrie această comandă pentru el.",
  "keptShell.open": "Deschideți un shell care rămâne",
  "keptShell.open.why":
    "Păstrat de tmux-ul propriu al host-ului. Citiți ce face acolo înainte să se trimită ceva.",
  "keptShell.sheet": "Deschideți un shell care rămâne pe {host}",
  "keptShell.folder": "Folder pe {host}",
  "keptShell.show": "Arătați ce face",
  "keptShell.reaches": "Ajunge la",
  "keptShell.key": "Cheia host-ului",
  "keptShell.options": "Opțiuni ssh",
  "keptShell.runs": "Rulează acolo",
  "keptShell.script": "Care citește",
  "keptShell.attach": "Apoi, și la fiecare „Reconectați”",
  "keptShell.agree": "Apăsând „Deschideți” sunteți de acord ca acesta să fie pus pe {host}.",
  "keptShell.press": "Deschideți pe {host}",
  "keptShell.opening": "Se deschide…",
  "keptShell.connected": "conectat",
  "keptShell.heard": "ultimul semn la {at}",
  "keptShell.unconfirmed": "Tervin nu a putut confirma că a fost creat",
  "keptShell.missing": "nu mai era pe {host} când s-a întrebat la {at}; nu s-a observat nicio ieșire",
  "keptShell.end": "Încheiați shell-ul pe {host}",
  "keptShell.end.sure": "Încheiați-l împreună cu ce rulează în el",
  "keptShell.keep": "Păstrați-l",
  "keptShell.forget": "Uitați",
  "keptShell.forget.why": "Îl scoate din această listă. Un shell aflat încă pe host nu este încheiat.",
  "palette.placeholder.hex": "#rrggbb",
  "palette.title.terminalPalette": "Paleta terminalului",
  "palette.title.textAndCursor": "Text și cursor",
  "palette.title.background": "Fundal",
  "palette.background.label": "În spatele a tot ce este în terminal",
  "palette.background.hint":
    "Gol readuce terminalul la fundalul, textul și cursorul temei ferestrei. Textul prea apropiat de el ca să fie citit este desenat mai deschis sau mai închis.",
  "palette.background.own":
    "Cu acestea desenează programele și pe acest fundal este desenat terminalul din spatele lor. Nimic din afara terminalului nu se schimbă.",
  "palette.background.theme":
    "Cu acestea desenează programele. Fundalul din spatele lor este cel al temei ferestrei.",
  "settings.field.action": "Acțiune",
  "settings.field.argument": "Argument",
  "settings.field.cursorStyle": "Stilul cursorului",
  "settings.field.dimInactivePanes": "Estompați panourile inactive",
  "settings.field.fontWeight": "Grosimea fontului terminalului",
  "settings.field.fontWeightBold": "Grosimea textului îngroșat din terminal",
  "settings.field.letterSpacing": "Spațierea literelor din terminal",
  "settings.field.minimumContrast": "Contrastul minim",
  "settings.field.interfaceZoom": "Dimensiunea interfeței",
  "settings.label.focusFollowsMouse": "Panoul de sub cursor preia tastatura",
  "settings.focusFollowsMouse.hint":
    "Când cursorul intră în el, și nu cât timp ceva este deschis peste panouri, un buton este ținut apăsat sau tastați într-o casetă de text.",
  "settings.label.tmuxKeys": "Taste tmux",
  "settings.tmuxKeys.switch": "Folosiți tastele implicite tmux după Ctrl-b",
  "settings.tmuxKeys.hint":
    "Într-un panou de terminal, Ctrl-b așteaptă o a doua tastă, ca tmux. Ctrl-b de două ori trimite una programului. Legăturile dumneavoastră au prioritate, iar numărul unei file se numără de la 1.",
  "settings.tmuxKeys.absent":
    "Tervin nu are nicio acțiune pentru aceste taste tmux. După Ctrl-b, tmux ar acționa asupra lor, iar Tervin trimite tasta programului: {keys}",
  "settings.label.pasteOnClick": "Lipire cu un clic",
  "settings.pasteOnClick.off": "Clic dreapta deschide meniul panoului.",
  "settings.pasteOnClick.middle":
    "Clic pe mijloc lipește ca Command-V, dacă programul din panou nu folosește mausul.",
  "settings.pasteOnClick.right":
    "Clic dreapta lipește ca Command-V, dacă programul din panou nu folosește mausul. Control-clic deschide meniul panoului.",
  "settings.field.terminalPaddingX": "Spațiu lângă textul terminalului",
  "settings.field.terminalPaddingY": "Spațiu deasupra și dedesubtul textului terminalului",
  "settings.terminalPadding.hint":
    "De la marginea panoului la text, în fiecare panou. La stânga sunt cu 3 px mai mult, unde se desenează cadrul unei comenzi, iar jos cu 2 px mai mult. Mai mult spațiu lasă mai puține coloane și rânduri.",
  "settings.label.fullScreenPadding": "Margine în jurul programelor pe ecran complet",
  "settings.label.compactCommands": "Comenzile terminate, compacte",
  "settings.fontWeight.hint":
    "Fontul desenează cea mai apropiată grosime pe care o are. JetBrains Mono inclus are 400 și 500, iar textul îngroșat este făcut din ele.",
  "settings.minimumContrast.hint":
    "Textul din terminal mai apropiat de fundalul său decât atât este desenat mai deschis sau mai închis. 1 lasă fiecare culoare cum a setat-o programul; 4.5 este valoarea obișnuită pentru textul curent.",
  "settings.label.terminalImage": "Imagine în spatele terminalului",
  "settings.terminalImage.hint":
    "Un PNG sau un JPEG de pe acest Mac, de cel mult 20 MB. Tervin păstrează o copie în propriul folder și o desenează estompată, în spatele terminalului și nicăieri altundeva.",
  "settings.field.terminalImageStrength": "Intensitatea imaginii",
  "settings.terminalImage.limit":
    "{limit}% este maximul pe care această imagine îl permite cu {palette} înainte ca textul în culorile proprii ale terminalului să devină greu de citit. Un panou al cărui profil are altă paletă are propria limită.",
  "settings.terminalImage.noRoom":
    "Nedesenată cu {palette}: la orice intensitate, această imagine face una dintre culorile ei greu de citit. Altă paletă sau imagine poate avea loc.",
  "settings.terminalImage.failed": "Nedesenată, deci terminalul are culoarea lui simplă. {why}",
  "settings.fullScreenPadding.hint":
    "Activat, un program precum vim sau htop păstrează spațiul setat mai sus. Dezactivat îi dă tot panoul, orice ar fi setat. Panoul se redimensionează când programul se deschide și se închide.",
  "settings.interfaceZoom.hint":
    "Toată fereastra, inclusiv terminalul. Command-plus și Command-minus schimbă doar fontul terminalului.",
  "settings.interfaceZoom.failed": "Dimensiunea interfeței nu a putut fi schimbată: {reason}",
  "settings.field.keyVariable": "Numele variabilei cu cheia (opțional)",
  "settings.field.name": "Nume",
  "settings.field.endpointUrl": "Adresă",
  "settings.field.acpCommand": "Comandă",
  "settings.placeholder.workspacePalette": "Paleta spațiului de lucru",
  "settings.nav.appearance": "Aspect",
  "settings.nav.appearance.line": "Fereastra, culorile și fontul terminalului și cum se comportă un panou.",
  "settings.nav.approvals": "Aprobări",
  "settings.nav.approvals.line":
    "Tervin ține agentul și vă întreabă mai întâi când cere să ruleze oricare dintre acestea. Fiecare răspuns este înregistrat în Istoric.",
  "settings.nav.providers": "Furnizori de modele",
  "settings.nav.providers.line":
    "Ce furnizor deservește fiecare agent, dacă variabila cu cheia lui este setată și ce raportează un test pe care îl apăsați.",
  "providers.cli.manages": "{binary} își gestionează propria autentificare; Tervin nu o citește.",
  "providers.cli.unread":
    "Tervin nu a citit încă PATH-ul shell-ului dumneavoastră de login, deci nu a căutat {binary}.",
  "providers.cli.absent":
    "{binary} nu este nici în PATH-ul lui Tervin, nici în cel al shell-ului dumneavoastră de login.",
  "providers.cli.unproven": "Nu s-a putut verifica dacă {binary} este instalat: {reason}.",
  "providers.variable.set": "{name} este setată în mediul lui Tervin{namedBy}.",
  "providers.variable.notSet": "{name} nu este setată în mediul lui Tervin{namedBy}.",
  "providers.variable.namedBy": ", numită de profilul {profiles}",
  "providers.result.answered":
    "S-a ajuns la {host}, {models, plural, one {# model listat} few {# modele listate} other {# de modele listate}}, {time}.",
  "providers.result.answeredMore":
    "S-a ajuns la {host}, {models, plural, one {# model listat} few {# modele listate} other {# de modele listate}} în acest răspuns, {time}; furnizorul spune că sunt mai multe.",
  "providers.result.fromLoginShell": "Cheia a fost citită din shell-ul dumneavoastră de login.",
  "providers.result.refused": "Nimic nu răspunde la {host}. Verificat la {time}.",
  "providers.result.undecided": "Nu s-a putut stabili ce este la {host}: {reason}. Verificat la {time}.",
  "providers.result.signedIn": "{command} raportează că este autentificat, {time}.",
  "providers.result.notSignedIn": "{command} raportează că nu este autentificat, {time}.",
  "providers.result.noKey": "Nicio cheie setată. Nici {binary} nu a fost găsit în PATH.",
  "providers.result.unset":
    "{name} nu este setată în mediul dumneavoastră: nu o are nici cel al lui Tervin, nici cel al shell-ului de login. Nu s-a trimis nimic.",
  "providers.result.unusable": "{name} {where} {reason}, deci nu s-a trimis nimic.",
  "providers.result.unusable.tervin": "din mediul lui Tervin",
  "providers.result.unusable.loginShell": "din shell-ul dumneavoastră de login",
  "providers.result.couldNotCheckVariable": "Nu s-a putut verifica dacă {name} este setată: {reason}.",
  "providers.result.couldNotCheckCli": "Nu s-a putut verifica cu {command}: {reason}.",
  "providers.reading": "Se citesc furnizorii de la Tervin.",
  "providers.error": "Furnizorii nu au putut fi citiți: {error}",
  "providers.runtimes": "Deservește {ids}.",
  "providers.runtimes.none": "Niciun runtime înregistrat în această versiune nu este deservit de {name}.",
  "providers.ownConfiguration":
    "{names}: furnizorul este ales în propria lor configurație; Tervin nu o citește.",
  "providers.local.notRun": "Descoperirea nu a rulat încă în această fereastră.",
  "providers.local.checked": "Verificat la {time}.",
  "providers.local.none": "Niciun endpoint de model nu este înregistrat în această versiune.",
  "providers.local.answeredNamed":
    "{product} de la {address} a răspuns cu {models, plural, one {# model} few {# modele} other {# de modele}}.",
  "providers.local.answered":
    "{address} a răspuns cu {models, plural, one {# model} few {# modele} other {# de modele}}.",
  "providers.local.refused": "Nu răspund: {names}.",
  "providers.local.undecided": "Nu s-a putut stabili ce este la {address}: {reason}.",
  "providers.local.unsetKey":
    "{variable} nu este setată în mediul în care a fost lansat Tervin, deci cererile către {address} nu poartă nicio cheie.",
  "providers.button.request": "Testați: GET {host}{path} cu {variable}",
  "providers.button.requestLoginShell":
    "Testați: GET {host}{path} cu {variable}, citită din shell-ul dumneavoastră de login dacă mediul lui Tervin nu o are",
  "providers.button.cli": "Testați: {command}",
  "providers.button.pending": "Se așteaptă răspunsul la testul {name}.",
  "providers.refused": "Testul nu a fost rulat: {error}",
  "settings.nav.isolation": "Setări implicite de izolare",
  "settings.nav.isolation.line":
    "Ce a răspuns docker, nivelul și imaginea de la care pornește o lansare aici și o verificare care pornește containere doar când este apăsată.",
  "settings.nav.integrations": "Integrări",
  "settings.nav.integrations.line":
    "Alegeți variabile de mediu și testați conexiunile cu GitHub, Slack și șapte trackere.",
  "integrations.reading": "Se citesc integrările…",
  "integrations.notTested": "Netestat",
  "integrations.connected": "Conectat",
  "integrations.noAnswer": "Niciun răspuns",
  "integrations.failed": "Eșuat",
  "integrations.unsetSlack": "{variable}. Niciun webhook setat.",
  "integrations.untested": "{variable}, netestat",
  "integrations.sends": "Trimite: {fields}",
  "integrations.variable": "Numele variabilei de mediu pentru {name}",
  "integrations.save": "Salvați",
  "integrations.saving": "Se salvează…",
  "integrations.test": "Testați conexiunea: trimite către {hosts}",
  "integrations.saveFirst": "Salvați {variable} ca să o testați.",
  "integrations.testing": "Se testează…",
  "integrations.board": "Sincronizare Board",
  "integrations.board.none": "{trackers}. Niciunul conectat.",
  "integrations.board.answered": "{name} a răspuns {time}",
  "integrations.board.rest": "Neconectate: {trackers}",
  "integrations.board.scope":
    "Un test cere contul dumneavoastră și păstrează numele lui și ora. Nicio problemă (issue) nu este citită sau scrisă.",
  "integrations.host": "Host-ul {name}",
  "integrations.hostFirst": "Salvați host-ul {name} ca să îl testați.",
  "integrations.mcp": "Conectori MCP",
  "integrations.mcp.count": "{n} înregistrate",
  "integrations.mcp.none": "Niciun server MCP nu este numit în vreun fișier de configurare citit de Tervin.",
  "integrations.mcp.session": "{name}: {status} în {thread}",
  "settings.nav.notifications": "Notificări",
  "settings.nav.notifications.line":
    "Când un agent vă așteaptă și ce îi permite macOS lui Tervin să afișeze.",
  "notices.how": "Cum ajunge o notificare macOS",
  "notices.length": "O comandă lungă rulează cel puțin",
  "notices.length.line": "Cele mai scurte se încheie fără notificare, pe macOS și pe Slack.",
  "notices.seconds": "{n, plural, one {# secundă} few {# secunde} other {# de secunde}}",
  "notices.minutes": "{n, plural, one {# minut} few {# minute} other {# de minute}}",
  "notices.sound.approval": "Sunet când un agent are nevoie de aprobare",
  "notices.sound.password": "Sunet când o comandă cere o parolă",
  "notices.sound.threadEnd": "Sunet când se încheie un Thread",
  "notices.sound.longCommand": "Sunet când se încheie o comandă lungă",
  "notices.sound.program": "Sunet când un program vă notifică",
  "notices.dock": "Săltați pictograma din Dock",
  "notices.dock.line": "O dată pentru fiecare notificare, cât Tervin este în fundal.",
  "notices.quiet": "Ore de liniște",
  "notices.quiet.line":
    "Notificările macOS așteaptă și ajung împreună la final, fără sunet. Ce vă așteaptă este afișat în continuare în Tervin. Slack nu este reținut.",
  "notices.quiet.from": "Orele de liniște încep",
  "notices.quiet.until": "până la",
  "notices.quiet.to": "Orele de liniște se încheie",
  "notices.past": "Notificări anterioare",
  "notices.past.line":
    "Ultimele douăzeci de fiecare tip de când s-a deschis Tervin. Lista este doar în memorie, deci pornește goală la fiecare lansare.",
  "notices.past.none": "Nicio notificare de când s-a deschis Tervin.",
  "notices.past.muted": "pe mut",
  "notices.past.gone": "Lucrul despre care era notificarea nu mai este deschis.",
  "notices.past.nowhere": "Notificarea nu era despre un panou sau un Thread.",
  "notices.past.back": "Înapoi la notificările anterioare",
  "notices.kind.approval": "Aprobare",
  "notices.kind.password": "Parolă",
  "notices.kind.threadEnd": "Thread",
  "notices.kind.longCommand": "Comandă",
  "notices.kind.program": "Program",
  "notices.which": "Sunetul notificărilor",
  "notices.which.line":
    "Pentru tipurile activate mai sus. Tervin redă singur orice sunet în afară de cel implicit al macOS, iar un Focus nu le oprește pe acelea. Orele de liniște, punerea pe mut și comutatorul de sunet din Configurări sistem le opresc pe toate.",
  "notices.which.default": "Implicit macOS",
  "notices.which.own": "Fișierul dumneavoastră",
  "notices.which.choose": "Alegeți un fișier",
  "notices.which.play": "Redați",
  "notices.volume": "Volumul notificărilor",
  "notices.volume.line":
    "Din volumul propriu al acestui Mac. macOS nu îi dă lui Tervin un volum pentru sunetul său implicit.",
  "notices.mutes": "Proiecte pe mut",
  "notices.mutes.line":
    "Fără banner macOS, sunet sau salt în Dock de la folderul unui proiect sau de la worktree-urile lui Git. Ce vă așteaptă este afișat în continuare în Tervin, iar Slack urmează propriile comutatoare. Păstrat pe acest Mac, niciodată în proiect.",
  "notices.mutes.none": "Niciun proiect nu este pe mut.",
  "notices.mutes.add": "Puneți {project} pe mut",
  "notices.mutes.remove": "Reactivați",
  "notices.mutes.removeNamed": "Reactivați {project}",
  "notifications.slack": "Slack",
  "notifications.approval": "Aprobare cerută",
  "notifications.runFailed": "Rulare eșuată",
  "notifications.gateRefused": "Un gate a refuzat o comandă",
  "notifications.threadEnd": "Thread încheiat",
  "notifications.longCommand": "Comandă lungă terminată",
  "notifications.program": "Un program cere să vă notifice",
  "notifications.program.local": "Textul unui program rămâne pe acest Mac.",
  "notifications.noWebhook": "niciun webhook setat",
  "notifications.includeCommand": "Includeți textul comenzii în mesajele Slack",
  "notifications.includeCommand.line": "Argumentele comenzii pot conține secrete.",
  "notifications.sends": "Trimite către hooks.slack.com: {fields}",
  "notifications.log": "Jurnal de livrare",
  "notifications.log.empty": "Nu s-a trimis încă nimic către Slack.",
  "settings.nav.readouts": "Indicatoare",
  "settings.nav.readouts.line":
    "Ascunse dacă nu le activați. Fiecare este disponibil și din paleta de comenzi. Problemele și deciziile în așteptare sunt afișate mereu.",
  "settings.nav.agentTools": "Instrumente de agent",
  "settings.nav.agentTools.line":
    "Agenții găsiți de Tervin pe această mașină și profilurile care îi lansează.",
  "settings.nav.advanced": "Avansat",
  "settings.nav.advanced.line":
    "Tastatura, hook-ul de shell, Role-urile, host-urile, Ledger-ul, macOS și ce este această versiune. Aspectul, tastele și cum sună notificările sunt păstrate și în settings.toml din directorul de configurare al Tervin.",
  "settings.other": "Setări din alt terminal",
  "settings.other.line": "La ce este setat iTerm2, Terminal sau Alacritty, arătat înainte să preluați ceva.",
  "settings.other.hint":
    "Un fișier este citit când apăsați un buton aici și nu este scris niciodată. Se preiau doar rândurile bifate.",
  "settings.other.read": "Citiți",
  "settings.other.readNamed": "Citiți setările {app}",
  "settings.other.choose": "Alegeți un fișier…",
  "settings.other.chooseNamed": "Alegeți un fișier de setări {app}",
  "settings.other.none": "Nu s-au găsit setări {app} la locul lor obișnuit. Puteți alege un fișier.",
  "settings.other.partly": "{path}: {problem}",
  "settings.other.settings": "Setări din {app}",
  "settings.other.keys": "Taste din {app}",
  "settings.other.profiles": "Profiluri din {app}, fiecare adăugat ca profil de terminal",
  "settings.other.offer": "{to}, din {from}",
  "settings.other.same": "La fel ca acum.",
  "settings.other.twice": "Un rând anterior o setează.",
  "settings.other.unnamed": "Fără nume",
  "settings.other.colours": "Culori",
  "settings.other.itsColours": "culorile lui",
  "settings.other.colours.note": "Preluate din {app}.",
  "settings.other.colours.some": "Fișierul are {n} dintre cele 16 culori. Celelalte sunt ale lui Tervin.",
  "settings.other.colours.space": "Unele sunt în alt spațiu de culoare și sunt citite ca sRGB.",
  "settings.other.colours.background": "Fundalul rămâne cel al lui Tervin.",
  "settings.other.profile": "Profil de terminal",
  "settings.other.profile.there": "Există deja un profil de terminal ca acesta.",
  "settings.other.profile.size":
    "Dimensiunea fontului lui este {size}, iar un profil de terminal acceptă una întreagă de la 9 la 24.",
  "settings.other.command": "Comandă",
  "settings.other.command.note":
    "Rulează de fiecare dată când se deschide un panou din acest profil. Se preia doar împreună cu profilul.",
  "settings.other.command.there": "Profilul există deja.",
  "settings.other.key.unread": "Tervin nu poate citi acea tastă.",
  "settings.other.key.second":
    "Altă tastă pentru aceeași acțiune vine prima, iar Tervin are câte una pentru fiecare.",
  "settings.other.key.chosen": "Ați ales tasta pentru acea acțiune în Tervin.",
  "settings.other.key.yours": "Ați dat acea tastă lui {name} în Tervin.",
  "settings.other.key.twice": "Un rând anterior are acea tastă.",
  "settings.other.command.covered":
    "O parte din ea este acoperită de setarea „Chei și parole pe ecran”, deci nu poate fi preluată necitită.",
  "settings.other.key.took": "În locul tastei Tervin pentru {names}.",
  "settings.other.key.layer": "Ia tasta de la {names}.",
  "settings.other.key.tmux": "taste tmux, care încetează odată cu ea",
  "settings.other.left": "Nepreluate: {n}",
  "settings.other.leftList": "Ce nu preia Tervin din {app}",
  "settings.other.take": "Preluați ce este bifat",
  "settings.other.nothing": "Nu este nimic bifat.",
  "settings.other.done":
    "Preluate: {n}. Paletele și profilurile de terminal sunt adăugate lângă ale dumneavoastră.",
  "settings.other.profiles.unread":
    "Profilurile dumneavoastră de terminal nu au putut fi citite, deci nu s-a adăugat niciunul.",
  "settings.other.profiles.refused": "Profilurile de terminal nu au fost salvate.",
  "settings.sets": "Seturi de setări",
  "settings.sets.line":
    "Copii numite ale aspectului, setărilor de terminal și tastelor, între care să comutați.",
  "settings.sets.hint":
    "Fiecare este și în paleta de comenzi. Nu intră într-un set: cât explică Tervin, comutatorul Ghostty, dacă terminalele rămân în rulare și agenții sunt puși pe pauză, tastele create de dumneavoastră și orice păzește ce pot face un program sau un agent.",
  "settings.sets.name": "Nume",
  "settings.sets.save": "Salvați setările cum sunt acum",
  "settings.sets.needsName": "Dați mai întâi un nume setului.",
  "settings.sets.nameTaken": "Există deja un set numit {name}.",
  "settings.sets.full": "Tervin păstrează cel mult {n} seturi. Ștergeți mai întâi unul.",
  "settings.sets.gone": "Nu mai există niciun set numit {name}.",
  "settings.sets.saved": "Salvat ca {name}.",
  "settings.sets.none": "Încă niciun set.",
  "settings.sets.unread": "Seturile nu au putut fi citite.",
  "settings.sets.list": "Seturile dumneavoastră de setări",
  "settings.sets.inUse": "În uz",
  "settings.sets.use": "Comutați",
  "settings.sets.useNamed": "Comutați la {name}",
  "settings.sets.rename": "Redenumiți",
  "settings.sets.renameNamed": "Redenumiți {name}",
  "settings.sets.renamed": "{name} este acum {next}.",
  "settings.sets.delete": "Ștergeți",
  "settings.sets.deleteNamed": "Ștergeți {name}",
  "settings.sets.deleted": "Șters: {name}.",
  "settings.sets.same": "Nimic nu diferă de {name}.",
  "settings.sets.used": "S-a comutat la {name}. Setări modificate: {n}.",
  "settings.sets.history": "Istoricul modificărilor poate pune la loc setările și tastele.",
  "settings.sets.palette": "Paleta lui de terminal nu mai există, deci a dumneavoastră rămâne.",
  "settings.sets.key": "Tasta pentru {name} a rămas cum era, pentru că altceva are acum acea tastă.",
  "settings.changes.press": "Puneți la loc toate cele {n} modificate cu această apăsare",
  "settings.changes.press.done": "S-au pus la loc cele modificate împreună: {n}.",
  "palette.settingsSet": "Folosiți setările {name}",
  "settings.ghostty": "Configurația Ghostty",
  "settings.ghostty.switch": "Folosiți configurația mea Ghostty",
  "settings.ghostty.hint":
    "Fontul, cele șaisprezece culori ale temei, cursorul, scrollback-ul în linii, copierea, estomparea și tastele, citite din fișierele proprii Ghostty, pe care Tervin nu le scrie niciodată. Ce setați în Tervin are prioritate.",
  "settings.ghostty.none": "Nu s-a găsit nicio configurație Ghostty.",
  "settings.ghostty.again": "Citiți din nou",
  "settings.ghostty.values": "Setări din configurația dumneavoastră Ghostty",
  "settings.ghostty.keys": "Taste din configurația dumneavoastră Ghostty",
  "settings.ghostty.from": "Din configurația dumneavoastră Ghostty: {line} ({at})",
  "settings.ghostty.inUse": "De la Ghostty",
  "settings.ghostty.otherMode": "Nu este în uz: este pentru celălalt dintre deschis și întunecat",
  "settings.ghostty.tervins": "Setat în Tervin, care are prioritate",
  "settings.ghostty.take": "Folosiți pe cea Ghostty",
  "settings.ghostty.takeNamed": "Folosiți valoarea Ghostty pentru {name}",
  "settings.ghostty.took": "În locul tastei Tervin pentru {names}",
  "settings.ghostty.unused": "Rânduri nefolosite de Tervin: {n}",
  "settings.ghostty.unusedList":
    "Rânduri din configurația dumneavoastră Ghostty pe care Tervin nu le folosește",
  "settings.ghostty.keyTaken":
    "Configurația dumneavoastră Ghostty folosește această tastă pentru {name}. Înregistrați una aici ca să o aveți înapoi.",
  "settings.theme": "Temă",
  "settings.theme.line": "Se aplică ferestrei din jurul terminalului.",
  "settings.theme.system": "Sistem",
  "settings.theme.dark": "Întunecat",
  "settings.theme.light": "Deschis",
  "settings.theme.unreadable":
    "Această mașină nu a răspuns când Tervin i-a cerut aspectul, deci „Sistem” este întunecat.",
  "settings.terminalColours": "Culorile terminalului",
  "settings.terminalColours.line": "Terminalul își păstrează propria paletă.",
  "settings.terminalColours.follow": "Urmați tema",
  "settings.terminalColours.dark": "Mereu întunecat",
  "settings.on": "Activat",
  "settings.off": "Dezactivat",
  "settings.rules.title": "Regulile dumneavoastră",
  "settings.rules.readOnly":
    "Regulile adăugate aici refuză o comandă de fiecare dată când este supusă Tervin Rules: de către un agent controlat de Tervin, un pas de workflow, un trigger sau tervin ctl. Regulile încorporate vin cu Tervin și nu pot fi eliminate; una care întreabă poate fi dezactivată.",
  "settings.rules.none": "Nu este configurată nicio regulă.",
  "settings.rules.readAsGit": "și fiecare scriere pe care Tervin o citește ca aceeași comandă git",
  "settings.rules.whose.builtIn": "Încorporată",
  "settings.rules.whose.yours": "A dumneavoastră",
  "settings.rules.whose.project": "Proiectul {name}",
  "settings.rules.try.title": "Încercați o comandă",
  "settings.rules.try.line":
    "Ce ar răspunde Tervin Rules dacă ați rula-o aici. Nimic nu rulează, nu este ținut și nu este înregistrat. Un agent întreabă același lucru cu tervin ctl try-command.",
  "settings.rules.try.field": "Comanda de încercat",
  "settings.rules.try.go": "Încercați",
  "settings.rules.try.allow": "Ar rula",
  "settings.rules.try.ask": "V-ar întreba",
  "settings.rules.try.deny": "Ar fi refuzată",
  "settings.rules.try.rule": "Decisă de regula „{name}”.",
  "settings.rules.try.check": "Întrebată de verificarea {check} a lui Tervin.",
  "settings.rules.try.risk": "Tervin citește această linie ca risc {level}.",
  "settings.rules.try.expansion": "Regulile au citit-o ca: {line}",
  "settings.rules.project.title": ".tervin/policy.yaml",
  "settings.rules.project.absent":
    "Nu există în acest proiect. Tervin nu îl scrie niciodată. Un fișier adăugat în commit aici poate adăuga reguli care refuză sau întreabă; o regulă care permite are nevoie de aprobarea dumneavoastră pentru fișier.",
  "settings.rules.project.unusable": "Nicio regulă din el nu este în vigoare: {reason}",
  "settings.rules.project.inForce":
    "Regulile lui care refuză sau întreabă sunt în vigoare în acest proiect. O regulă care permite este în vigoare doar cât timp ați aprobat exact acești octeți; orice modificare a fișierului anulează aprobarea.",
  "settings.rules.project.needsApproval":
    "Conține {count, plural, one {# regulă care permite} few {# reguli care permit} other {# de reguli care permit}} fără să întrebe. Nu sunt în vigoare. Citiți fișierul de mai jos; aprobarea lui aprobă doar acești octeți.",
  "settings.rules.project.approved":
    "Ați aprobat acești octeți, deci regulile lui care permit sunt în vigoare aici.",
  "settings.rules.project.approve": "Aprobați acest fișier",
  "settings.rules.project.withdraw": "Retrageți aprobarea",
  "settings.rules.remove": "Eliminați",
  "settings.rules.add": "Adăugați o regulă de refuz",
  "settings.rules.form.name": "Numele regulii",
  "settings.rules.form.match": "Se potrivește",
  "settings.rules.form.pattern": "Tipar",
  "settings.rules.form.reason": "Motivul comunicat agentului",
  "settings.rules.form.reasonDefault": "S-a potrivit regula „nume”.",
  "settings.rules.form.effect":
    "Refuzați mereu. Regulile adăugate aici doar refuză; întrebarea și permiterea nu se adaugă din fereastră în această versiune.",
  "settings.rules.kind.prefix": "Începe cu",
  "settings.rules.kind.exact": "Exact",
  "settings.rules.kind.program": "Program",
  "settings.rules.kind.regex": "Regex",
  "settings.rules.contract":
    "O modificare aici decide ce se întreabă după ce este făcută; o cerere care vă așteaptă deja rămâne a dumneavoastră de răspuns, cu excepția faptului că aprobarea uneia pe care o regulă de refuz o acoperă acum o refuză. Alt Tervin deja deschis citește modificarea la următoarea pornire.",
  "settings.rules.category.deleting": "Ștergerea fișierelor",
  "settings.rules.category.deleting.line":
    "rm cu -r sau -f, find -delete și git clean, în proiect sau în afara lui.",
  "settings.rules.category.git": "Force push sau hard reset",
  "settings.rules.category.git.line":
    "Fiecare git push, pentru că această comandă nu spune mereu ce suprascrie, și git reset --hard.",
  "settings.rules.category.installing": "Instalarea de pachete",
  "settings.rules.category.installing.line": "npm install, pip install, brew install și comenzi ca ele.",
  "settings.rules.category.publishing": "Publicarea de pachete",
  "settings.rules.category.publishing.line": "npm publish, cargo publish, docker push și comenzi ca ele.",
  "settings.rules.category.sudo": "Comenzi care folosesc sudo",
  "settings.rules.category.sudo.line": "sudo și doas, când comanda pe care o rulează este pe linie.",
  "settings.rules.category.ssh": "Modificarea cheilor SSH",
  "settings.rules.category.ssh.line": "ssh-keygen și ssh-add.",
  "settings.rules.category.network": "Cereri de rețea",
  "settings.rules.category.network.line": "curl, wget, ssh, scp și comenzi ca ele, către orice host.",
  "settings.rules.category.some": "Unele dintre acestea sunt dezactivate mai jos.",
  "settings.rules.switch": "Întrebați despre {name}",
  "settings.rules.off.title": "Să nu mai întrebe despre asta?",
  "settings.rules.off.warning":
    "Tervin le va lăsa să ruleze fără să vă întrebe: {names}. Asta include un agent, un pas de workflow, un trigger și tervin ctl. Ce modifică ele s-ar putea să nu poată fi anulat.",
  "settings.rules.off.rest":
    "Regulile care refuză refuză în continuare, iar Tervin întreabă în continuare despre orice altceva consideră riscant pe aceeași linie. Puteți reactiva asta aici.",
  "settings.rules.off.keep": "Întrebați în continuare",
  "settings.rules.off.confirm": "Nu mai întrebați",
  "settings.rules.unread":
    "Tervin nu și-a putut citi regulile, deci niciuna nu este listată. Motorul își aplică în continuare propria copie. {reason}",
  "settings.rules.effect.allow": "Permiteți",
  "settings.rules.effect.ask": "Întrebați de fiecare dată",
  "settings.rules.effect.classified": "Întrebați dacă nu ați aprobat-o",
  "settings.rules.effect.deny": "Refuzați mereu",
  "settings.rules.disabled": "Dezactivată",
  "settings.observed.title": "Agenți porniți în afara Tervin",
  "settings.observed.line":
    "Doar observați. Tervin le înregistrează comenzile, dar nu îi poate pune pe pauză sau opri, deci aceste reguli nu se aplică.",
  "settings.readout.tokens": "Consumul de tokeni",
  "settings.readout.tokens.line": "Afișat în antetul panoului agentului de care aparține.",
  "settings.readout.cost": "Cost",
  "settings.readout.cost.line":
    "Arătați banii raportați de un runtime în indicatorul din terminal. Utilizare arată și estimări datate pentru rapoartele de tokeni eligibile.",
  "settings.readout.load": "Încărcarea mașinii",
  "settings.readout.versions": "Versiunile instrumentelor",
  "settings.readout.python": "Mediul Python",
  "settings.readout.python.line":
    "Lângă branch-ul fiecărui panou: mediul virtual sau mediul conda pe care shell-ul lui îl are activ.",
  "settings.readout.node": "Versiunea Node",
  "settings.readout.node.line":
    "Lângă branch-ul fiecărui panou: versiunea din folderul node-ului pe care l-ar porni shell-ul. Tervin nu rulează niciun program pentru asta, deci un node al cărui folder nu numește o versiune nu arată nimic.",
  "settings.readout.kube": "Contextul Kubernetes",
  "settings.readout.kube.line":
    "Lângă branch-ul fiecărui panou: contextul curent din fișierul pe care shell-ul îl dă lui kubectl. Tervin deschide acel fișier doar pentru acest nume.",
  "settings.tools.unread": "Tervin nu a putut verifica ce instrumente de agent sunt instalate. {reason}",
  "settings.tools.checking": "Se verifică ce instrumente de agent sunt instalate.",
  "settings.tools.none": "Tervin nu cunoaște niciun instrument de agent de căutat.",
  "settings.hostPlugins.reading": "Se întreabă claude, codex și muse ce plugin-uri au.",
  "settings.hostPlugins.unknotPane": "Un host pornit într-un panou nu poartă TERVIN_AGENT.",
  "settings.hostPlugins.unread": "Tervin nu a putut întreba host-urile ce plugin-uri au. {reason}",
  "settings.hostPlugins.readAt": "Plugin-urile, așa cum le-a listat fiecare host la {time}.",
  "settings.hostPlugins.notInstalled": "{binary} nu a fost găsit în PATH-ul de login.",
  "settings.hostPlugins.unproven": "Nu s-a putut spune dacă {binary} este instalat: {reason}",
  "settings.hostPlugins.failed": "`{command}` a eșuat: {reason}",
  "settings.hostPlugins.timedOut": "`{command}` nu a răspuns în 10 s.",
  "settings.hostPlugins.noPlugins": "{binary} nu raportează niciun plugin.",
  "settings.hostPlugins.cell": "{host} {version}",
  "settings.hostPlugins.cellDisabled": "{host} {version}, dezactivat",
  "settings.hostPlugins.from": " din {marketplace}",
  "settings.hostPlugins.skills": "Skill-urile {host}: {names}",
  "settings.hostPlugins.family": ", citit ca {family}",
  "settings.hostPlugins.codexRemote":
    "Codex este întrebat fără catalogul lui de la distanță, ceea ce poate dura minute: un plugin pe care îl ține la OpenAI nu este listat.",
  "settings.hostPlugins.museSkills": "Skill-urile Muse din acest proiect: {names}",
  "settings.hostPlugins.museSkillsNone": "Muse nu listează niciun skill în acest proiect.",
  "settings.hostPlugins.museSaid": "Muse spune: {said}",
  "settings.hostPlugins.held": "Muse ține asta până o aprobați.",
  "settings.hostPlugins.activate": "Activați în Muse",
  "settings.hostPlugins.museMarketplaces":
    "Muse nu a spus ce marketplace-uri are, deci nu se oferă nicio instalare pe el.",
  "settings.hostPlugins.museTrust":
    "Muse ține hook-urile și serverele MCP ale plugin-ului până le aprobați; Tervin le listează aici mai întâi.",
  "settings.hostPlugins.museActivate":
    "Fiecare linie approve lasă Muse să ruleze unul dintre lucrurile listate mai sus. Linia de dinaintea ei oprește rularea dacă acesta s-a schimbat de atunci.",
  "settings.hostPlugins.disabled": "Dezactivat",
  "settings.hostPlugins.install": "Instalați pe {host}",
  "settings.hostPlugins.consent":
    "„Rulați” tastează aceste linii în panoul cu focus una câte una, iar fiecare este supusă mai întâi Tervin Rules. Nu se trimite nimic până nu apăsați „Rulați”.",
  "settings.hostPlugins.codexTrust":
    "Codex consideră hook-urile plugin-ului de neîncredere până le acordați încredere în codex; Tervin nu sare niciodată peste asta.",
  "settings.hostPlugins.run": "Rulați",
  "settings.hostPlugins.cancel": "Anulați",
  "settings.hostPlugins.noPane": "Nu există un panou în care să se ruleze asta.",
  "settings.diagnostics": "Diagnosticare",
  "settings.diagnostics.line": "Jurnale, daemonul, indexul de căi și versiunile instrumentelor.",
  "settings.diagnostics.open": "Deschideți diagnosticarea",
  "settings.skills": "Skill-urile proiectului",
  "settings.skills.none":
    "Tervin scrie .tervin/skills/ doar când promovați o notă aprobată în skill în Diagnosticare, iar în acest proiect nu există niciunul.",
  "settings.skills.some":
    "{n, plural, one {# skill} few {# skill-uri} other {# de skill-uri}} în .tervin/skills/: {names}. Tervin adaugă unul doar când promovați o notă aprobată.",
  "settings.skills.reading": "Se citește .tervin/skills/…",
  "settings.skills.open": "Deschideți Diagnosticare",
  "settings.warden": "Warden",
  "settings.warden.reading": "Se caută CLI-ul Warden…",
  "settings.warden.line": "CLI {cli} · stocare {store}",
  "settings.warden.notFound": "Negăsit",
  "settings.warden.check": "Verificați versiunea",
  "settings.decisions": "Istoricul deciziilor",
  "settings.decisions.line":
    "Fiecare „Permiteți o dată”, „Refuzați” și comandă observată, cu verificarea sigiliului și exportul.",
  "settings.decisions.open": "Deschideți în Istoric",
  "settings.field.scope": "Domeniu",
  "settings.field.scrollbackLinesPerPane": "Linii de scrollback pe panou",
  "settings.field.settings": "Setări",
  "template.newBranch": "Numele branch-ului nou. Nu trebuie să existe încă.",
  "template.base": "Branch-ul de la care se pornește. Gol înseamnă commit-ul activ acum.",
  "template.pickFolder": "Alegeți un folder…",
  "template.worktree.makes": "„Deschideți” creează un git worktree la",
  "template.worktree.on": "pe branch-ul nou",
  "template.worktree.from": "pornind de la",
  "template.worktree.head": "commit-ul activ acum",
  "template.worktree.stays": "Tervin nu îl elimină niciodată.",
  "template.worktree.leftUnopened":
    "Worktree-ul de la {path} a fost creat și este încă acolo. Nu s-a deschis nimic în el și nu s-a rulat nicio comandă, pentru că verificarea lui a fost închisă sau proiectul s-a schimbat mai întâi.",
  "template.worktree.elsewhere":
    "Nu s-a rulat nicio comandă. În worktree-ul nou, {path} duce la alt folder decât cel pe care l-ați văzut. Fiecare comandă este oferită în terminalul ei.",
  "template.offered": "Nerulată. Este oferită în terminalul ei, iar Return îl apăsați dumneavoastră.",
  "template.noShell": "Shell-ul lui nu a pornit.",
  "template.worktree.dirs":
    "Un panou al cărui folder nu este în acel commit se deschide la rădăcina worktree-ului.",
  "template.asksFirst":
    "Această dispunere întreabă înainte să se deschidă. Cu răspunsurile dumneavoastră în ea, tot ce ar deschide și ar rula este arătat mai întâi aici.",
  "template.startsNothing": "Nu se pornește nicio comandă.",
  "template.starts":
    "Fiecare comandă de mai sus, cu excepția locurilor unde spune altceva, este rulată în propriul terminal, după ce Tervin Rules a citit-o. O filă care se deschide în spatele alteia își pornește comenzile când mergeți prima dată la ea.",
  "template.open": "Deschideți",
  "template.openAndStart":
    "Deschideți și rulați {n, plural, one {# comandă} few {# comenzi} other {# de comenzi}}",
  "template.review": "Verificați",
  "template.back": "Înapoi",
  "template.cancel": "Anulați",
  "template.window": "Fereastra {n}",
  "template.windows": "{n} ferestre",
  "template.asks": "cere {names}",
  "template.in": "în",
  "template.runs": "Deschide",
  "template.notStarted": "{command} nu a fost rulată în {title}. {reason}",
  "template.chosenGone":
    "Dispunerea pe care o deschide „Filă nouă” nu mai există, deci acesta este un terminal. Setări, Aspect spune ce deschide „Filă nouă”.",
  "template.opensIn": "Se deschide în",
  "template.opensIn.saved": "Aceleași foldere",
  "template.opensIn.folder": "Un folder ales de dumneavoastră",
  "template.opensIn.worktree": "Un git worktree nou",
  "template.kind.text": "Cereți un text",
  "template.kind.folder": "Cereți un folder",
  "template.kind.branch": "Cereți un branch",
  "template.kind.host": "Cereți un host",
  "template.kind.none": "Nu este o întrebare",
  "template.everyWindow": "Fiecare fereastră, nu doar aceasta",
  "template.editorHint":
    "Scrieți {example} într-o comandă ca să vi se ceară. O dispunere care întreabă vă arată fiecare comandă cu răspunsurile dumneavoastră în ea și le rulează când apăsați „Deschideți”.",
  "commandFile.title": "Rulați acest fișier?",
  "commandFile.where": "Fișier",
  "commandFile.target": "Duce la",
  "commandFile.internet": "macOS a marcat acest fișier ca provenind de pe internet.",
  "commandFile.internetFrom": "macOS a marcat acest fișier ca provenind de pe internet, adus de {app}.",
  "commandFile.hiddenText":
    "Textul conține caractere care nu desenează nimic sau schimbă ordinea în care se citește ({marks}). Fiecare este numit acolo unde se află.",
  "commandFile.hiddenName":
    "Calea fișierului conține caractere care nu desenează nimic sau schimbă ordinea în care se citește ({marks}), deci nu se rulează de aici.",
  "commandFile.what": "„Rulați” deschide o filă nouă în {cwd} și trimite",
  "commandFile.run": "Rulați",
  "commandFile.cancel": "Anulați",
  "commandFile.close": "Închideți",
  "commandFile.notRun": "{path} nu a fost rulat. {reason}",
  "commandFile.tabEnded": "Shell-ul filei noi s-a încheiat mai întâi.",
  "commandFile.remote":
    "Profilul de terminal implicit deschide un shell pe altă mașină, iar fișierul este pe aceasta.",
  "commandFile.denied": "O cerere despre conținutul lui nu a fost aprobată.",
  "commandFile.typed": "Fila lui nouă nu mai avea un prompt gol.",
  "commandFile.noPrompt":
    "Shell-ul filei noi nu a arătat un prompt gol în 20 de secunde. S-ar putea să întrebe ceva sau să țină o linie începută de dumneavoastră.",
  "settings.app.editor": "Deschideți fișierele în",
  "settings.app.editor.line":
    "Unde se deschide o apăsare pe calea unui fișier dintr-un panou, la linia numită de output și la coloana, unde editorul acceptă una.",
  "settings.app.editor.panel": "Panoul de fișiere al Tervin",
  "settings.app.editor.own": "Comanda mea",
  "settings.app.editor.missing":
    "Nu s-a găsit niciun program care să deschidă fișiere pentru: {names}. O aplicație poate fi instalată fără instrumentul ei de linie de comandă.",
  "settings.app.editor.unproven": "Nu s-au putut verifica: {names}. {reason}",
  "settings.app.editor.gone":
    "{name} este ales și nu s-a găsit niciun program care să deschidă fișiere pentru el, deci fișierele se deschid în panoul de fișiere al Tervin.",
  "settings.app.editor.command": "Comanda dumneavoastră",
  "settings.app.editor.command.line":
    "Un program și argumentele lui, pornite direct și niciodată printr-un shell. Scrieți {file}, {line} și {column} acolo unde merg; fără {file}, fișierul este ultimul argument.",
  "settings.app.editor.save": "Folosiți această comandă",
  "settings.app.web": "Deschideți adresele web în",
  "settings.app.web.line":
    "Alegeți o aplicație pentru un site: github.com, *.example.com pentru fiecare site de sub el sau github.com/acme pentru o parte. Cea mai exactă regulă câștigă. Fără regulă, o deschide browserul implicit.",
  "settings.app.web.site": "Site",
  "settings.app.web.add": "Alegeți o aplicație…",
  "settings.app.web.opens": "Se deschide în {name}.",
  "settings.app.web.gone":
    "{name} nu mai este la {app}. O apăsare pe o adresă spune asta și oferă browserul implicit.",
  "settings.app.web.remove": "Eliminați",
  "settings.app.web.removeWhat": "Eliminați regula pentru {site}",
  "link.layout.unreadable":
    "Un link a numit o dispunere salvată care nu a putut fi citită. Nu s-a deschis nimic.",
  "link.busy":
    "Un link nu a fost deschis, pentru că altceva era deschis. Închideți-l și folosiți din nou linkul.",
  "settings.app.login": "Pornire la autentificare",
  "settings.app.login.line": "macOS deschide Tervin când vă autentificați. Dezactivat până îl activați.",
  "settings.app.dock.stored": "Ascunderea este stocată, iar următoarea pornire o încearcă din nou.",
  "settings.app.dock.keep": "Păstrați pictograma",
  "settings.app.icon": "Pictograma aplicației",
  "settings.app.icon.line":
    "Pictograma din Dock cât rulează Tervin. Finder și Dock-ul cât Tervin este închis păstrează pictograma standard, pentru că face parte din aplicația semnată.",
  "settings.app.icon.standard": "Standard",
  "settings.app.icon.light": "Deschisă",
  "settings.app.icon.grey": "Gri",
  "settings.app.icon.mono": "Alb-negru",
  "settings.app.dock": "Ascundeți pictograma din Dock",
  "settings.app.dock.line":
    "Tervin părăsește Dock-ul și comutatorul de aplicații, iar meniurile lui părăsesc bara de meniu. Elementul lui din bara de meniu readuce fereastra, la fel ca redeschiderea Tervin din Finder sau Spotlight.",
  "pane.link.openInEditor": "Deschideți în editorul meu",
  "settings.search": "Căutați în setări",
  "settings.search.results": "Setări găsite",
  "settings.search.none":
    "Nicio setare nu se potrivește. S-a căutat în numele și explicațiile de pe această pagină.",
  "settings.search.one": "1 setare. Return o deschide.",
  "settings.search.count": "{count} setări. Return o deschide pe prima.",
  "settings.field.terminalFont": "Fontul terminalului",
  "settings.field.terminalFontSize": "Dimensiunea fontului terminalului",
  "settings.field.terminalLineHeight": "Înălțimea liniei din terminal",
  "settings.label.accessibility": "Accesibilitate",
  "settings.label.adapters": "Adaptoare",
  "settings.label.addAModelEndpoint": "Adăugați un endpoint de model",
  "settings.label.addAnAcpAgent": "Adăugați un agent ACP",
  "settings.label.agentProfiles": "Profiluri de agent",
  "settings.label.keepRunning": "Rulează în continuare când se închide Tervin",
  "settings.label.secretAddress": "Secrete după o adresă locală",
  "settings.label.mcpFile": "Servere MCP pentru agenții ACP",
  "settings.label.routingRules": "Regulile dumneavoastră de rutare",
  "settings.label.aliasesAndFunctions": "Aliasuri și funcții",
  "settings.label.allowExternalControl": "Permiteți controlul extern",
  "settings.label.audibleBell": "Clopoțel sonor",
  "settings.label.auditLog": "Jurnal de audit",
  "settings.label.blinkingCursor": "Cursor care clipește",
  "settings.label.bypasspermissions": "bypassPermissions",
  "settings.label.chrome": "Chrome",
  "settings.label.clipboardWritesFromPrograms": "Scrieri în clipboard de la programe",
  "settings.label.completion": "Completare",
  "settings.label.copyOnSelect": "Copiere la selectare",
  "settings.label.cursor": "Cursor",
  "settings.label.discoveredRuntimes": "Runtime-uri descoperite",
  "settings.label.lookAgain": "Verificați din nou",
  "settings.lookAgain.why":
    "Descoperirea a rulat când s-a deschis această fereastră. Un agent pornit de atunci nu este încă în această listă.",
  "settings.lookAgain.busy": "Se verifică…",
  "settings.lookAgain.found":
    "S-a verificat din nou: {observed} găsite, {absent} negăsite, {unproven} care nu au putut fi verificate. {names}",
  "settings.label.externalControl": "Control extern",
  "settings.label.agentTeams": "Deschideți echipele de agenți Claude ca divizări",
  "settings.label.ctlMode": "Cui răspunde controlul extern",
  "settings.ctlMode.spawned": "Programe pornite într-un panou Tervin",
  "settings.ctlMode.sameUser": "Orice program care rulează în numele dumneavoastră",
  "settings.label.flagCompletionFromHelp": "Completarea opțiunilor din --help",
  "settings.label.followTheSystemLight": "Urmați setarea deschis/întunecat a sistemului",
  "settings.label.foundOnThisMachine": "Găsite pe această mașină",
  "settings.label.globalHotkey": "Scurtătură globală",
  "settings.label.quickTerminalHotkey": "Terminal rapid",
  "settings.label.howMuchTervinExplains": "Cât explică Tervin",
  "settings.label.editorVim": "Taste Vim în editorul de fișiere",
  "settings.label.fileAutosave": "Salvați fișierele automat",
  "settings.label.formatOnSave": "Formatare la salvare",
  "settings.label.jumpToTheBottom": "Salt la final când tastați",
  "settings.label.keyboard": "Tastatură",
  "settings.label.keyboardHintBar": "Bara de indicii de tastatură",
  "settings.label.layout": "Dispunere",
  "settings.label.ligaturesInTheInterface": "Ligaturi în interfață",
  "settings.label.emojiWidths": "Lățimea emoji-urilor",
  "settings.label.localFirst": "Local-first",
  "settings.label.mcpServer": "Server MCP",
  "settings.label.knowledge": "Cunoștințele proiectului prin MCP",
  "settings.label.serveKnowledge": "Lăsați agenții să propună și să citească note de proiect",
  "settings.label.passages": "Fișierele proiectului prin MCP",
  "settings.label.servePassages":
    "Lăsați agenții să caute în fișierele unui proiect și să citească liniile găsite",
  "settings.label.mcpServers": "Servere MCP",
  "settings.label.orphanBindings": "Modificări la acțiuni care nu mai există",
  "settings.label.paneSupervisor": "Supervizorul panourilor",
  "settings.label.pasteHistory": "Istoric de lipire",
  "settings.label.policyRules": "Reguli de politică",
  "settings.label.projectInstructions": "Ce le spune deja acest proiect agenților",
  "settings.label.promptEditing": "Editarea promptului",
  "settings.label.reopenLastSession": "Redeschideți ultima sesiune",
  "settings.label.retentionWindow": "Fereastra de retenție",
  "settings.label.runHelp": "Rulați comanda cu --help când shell-ul nu oferă nimic",
  "settings.label.sealCheck": "Verificarea sigiliului",
  "settings.label.serveTheLedgerOver": "Serviți Ledger-ul prin MCP",
  "settings.label.shellIntegration": "Integrarea cu shell-ul",
  "settings.label.show": "Arătați",
  "settings.label.signature": "Semnătură",
  "settings.label.terminalFont": "Fontul terminalului",
  "settings.label.terminalPalette": "Paleta terminalului",
  "settings.label.terminalProfiles": "Profiluri de terminal",
  "settings.label.terminalRenderer": "Renderer-ul terminalului",
  "settings.label.translucency": "Opacitatea ferestrei și estomparea fundalului · nu se oferă",
  "settings.label.unclassified": "Mesaje pe care Tervin nu le-a putut clasifica",
  "settings.label.visualBell": "Clopoțel vizual",
  "settings.label.whatThisTabReports": "Ce raportează această filă",
  "settings.label.yourBindings": "Legăturile dumneavoastră",
  "settings.placeholder.acpCommand": "gemini --acp",
  "settings.placeholder.endpointUrl": "http://127.0.0.1:1234",
  "settings.placeholder.keyVariable": "OPENAI_API_KEY",
  "settings.placeholder.name": "Nume",
  "settings.placeholder.work": "~/work",
  "settings.placeholder.workspace": "spațiu de lucru",
  "settings.placeholder.workspaceFont": "fontul spațiului de lucru",
  "settings.placeholder.yourLoginShell": "shell-ul dumneavoastră de login",
  "settings.title.tervinGates":
    "Acest runtime întreabă Tervin înainte să acționeze, deci Tervin Rules decid.",
  "triggers.field.commandToRun": "Comanda de rulat",
  "triggers.field.pattern": "Tipar",
  "triggers.field.promptForTheThread": "Prompt pentru Thread",
  "triggers.field.sampleOutput": "Output de exemplu",
  "triggers.field.triggerName": "Numele trigger-ului",
  "triggers.label.thisProjectSOwn": "Triggerele proprii ale acestui proiect",
  "triggers.label.yourTriggers": "Triggerele dumneavoastră",
  "triggers.placeholder.command": "cargo check --message-format short",
  "triggers.placeholder.prompt": "Această compilare a eșuat. Aflați de ce.",
  "triggers.placeholder.sample": "error[E0308]: mismatched types",
  "triggers.title.offInFile": "Fișierul din commit-uri a dezactivat acest trigger.",
  "settings.section.appearance": "Cât se explică Tervin și cum arată făcând asta.",
  "settings.section.keys":
    "Combinația în vigoare pentru fiecare acțiune și cele pe care terminalul le păstrează pentru sine.",
  "settings.section.shell": "Hook-ul care transformă ce tastați în Block-uri și ce shell-uri de aici îl au.",
  "settings.label.variables": "Seturi de variabile",
  "settings.section.variables":
    "Seturi numite de variabile cu care să deschideți o filă de terminal, cu secretele în Keychain.",
  "settings.variables.hint":
    "Deschideți unul de aici sau din paleta de comenzi. Pornește ce pornește „Terminal nou”, profilul de terminal implicit, cu setul. Un panou divizat din el nu primește setul.",
  "settings.variables.whoReads":
    "Fiecare program pe care îl rulați în acea filă le poate citi pe toate, inclusiv secretele, iar alte programe ale dumneavoastră le pot căuta cât rulează. O comandă care afișează una o pune în output-ul panoului, pe care Tervin îl înregistrează. Variabilele sunt păstrate în variables.toml cum le tastați. Un secret este păstrat în Keychain și nu mai este arătat niciodată.",
  "settings.variables.new": "Set nou",
  "settings.variables.name": "Nume",
  "settings.variables.plain":
    "Variabile, NUME=valoare pe fiecare rând. Nu pentru parole: acestea sunt într-un fișier",
  "settings.variables.line": "Rândul {n} nu este NUME=valoare.",
  "settings.variables.twice": "Rândul {n} numește o variabilă care există deja.",
  "settings.variables.secret": "Numele variabilei secretului",
  "settings.variables.secretName": "{name} (secret)",
  "settings.variables.value": "Valoare",
  "settings.variables.replace": "Valoare nouă sau gol ca să păstrați cea existentă",
  "settings.variables.addSecret": "Adăugați un secret",
  "settings.variables.takeOut": "Scoateți",
  "settings.variables.save": "Salvați",
  "settings.variables.cancel": "Anulați",
  "settings.variables.open": "Deschideți o filă",
  "settings.variables.open.named": "Deschideți o filă cu {name}",
  "settings.variables.edit": "Editați",
  "settings.variables.edit.named": "Editați {name}",
  "settings.variables.delete": "Ștergeți",
  "settings.variables.delete.named": "Ștergeți {name} și secretele lui",
  "settings.section.terminals": "O cale salvată de a deschide un terminal: un shell, un host SSH sau tmux.",
  "settings.section.ledger":
    "Până unde ajunge curățarea de la pornire, ce vă poate spune o verificare a sigiliului și unde poate fi copiată o urmă.",
  "settings.section.agents":
    "Găsiți pe această mașină la lansare, nu configurați manual, iar orice vorbește ACP poate fi adăugat fără o versiune nouă.",
  "launch.skills.named":
    "numite în prompt; host-ul le încarcă, Tervin nu trimite niciunul dintre fișierele lor",
  "thread.skills.toggle": "Skill-uri",
  "thread.skills.reading": "Se citesc directoarele de skill-uri…",
  "thread.skills.unread": "Directoarele de skill-uri nu au putut fi citite: {reason}",
  "thread.skills.unconfirmed":
    "Tervin nu a confirmat de unde încarcă acest host skill-urile, deci nu revendică niciunul.",
  "thread.skills.outside":
    "Folderele de skill-uri ale proiectului au fost citite în {project}, nu în folderul acestui Thread, deci aici sunt potrivite doar ale dumneavoastră.",
  "thread.skills.none": "Niciun skill găsit acolo unde este documentat că acest host caută.",
  "thread.skills.found": "găsit pe disc în {dirs}",
  "thread.skills.reported": "raportat de host și găsit pe disc în {dirs}",
  "thread.skills.reportedMany":
    "raportat de host după nume; {n} foldere au acel nume, iar care dintre ele, nu a spus",
  "thread.skills.reportedOnly": "raportat de host, negăsit pe disc",
  "thread.skills.elsewhere": "nu este într-un director pe care acest host îl citește",
  "settings.nav.agentSkills": "Skill-uri",
  "settings.section.agentSkills":
    "Folderele de skill-uri găsite acolo unde este documentat că fiecare host caută, citite și niciodată rulate.",
  "settings.agentSkills.hint":
    "Fiecare rând numește directorul în care a fost găsit și host-urile documentate să citească acel director. Găsit acolo nu înseamnă încărcat: întrebați host-ul pe care l-a folosit.",
  "settings.agentSkills.reading": "Se citesc directoarele de skill-uri…",
  "settings.agentSkills.asWritten": "Folderul și frontmatter-ul lui, așa cum sunt scrise",
  "settings.agentSkills.unread": "Directoarele de skill-uri nu au putut fi citite: {reason}",
  "settings.agentSkills.user": "Al dumneavoastră, în ~/{dir}",
  "settings.agentSkills.project": "Al acestui proiect, în {dir}",
  "settings.agentSkills.readBy": "documentat a fi citit de {hosts}",
  "settings.agentSkills.readByNone": "niciun host confirmat de Tervin nu citește acest director",
  "settings.agentSkills.projectNotOffered":
    "Nu se oferă pe un Role: consimțământul pentru skill-urile unui proiect nu este construit. Un host îl poate încărca din proiect, orice se decide aici.",
  "settings.agentSkills.scripts":
    "{n, plural, one {# script. Tervin nu îl rulează.} few {# scripturi. Tervin nu rulează niciunul.} other {# de scripturi. Tervin nu rulează niciunul.}}",
  "settings.agentSkills.other": "Un alt skill numit {name} este în {folder}.",
  "settings.agentSkills.problems": "Nelistate ca skill-uri",
  "settings.agentSkills.partial":
    "Această listă este parțială: un director de mai jos conține mai mult decât citește Tervin sau nu a putut fi citit.",
  "settings.agentSkills.searched": "S-a căutat în",
  "settings.agentSkills.state.absent": "nu există",
  "settings.agentSkills.state.read": "citit",
  "settings.agentSkills.state.partial": "citit parțial, peste limita Tervin",
  "settings.agentSkills.state.unreadable": "nu a putut fi citit: {detail}",
  "settings.agentSkills.state.inside_project":
    "în interiorul acestui proiect, deci citit o dată, ca al proiectului",
  "settings.section.bridge":
    "Ce trece între Tervin și un runtime și ce spune fiecare adaptor că nu poate transporta.",
  "settings.section.hosts":
    "Conexiunile SSH despre care i s-a spus lui Tervin, editate aici și comutate din ⌘K.",
  "settings.section.triggers": "Ce pornește fără să fie tastat; fiecare trece tot prin Tervin Rules.",
  "settings.section.rules": "Cum este clasificat riscul, ce răspunde politica și înregistrarea ambelor.",
  "settings.section.macos": "Ce face Tervin nativ pe această mașină și ce nu face.",
  "settings.section.roles": "Ce se poate lansa ca Task, definit pe proiect, și ce ar costa ștergerea unuia.",
  "settings.section.boardRules":
    "Când un Task trece într-o stare, mutați-l în alta; o regulă nu lansează și nu încheie niciodată un Task.",
  "settings.section.routines":
    "La o oră, în zilele alese de dumneavoastră, lansați Task-urile pregătite pentru un agent.",
  "settings.section.checks":
    "Comenzile pe care acest proiect le rulează pe branch-ul unui Task când agentul lui termină.",
  "settings.section.reviewers":
    "Programe cărora Review le poate preda un set de modificări, așa cum le numește fișierul dumneavoastră de revizori, pe care Tervin doar îl citește.",
  "settings.section.reviewVoice":
    "Propria stocare a revizorului dumneavoastră de cod: ce a înregistrat și regulile pe care le propune din feedback-ul dumneavoastră.",
  "settings.changes": "Istoricul modificărilor",
  "settings.changes.line": "Ultimele modificări ale setărilor obișnuite și o cale de a pune una la loc.",
  "settings.changes.covers":
    "Ultimele {n} modificări de aspect, dispunere, indicatoare, cât explică Tervin și scurtături de tastatură, păstrate pe această mașină.",
  "settings.changes.leftOut":
    "Neînregistrate și nepuse la loc de aici: reguli și aprobări, scrieri în clipboard, istoricul de lipire, redeschiderea ultimei sesiuni, triggere, notificări, agenți și permisiunile lor, control extern, conectori, tokeni, profiluri de terminal, legăturile și paletele dumneavoastră, cele două scurtături care aprobă o cerere sau schimbă modul unui agent și dacă exploratorul de fișiere este deschis. Modificați-le acolo unde sunt setate.",
  "settings.changes.none": "Încă nicio modificare înregistrată.",
  "settings.changes.unread":
    "Istoricul modificărilor nu a putut fi citit, deci modificările nu se înregistrează în această fereastră.",
  "settings.changes.list": "Modificări recente",
  "settings.changes.fromTo": "{before} în {after}",
  "settings.changes.putBack": "Puneți la loc",
  "settings.changes.putBackNamed": "Puneți {name} la loc, la {value}",
  "settings.changes.movedOn": "Modificată din nou între timp. Acum este {value}.",
  "settings.changes.done": "{name} este din nou {value}.",
  "settings.changes.refused.movedOn":
    "{name} s-a modificat din nou între timp, în {value}. Nu s-a schimbat nimic.",
  "settings.changes.refused.palette": "Paleta {value} nu mai este instalată. Nu s-a schimbat nimic.",
  "settings.changes.refused.chord":
    "{value} rulează acum {rivals}. Schimbați mai întâi acea scurtătură, la Tastatură. Nu s-a schimbat nimic.",
  "settings.changes.chord": "Scurtătură: {name}",
  "settings.changes.chord.none": "nicio scurtătură",
  "settings.changes.chord.default": "implicit ({value})",
  "settings.changes.empty": "gol",
  "settings.changes.unset": "nesetat în Tervin",
  "settings.changes.name.gridLigatures": "Ligaturi în grila terminalului",
  "settings.changes.name.inlineSuggestions": "Sugestii în linie",
  "settings.changes.name.commandColours": "Culorile comenzilor",
  "settings.changes.name.hideSecrets": "Chei și parole pe ecran",
  "settings.changes.name.shellSuggestions": "Sugestii din completările shell-ului",
  "settings.changes.name.completions": "Când se arată completările",
  "settings.changes.name.suggestionAcceptKey": "Tasta care acceptă o sugestie",
  "settings.changes.name.graphemes": "Emoji măsurate pe clustere de grafeme",
  "settings.changes.name.blocksEnabled": "Block-uri",
  "settings.changes.name.wordSeparators": "Caractere care încheie un cuvânt",
  "settings.changes.name.optionAsMeta": "Option ca Meta",
  "settings.changes.name.tabBarPosition": "Poziția filelor",
  "settings.changes.name.explorerSide": "Partea exploratorului de fișiere",
  "settings.changes.name.explorerShowHidden": "Fișiere ascunse în explorator",
  "settings.changes.name.explorerShowIgnored": "Fișiere ignorate în explorator",
  "settings.changes.name.newButtonAction": "Ce deschid „Terminal nou” și butonul +",
  "settings.section.about": "Ce este această versiune, unde vă păstrează datele și unde ajunge în rețea.",
  "settings.group.show": "Arătați {name}",
  "settings.group.hide": "Ascundeți {name}",
  "settings.group.showLabel": "Arătați",
  "settings.advanced.more": "Mai multe setări avansate",
  "settings.fold.terminal": "Fontul terminalului și altele",
  "settings.fold.terminal.line":
    "Paletă, font și dimensiune, cursor, scrollback, ligaturi, renderer, sesiune, istoric de lipire, accesibilitate, dispunere și editarea promptului.",
  "settings.fold.approvals": "Mai multe setări de aprobare",
  "settings.fold.approvals.line":
    "Cât explică Tervin, scrieri în clipboard de la programe, reguli de politică și jurnalul de audit.",
  "settings.group.hideLabel": "Ascundeți",
  "settings.retention.hint":
    "Curăță la lansare transcrierile agenților, output-ul salvat și jurnalul de audit; zero o dezactivează. Ledger-ul este scutit: baza de date refuză să șteargă o rulare sigilată.",
  "settings.retention.never": "Nu curăță niciodată",
  "settings.retention.days": "{n, plural, one {# zi} few {# zile} other {# de zile}}",
  "settings.retention.unread":
    "Tervin nu a putut citi valoarea. O fereastră pe care nu o poate citi nu șterge nimic.",
  "settings.retention.open": "Deschideți Istoric",
  "settings.retention.route":
    "Închide Setările și deschide Istoric, unde fereastra se setează lângă transcrierile pe care le curăță.",
  "settings.seal.hint":
    "Numește primul rând care nu corespunde cu cel dinaintea lui sau un ultim rând care nu este sfârșitul înregistrat. Evidențiază alterarea, nu este semnat: ce poate scrie în această bază de date poate și resigila fiecare rând din ea.",
  "settings.seal.unread": "Parcurgerea nu s-a terminat: {reason}. Nimic legat de sigiliu nu s-a schimbat.",
  "settings.export.hint":
    "Nicio cale nu exportă Ledger-ul în întregime; o urmă poate fi copiată în Run-uri, ca Markdown sau ca declarație in-toto nesemnată. Sigiliul evidențiază alterarea, iar „dovadă” este singurul cuvânt cu care nu poate fi descris.",
  "settings.export.control": "Export",
  "settings.aboutKeyboard.hint":
    "Combinațiile în vigoare; secțiunea Tastatură are toate acțiunile și acolo se modifică.",
  "settings.signature.refused":
    "Nesemnat prin decizie. Suma de control face treaba pe care ar face-o o semnătură.",
  "settings.signature.why":
    "Un Developer ID costă 99 $ pe an, deci fiecare versiune publică o sumă de control, iar căile de instalare refuză o descărcare care nu se potrivește. SECURITY.md spune ce apără asta și ce nu.",
  "settings.phone": "Telefon",
  "settings.phone.line":
    "Refuzați un agent care așteaptă de pe propriul telefon, care nu poate permite niciodată.",
  "settings.phone.switch": "Lăsați telefonul meu să refuze cereri",
  "settings.phone.hint":
    "O pagină de pe telefon listează agenții care așteaptă și îi poate refuza. Spune ce fel de acțiune este și cât de riscantă, și niciodată comanda, titlul sau proiectul. Permiterea rămâne pe acest Mac.",
  "settings.phone.needs":
    "Funcționează cât Tervin este deschis și acest Mac este treaz, prin propriul Tailscale. Cu https activat în Tailscale, numele acestui Mac este public în jurnalele de certificate.",
  "settings.phone.open": "Deschis doar pe acest Mac, la portul {port}.",
  "settings.phone.run":
    "Rulați asta chiar dumneavoastră, o singură dată. Tervin nu o rulează. Ia locul a orice servește Tailscale la acea adresă acum:",
  "settings.phone.end": "Ca să îl încheiați, rulați {line}. Dezactivarea acestui comutator nu o face.",
  "settings.phone.address": "Apoi deschideți asta pe telefon:",
  "settings.phone.never":
    "Niciun telefon nu s-a autentificat încă, deci Tervin nu poate spune dacă al dumneavoastră poate ajunge la acest Mac.",
  "settings.phone.seen": "S-a autentificat ultima dată {time}, deci atunci putea ajunge la acest Mac.",
  "settings.phone.pair": "Împerecheați un telefon",
  "settings.phone.code": "Tastați acest cod pe telefon în două minute. Funcționează o singură dată.",
  "settings.phone.yours": "Este al dumneavoastră?",
  "settings.phone.asking": "Un telefon care își spune {name} a știut codul și a creat un passkey.",
  "settings.phone.login":
    "Antetul Tailscale spune {login}. Și un alt program de pe acest Mac poate scrie asta, deci nu este o dovadă.",
  "settings.phone.yes": "Da, împerecheați-l",
  "settings.phone.no": "Nu",
  "settings.phone.paired": "{name}, împerecheat {time}. Trebuie împerecheat din nou după 30 de zile.",
  "settings.phone.forget": "Uitați acest telefon",
  "settings.phone.lost":
    "Dacă l-ați pierdut, eliminați-l și din contul Tailscale. Tervin nu poate face asta. Până apăsați „Uitați”, passkey-ul lui funcționează și pe celelalte dispozitive ale dumneavoastră care îl partajează.",
  "settings.newer": "Căutați o versiune mai nouă",
  "settings.newer.hint":
    "Cere de la api.github.com ultima versiune Tervin, o dată pe zi cât Tervin este deschis și la „Verificați acum”. Nu se trimite nimic despre dumneavoastră, acest Mac sau această versiune; GitHub vă vede adresa de rețea.",
  "settings.newer.check": "Verificați acum",
  "settings.newer.checking": "Se verifică…",
  "settings.newer.notChecked": "Încă neverificat.",
  "settings.newer.newer": "Tervin {latest} este publicat. Această versiune spune {build}.",
  "settings.newer.same":
    "Nicio versiune mai nouă. Ultima este {latest}, adică ce spune această versiune că este.",
  "settings.newer.ahead":
    "Nicio versiune mai nouă. Această versiune spune {build}, care este înaintea ultimei publicări, {latest}.",
  "settings.newer.failed": "Nu s-a putut verifica. {reason}",
  "settings.newer.asked": "Întrebat la {time}.",
  "settings.newer.numbers":
    "Se compară doar numerele de versiune. O compilare din surse poate conține alt cod decât spune numărul ei.",
  "settings.newer.steps": "Tervin nu o instalează. Ca să o compilați, în checkout-ul dumneavoastră Tervin:",
  "settings.newer.releases":
    "Apoi închideți Tervin și deschideți noua versiune. Publicările sunt la https://github.com/QuintinBotes/tervin/releases.",
  "settings.newer.stops":
    "Thread-urile nu continuă când Tervin se închide: agenții porniți de el pe acest Mac își pierd conexiunea cu el, iar unul care ignoră asta poate rula în continuare. Redirecționările de porturi, gate-urile, sidecar-urile, review-urile și rulările de parteneri pornite de el sunt oprite, iar shell-urile din panourile lui continuă, dacă nu este dezactivată păstrarea terminalelor în rulare. O versiune nouă s-ar putea să nu poată folosi procesul care le ține. Atunci le numește și întreabă înainte să încheie vreunul.",
  "settings.localFirst.hint":
    "Tervin trimite ca conținut al unei ture doar promptul dumneavoastră și atașamentele pe care le alegeți.",
  "settings.auditLog.hint":
    "Înregistrează ce s-a cerut, ce s-a decis, de cine și ce a rulat. Intrările mai vechi decât setarea de istoric se șterg.",
  "settings.policyRules.hint":
    "Tervin deține aprobările, oricare ar fi agentul care acționează. O aprobare este legată de acțiunea exactă: aprobarea `rm -rf build` nu aprobă niciodată `rm -rf /`.",
  "settings.label.boardRules": "Regulile Board-ului",
  "settings.boardRules.hint":
    "Cel mult 10 mutări pe regulă după o modificare. O regulă care atinge limita se dezactivează și spune asta aici.",
  "settings.label.routines": "Rutine",
  "settings.routines.hint":
    "Cât Tervin este deschis, o rutină activată lansează Task-urile acestui proiect pregătite pentru un agent, cel mult 10 la o declanșare, fără ca cineva să apese. Fiecare poate folosi tokeni plătiți. Ce are nevoie de aprobarea dumneavoastră vă așteaptă.",
  "routines.unread":
    "Tervin nu a putut citi rutinele acestui proiect, deci niciuna nu este listată. {problem}",
  "routines.unreadable": "{name} nu se declanșează niciodată: programul ei nu a putut fi citit. {why}",
  "routines.line": "{name}: la {at} în {days}, lansează cu {agent} Task-urile pregătite pentru un agent.",
  "routines.name": "Nume",
  "routines.at": "Ora, format de 24 de ore",
  "routines.days": "Zile",
  "routines.agent": "Agent",
  "routines.unmet": "{agent}: {why}",
  "routines.change": "Modificați",
  "routines.change.off": "O modificare se salvează dezactivată. Activați-o din nou din rândul ei.",
  "routines.change.named": "Modificați {name}",
  "roles.level.ask": "întreabă înainte de modificări",
  "roles.level.plan": "doar plan",
  "settings.label.checks": "Verificări",
  "settings.checks.hint":
    "Rulează în această ordine în worktree-ul unui Task de fiecare dată când agentul lui termină, până la prima care nu trece. Rules citește mai întâi fiecare comandă, iar una care are nevoie de aprobare vă așteaptă.",
  "settings.checks.noproject": "Proiectul deschis nu a fost citit încă, deci verificările lui nu pot fi.",
  "settings.roleForm.instructions":
    "Compusă în promptul de lansare pentru care vă dați acordul; promptul sigilat din Ledger este înregistrarea a ce a rulat.",
  "settings.roleForm.skillsNoneLeft": "Nu s-a găsit niciun alt skill al dumneavoastră de adăugat.",
  "settings.roleForm.skillsProject":
    "Skill-urile unui proiect nu se oferă: consimțământul pentru octeții lor nu este construit.",
  "settings.roleForm.skillsLaunch":
    "O lansare numește fiecare în prompt unde este documentat că host-ul îl citește și spune de ce nu acolo unde nu este.",
  "settings.roles.hint":
    "Ca ce se lansează un Task: un nume, o plăcuță, un accent și textul pentru el. Definit pe proiect, iar o lansare îl înregistrează pe cel ales.",
  "settings.roleForm.hint":
    "Forma plăcuței este una dintre cele cinci ale designului, iar culoarea ei este accentul Role-ului. Este desenată lângă nume, deci nu este niciodată singurul lucru care spune ce Role este.",
  "settings.roles.held":
    "Deținut de {live, plural, one {# Task de pe board} few {# Task-uri de pe board} other {# de Task-uri de pe board}} și {archived, plural, one {# Task arhivat} few {# Task-uri arhivate} other {# de Task-uri arhivate}}, numărate când s-a citit lista.",
  "settings.roles.unassign":
    "Ștergerea îl dezatribuie de la {live, plural, one {# Task de pe board} few {# Task-uri de pe board} other {# de Task-uri de pe board}} și {archived, plural, one {# Task arhivat} few {# Task-uri arhivate} other {# de Task-uri arhivate}}. Fiecare își păstrează branch-ul, starea și istoricul.",
  "settings.roles.unassigned":
    "{name} nu mai există. A fost dezatribuit de la {live, plural, one {# Task de pe board} few {# Task-uri de pe board} other {# de Task-uri de pe board}} și {archived, plural, one {# Task arhivat} few {# Task-uri arhivate} other {# de Task-uri arhivate}}.",
  "settings.roles.recount":
    "Lista spusese {live} pe board și {archived} arhivate; acestea sunt cele numărate de ștergere.",
  "settings.roles.unbound":
    "Definit înainte ca Role-urile să fie pe proiect, deci se oferă în fiecare proiect, iar Task-uri din oricare îl pot avea. Salvarea lui aici îl leagă de acesta.",
  "settings.clipboard.hint":
    "Un program dintr-un panou poate cere clipboardul cu OSC 52, iar prin SSH acel program este pe altă mașină. „Întrebați” numește host-ul și prima linie în șina de notificări. Aici nu există intenționat „Permiteți”: ar acoperi fiecare panou și host deodată. O permisiune permanentă se dă pentru o mașină numită, mai jos. Host-ul este ce a raportat shell-ul prin OSC 7, deci o sesiune ssh fără integrare de shell este ținută minte ca această mașină, nu ca ea însăși.",
  "settings.label.clipboardReadsFromPrograms": "Citiri din clipboard de la programe",
  "settings.clipboardReads.hint":
    "Tervin întreabă de fiecare dată, cu dimensiunea, nu cu textul. După un nu, un panou nu poate cere un minut. Un host poate cere după ce îi permiteți; numele lui este cel dat de shell-ul de la distanță, iar un ssh pornit de un script nu este observat.",
  "settings.clipboardReads.asks": "poate cere",
  "settings.acpAgent.hint":
    "Orice agent care vorbește Agent Client Protocol primește aici un gate real de permisiune, pentru că întreabă Tervin înainte să acționeze. Dați comanda care îl pornește în modul ACP.",
  "settings.registry.read": "Citiți registrul ACP de la cdn.agentclientprotocol.com",
  "settings.registry.reading": "Se citește registrul ACP…",
  "settings.registry.head":
    "Citit {time} de la {url}. Publicat de proiectul ACP. Citirea acestei liste nu rulează și nu verifică intrările ei.",
  "settings.registry.empty": "Registrul nu listează niciun agent.",
  "settings.registry.unreadable":
    "{n, plural, one {O intrare nu a putut fi citită sau a fost prea mare și nu este listată.} few {# intrări nu au putut fi citite sau au fost prea mari și nu sunt listate.} other {# de intrări nu au putut fi citite sau au fost prea mari și nu sunt listate.}}",
  "settings.registry.version": "Versiunea publicată",
  "settings.registry.choose": "Alegeți {kind}",
  "settings.registry.chooseFor": "Alegeți {kind} pentru {name}",
  "settings.registry.noDistribution": "Registrul nu numește nicio cale de a-l porni.",
  "settings.registry.unknownKind": "Tervin nu poate citi această distribuție:",
  "settings.registry.command": "Comanda publicată:",
  "settings.registry.npx":
    "Când este lansată, această comandă face ca npm să aducă {package} și să îl ruleze cu privilegiile dumneavoastră. `-y` sare peste confirmarea proprie npm, pentru că intrarea agentului este protocolul. npm poate rula o copie deja existentă pe această mașină în loc să aducă una.",
  "settings.registry.uvx":
    "Când este lansată, această comandă face ca uv să aducă {package} și să îl ruleze cu privilegiile dumneavoastră. uv poate rula o copie deja existentă pe această mașină în loc să aducă una.",
  "settings.registry.needsEnv":
    "Această intrare are nevoie de variabile de mediu pe care formularul de adăugare nu le poate transporta; configurați-o în agents.toml.",
  "settings.registry.notTypable":
    "Comanda acestei intrări nu poate fi tastată în câmpul liniei de comandă fără să fie modificată; configurați-o în agents.toml.",
  "settings.registry.notPinned":
    "Această intrare nu numește o versiune a unui pachet, deci Tervin nu poate spune ce ar rula comanda ei; configurați-o în agents.toml.",
  "settings.registry.archive": "Arhiva publicată:",
  "settings.registry.noArchive": "Registrul nu publică nicio arhivă pentru această platformă, {platform}.",
  "settings.registry.digest": "SHA-256 publicat de registru:",
  "settings.registry.noDigest": "Registrul nu a publicat niciun SHA-256 pentru ea.",
  "settings.registry.install": "Instalați-o, apoi tastați aici calea ei. Tervin nu descarcă nimic.",
  "settings.modelEndpoint.hint":
    "Orice vorbește dialectul OpenAI la o adresă pe care Tervin nu o sondează deja. Un model răspunde la întrebări și poartă context între agenți; nu poate rula comenzi sau edita fișiere.",
  "settings.unclassified.hint":
    "Orice a trimis un runtime și niciun adaptor nu a putut modela este păstrat și numărat aici, nu aruncat. Mesajul stocat este ce a văzut Tervin, nu ce a înțeles din el.",
  "settings.externalControl.hint":
    "Dezactivat implicit. Activat, Tervin servește un socket local pentru tervin ctl (listează panouri, citește un Block, pune text la un prompt, cere o filă, listează cererile de permisiune ținute și refuză una) și răspunde la două verbe AppleScript, filă nouă și rulare de workflow; dezactivat, nu există socket și ambele verbe refuză cu cuvinte care numesc acest comutator. Textul pus la un prompt este tastat fără Return și fără caracter de control. O comandă trimisă cu --submit trece prin Tervin Rules ca actor extern, vă este prezentată aici dacă are nevoie de aprobare și ajunge în jurnalul de audit în orice caz. Cele trei proprietăți doar în citire din dicționar (numărul de panouri, rădăcina proiectului, versiunea) răspund în ambele cazuri și nu pot acționa. Orice rulează în numele utilizatorului dumneavoastră poate ajunge la socket cât este activat; alegerea de mai jos decide căror programe le răspunde.",
  "settings.ctlMode.spawned.why":
    "Doar un program pornit într-un panou Tervin, verificat la fiecare cerere, inclusiv filă nouă și rulare de workflow. Aceasta este o restrângere, nu o graniță: un program care rulează în numele dumneavoastră poate tasta în continuare într-un panou.",
  "settings.ctlMode.sameUser.why":
    "Tervin răspunde fiecărui program pe care îl rulați, oriunde pe acest Mac, cum făcea înainte să existe această alegere, inclusiv filă nouă și rulare de workflow. Doar un sidecar și programele pornite de el pot acționa sub numele lui.",
  "settings.agentTeams.why":
    "Dezactivat implicit. Activat, lui claude pornit la un prompt într-un panou nou i se spune că rulează în tmux și primește înlocuitorul Tervin pentru el, deci fiecare membru al unei echipe de agenți se deschide ca divizare, cel mult patru. Aprobați fiecare membru înainte să pornească, o dată fiecare, orice ar permite regulile dumneavoastră. Orice alt apel tmux rulează propriul dumneavoastră tmux. Claude Code deschide panouri doar cu echipele de agenți activate și teammateMode setat pe auto în setările lui. Cât este activat, imaginile, notificările și copiile lui sunt împachetate pentru tmux și s-ar putea să nu ajungă la Tervin. Unui shell de pe altă mașină sau dintr-un container nu i se dă nimic din asta.",
  "settings.agentTeams.needs":
    "Controlul extern este dezactivat, deci claude își ține echipa în propria fereastră până îl activați.",
  "settings.mcpServer.hint":
    "Dezactivat implicit. Activat, un agent care rulează `tervin mcp` poate citi ce a rulat pe această mașină, ce făcea ultima dată fiecare Thread de agent și poate verifica dacă sigiliile Ledger-ului încă corespund. Nu face nimic pe mașina dumneavoastră și nu există nicio cale de la un client la un shell. Nu trimite output de comenzi, conținut de fișiere sau mediu, iar fiecare răspuns este înregistrat în Ledger ca instrument extern, niciodată ca dumneavoastră.",
  "settings.knowledge.hint":
    "Dezactivat implicit și doar cât serverul de mai sus este activat. Activat, un agent care rulează `tervin mcp` poate propune o notă despre proiectul lui și poate citi notele pe care le-ați aprobat. Nu poate aproba una prin Tervin: faceți asta în Diagnosticare, iar niciunui agent nu i se arată o notă înainte să o fi aprobat. Un agent lansat într-un Worktree rulează în numele dumneavoastră și ar putea marca una ca aprobată în fișierele proprii ale Tervin, deci această promisiune ține față de agenții dintr-un Container sau gVisor, atât timp cât niciun montaj salvat pentru proiect nu ajunge la folderul de date al Tervin. Nu trimite conținut de fișiere, iar fiecare răspuns este înregistrat în Ledger ca instrument extern, niciodată ca dumneavoastră.",
  "settings.passages.hint":
    "Dezactivat implicit și doar cât ambele comutatoare de mai sus sunt activate. Activat, un agent care rulează `tervin mcp` poate căuta în textul unui proiect pentru care ați activat căutarea în Diagnosticare și primește liniile pe care le găsește: până la 20 de pasaje dintr-un fișier de fiecare dată, așa cum erau la ultima indexare. Acesta este conținut de fișiere, care ajunge la oricare agent rulează serverul, deci are propriul comutator. Dezactivat, căutarea răspunde fără text. Fiecare căutare este înregistrată în Ledger ca instrument extern, cu cuvintele ei și câte pasaje au plecat.",
  "settings.completions.key":
    "Tervin întreabă un shell ce completează linia când apăsați ⌘E și în niciun alt moment. Fiecare Tab este al shell-ului dumneavoastră.",
  "settings.completions.tab":
    "Tab așteaptă până la o secundă cât Tervin întreabă un shell pe care îl pornește în acest folder, fără rețea. Două răspunsuri sau mai multe deschid meniul; altfel shell-ul dumneavoastră primește Tab. Un al doilea Tab în meniu îl dă shell-ului, a cărui configurație proprie poate ști mai multe. Scripturile dumneavoastră de completare rulează la fiecare asemenea Tab și încă o dată când îl primește shell-ul.",
  "settings.completions.typing":
    "Când vă opriți din tastat în interiorul unui cuvânt, Tervin întreabă un shell pe care îl pornește în acest folder, fără rețea, și listează răspunsurile sub linie. Scripturile dumneavoastră de completare rulează fără o apăsare de tastă și pot rula programe acolo. ↓ intră în listă, iar Escape o închide; Return rulează linia dumneavoastră dacă nu ați marcat un rând.",
  "settings.completions.where":
    "Tab și tastarea sunt lăsate în pace în programele pe ecran complet, la întrebările de parolă, pe altă mașină și acolo unde după cursor urmează text sau shell-ul a desenat ceva sub linie.",
  "settings.completion.hint": "Ce nu a putut Tervin să ceară de la shell-ul dumneavoastră.",
  "settings.mcpSessions.hint":
    "Serverele pe care o sesiune le-a raportat cât rula, cu starea raportată de ea. Nu sunt citite din mcp.json: un server configurat și niciodată pornit nu este pe punte.",
  "settings.adapters.hint":
    "Câte un rând pe runtime și suportul MCP declarat de adaptorul lui: o afirmație a adaptorului, nu o observație.",
  "settings.bypass.refused":
    "Absent intenționat. O cale cu un clic de a dezactiva toate verificările nu se poate împăca cu a vă spune că acțiunile dumneavoastră pot fi verificate.",
  "settings.bypass.why":
    "Tervin îl elimină din lista de moduri a oricărui agent, spune asta în acea sesiune și îl refuză sub orice scriere: bypass-permissions, bypass_all.",
  "settings.discoveredRuntimes.hint":
    "Fiecare agent pe care Tervin îl recunoaște, indiferent dacă are sau nu un adaptor complet.",
  "settings.breaker.none": "Niciunul de folosit",
  "settings.breaker.link":
    "Tervin întreabă `cb` doar acolo unde este deschisă o sesiune circuit-breaker, iar atunci refuzul lui stă, orice ar permite regulile dumneavoastră. Plugin-ul nu pune `cb` în niciun PATH: creați un link de la bin/cb propriu al circuit-breaker într-un director din PATH, altfel fiecare acțiune dintr-o sesiune deschisă este refuzată.",
  "settings.breaker.evals":
    "Propriile evaluări au notat varianta cu plugin mai slab în trei din cinci cazuri și mai bine în niciunul (delta medie -0.147), fără o nouă notare de atunci.",
  "settings.foundAgents.hint":
    "Citite din aliasurile shell-ului și din directoarele de configurare, iar nimic nu este adoptat automat.",
  "settings.agentProfiles.hint":
    "Câte un profil pe instalare sau cont, care determină complet ce cont rulează: aliasurile shell-ului nu se aplică, iar un CLAUDE_CONFIG_DIR din mediu este golit, niciodată moștenit.",
  "settings.keepRunning.hint":
    "Dezactivat până îl activați. Un Thread Codex nou pornit într-un worktree propriu continuă atunci și după ce închideți Tervin, până îl deschideți din nou sau trece o zi. Orice alt Thread se încheie odată cu Tervin, ca acum.",
  "settings.keepRunning.asks":
    "Cât Tervin este închis nu răspunde la nimic: ce cere agentul așteaptă și vă este prezentat când deschideți Tervin. Ce face Codex fără să întrebe continuă fără ca nimeni să urmărească: comenzile permise de sandbox-ul lui și instrumentele de la serverele MCP proprii, care rulează în afara acelui sandbox.",
  "settings.keepRunning.risk":
    "Riscul: orice program care rulează în numele dumneavoastră poate ajunge la agent cât Tervin este închis și poate aproba ce cere acesta. Verificările Tervin îngreunează asta și nu o previn.",
  "settings.keepRunning.limits":
    "Tervin nu a fost văzut făcând asta cu o tură Codex reală sau peste o actualizare a unei aplicații instalate. Un Tervin mai nou pus în locul acestuia continuă cu agentul. Unul din alt folder nu poate nici continua cu el, nici să îl oprească. Nu deschideți unul mai vechi cât un agent este păstrat: s-ar putea să poată doar să îl oprească sau să nu știe că este acolo.",
  "settings.keepRunning.switch": "Păstrați {name} în rulare când se închide Tervin",
  "settings.keepRunning.secret":
    "Acest profil folosește un secret printr-o adresă locală, iar acea adresă se închide odată cu Tervin.",
  "settings.keepRunning.none":
    "Niciunul dintre profilurile dumneavoastră de agent nu poate fi păstrat: doar Codex, prin app-server-ul lui, poate.",
  "settings.secretAddress.hint":
    "Lasă un agent să citească dintr-un site cu un secret, fără ca Tervin să îi dea secretul. Fiecare secret este pentru un singur site. Dezactivat până configurați unul aici.",
  "settings.secretAddress.route":
    "{profile} primește un înlocuitor ca {name} și o adresă de pe acest Mac ca {address_env}. Cererile către acea adresă ajung la {host}.",
  "settings.secretAddress.profile": "Profilul agentului",
  "settings.secretAddress.name": "Variabila secretului",
  "settings.secretAddress.host": "Site-ul la care ajunge",
  "settings.secretAddress.address": "Variabila pentru adresă",
  "settings.secretAddress.value": "Secretul însuși",
  "settings.secretAddress.valueFor": "Secretul însuși, pentru {host}",
  "settings.secretAddress.add": "Adăugați un secret",
  "settings.secretAddress.row": "{host}, pentru {profile}",
  "settings.secretAddress.last": "Folosit ultima dată: {method} la {time} de {thread}. {outcome}.",
  "settings.secretAddress.noOutcome": "Încă niciun răspuns",
  "settings.secretAddress.unused": "Nefolosit de când s-a deschis Tervin.",
  "settings.secretAddress.allows":
    "Tervin va trimite secretul doar către {host}, prin HTTPS, ca Authorization: Bearer, și doar pentru citire (GET și HEAD). Unele site-uri modifică lucruri la o citire, iar Tervin nu poate spune.",
  "settings.secretAddress.hold": "Țineți-l până se închide Tervin",
  "settings.secretAddress.held":
    "Tervin ține secretul în memorie. {n, plural, one {Un Thread îl poate folosi} few {# Thread-uri îl pot folosi} other {# de Thread-uri îl pot folosi}} acum.",
  "settings.secretAddress.forget": "Uitați secretul",
  "settings.secretAddress.remove": "Eliminați",
  "settings.secretAddress.partial":
    "Tervin transmite un înlocuitor sub fiecare nume. O copie a valorii din altă parte poate fi totuși găsită, iar un agent poate folosi abuziv ce permite secretul. Doar un Thread pornit din caseta de mesaj sau reluat îl poate folosi. Modificarea profilului îi uită secretele; adăugarea altuia nu.",
  "settings.mcp.hint":
    "Tervin le dă acestea agenților care vorbesc ACP la începutul unei sesiuni. Claude Code și Codex își citesc propria configurație și își fac propria autentificare. Nu se cere și nu se deschide nimic aici până nu apăsați pentru asta.",
  "settings.mcp.none": "Nu există servere în {path}.",
  "settings.mcp.kind": "Tip",
  "settings.mcp.kind.stdio": "program",
  "settings.mcp.kind.http": "HTTP",
  "settings.mcp.kind.sse": "SSE, tipul mai vechi",
  "settings.mcp.off": "dezactivat în mcp.json",
  "settings.mcp.tokenFrom": "Tokenul lui este citit din {name}.",
  "settings.mcp.check": "Verificați",
  "settings.mcp.checkFor": "Verificați {name}",
  "settings.mcp.checking": "Se întreabă {name}…",
  "settings.mcp.answers": "{name} răspunde și nu cere autentificare.",
  "settings.mcp.answersSignedIn": "{name} răspunde cu autentificarea dumneavoastră.",
  "settings.mcp.isOlder": "{name} vorbește tipul SSE mai vechi, iar mcp.json spune HTTP.",
  "settings.mcp.setOlder": "Notați-l ca SSE",
  "settings.mcp.olderSet": "{name} este notat ca SSE.",
  "settings.mcp.signedInAt": "Autentificat la {issuer}, {time}.",
  "settings.mcp.again":
    "Autentificarea a fost refuzată. Apăsați „Verificați” ca să vă autentificați din nou.",
  "settings.mcp.unsaved":
    "Keychain nu a preluat tokenul reînnoit. Funcționează până se închide Tervin, apoi vă autentificați din nou.",
  "settings.mcp.signOut": "Deconectați-vă",
  "settings.mcp.signOutOf": "Deconectați-vă de la {name}",
  "settings.mcp.signingOut": "Se deconectează…",
  "settings.mcp.signedOut.yes": "Tokenii sunt șterși aici și încheiați la serviciu.",
  "settings.mcp.signedOut.notOffered":
    "Tokenii sunt șterși aici. Serviciul nu oferă nicio cale de a-i încheia, deci expiră singuri.",
  "settings.mcp.signedOut.failed": "Tokenii sunt șterși aici. Serviciul nu a confirmat că i-a încheiat.",
  "settings.mcp.signedOut.nothing": "Nu se ținea niciun token.",
  "settings.mcp.left": "Autentificat și nu mai este în mcp.json:",
  "settings.mcp.remove": "Eliminați",
  "settings.mcp.removeNamed": "Eliminați {name}",
  "settings.mcp.removing": "Se elimină {name}…",
  "settings.mcp.removed":
    "{name} a ieșit din mcp.json. Un agent care rulează acum îl păstrează până se încheie.",
  "settings.mcp.saving": "Se scrie mcp.json…",
  "settings.mcp.waiting": "Vă așteaptă în browser. Se termină după cinci minute.",
  "settings.mcp.cancel": "Anulați autentificarea",
  "settings.mcp.signedIn": "Autentificat la {name}. Un agent îl are de la următoarea sesiune.",
  "settings.mcp.sheet.title": "Autentificați-vă la {name}",
  "settings.mcp.sheet.server": "Tokenul ajunge la",
  "settings.mcp.sheet.issuer": "Autentificat de",
  "settings.mcp.sheet.opens": "Browserul dumneavoastră deschide",
  "settings.mcp.sheet.exchanges": "Schimbat la",
  "settings.mcp.sheet.registers": "Tervin se înregistrează la",
  "settings.mcp.sheet.scopes": "Cere",
  "settings.mcp.sheet.noScopes": "nimic pe nume, deci decide serviciul",
  "settings.mcp.sheet.kept":
    "Serverul a numit aceste adrese și nimeni de aici nu a verificat cine este în spatele lor. Tokenul este păstrat în Keychain. Unui agent i se dă o adresă de pe acest Mac în locul tokenului, iar el poate folosi ce permite autentificarea.",
  "settings.mcp.sheet.needsId":
    "ID de client, de care are nevoie acest serviciu. Înregistrați http://127.0.0.1/callback acolo, cu orice port",
  "settings.mcp.sheet.ownId": "ID de client, dacă aveți unul propriu",
  "settings.mcp.sheet.idFirst": "Dați mai întâi un ID de client.",
  "settings.mcp.sheet.signIn": "Deschideți browserul și autentificați-vă",
  "settings.mcp.close": "Închideți",
  "settings.mcp.addOne": "Adăugați un server…",
  "settings.mcp.form": "Adăugați un server MCP",
  "settings.mcp.add": "Adăugați în mcp.json",
  "settings.mcp.added": "{name} este în mcp.json. Un agent îl are de la următoarea sesiune.",
  "settings.mcp.name": "Nume",
  "settings.mcp.command": "Program",
  "settings.mcp.args": "Argumente, câte unul pe linie",
  "settings.mcp.envFrom": "Variabile care îi sunt date, pe nume",
  "settings.mcp.url": "Adresă",
  "settings.mcp.tokenEnv": "Variabila care ține tokenul lui, dacă are nevoie de unul",
  "settings.mcp.willRun":
    "Un agent care vorbește ACP pornește acest program cu accesul dumneavoastră, de la următoarea sesiune.",
  "settings.mcp.willReach":
    "Un agent care vorbește ACP poate folosi acest server de la următoarea sesiune, dacă acceptă servere prin HTTP. Unuia care nu poate i se spune că a fost lăsat pe dinafară.",
  "settings.mcp.hidden":
    "Acea intrare conține ceva ce aceste câmpuri nu pot arăta, cum ar fi un caracter ascuns sau un argument gol, deci nu a fost completată.",
  "settings.mcp.choose": "Alegeți dintr-o listă…",
  "settings.mcp.unreviewed":
    "Nimeni de la Tervin nu a revizuit vreunul dintre aceste servere. „Folosiți” completează formularul, iar nimic nu se adaugă până nu apăsați „Adăugați” acolo.",
  "settings.mcp.from.app": "Scrise în Tervin, fiecare de pe pagina proprie a editorului său:",
  "settings.mcp.from.files":
    "Numite în fișierele celorlalte instrumente ale dumneavoastră. „Folosiți” arată acea intrare, fără valorile variabilelor și antetelor ei:",
  "settings.mcp.from.noFiles": "Fișierele celorlalte instrumente ale dumneavoastră nu numesc niciun server.",
  "settings.mcp.from.registry":
    "Dintr-un registru a cărui adresă o tastați. Tervin nu sugerează niciunul. Citirea trimite cererea și cuvintele pe care le căutați și nimic altceva.",
  "settings.mcp.publisher": "De la {name}:",
  "settings.mcp.use": "Folosiți",
  "settings.mcp.useNamed": "Folosiți {name}",
  "settings.mcp.registry.address": "Adresa registrului",
  "settings.mcp.registry.words": "Căutați, dacă doriți",
  "settings.mcp.registry.read": "Citiți acest registru",
  "settings.mcp.registry.reading": "Se citește registrul…",
  "settings.mcp.registry.head":
    "{n, plural, one {Un server} few {# servere} other {# de servere}}, așa cum sunt listate la",
  "settings.mcp.registry.more": "Registrul are mai multe decât această pagină. Căutați ca să restrângeți.",
  "settings.mcp.registry.noWay": "Nimic de aici pe care Tervin să îl poată nota ca un program sau o adresă.",
  "settings.routing.rules": "{n, plural, one {# regulă} few {# reguli} other {# de reguli}}",
  "settings.routing.off": "{n} dezactivate",
  "settings.routing.default": "implicit {runtime}",
  "settings.routing.refused":
    "Aceasta este ce a încărcat Tervin, nu ce spune fișierul acum, care nu poate fi folosit: {problem}",
  "settings.routing.open": "Deschideți fișierul",
  "settings.routing.outside":
    "{reason} Este {path}. Apăsați din nou „Deschideți fișierul” ca să îl deschideți.",
  "settings.projectInstructions.hint":
    "Fișierele de instrucțiuni pe care acest repository le are deja și dacă runtime-ul ales va respecta fiecare.",
  "settings.terminalProfileForm.hint":
    "Lăsați programul gol ca să folosiți shell-ul de login; argumentele au nevoie de un program căruia să i le transmită.",
  "settings.terminalProfiles.hint":
    "Câte un profil pe terminal numit: program, argumente, director, mediu, aspect. O temă setată aici pictează doar acel panou și lasă chrome-ul ferestrei în pace.",
  "settings.helpCompletion.hint":
    "Parsează --help pentru comenzile pentru care shell-ul nu are completări. Dezactivat implicit, pentru că rulează programul ca să îi citească opțiunile.",
  "settings.aliases.hint":
    "Citite din shell, ca un alias să fie expandat înainte de clasificarea riscului, iar dumneavoastră să vedeți ce va rula de fapt.",
  "settings.supervisor.hint":
    "Ce proces deține pseudo-terminalele panourilor: un proces propriu în fundal, numit daemon, sau această fereastră unde acela nu a putut fi folosit. Daemonul ține panourile în rulare după o fereastră blocată, fiecare panou spune pe baza propriilor dovezi dacă sesiunea a revenit, iar un panou al cărui daemon a dispărut nu este niciodată raportat ca încheiat: nimic nu i-a observat încheierea.",
  "settings.pauseAgents": "Puneți pe pauză agenții inactivi",
  "settings.pauseAgents.hint":
    "Pentru un agent dintr-un panou care spune când i se termină tura, cum face Claude Code. Niciodată cât lucrează sau vă așteaptă. El și serverele lui MCP nu fac apoi nimic până mergeți acolo sau tastați.",
  "settings.pauseAgents.never": "Niciodată",
  "settings.pauseAgents.after": "{n} min",
  "settings.keepTerminals": "Terminale care rulează în continuare",
  "settings.label.keepTerminals": "Păstrați terminalele în rulare când se închide Tervin",
  "settings.keepTerminals.hint":
    "Un proces propriu al Tervin le ține, deci continuă când închideți, actualizați sau se blochează. Pornește odată cu Tervin și niciodată la autentificare. Dacă nimic nu se conectează la el șapte zile, se încheie împreună cu terminalele din el.",
  "settings.keepTerminals.next":
    "Se aplică la următoarea lansare. Dezactivat, terminalele noi se încheie cu Tervin, iar cele deja păstrate rămân până le opriți.",
  "settings.keepTerminals.needsRestore":
    "„Redeschideți ultima sesiune” este dezactivată, deci niciun panou nu s-ar întoarce la ele.",
  "settings.keepTerminals.none": "Nu este păstrat niciun terminal.",
  "settings.keepTerminals.attach": "Orice alt terminal le poate arăta: tervin attach.",
  "settings.label.attachPrefix": "Tasta prefix pentru tervin attach",
  "settings.attachPrefix.hint":
    "Cum ar fi ctrl+a. Gol, este cea din tmux.conf, altfel Ctrl-b. O tastă dată cu --prefix are prioritate asupra ambelor.",
  "settings.keepTerminals.unnamed": "Terminal",
  "settings.keepTerminals.tab": "fila {n}",
  "settings.keepTerminals.notShown": "nu este în această fereastră",
  "settings.keepTerminals.otherVersion":
    "O altă versiune de Tervin îl ține pe acesta, deci această versiune nu îl poate arăta.",
  "settings.keepTerminals.readAgain": "Citiți din nou",
  "settings.keepTerminals.stop": "Opriți",
  "settings.keepTerminals.stopOne": "Opriți {name}",
  "settings.keepTerminals.stopping": "Se oprește…",
  "settings.keepTerminals.sure": "Opriți-l împreună cu ce rulează în el",
  "settings.keepTerminals.keep": "Păstrați-l",
  "settings.shellIntegration.hint":
    "Opțional: cu ea, fiecare comandă devine un Block cu textul exact, codul de ieșire, durata și directorul de lucru. Tervin adaugă o singură linie delimitată și face mai întâi o copie de rezervă a fișierului.",
  "settings.orphanBindings.hint":
    "Acțiuni pe care această versiune de Tervin nu le are: niciuna nu mai leagă nimic acum, iar eliminarea uneia schimbă doar ce este stocat.",
  "settings.customBindings.hint":
    "O acțiune pe o combinație sau o secvență de două combinații; trecerea mai departe se oferă doar pentru acțiunile care pot răspunde dacă s-a întâmplat ceva.",
  "settings.hotkey.hint":
    "O singură combinație, ținută de sistemul de operare, care aduce Tervin în față și îl ascunde din nou.",
  "settings.quickHotkey.hint":
    "A doua combinație, care deschide un shell la o margine a ecranului, peste orice aplicație, și îl ascunde din nou. Fereastra spațiului de lucru nu este atinsă.",
  "settings.renderer.hint":
    "WebGL este ce ține un jurnal de compilare în flux la rata de cadre; renderer-ul DOM este mai lent și la fel de corect.",
  "settings.promptEditing.hint":
    "Doar caseta de mesaj; un panou de terminal primește mereu fiecare apăsare neatinsă. ⌘⏎ trimite în orice mod, ⏎ simplu este un salt de linie.",
  "settings.layout.hint": "Unde stau bara de file și exploratorul de fișiere.",
  "settings.screenReader.hint":
    "Liniile pe care le desenează terminalul sunt oglindite într-o zonă live pe care un cititor de ecran o poate citi; acoperă doar grila.",
  "settings.accessibility.hint":
    "Chrome-ul spațiului de lucru poartă roluri și nume, iar numărul în așteptare este o zonă live; grila terminalului este citită altfel, prin comutatorul de mai jos.",
  "settings.graphemes.hint":
    "Ajunge la panourile deschise după modificare. zsh și bash măsoară un emoji compus caracter cu caracter, deci cu asta activată cursorul poate fi la o celulă sau mai mult distanță cât editați o comandă care conține unul.",
  "settings.ligatures.toggle": "Redă => și != ca glife unice, unde fontul le oferă.",
  "settings.ligatures.hint":
    "Textul monospațiat propriu al Tervin, iar grila terminalului pe propriul comutator. Grila unește o listă fixă de secvențe (=> != === -> și altele), deci o ligatură pe care fontul o are pentru altceva nu este desenată.",
  "settings.keyHints.hint":
    "Un rând deasupra șinei de stare care numește legăturile în vigoare, listează ce încape și spune câte a lăsat pe dinafară.",
  "settings.audibleBell.hint": "Redă un ton scurt la volumul de ieșire al sistemului.",
  "settings.visualBell.hint":
    "Marchează marginea panoului pentru o clipă și fila când a sunat într-un panou în care nu sunteți.",
  "settings.editorVim.hint":
    "În panoul care se deschide din arborele de fișiere. Escape iese dintr-un mod, iar în modul normal închide panoul și vă păstrează editarea. :w este „Salvați”.",
  "settings.guessTyping": "Arătați imediat ce tastați pe o legătură lentă",
  "settings.guessTyping.hint":
    "Într-un panou al cărui shell este pe altă mașină. Literele sunt subliniate până le-a arătat. Desenat doar după ce s-a văzut că arată ce tastați, deci nu la o întrebare de parolă și nu pe o legătură rapidă.",
  "settings.commandField": "Editați comenzile într-un câmp de text",
  "settings.commandField.hint":
    "Pentru zsh și bash pe acest Mac. Tastele proprii ale shell-ului, modul vi și sugestiile nu funcționează în el.",
  "commandField.label": "Comandă pentru",
  "commandField.placeholder": "Scrieți o comandă. Return o rulează, Shift-Return adaugă o linie.",
  "commandField.here": "Câmp de text pentru o comandă",
  "commandField.gone": "Câmpul de text este închis",
  "commandField.shell": "Editați în shell",
  "commandField.sending": "Se așteaptă shell-ul",
  "commandField.history": "Trimisă așa cum e scrisă: {what} nu repetă aici o comandă anterioară.",
  "commandField.unknown":
    "Tervin nu poate spune dacă aceasta a rulat. Uitați-vă mai sus înainte să o trimiteți din nou.",
  "commandField.refused.held":
    "Textul conține un caracter de control ({held}), pe care un shell îl citește ca tastă. Nu s-a introdus nimic.",
  "commandField.refused.control":
    "Aceasta conține un caracter de control, pe care un shell îl citește ca tastă. Nu a rulat nimic.",
  "commandField.refused.lines":
    "bash rulează fiecare linie ca o comandă separată, deci mai mult de o linie nu se trimite acolo. Nu a rulat nimic.",
  "commandField.refused.lineBreaks":
    "Acest terminal nu ar transmite salturile de linie așa cum le-ați scris. Nu a rulat nimic.",
  "commandField.refused.tooLong":
    "zsh se poate bloca la o comandă atât de lungă. Scurtați-o sau puneți-o într-un script. Nu a rulat nimic.",
  "commandField.refused.notNow": "Shell-ul nu mai este la un prompt gol. Nu a rulat nimic.",
  "commandField.refused.notEmptied":
    "Shell-ul nu a răspuns că linia lui este goală. S-ar putea să fie deschisă o căutare sau alt mod al liniei. Nu a rulat nimic.",
  "commandField.refused.changed":
    "Shell-ul nu a preluat exact această linie: ceva de-al dumneavoastră a modificat-o sau nu a ajuns întreagă. Uitați-vă mai sus înainte să o trimiteți din nou.",
  "commandField.refused.shellLines":
    "Linia shell-ului acceptă o singură linie fără tabulatori, pentru că un salt de linie acolo este un Return. Nu s-a mutat nimic.",
  "commandField.refused.shell": "Shell-ul nu este la un prompt care să primească asta. Nu s-a mutat nimic.",
  "commandField.never.tmux":
    "Fără câmp de text în acest panou: Tervin nu poate spune pe ce mașină este un panou tmux.",
  "commandField.never.elsewhere": "Fără câmp de text în acest panou: este pentru un shell de pe acest Mac.",
  "commandField.never.otherShell":
    "Fără câmp de text în acest panou: are nevoie de zsh sau bash pe acest Mac, cu integrarea de shell Tervin.",
  "commandField.never.keyTaken":
    "Fără câmp de text în acest panou: altă legătură de taste este în locul celei cu care Tervin predă o linie sau editarea liniei este dezactivată.",
  "settings.fileAutosave.hint":
    "În panoul de fișiere, la o secundă după ce vă opriți din tastat și doar cât fișierul este pe ecran. Un fișier care s-a schimbat pe disc sau care nu poate fi scris nu se salvează niciodată singur.",
  "settings.formatOnSave.hint":
    "În panoul de fișiere, de serverul de limbaj activat pentru proiect, înainte de fiecare salvare. Are șase secunde. Fără răspuns, fișierul se salvează cum este, iar panoul spune asta.",
  "settings.scrollOnInput.hint":
    "O apăsare de tastă readuce vizualizarea la capătul activ; output-ul nu trage niciodată vizualizarea după el.",
  "settings.translucency.refused":
    "Refuzată, nu lipsă: are nevoie de un comutator la compilare pe care această versiune nu îl are.",
  "settings.translucency.why":
    "Ambele au nevoie de o fereastră transparentă, care pe macOS este un API privat pe care Tauri îl compilează în toată versiunea prin macOSPrivateApi. Înlocuitorul, estomparea terminalului într-o fereastră opacă, ar arăta fundalul Tervin, nu desktopul.",
  "settings.terminalFont.hint":
    "Glifele powerlevel10k și starship au nevoie de un Nerd Font; fără unul, prompturile arată pătrățele.",
  "settings.disclosure.hint":
    "Niciun nivel nu elimină o confirmare de siguranță și nu schimbă ce are voie să facă un agent.",
  "settings.chrome.hint":
    "Aceeași dispunere și aceleași litere pe alt set de tokeni. Terminalul rămâne întunecat în ambele, deci culorile unui program nu se schimbă.",
  "settings.chrome.systemDeciding": "alege sistemul",
  "triggers.project.hint":
    "Adăugate în commit în repository în .tervin/triggers.toml și citite de acolo. Tervin nu scrie .tervin/, deci sunt listate aici și modificate acolo. Se potrivesc deja cu output-ul acestui proiect, pentru că potrivirea nu rulează nimic; ce așteaptă răspunsul despre acel director este comanda pe care o rulează un trigger și Thread-ul pe care îl pornește.",
  "triggers.editing.hint": "Nimic de aici nu este în vigoare până nu se salvează setul.",
  "triggers.own.hint":
    "O expresie regulată peste output-ul fiecărui panou deschis, potrivită linie cu linie. Potrivirea în sine nu rulează și nu trimite nimic: ce face o potrivire se alege pentru fiecare trigger mai jos.",
  "connections.layouts.hint":
    "Aranjamente numite de panouri pe care le puteți redeschide. O comandă salvată este oferită, iar Return vă aparține, dacă aranjamentul nu vă întreabă ceva: atunci vedeți fiecare comandă, iar „Deschideți” le rulează.",
  "connections.wsl.hint": "Distribuții Windows Subsystem for Linux.",
  "connections.multiplexers.hint":
    "Sesiuni existente. Atașarea refolosește sesiunea în loc să pornească una nouă.",
  "connections.shells.hint":
    "Shell-urile instalate. Tervin le rulează ca shell-uri de login, deci promptul, aliasurile și plugin-urile dumneavoastră rămân neatinse.",
  "connections.saved.hint":
    "Numele dumneavoastră pentru conexiunile pe care le folosiți. Numele este al Tervin: nu schimbă ~/.ssh/config și nu se stochează nimic secret.",
  "palette.text.hint": "Prin ce se citește terminalul când un program nu numește nicio culoare.",
  "palette.ansi.hint":
    "Programele aleg un slot, nu o culoare, deci aceste șaisprezece decid cum arată ls, git și un framework de prompt.",
  "plan.revision": "propus {at}",
  "plan.proposedBy.fallback": "Agentul",
  "plan.save": "Salvați în fișier",
  "plan.save.busy": "Se salvează…",
  "plan.save.why": "Scrieți acest conținut înapoi în {path}, înlocuind ce a scris agentul",
  "plan.save.unchanged": "Încă nu s-a modificat nimic",
  "plan.save.done": "Planul a fost salvat în {path}.",
  "plan.save.matches": "Fișierul corespunde cu acest plan.",
  "plan.save.notYet": "Acest plan nu este încă în fișier.",
  "plan.rendered": "Citiți-l redat",
  "plan.rendered.why": "Citiți-l aranjat, în vizualizarea markdown Tervin",
  "plan.pane": "Panoul în care rulează",
  "plan.pane.why":
    "Arătați panoul în care lucrează acest Thread și oferiți calea de întoarcere aici. Tervin înregistrează panoul pe Thread și nu pe pas, deci acesta este panoul întregului plan, nu al unui pas.",
  "plan.takeSteps":
    "{n, plural, one {Scoateți # pas} few {Scoateți cei # pași} other {Scoateți cei # de pași}}",
  "plan.takeSteps.why":
    "{n, plural, one {Transformați # element numerotat într-un pas} few {Transformați cele # elemente numerotate în pași} other {Transformați cele # de elemente numerotate în pași}} pe care să îi reordonați și să îi săriți. Ei devin revizia dumneavoastră, nu planul agentului.",
  "plan.backToDocument": "Editați documentul",
  "plan.backToDocument.why": "Reveniți la plan ca document, cu fiecare reordonare deja în el",
  "plan.onDisk": "Pe disc la",
  "plan.document.note":
    "Un document, nu o listă de pași: nimic aici de reordonat sau sărit, iar markdown-ul de mai jos este cum l-a scris agentul.",
  "plan.document.asWritten": "Cum l-a scris agentul",
  "plan.document.asStands": "Planul cum stă acum",
  "plan.steps.label": "Pași",
  "plan.state.observedSuffix": " · observat",
  "plan.step.skipped": "sărit",
  "plan.step.included": "inclus",
  "plan.step.skip": "Săriți",
  "plan.step.include": "Includeți",
  "plan.dragHint": "Trageți un pas ca să reordonați.",
  "plan.refused.staysOnRecord": "și rămâne în istoric",
  "plan.guidance.ended":
    "Acest Thread s-a încheiat, deci nu i se mai poate trimite nimic. Planul poate fi totuși rulat: editați-l aici și porniți un Thread nou.",
  "plan.guidance.waiting.document":
    "Agentul așteaptă. Aprobați-l sau editați planul de mai sus și trimiteți revizia.",
  "plan.guidance.waiting.steps":
    "Agentul așteaptă. Aprobați, revizuiți pașii sau predați din antetul Thread-ului.",
  "plan.guidance.working": "Agentul a trecut de acest plan și lucrează. Nimic de aprobat.",
  "plan.guidance.idle.document":
    "Agentul s-a oprit și nimic de aici nu este controlat de un gate. Editați planul de mai sus și trimiteți revizia ca prompt.",
  "plan.guidance.idle.steps":
    "Agentul s-a oprit și nimic de aici nu este controlat de un gate. Revizuirea pașilor îi trimite înapoi ca prompt.",
  "plan.sending": "Se trimite…",
  "plan.approve": "Aprobați și continuați",
  "plan.approve.why": "Spuneți agentului să continue cu acest plan",
  "plan.approve.notWaiting": "Agentul nu așteaptă acum o decizie",
  "plan.sendRevision": "Trimiteți planul revizuit",
  "plan.sendRevision.why": "Trimiteți planul reordonat înapoi agentului",
  "plan.sendRevision.nothingEdited": "Reordonați, editați sau săriți mai întâi un pas",
  "plan.newThread": "Rulați-l într-un Thread nou",
  "plan.newThread.why":
    "Puneți acest plan în caseta de mesaj ca prompt al unui Thread nou. Nu se trimite nimic până nu apăsați „Trimiteți”.",
  "plan.newThread.done":
    "Planul este în caseta de mesaj, care acum pornește un Thread nou. Încă nu s-a trimis nimic.",
};

export const READ: LanguageFile["READ"] = {};
