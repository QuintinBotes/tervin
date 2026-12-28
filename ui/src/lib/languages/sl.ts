// Written by scripts/languages.mjs. The words may be edited by hand; ui/src/lib/languages/README.md says how.
import type { LanguageFile } from "../language";

export const LINES: LanguageFile["LINES"] = {
  "app.rail.label": "Stanje delovnega prostora",
  "app.resize.label": "Spremeni širino stolpcev",
  "app.profile.label": "Profil agenta",
  "app.profile.default": "Novi Thready uporabljajo ta profil",
  "app.tabClose.label": "Potrdi zapiranje zavihka",
  "app.tabClose.running":
    "{n, plural, one {# ukaz, zagnan v tem zavihku, se še ni končal:} two {# ukaza, zagnana v tem zavihku, se še nista končala:} few {# ukazi, zagnani v tem zavihku, se še niso končali:} other {# ukazov, zagnanih v tem zavihku, se še ni končalo:}}",
  "app.tabClose.conversation":
    "{n, plural, one {# podokno tukaj prikazuje pogovor.} two {# podokni tukaj prikazujeta pogovor.} few {# podokna tukaj prikazujejo pogovor.} other {# podoken tukaj prikazuje pogovor.}} Zaprtje podokna ne ustavi agenta in ne odstrani nobenega Threada.",
  "app.tabClose.endsInTmux":
    "tmux konča, kar teče v njem. Če želite, da teče naprej, raje odklopite sejo v Povezavah.",
  "tmux.new": "Nova seja",
  "tmux.new.name": "Ime nove seje tmux",
  "tmux.new.placeholder": "Ime ali pustite prazno",
  "tmux.new.why":
    "Zaženi sejo tmux na tem Macu, v mapi podokna, ki je v uporabi, in jo odpri kot zavihke. Teče naprej, ko se Tervin zapre.",
  "tmux.host": "Seje tmux na {host}",
  "tmux.host.button": "tmux",
  "tmux.host.button.why": "Izpiši seje tmux na tem gostitelju, da katero odprete kot zavihke.",
  "tmux.host.why":
    "Ob vsakem pritisku enkrat zažene tmux list-sessions na {host} prek ssh. Tam se nič ne zažene. V seji, ki jo odprete, ta tmux nekaj časa hrani, kar vtipkate, v svojem dnevniku sporočil, tudi geslo.",
  "tmux.host.ask": "Vprašaj {host}",
  "tmux.host.asking": "Sprašujem…",
  "tmux.host.none": "tmux na {host} nima sej.",
  "tmux.host.windows": "okna: {n}",
  "tmux.host.attached": "priklopljena",
  "tmux.host.ours": "Hrani jo Tervin: odprite jo s kartice Taska ali iz vrstice lupine",
  "tmux.host.live": "{session} na {host}, odprta kot zavihki",
  "tmux.host.lost": "Znova se priklopite v Povezavah z gumbom tmux ob gostitelju.",
  "tmux.notTyped":
    "Tervin ne more potrditi, da je to, kar ste vtipkali v skriti poziv v seji {session}, prispelo: {reason}. Ni bilo poslano znova in tisto, kar ste vtipkali takoj za tem, ni bilo poslano. Pritisnite Control-U, da počistite vrstico, nato vtipkajte znova.",
  "tmux.ended": "Tervin v seji ni končal ničesar. Če jo tmux še poganja, se znova priklopite v Povezavah.",
  "place.tab": "zavihek {tab}, podokno {pane}",
  "place.tabAlone": "zavihek {tab}",
  "place.float": "lebdeče podokno {pane} nad zavihkom {tab}",
  "place.dock.left": "podokno {pane}, zasidrano levo",
  "place.dock.right": "podokno {pane}, zasidrano desno",
  "place.dock.bottom": "podokno {pane}, zasidrano spodaj",
  "place.inSpace": "{place}, v prostoru »{space}«",
  "space.strip": "Prostori",
  "space.named": "Prostor {n}",
  "space.rename": "Ime tega prostora",
  "space.waiting": "čaka: {n}",
  "space.help": "Dvokliknite za preimenovanje. Spustite zavihek sem, da ga premaknete v ta prostor.",
  "innerTabs.label": "Zavihki v tej razdelitvi",
  "innerTabs.columns": "Stolpci",
  "innerTabs.new": "Nov zavihek v tej razdelitvi",
  "innerTabs.toWaiting": "Pojdi na podokno tukaj, ki čaka na vas",
  "innerTabs.none": "To podokno v svoji razdelitvi nima drugih zavihkov.",
  "innerTabs.noNeighbour": "V tem zavihku ni druge razdelitve, ki bi se ji pridružili.",
  "space.none": "Prostor je en sam. Nov prostor naredi še enega.",
  "space.taken": "Prostor z imenom »{name}« že obstaja.",
  "space.tmux":
    "Ta zavihek razporeja tmux, zato ga podokno ne more zapustiti. V prostor premaknite cel zavihek.",
  "aside.float": "Lebdeče",
  "aside.dock": "Zasidrano",
  "aside.bar":
    "Povlecite za premik. Ob levem, desnem ali spodnjem robu se zasidra; nad imenom zavihka se pridruži zavihku.",
  "aside.toFloat": "Lebdi",
  "aside.toDock": "Zasidraj desno",
  "aside.back": "Vrni v zavihek",
  "aside.resize": "Spremeni velikost tega podokna",
  "aside.onlyPane":
    "To je edino podokno svojega zavihka, zato pod njim ne bi ostalo nič. Najprej razdelite zavihek ali zasidrajte podokno.",
  "aside.onlyTab":
    "To je edini zavihek tukaj, zato ob zasidranem podoknu ne bi ostalo nič. Odprite še en zavihek ali najprej razdelite tega.",
  "aside.noOther": "Tukaj ni nobenega lebdečega ali zasidranega podokna.",
  "app.notice.ctlSpaceRefused":
    "{actor} je zahteval {verb}, kar bi spremenilo prostor, ki ga gledate. Nič ni bilo spremenjeno.",
  "palette.space.go": "Pojdi v prostor: {name}",
  "palette.space.move": "Premakni zavihek v prostor: {name}",
  "palette.space.moveNew": "Premakni zavihek v nov prostor",
  "palette.space.rename": "Preimenuj ta prostor",
  "palette.space.prompt": "Prostor dobi to ime. Return ga preimenuje; Escape zapre brez preimenovanja.",
  "palette.space.placeholder": "Novo ime za ta prostor",
  "layout.nothingToUndo":
    "Ni več nobene razdelitve, premika, spremembe velikosti ali zaprtja za razveljavitev.",
  "layout.nothingToRedo": "Ni spremembe postavitve, ki bi jo lahko uveljavili znova.",
  "layout.changedSince":
    "Podokna so se od takrat spremenila, zato se na to spremembo postavitve ni mogoče vrniti in je bila opuščena.",
  "layout.closeIsGone":
    "Tega zaprtja ni mogoče razveljaviti. Njegov proces se je končal, kar je prikazovalo zaprto podokno, pa se hrani eno minuto, za zadnje zaprto.",
  "tmux.arranges":
    "Ta zavihek razporeja tmux in Tervin ga tega ne more prositi. Tukaj delujejo razdelitev, zamenjava, povečava, spreminjanje velikosti, zapiranje in premik v drug zavihek seje.",
  "tmux.held": "{size}, nastavil tmux",
  "tmux.held.why":
    "tmux to okno drži pri {size}, ker ga prikazuje drug odjemalec ali tako pravi njegova možnost window-size. Tervin ga riše v tej velikosti in ga nikomur drugemu ne pomanjša. Ko tmux to dovoli, spet zapolni zavihek.",
  "tmux.held.divider":
    "Velikost ni bila spremenjena. tmux to okno drži pri {size}, ker ga prikazuje drug odjemalec ali tako pravi njegova možnost window-size.",
  "tmux.shared": "deljena velikost",
  "tmux.shared.why":
    "To okno prikazuje tudi drug odjemalec in tmux ga tam ne poveča bolj, kot je narisano tukaj. Če ga želite spustiti, odklopite sejo tukaj.",
  "tmux.unobserved":
    "To podokno poganja tmux in karkoli drugega, priklopljenega nanj, lahko v njem zažene ukaz.",
  "app.tabClose.ends": "Zaprtje zavihka konča njegove lupine. Tiste, ki jo drži tmux, s tem ne konča.",
  "app.tabRename.help": "Return preimenuje, Escape prekliče. S praznim imenom se spet sledi naslovu podokna.",
  "app.tabGroup.help":
    "Return uvrsti zavihek v to skupino, Escape prekliče. Prazno ime ga odstrani iz skupine.",
  "app.tabTitle.typed": "To ime je bilo vtipkano, zato ga noben program v zavihku ne more spremeniti.",
  "app.tabPicked": "Izbrano",
  "app.tabPinned": "Pripeto",
  "app.tabMuted": "utišano",
  "app.tabMuted.some": "delno utišano",
  "app.tabMuted.tab":
    "Ta zavihek je utišan: brez pasice macOS, zvoka in poskakovanja. Kar čaka na vas, je še vedno prikazano.",
  "app.tabMuted.project":
    "Njegov projekt je utišan: brez pasice macOS, zvoka in poskakovanja. Kar čaka na vas, je še vedno prikazano.",
  "app.tabMuted.some.why":
    "Eno od podoken tukaj je v utišanem projektu: od njega ni pasice macOS, zvoka ali poskakovanja.",
  "app.folderColour": "Barva mape: {colour} ({folder})",
  "app.notice.tabPulls": "Stikalo ni bilo shranjeno, zato ostane, kot je bilo: {reason}",
  "app.notice.folderColour": "Barva mape ni bila shranjena, zato se ni nič spremenilo: {reason}",
  "app.tabClose.confirm":
    "{n, plural, one {Zapri # zavihek} two {Zapri # zavihka} few {Zapri # zavihke} other {Zapri # zavihkov}}",
  "app.tabClose.unobserved":
    "Ali v {n, plural, one {tem zavihku} two {teh zavihkih} few {teh zavihkih} other {teh zavihkih}} še kaj teče, ni bilo opaženo.",
  "sideTab.search": "Išči zavihke",
  "sideTab.shown": "{shown} od {n} zavihkov",
  "sideTab.hiddenWaiting":
    "{n, plural, one {# neprikazan zavihek vas potrebuje} two {# neprikazana zavihka vas potrebujeta} few {# neprikazani zavihki vas potrebujejo} other {# neprikazanih zavihkov vas potrebuje}}",
  "sideTab.old": "staro",
  "sideTab.old.why": "Prebrano ob {time} in od takrat ne več: {reason}",
  "sideTab.readAt": "Prebrano ob {time}.",
  "sideTab.unread": "git ni prebran",
  "sideTab.detached": "odklopljen HEAD",
  "sideTab.noBranch": "brez veje",
  "sideTab.clean": "brez sprememb",
  "sideTab.files":
    "{n, plural, one {# spremenjena datoteka} two {# spremenjeni datoteki} few {# spremenjene datoteke} other {# spremenjenih datotek}}",
  "sideTab.lines": "dodanih vrstic: {added}, odstranjenih: {removed}",
  "sideTab.linesNotCounted": "Vrstice niso bile preštete.",
  "sideTab.moreAgents": "+{n} drugih",
  "sideTab.pull.open": "odprt",
  "sideTab.pull.draft": "osnutek",
  "sideTab.pull.closed": "zaprt",
  "sideTab.pull.merged": "združen",
  "sideTab.pull.unread": "pull request ni prebran",
  "sideTab.pull.old": "Ni prebran znova: {reason}",
  "settings.label.sideTabs": "Stranski zavihki",
  "settings.sideTab.folder": "Mapa",
  "settings.sideTab.branch": "Veja",
  "settings.sideTab.changes": "Spremenjene vrstice",
  "settings.sideTab.agent": "Agent",
  "settings.sideTab.pull": "Pull request",
  "settings.sideTab.pull.hint":
    "Prikazano, ko so Zavihki levo ali desno. Pull request vpraša github.com prek vašega gh, z imeni repozitorija in veje. Izklopljeno je, dokler tega ne vklopite.",
  "settings.changes.name.sideTabFolder": "Mapa v stranskih zavihkih",
  "settings.changes.name.sideTabBranch": "Veja v stranskih zavihkih",
  "settings.changes.name.sideTabChanges": "Spremenjene vrstice v stranskih zavihkih",
  "settings.changes.name.sideTabAgent": "Agent v stranskih zavihkih",
  "tabMenu.pin": "Pripni zavihek",
  "tabMenu.unpin": "Odpni zavihek",
  "tabMenu.pinSeveral": "Pripni zavihke: {n}",
  "tabMenu.unpinSeveral": "Odpni zavihke: {n}",
  "tabMenu.mute": "Utišaj zavihek",
  "tabMenu.unmute": "Povrni zvok zavihka",
  "tabMenu.muteSeveral": "Utišaj zavihke: {n}",
  "tabMenu.unmuteSeveral": "Povrni zvok zavihkom: {n}",
  "tabMenu.groupSeveral": "Združi zavihke v skupino: {n}…",
  "tabMenu.closeSeveral": "Zapri zavihke: {n}",
  "tabMenu.closeOthers": "Zapri druge zavihke",
  "tabMenu.folder": "Barva za {folder}…",
  "tabMenu.folderColour": "{folder}: {colour}",
  "tabMenu.folderNone": "{folder}: brez barve",
  "settings.label.tabStripHidden": "Skrij vrstico zavihkov",
  "settings.tabStripHidden.hint":
    "Stranska vrstica takrat pove, koliko je zavihkov in kateri vas potrebujejo, njen meni pa jih našteje in vrne vrstico.",
  "settings.label.tabCloseSide": "Gumb za zapiranje",
  "settings.tabCloseSide.left": "Levo od imena",
  "settings.tabCloseSide.right": "Desno od imena",
  "hiddenTabs.count": "{n, plural, one {# zavihek} two {# zavihka} few {# zavihki} other {# zavihkov}}",
  "hiddenTabs.waiting": "čaka na vas: {n}",
  "hiddenTabs.ended": "dokončanih ali končanih: {n}",
  "hiddenTabs.broadcast": "Oddajanje je vklopljeno",
  "hiddenTabs.tab.waiting": "čaka na vas",
  "hiddenTabs.tab.running": "ukaz teče",
  "hiddenTabs.tab.finished": "ukaz se je končal ({status})",
  "hiddenTabs.tab.ended": "podokno se je zaključilo",
  "hiddenTabs.tab.broadcast": "oddajanje doseže {panes}",
  "hiddenTabs.new": "Nov terminal",
  "hiddenTabs.show": "Pokaži vrstico zavihkov",
  "app.tabBroadcast": "oddajanje",
  "app.tabBroadcast.why": "Kar vtipkate v katerokoli podokno oddajanja, gre tudi v {panes}",
  "broadcast.addPane": "Oddajaj tudi v {pane} v {at}, »{tab}«",
  "broadcast.addTab": "Oddajaj tudi v {at}, »{tab}«: {panes}",
  "broadcast.added.one":
    "{names} je dodano v oddajanje: kar vtipkate v kateregakoli člana, doseže tudi to podokno.",
  "broadcast.added.many":
    "{names} so dodana v oddajanje: kar vtipkate v kateregakoli člana, doseže tudi njih.",
  "broadcast.leftOut.files":
    "{n, plural, one {Izpuščeno je # podokno, ki prikazuje datoteko} two {Izpuščeni sta # podokni, ki prikazujeta datoteko} few {Izpuščena so # podokna, ki prikazujejo datoteko} other {Izpuščenih je # podoken, ki prikazujejo datoteko}}: {names}.",
  "broadcast.leftOut.talks":
    "{n, plural, one {Izpuščeno je # podokno, ki prikazuje pogovor} two {Izpuščeni sta # podokni, ki prikazujeta pogovor} few {Izpuščena so # podokna, ki prikazujejo pogovor} other {Izpuščenih je # podoken, ki prikazujejo pogovor}}: {names}.",
  "broadcast.leftOut.pages":
    "{n, plural, one {Izpuščeno je # podokno, ki prikazuje spletno stran} two {Izpuščeni sta # podokni, ki prikazujeta spletno stran} few {Izpuščena so # podokna, ki prikazujejo spletno stran} other {Izpuščenih je # podoken, ki prikazujejo spletno stran}}: {names}.",
  "broadcast.leftOut.unseen":
    "{n, plural, one {Izpuščeno je # podokno, ki ni na zaslonu} two {Izpuščeni sta # podokni, ki nista na zaslonu} few {Izpuščena so # podokna, ki niso na zaslonu} other {Izpuščenih je # podoken, ki niso na zaslonu}}: {names}.",
  "broadcast.otherTabs": "Za podokno v drugem zavihku v paleti poiščite »Oddajaj tudi v«.",
  "settings.label.tabCycle": "Ctrl+Tab",
  "settings.tabCycle.recent": "Zadnji uporabljen",
  "settings.tabCycle.position": "Po položaju",
  "settings.tabCycle.recent.why":
    "Gre na zavihek, v katerem ste bili pred tem. Držite Ctrl, da greste dlje nazaj; Shift obrne smer.",
  "settings.tabCycle.position.why": "Gre na naslednji zavihek v vrstici. Shift obrne smer.",
  "app.tabBell": "Podokno v tem zavihku je pozvonilo ali poslalo obvestilo",
  "app.tabThreadWaiting": "Thread v tem zavihku čaka na vas",
  "app.tabBellAndThread":
    "Podokno v tem zavihku je pozvonilo ali poslalo obvestilo, Thread v njem pa čaka na vas",
  "pane.waiting": "čaka na vas",
  "app.tabProgramBlocked": "Program v tem zavihku pravi, da čaka na vnos",
  "app.tabPassword": "Ukaz v tem zavihku zahteva geslo",
  "app.notice.passwordAsked": "Ukaz v {at} zahteva geslo.",
  "pane.programWaiting": "program tukaj pravi, da čaka na vnos",
  "pane.head.externalStatus": "sporoča {actor}: {text}",
  "farshell.offer": "Prikaži njene ukaze kot kartice",
  "farshell.title": "Prikaži, kar lupina tukaj poganja, kot kartice",
  "farshell.sends": "Tervin v notranjo lupino vtipka to vrstico, vso, kot jo vidite, in en Return",
  "farshell.changes":
    "Spremeni to lupino do njenega konca in tam ne ustvari nobene datoteke. Deluje v bash 5.1 ali novejšem in v zsh. Druga polovica tam veže tipko, ki jo Tervin pritisne le, ko odprete dopolnitve.",
  "farshell.history.bash": "bash dobi navodilo, naj vrstico izpusti iz zgodovine.",
  "farshell.history.zsh":
    "zsh vrstico obdrži v zgodovini, ki jo tam lahko shrani v svojo datoteko zgodovine, razen če je nastavljeno HIST_IGNORE_SPACE.",
  "farshell.history.unknown":
    "bash dobi navodilo, naj vrstico izpusti iz zgodovine. zsh jo obdrži in jo tam lahko shrani v svojo datoteko zgodovine, razen če je nastavljeno HIST_IGNORE_SPACE.",
  "farshell.word":
    "Kartice nato prikazujejo, kar sporoča ta lupina. Tervin tega ne more preveriti in tam ne izvaja korakov.",
  "farshell.send": "Pošlji to vrstico",
  "farshell.again": "Poskusi znova",
  "farshell.close": "Zapri",
  "farshell.waiting": "Poslano. Na odgovor lupine čakam do {n} sekund.",
  "farshell.seeing": "kartice iz lupine tukaj",
  "farshell.asking": "Sprašujem lupino znotraj `{command}`…",
  "farshell.completes":
    "Lupina znotraj `{command}` je ponudila te, na svojem računalniku. Tervin jih ne more preveriti. Vprašanje ji je poslalo eno tipko in ni vtipkalo ničesar.",
  "farshell.none": "Lupina znotraj `{command}` za to vrstico ni ponudila ničesar.",
  "farshell.cut": "Več jih je, kot jih Tervin prebere, zato nekatere manjkajo.",
  "farshell.left":
    "{n, plural, one {# ime je treba dati v narekovaje in ni navedeno} two {# imeni je treba dati v narekovaje in nista navedeni} few {# imena je treba dati v narekovaje in niso navedena} other {# imen je treba dati v narekovaje in niso navedena}}. Lahko jih vtipka lasten Tab te lupine.",
  "farshell.reports":
    "Kartice v tem podoknu so to, kar sporoča lupina znotraj `{command}`. Tervin tega ne more preveriti.",
  "pane.zoomed":
    "povečano, {n, plural, one {# drugo podokno} two {# drugi podokni} few {# druga podokna} other {# drugih podoken}} skritih",
  "program.status.idle": "nedejaven",
  "program.status.working": "dela",
  "program.status.done": "končano",
  "program.status.blocked": "blokiran",
  "program.status.error": "napaka",
  "program.reportedBy": "sporoča program",
  "pane.agentPaused": "[=] začasno ustavil Tervin",
  "pane.agentPaused.title":
    "Tega agenta nekaj časa ni nihče uporabljal, zato ga je Tervin začasno ustavil. Nadaljuje, ko kliknete sem ali tipkate.",
  "app.keyHints.hide": "Skrij namige za tipkovnico. Vrnete jih v Nastavitvah, pod Videz.",
  "board.view.tasks": "Taski",
  "board.view.specs": "Speci",
  "board.view.label": "Kaj prikazuje Board",
  "board.handoff.tests": "Predaja je pripravljena: za {role}, ker so testi v Blocku {block} uspeli ob {time}",
  "board.handoff.ended":
    "Predaja je pripravljena: za {role}, ker se je zadnja poteza njegovega Threada končala ob {time}",
  "board.handoff.launch": "Zaženi predajo",
  "launch.runsOn": "Teče na {runtime} {version} v {path}",
  "launch.handoff.title": "Predaj ta Task",
  "launch.handoff.lanes":
    "Task prevzame en agent. Pri dveh ali več vsak dela v svoji delovni kopiji iz istega paketa, vi pa enega izberete v Review.",
  "checks.title": "Preverjanja, po stacku",
  "checks.run": "Zaženi Ponytail",
  "checks.asking": "Sprašujem Claude po njegovih vtičnikih",
  "checks.with": "Zaženi s {name}",
  "checks.running": "{name} teče kot Thread v tej delovni kopiji. Ugotovitve pridejo sem, ko se konča.",
};

export const READ: LanguageFile["READ"] = {};
