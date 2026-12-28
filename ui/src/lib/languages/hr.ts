// Written by scripts/languages.mjs. The words may be edited by hand; ui/src/lib/languages/README.md says how.
import type { LanguageFile } from "../language";

export const LINES: LanguageFile["LINES"] = {
  "app.rail.label": "Stanje radnog prostora",
  "app.resize.label": "Promijeni širinu stupaca",
  "app.profile.label": "Profil agenta",
  "app.profile.default": "Novi Threadovi koriste ovaj profil",
  "app.tabClose.label": "Potvrda zatvaranja kartice",
  "app.tabClose.running":
    "{n, plural, one {# naredba pokrenuta u ovoj kartici još nije završila:} few {# naredbe pokrenute u ovoj kartici još nisu završile:} other {# naredbi pokrenutih u ovoj kartici još nije završilo:}}",
  "app.tabClose.conversation":
    "{n, plural, one {# okno ovdje prikazuje razgovor.} few {# okna ovdje prikazuju razgovor.} other {# okana ovdje prikazuje razgovor.}} Zatvaranje okna ne zaustavlja agenta i ne uklanja nijedan Thread.",
  "app.tabClose.endsInTmux":
    "tmux prekida ono što se u njemu izvršava. Ako želite da nastavi raditi, umjesto toga odvojite sesiju u Vezama.",
  "tmux.new": "Nova sesija",
  "tmux.new.name": "Naziv nove tmux sesije",
  "tmux.new.placeholder": "Naziv, ili ostavite prazno",
  "tmux.new.why":
    "Pokrenite tmux sesiju na ovom Macu, u mapi okna koje koristite, i otvorite je kao kartice. Nastavlja raditi kad se Tervin zatvori.",
  "tmux.host": "tmux sesije na {host}",
  "tmux.host.button": "tmux",
  "tmux.host.button.why": "Ispišite tmux sesije na ovom hostu kako biste jednu otvorili kao kartice.",
  "tmux.host.why":
    "Pokreće tmux list-sessions na {host} preko ssh, jednom za svaki pritisak. Ondje se ništa ne pokreće. U sesiji koju otvorite, taj tmux neko vrijeme čuva ono što upišete u svom zapisniku poruka, i lozinku.",
  "tmux.host.ask": "Pitaj {host}",
  "tmux.host.asking": "Pitam…",
  "tmux.host.none": "tmux na {host} nema sesija.",
  "tmux.host.windows": "prozora: {n}",
  "tmux.host.attached": "priključena",
  "tmux.host.ours": "Čuva je Tervin: otvorite je iz kartice Taska ili iz retka shella",
  "tmux.host.live": "{session} na {host}, otvorena kao kartice",
  "tmux.host.lost": "Ponovno se priključite iz Veza, gumbom tmux pokraj hosta.",
  "tmux.notTyped":
    "Tervin ne može potvrditi da je ono što ste upisali na skriveni upit u sesiji {session} stiglo: {reason}. Nije poslano ponovno, a ni ono što ste upisali odmah zatim nije poslano. Pritisnite Control-U da očistite redak, pa ga ponovno upišite.",
  "tmux.ended":
    "Tervin ništa nije prekinuo u sesiji. Ako je tmux još izvršava, ponovno se priključite iz Veza.",
  "place.tab": "kartica {tab}, okno {pane}",
  "place.tabAlone": "kartica {tab}",
  "place.float": "plutajuće okno {pane} iznad kartice {tab}",
  "place.dock.left": "okno {pane} usidreno lijevo",
  "place.dock.right": "okno {pane} usidreno desno",
  "place.dock.bottom": "okno {pane} usidreno dolje",
  "place.inSpace": "{place}, u prostoru „{space}“",
  "space.strip": "Prostori",
  "space.named": "Prostor {n}",
  "space.rename": "Naziv ovog prostora",
  "space.waiting": "{n} na čekanju",
  "space.help": "Dvokliknite za preimenovanje. Ispustite karticu ovdje da je premjestite u ovaj prostor.",
  "innerTabs.label": "Kartice u ovoj podjeli",
  "innerTabs.columns": "Stupci",
  "innerTabs.new": "Nova kartica u ovoj podjeli",
  "innerTabs.toWaiting": "Idi na okno ovdje koje vas čeka",
  "innerTabs.none": "Ovo okno nema drugih kartica pokraj sebe u svojoj podjeli.",
  "innerTabs.noNeighbour": "U ovoj kartici nema druge podjele kojoj bi se moglo pridružiti.",
  "space.none": "Postoji jedan prostor. Novi prostor stvara još jedan.",
  "space.taken": "Prostor s nazivom „{name}“ već postoji.",
  "space.tmux": "tmux raspoređuje ovu karticu, pa okno ne može iz nje. Premjestite cijelu karticu u prostor.",
  "aside.float": "Plutajuće",
  "aside.dock": "Usidreno",
  "aside.bar":
    "Povucite za premještanje. Na lijevom, desnom ili donjem rubu se usidri; nad nazivom kartice pridružuje se toj kartici.",
  "aside.toFloat": "Neka pluta",
  "aside.toDock": "Usidri desno",
  "aside.back": "Vrati u karticu",
  "aside.resize": "Promijeni veličinu ovog okna",
  "aside.onlyPane":
    "Ovo je jedino okno svoje kartice, pa ispod njega ne bi ostalo ništa. Najprije podijelite karticu ili usidrite okno.",
  "aside.onlyTab":
    "Ovo je ovdje jedina kartica, pa pokraj usidrenog okna ne bi ostalo ništa. Otvorite još jednu karticu ili najprije podijelite ovu.",
  "aside.noOther": "Ovdje nijedno okno ne pluta i nije usidreno.",
  "app.notice.ctlSpaceRefused":
    "{actor} zatražio je {verb}, što bi promijenilo prostor koji gledate. Ništa nije promijenjeno.",
  "palette.space.go": "Idi u prostor: {name}",
  "palette.space.move": "Premjesti karticu u prostor: {name}",
  "palette.space.moveNew": "Premjesti karticu u novi prostor",
  "palette.space.rename": "Preimenuj ovaj prostor",
  "palette.space.prompt":
    "Prostor dobiva ovaj naziv. Return ga preimenuje; Escape zatvara bez preimenovanja.",
  "palette.space.placeholder": "Novi naziv za ovaj prostor",
  "layout.nothingToUndo":
    "Nema više podjele, premještanja, promjene veličine ni zatvaranja koje bi se moglo poništiti.",
  "layout.nothingToRedo": "Nema promjene rasporeda koja bi se mogla ponoviti.",
  "layout.changedSince":
    "Okna su se otad promijenila, pa se na tu promjenu rasporeda ne može prijeći i odbačena je.",
  "layout.closeIsGone":
    "To se zatvaranje ne može poništiti. Njegov je proces završio, a ono što je zatvoreno okno prikazivalo čuva se jednu minutu, za posljednje zatvoreno.",
  "tmux.arranges":
    "tmux raspoređuje ovu karticu, a Tervin ga to nikako ne može zatražiti. Ovdje rade podjela, zamjena, uvećanje, promjena veličine, zatvaranje i premještanje u drugu karticu sesije.",
  "tmux.held": "{size}, postavio tmux",
  "tmux.held.why":
    "tmux drži ovaj prozor na {size} jer ga prikazuje drugi klijent ili tako kaže njegova opcija window-size. Tervin ga crta u toj veličini i ne smanjuje ga nikome drugome. Ponovno ispunjava karticu kad mu tmux to dopusti.",
  "tmux.held.divider":
    "Veličina nije promijenjena. tmux drži ovaj prozor na {size} jer ga prikazuje drugi klijent ili tako kaže njegova opcija window-size.",
  "tmux.shared": "zajednička veličina",
  "tmux.shared.why":
    "I drugi klijent prikazuje ovaj prozor, a tmux ga ondje ne povećava preko veličine u kojoj je ovdje nacrtan. Odvojite sesiju ovdje da ga pustite.",
  "tmux.unobserved":
    "tmux izvršava ovo okno, a bilo što drugo priključeno na njega ondje može pokrenuti naredbu.",
  "app.tabClose.ends": "Zatvaranje kartice prekida njezine shellove. Onaj koji drži tmux time se ne prekida.",
  "app.tabRename.help":
    "Return za preimenovanje, Escape za odustajanje. Prazan naziv ponovno prati naslov samog okna.",
  "app.tabGroup.help":
    "Return stavlja karticu u ovu grupu, Escape odustaje. Prazan naziv uklanja je iz grupe.",
  "app.tabTitle.typed": "Ovaj je naziv upisan, pa ga nijedan program u kartici ne može promijeniti.",
  "app.tabPicked": "Odabrana",
  "app.tabPinned": "Prikvačena",
  "app.tabMuted": "utišana",
  "app.tabMuted.some": "djelomično utišana",
  "app.tabMuted.tab":
    "Ova je kartica utišana: nema macOS obavijesti, zvuka ni poskakivanja. Ono što vas čeka i dalje se prikazuje.",
  "app.tabMuted.project":
    "Njezin je projekt utišan: nema macOS obavijesti, zvuka ni poskakivanja. Ono što vas čeka i dalje se prikazuje.",
  "app.tabMuted.some.why":
    "Jedno okno ovdje pripada utišanom projektu: od njega nema macOS obavijesti, zvuka ni poskakivanja.",
  "app.folderColour": "Boja mape: {colour} ({folder})",
  "app.notice.tabPulls": "Prekidač nije spremljen, pa ostaje kakav je bio: {reason}",
  "app.notice.folderColour": "Boja mape nije spremljena, pa se ništa nije promijenilo: {reason}",
  "app.tabClose.confirm":
    "{n, plural, one {Zatvori # karticu} few {Zatvori # kartice} other {Zatvori # kartica}}",
  "app.tabClose.unobserved":
    "Nije opaženo izvršava li se još išta u {n, plural, one {ovoj kartici} few {ovim karticama} other {ovim karticama}}.",
  "sideTab.search": "Pretraži kartice",
  "sideTab.shown": "{shown} od {n} kartica",
  "sideTab.hiddenWaiting":
    "{n, plural, one {# neprikazana kartica treba vas} few {# neprikazane kartice trebaju vas} other {# neprikazanih kartica treba vas}}",
  "sideTab.old": "staro",
  "sideTab.old.why": "Pročitano u {time}, i otad ne: {reason}",
  "sideTab.readAt": "Pročitano u {time}.",
  "sideTab.unread": "git nije pročitan",
  "sideTab.detached": "odvojen HEAD",
  "sideTab.noBranch": "nema grane",
  "sideTab.clean": "nema izmjena",
  "sideTab.files":
    "{n, plural, one {# datoteka izmijenjena} few {# datoteke izmijenjene} other {# datoteka izmijenjeno}}",
  "sideTab.lines": "dodano redaka: {added}, uklonjeno: {removed}",
  "sideTab.linesNotCounted": "Reci nisu prebrojani.",
  "sideTab.moreAgents": "+{n} više",
  "sideTab.pull.open": "otvoren",
  "sideTab.pull.draft": "skica",
  "sideTab.pull.closed": "zatvoren",
  "sideTab.pull.merged": "spojen",
  "sideTab.pull.unread": "pull request nije pročitan",
  "sideTab.pull.old": "Nije ponovno pročitano: {reason}",
  "settings.label.sideTabs": "Bočne kartice",
  "settings.sideTab.folder": "Mapa",
  "settings.sideTab.branch": "Grana",
  "settings.sideTab.changes": "Izmijenjeni reci",
  "settings.sideTab.agent": "Agent",
  "settings.sideTab.pull": "Pull request",
  "settings.sideTab.pull.hint":
    "Ovo se prikazuje kad su kartice lijevo ili desno. Pull request pita github.com preko vašeg vlastitog gh, s nazivima repozitorija i grane. Isključen je dok ga ne uključite.",
  "settings.changes.name.sideTabFolder": "Mapa u bočnim karticama",
  "settings.changes.name.sideTabBranch": "Grana u bočnim karticama",
  "settings.changes.name.sideTabChanges": "Izmijenjeni reci u bočnim karticama",
  "settings.changes.name.sideTabAgent": "Agent u bočnim karticama",
  "tabMenu.pin": "Prikvači karticu",
  "tabMenu.unpin": "Otkvači karticu",
  "tabMenu.pinSeveral": "Prikvači kartice ({n})",
  "tabMenu.unpinSeveral": "Otkvači kartice ({n})",
  "tabMenu.mute": "Utišaj karticu",
  "tabMenu.unmute": "Uključi zvuk kartice",
  "tabMenu.muteSeveral": "Utišaj kartice ({n})",
  "tabMenu.unmuteSeveral": "Uključi zvuk karticama ({n})",
  "tabMenu.groupSeveral": "Grupiraj kartice ({n})…",
  "tabMenu.closeSeveral": "Zatvori kartice ({n})",
  "tabMenu.closeOthers": "Zatvori ostale kartice",
  "tabMenu.folder": "Boja za {folder}…",
  "tabMenu.folderColour": "{folder}: {colour}",
  "tabMenu.folderNone": "{folder}: bez boje",
  "settings.label.tabStripHidden": "Sakrij traku kartica",
  "settings.tabStripHidden.hint":
    "Bočna traka tada kaže koliko je kartica i koje vas trebaju, a njezin ih izbornik ispisuje i vraća traku.",
  "settings.label.tabCloseSide": "Gumb za zatvaranje",
  "settings.tabCloseSide.left": "Lijevo od naziva",
  "settings.tabCloseSide.right": "Desno od naziva",
  "hiddenTabs.count": "{n, plural, one {# kartica} few {# kartice} other {# kartica}}",
  "hiddenTabs.waiting": "{n} čeka vas",
  "hiddenTabs.ended": "{n} dovršeno ili prekinuto",
  "hiddenTabs.broadcast": "Emitiranje je uključeno",
  "hiddenTabs.tab.waiting": "čeka vas",
  "hiddenTabs.tab.running": "naredba se izvršava",
  "hiddenTabs.tab.finished": "naredba je dovršena ({status})",
  "hiddenTabs.tab.ended": "jedno je okno izašlo",
  "hiddenTabs.tab.broadcast": "emitiranje dopire do {panes}",
  "hiddenTabs.new": "Novi terminal",
  "hiddenTabs.show": "Prikaži traku kartica",
  "app.tabBroadcast": "emitiranje",
  "app.tabBroadcast.why": "Ono što upišete u bilo koje okno emitiranja ide i u {panes}",
  "broadcast.addPane": "Emitiraj i u {pane} u {at}, „{tab}“",
  "broadcast.addTab": "Emitiraj i u {at}, „{tab}“: {panes}",
  "broadcast.added.one": "{names} dodano je emitiranju: ono što upišete u bilo kojeg člana stiže i tamo.",
  "broadcast.added.many": "{names} dodani su emitiranju: ono što upišete u bilo kojeg člana stiže i njima.",
  "broadcast.leftOut.files":
    "{n, plural, one {Izostavljeno je # okno koje prikazuje datoteku} few {Izostavljena su # okna koja prikazuju datoteku} other {Izostavljeno je # okana koja prikazuju datoteku}}: {names}.",
  "broadcast.leftOut.talks":
    "{n, plural, one {Izostavljeno je # okno koje prikazuje razgovor} few {Izostavljena su # okna koja prikazuju razgovor} other {Izostavljeno je # okana koja prikazuju razgovor}}: {names}.",
  "broadcast.leftOut.pages":
    "{n, plural, one {Izostavljeno je # okno koje prikazuje web-stranicu} few {Izostavljena su # okna koja prikazuju web-stranicu} other {Izostavljeno je # okana koja prikazuju web-stranicu}}: {names}.",
  "broadcast.leftOut.unseen":
    "{n, plural, one {Izostavljeno je # okno izvan vida} few {Izostavljena su # okna izvan vida} other {Izostavljeno je # okana izvan vida}}: {names}.",
  "broadcast.otherTabs": "Za okno u drugoj kartici potražite u paleti „Emitiraj i u“.",
  "settings.label.tabCycle": "Ctrl+Tab",
  "settings.tabCycle.recent": "Zadnje korištena",
  "settings.tabCycle.position": "Po položaju",
  "settings.tabCycle.recent.why":
    "Ide na karticu u kojoj ste bili prije ove. Držite Ctrl za povratak još dalje; Shift okreće smjer.",
  "settings.tabCycle.position.why": "Ide na sljedeću karticu u traci. Shift okreće smjer.",
  "app.tabBell": "Okno u ovoj kartici oglasilo se zvonom ili poslalo obavijest",
  "app.tabThreadWaiting": "Thread u ovoj kartici čeka vas",
  "app.tabBellAndThread":
    "Okno u ovoj kartici oglasilo se zvonom ili poslalo obavijest, a Thread u njoj čeka vas",
  "pane.waiting": "čeka vas",
  "app.tabProgramBlocked": "Program u ovoj kartici kaže da čeka unos",
  "app.tabPassword": "Naredba u ovoj kartici traži lozinku",
  "app.notice.passwordAsked": "Naredba u {at} traži lozinku.",
  "pane.programWaiting": "program ovdje kaže da čeka unos",
  "pane.head.externalStatus": "prijavio {actor}: {text}",
  "farshell.offer": "Prikaži njegove naredbe kao kartice",
  "farshell.title": "Prikaži kao kartice ono što shell ovdje unutra izvršava",
  "farshell.sends": "Tervin upisuje ovaj redak, cijeli kako ga vidite, i jedan Return u shell unutra",
  "farshell.changes":
    "Mijenja taj shell dok shell ne završi i ondje ne stvara nijednu datoteku. Radi u bashu 5.1 ili novijem te u zsh. Druga polovica ondje veže tipku koju Tervin pritišće samo kad otvorite dopunjavanje.",
  "farshell.history.bash": "bashu je rečeno da izbaci redak iz povijesti.",
  "farshell.history.zsh":
    "zsh zadržava redak u povijesti, koju može spremiti u svoju datoteku povijesti ondje, osim ako je postavljen HIST_IGNORE_SPACE.",
  "farshell.history.unknown":
    "bashu je rečeno da izbaci redak iz povijesti. zsh ga zadržava i može ga spremiti u svoju datoteku povijesti ondje, osim ako je postavljen HIST_IGNORE_SPACE.",
  "farshell.word":
    "Kartice zatim prikazuju ono što taj shell prijavljuje. Tervin to ne može provjeriti i ondje ne izvršava korake.",
  "farshell.send": "Pošalji ovaj redak",
  "farshell.again": "Pokušaj ponovno",
  "farshell.close": "Zatvori",
  "farshell.waiting": "Poslano. Čekam do {n} sekundi da shell odgovori.",
  "farshell.seeing": "kartice iz shella ovdje unutra",
  "farshell.asking": "Pitam shell unutar `{command}`…",
  "farshell.completes":
    "Shell unutar `{command}` ponudio je ovo na svom računalu. Tervin to ne može provjeriti. Pitanje mu je poslalo jednu tipku i ništa nije upisalo.",
  "farshell.none": "Shell unutar `{command}` nije ponudio ništa za ovaj redak.",
  "farshell.cut": "Ima ih više nego što Tervin čita, pa neki nedostaju.",
  "farshell.left":
    "{n, plural, one {# ime treba navodnike i nije navedeno} few {# imena trebaju navodnike i nisu navedena} other {# imena treba navodnike i nije navedeno}}. Vlastiti Tab tog shella može ga upisati.",
  "farshell.reports":
    "Kartice u ovom oknu jesu ono što shell unutar `{command}` prijavljuje. Tervin to ne može provjeriti.",
  "pane.zoomed":
    "uvećano, {n, plural, one {# drugo okno skriveno} few {# druga okna skrivena} other {# drugih okana skriveno}}",
  "program.status.idle": "miruje",
  "program.status.working": "radi",
  "program.status.done": "dovršeno",
};

export const READ: LanguageFile["READ"] = {};
